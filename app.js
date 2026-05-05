// Fire Pump Performance Curve App
// Curves are computed in US units internally (GPM / PSI) and converted for display.

const UNITS = {
  us: {
    flow: { label: 'GPM', toUS: (v) => v, fromUS: (v) => v },
    press: { label: 'PSI', toUS: (v) => v, fromUS: (v) => v },
  },
  si: {
    flow: { label: 'L/min', toUS: (v) => v / 3.78541, fromUS: (v) => v * 3.78541 },
    press: { label: 'bar', toUS: (v) => v * 14.5038, fromUS: (v) => v / 14.5038 },
  },
};

const state = {
  units: 'us',
  showEnvelope: true,
  showBhp: true,
  testPoints: [
    { flow: 0,    press: 115 },
    { flow: 500,  press: 110 },
    { flow: 1000, press: 99  },
    { flow: 1500, press: 67  },
  ],
};

// ----------------------- DOM helpers -----------------------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

// ----------------------- Curve math ------------------------
// Fit a quadratic P(Q) = a*Q^2 + b*Q + c through three classic NFPA 20 points:
//   (0,           Pchurn)
//   (Qr,          Prated)
//   (1.5*Qr,      P150)
function fitCurve(Qr, Pchurn, Prated, P150) {
  const c = Pchurn;
  // Let u = a*Qr^2, v = b*Qr.
  // u + v = Prated - Pchurn
  // 2.25u + 1.5v = P150 - Pchurn
  const u = (4 / 3) * (P150 + 0.5 * Pchurn - 1.5 * Prated);
  const v = (Prated - Pchurn) - u;
  const a = u / (Qr * Qr);
  const b = v / Qr;
  return { a, b, c };
}

function evalCurve(coef, Q) {
  return coef.a * Q * Q + coef.b * Q + coef.c;
}

// BHP = (GPM × PSI × 2.31) / (3960 × η_pump)  with SG = 1.0
function bhp(Q_gpm, P_psi, eta_pct) {
  if (eta_pct <= 0) return 0;
  const headFt = P_psi * 2.31;
  return (Q_gpm * headFt) / (3960 * (eta_pct / 100));
}

// ----------------------- Inputs ----------------------------
function readInputs() {
  return {
    name:      $('#pumpName').value || 'Pump',
    speed:     +$('#ratedSpeed').value || 0,
    Qr_disp:   +$('#ratedFlow').value || 0,
    Pr_disp:   +$('#ratedPressure').value || 0,
    Pc_disp:   +$('#churnPressure').value || 0,
    P150_disp: +$('#overloadPressure').value || 0,
    motorHp:   +$('#motorHp').value || 0,
    eta:       +$('#pumpEff').value || 0,
  };
}

function toUS(v, kind) { return UNITS[state.units][kind].toUS(v); }
function fromUS(v, kind) { return UNITS[state.units][kind].fromUS(v); }

function unitLabel(kind) { return UNITS[state.units][kind].label; }

// ----------------------- Test points -----------------------
function renderTestPoints() {
  const wrap = $('#testPoints');
  wrap.innerHTML = '';
  state.testPoints.forEach((pt, idx) => {
    const row = document.createElement('div');
    row.className = 'tp-row';
    row.innerHTML = `
      <input type="number" class="tp-flow"  value="${fromUS(pt.flow, 'flow').toFixed(0)}"  placeholder="Flow (${unitLabel('flow')})"  step="1" min="0" />
      <input type="number" class="tp-press" value="${fromUS(pt.press, 'press').toFixed(2)}" placeholder="Pressure (${unitLabel('press')})" step="0.1" min="0" />
      <button class="remove" type="button" title="Remove">&times;</button>
    `;
    row.querySelector('.tp-flow').addEventListener('input', (e) => {
      state.testPoints[idx].flow = toUS(+e.target.value || 0, 'flow');
      update();
    });
    row.querySelector('.tp-press').addEventListener('input', (e) => {
      state.testPoints[idx].press = toUS(+e.target.value || 0, 'press');
      update();
    });
    row.querySelector('.remove').addEventListener('click', () => {
      state.testPoints.splice(idx, 1);
      renderTestPoints();
      update();
    });
    wrap.appendChild(row);
  });
}

// ----------------------- Chart -----------------------------
let chart;

function buildDatasets(inputs) {
  const Qr = inputs.Qr_disp;     // already in display units; keep all chart axes in display units
  const Pr = inputs.Pr_disp;
  const Pc = inputs.Pc_disp;
  const P150 = inputs.P150_disp;

  const coef = fitCurve(Qr, Pc, Pr, P150);

  // Sample design curve from 0 to 165% rated flow (extend a bit past 150% for context)
  const samples = [];
  const Qmax = Qr * 1.65;
  const N = 80;
  for (let i = 0; i <= N; i++) {
    const Q = (i / N) * Qmax;
    const P = evalCurve(coef, Q);
    samples.push({ x: Q, y: Math.max(0, P) });
  }

  // BHP curve in display flow units; pressure axis is display pressure units;
  // BHP must be computed in US (GPM/PSI) to use the 3960 constant.
  const bhpSamples = samples.map((s) => {
    const Q_us = toUS(s.x, 'flow');
    const P_us = toUS(s.y, 'press');
    const hp = bhp(Q_us, P_us, inputs.eta);
    return { x: s.x, y: hp };
  });

  // NFPA design points (the three anchor points)
  const nfpaPoints = [
    { x: 0,      y: Pc,   tag: 'Churn' },
    { x: Qr,     y: Pr,   tag: '100% Rated' },
    { x: 1.5*Qr, y: P150, tag: '150% Rated' },
  ];

  // NFPA envelope visuals
  // Minimum acceptable points along the curve:
  //   At rated flow: P >= 100% Pr
  //   At 150% flow: P >= 65% Pr
  // Maximum churn pressure: 140% Pr (only meaningful at Q=0 to Q=Qr region)
  const minLine = [
    { x: 0,        y: Pr },          // pressure must reach >= 100% at rated; for visual reference
    { x: Qr,       y: Pr },
    { x: 1.5 * Qr, y: 0.65 * Pr },
  ];
  const maxChurn = 1.4 * Pr;
  const ceilingLine = [
    { x: 0,        y: maxChurn },
    { x: Qr,       y: maxChurn },
  ];

  return { samples, bhpSamples, nfpaPoints, minLine, ceilingLine, coef, Qr, Pr, Pc, P150, maxChurn };
}

function buildChart(ds, inputs) {
  const flowLabel = `Flow (${unitLabel('flow')})`;
  const pressLabel = `Discharge pressure (${unitLabel('press')})`;

  const datasets = [
    {
      label: 'Design curve',
      data: ds.samples,
      borderColor: '#e63946',
      backgroundColor: 'rgba(230,57,70,0.10)',
      borderWidth: 3,
      pointRadius: 0,
      tension: 0.25,
      fill: false,
      yAxisID: 'y',
      order: 2,
    },
    {
      label: 'NFPA design points',
      data: ds.nfpaPoints,
      type: 'scatter',
      borderColor: '#ffd166',
      backgroundColor: '#ffd166',
      pointRadius: 6,
      pointHoverRadius: 8,
      pointStyle: 'rectRot',
      yAxisID: 'y',
      order: 1,
    },
    {
      label: 'Field test',
      data: state.testPoints
        .map((p) => ({ x: fromUS(p.flow, 'flow'), y: fromUS(p.press, 'press') })),
      type: 'scatter',
      borderColor: '#4ea1ff',
      backgroundColor: '#4ea1ff',
      pointRadius: 5,
      pointHoverRadius: 7,
      yAxisID: 'y',
      order: 0,
    },
  ];

  if (state.showEnvelope) {
    datasets.push({
      label: 'NFPA min curve',
      data: ds.minLine,
      borderColor: 'rgba(46, 204, 113, 0.65)',
      borderDash: [6, 5],
      borderWidth: 2,
      pointRadius: 0,
      tension: 0,
      fill: false,
      yAxisID: 'y',
      order: 3,
    });
    datasets.push({
      label: 'Max churn (140%)',
      data: ds.ceilingLine,
      borderColor: 'rgba(244, 162, 97, 0.65)',
      borderDash: [3, 4],
      borderWidth: 2,
      pointRadius: 0,
      tension: 0,
      fill: false,
      yAxisID: 'y',
      order: 4,
    });
  }

  if (state.showBhp) {
    datasets.push({
      label: 'BHP',
      data: ds.bhpSamples,
      borderColor: '#9b8cff',
      backgroundColor: 'rgba(155,140,255,0.08)',
      borderWidth: 2,
      borderDash: [4, 4],
      pointRadius: 0,
      tension: 0.25,
      fill: false,
      yAxisID: 'y2',
      order: 5,
    });
  }

  const config = {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 250 },
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: {
          labels: {
            color: '#cbd5e1',
            usePointStyle: true,
            boxWidth: 10,
            font: { size: 12 },
          },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const x = ctx.parsed.x;
              const y = ctx.parsed.y;
              if (ctx.dataset.label === 'BHP') {
                return `BHP: ${y.toFixed(1)} hp @ ${x.toFixed(0)} ${unitLabel('flow')}`;
              }
              if (ctx.dataset.label === 'NFPA design points') {
                const tag = ds.nfpaPoints[ctx.dataIndex]?.tag ?? '';
                return `${tag}: ${x.toFixed(0)} ${unitLabel('flow')} / ${y.toFixed(1)} ${unitLabel('press')}`;
              }
              return `${ctx.dataset.label}: ${x.toFixed(0)} ${unitLabel('flow')} / ${y.toFixed(1)} ${unitLabel('press')}`;
            },
          },
        },
      },
      scales: {
        x: {
          type: 'linear',
          title: { display: true, text: flowLabel, color: '#cbd5e1' },
          grid: { color: 'rgba(148,163,184,0.12)' },
          ticks: { color: '#9aa7c2' },
          min: 0,
        },
        y: {
          title: { display: true, text: pressLabel, color: '#cbd5e1' },
          grid: { color: 'rgba(148,163,184,0.12)' },
          ticks: { color: '#9aa7c2' },
          min: 0,
        },
        y2: {
          position: 'right',
          title: { display: state.showBhp, text: 'BHP', color: '#cbd5e1' },
          grid: { drawOnChartArea: false },
          ticks: { color: '#9aa7c2' },
          min: 0,
          display: state.showBhp,
        },
      },
    },
  };

  if (chart) chart.destroy();
  chart = new Chart($('#curveChart').getContext('2d'), config);
}

// ----------------------- Compliance ------------------------
function renderMetrics(ds, inputs) {
  const Pr = ds.Pr;
  const Pc = ds.Pc;
  const P150 = ds.P150;

  const churnPct = Pr > 0 ? (Pc / Pr) * 100 : 0;
  const ratedPct = Pr > 0 ? (Pr / Pr) * 100 : 0;
  const overloadPct = Pr > 0 ? (P150 / Pr) * 100 : 0;

  const churnPass = churnPct <= 140 + 1e-6 && churnPct >= 100; // typical: 100–140 of rated
  const ratedPass = inputs.Pr_disp > 0;
  const overloadPass = overloadPct >= 65 - 1e-6;

  // BHP at rated point in US units
  const Q_us = toUS(inputs.Qr_disp, 'flow');
  const P_us = toUS(inputs.Pr_disp, 'press');
  const ratedBhp = bhp(Q_us, P_us, inputs.eta);

  // BHP at 150% point
  const Q150_us = toUS(inputs.Qr_disp * 1.5, 'flow');
  const P150_us = toUS(inputs.P150_disp, 'press');
  const overloadBhp = bhp(Q150_us, P150_us, inputs.eta);

  const motorOK = inputs.motorHp >= overloadBhp;
  $('#bhpHint').textContent =
    `BHP at rated: ${ratedBhp.toFixed(1)} hp · at 150% flow: ${overloadBhp.toFixed(1)} hp` +
    (inputs.motorHp ? ` · motor ${motorOK ? 'OK' : 'undersized'} (${inputs.motorHp} hp)` : '');

  const cards = [
    {
      label: 'Churn pressure',
      value: `${churnPct.toFixed(1)}%`,
      sub: `${inputs.Pc_disp.toFixed(1)} ${unitLabel('press')} · max 140% (${(1.4 * inputs.Pr_disp).toFixed(1)} ${unitLabel('press')})`,
      pass: churnPass,
    },
    {
      label: '100% rated',
      value: `${inputs.Pr_disp.toFixed(1)} ${unitLabel('press')}`,
      sub: `at ${inputs.Qr_disp.toFixed(0)} ${unitLabel('flow')}`,
      pass: ratedPass,
    },
    {
      label: '150% capacity',
      value: `${overloadPct.toFixed(1)}%`,
      sub: `${inputs.P150_disp.toFixed(1)} ${unitLabel('press')} · min 65% (${(0.65 * inputs.Pr_disp).toFixed(1)} ${unitLabel('press')})`,
      pass: overloadPass,
    },
    {
      label: 'Motor sizing',
      value: inputs.motorHp ? `${inputs.motorHp} hp` : '—',
      sub: `BHP @ 150%: ${overloadBhp.toFixed(1)} hp · η ${inputs.eta}%`,
      pass: inputs.motorHp ? motorOK : null,
      info: !inputs.motorHp,
    },
  ];

  const grid = $('#metricGrid');
  grid.innerHTML = '';
  cards.forEach((c) => {
    const el = document.createElement('div');
    el.className = 'metric';
    let badge = '';
    if (c.info) badge = '<span class="badge info">INFO</span>';
    else if (c.pass === true) badge = '<span class="badge pass">PASS</span>';
    else if (c.pass === false) badge = '<span class="badge fail">CHECK</span>';
    el.innerHTML = `
      ${badge}
      <div class="label">${c.label}</div>
      <div class="value">${c.value}</div>
      <div class="sub">${c.sub}</div>
    `;
    grid.appendChild(el);
  });
}

// ----------------------- Update orchestrator ---------------
function update() {
  const inputs = readInputs();
  const ds = buildDatasets(inputs);
  buildChart(ds, inputs);
  renderMetrics(ds, inputs);
  $('#chartTitle').textContent = `${inputs.name} — performance curve`;
  $('#chartSubtitle').textContent =
    `Rated ${inputs.Qr_disp.toFixed(0)} ${unitLabel('flow')} @ ${inputs.Pr_disp.toFixed(1)} ${unitLabel('press')} · ${inputs.speed || '—'} RPM`;
}

// ----------------------- Unit switching --------------------
function applyUnitLabels() {
  $('.lbl-flow').textContent = `Rated flow (${unitLabel('flow')})`;
  $$('.lbl-press').forEach((el, i) => {
    const labels = [
      `Rated pressure (${unitLabel('press')})`,
      `Churn pressure (${unitLabel('press')})`,
      `Press @ 150% flow (${unitLabel('press')})`,
    ];
    el.textContent = labels[i];
  });
}

function switchUnits(target) {
  if (target === state.units) return;

  // Convert number inputs from current units → US → new units
  const flowInputs = ['#ratedFlow'];
  const pressInputs = ['#ratedPressure', '#churnPressure', '#overloadPressure'];

  flowInputs.forEach((sel) => {
    const el = $(sel);
    const us = UNITS[state.units].flow.toUS(+el.value || 0);
    el.value = UNITS[target].flow.fromUS(us).toFixed(0);
  });
  pressInputs.forEach((sel) => {
    const el = $(sel);
    const us = UNITS[state.units].press.toUS(+el.value || 0);
    el.value = UNITS[target].press.fromUS(us).toFixed(2);
  });

  state.units = target;

  $$('.unit-toggle button').forEach((b) =>
    b.classList.toggle('active', b.dataset.units === target)
  );

  applyUnitLabels();
  renderTestPoints();
  update();
}

// ----------------------- Wire up UI ------------------------
function defaults() {
  $('#pumpName').value = 'FP-1';
  $('#ratedSpeed').value = 1760;
  $('#ratedFlow').value = state.units === 'us' ? 1000 : Math.round(1000 * 3.78541);
  $('#ratedPressure').value = state.units === 'us' ? 100 : (100 / 14.5038).toFixed(2);
  $('#churnPressure').value = state.units === 'us' ? 115 : (115 / 14.5038).toFixed(2);
  $('#overloadPressure').value = state.units === 'us' ? 68 : (68 / 14.5038).toFixed(2);
  $('#motorHp').value = 100;
  $('#pumpEff').value = 72;
}

function loadExample() {
  // 1500 GPM, 125 PSI horizontal split-case typical
  if (state.units !== 'us') switchUnits('us');
  $('#pumpName').value = 'HSC-1500';
  $('#ratedSpeed').value = 1770;
  $('#ratedFlow').value = 1500;
  $('#ratedPressure').value = 125;
  $('#churnPressure').value = 142;
  $('#overloadPressure').value = 88;
  $('#motorHp').value = 150;
  $('#pumpEff').value = 75;

  state.testPoints = [
    { flow: 0,    press: 142 },
    { flow: 750,  press: 138 },
    { flow: 1500, press: 124 },
    { flow: 2250, press: 89  },
  ];
  renderTestPoints();
  update();
}

function bind() {
  $$('.unit-toggle button').forEach((b) => {
    b.addEventListener('click', () => switchUnits(b.dataset.units));
  });

  ['#pumpName','#ratedSpeed','#ratedFlow','#ratedPressure','#churnPressure',
   '#overloadPressure','#motorHp','#pumpEff'].forEach((sel) => {
    $(sel).addEventListener('input', update);
  });

  $('#showEnvelope').addEventListener('change', (e) => {
    state.showEnvelope = e.target.checked; update();
  });
  $('#showBhp').addEventListener('change', (e) => {
    state.showBhp = e.target.checked; update();
  });

  $('#addPointBtn').addEventListener('click', () => {
    state.testPoints.push({ flow: 0, press: 0 });
    renderTestPoints();
    update();
  });

  $('#resetBtn').addEventListener('click', () => {
    state.testPoints = [
      { flow: 0,    press: 115 },
      { flow: 500,  press: 110 },
      { flow: 1000, press: 99  },
      { flow: 1500, press: 67  },
    ];
    if (state.units !== 'us') switchUnits('us');
    defaults();
    renderTestPoints();
    update();
  });

  $('#exampleBtn').addEventListener('click', loadExample);

  $('#printBtn').addEventListener('click', () => window.print());
}

// ----------------------- Boot ------------------------------
applyUnitLabels();
renderTestPoints();
bind();
update();
