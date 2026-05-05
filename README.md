# Fire Pump Performance Curve App

A self-contained, browser-based tool for plotting fire pump performance curves and checking them against **NFPA 20** acceptance criteria. No build step or server required — open `index.html` in any modern browser.

## Features

- **Design curve fitting.** Generates a quadratic head/flow curve through three classic pump-rating points (churn, 100% rated, 150% rated) so the curve always passes through your nameplate values exactly.
- **NFPA 20 compliance check** with at-a-glance PASS / CHECK badges:
  - Churn pressure ≤ **140 %** of rated
  - Pressure at **150 %** rated flow ≥ **65 %** of rated
  - Motor sizing vs. brake horsepower at 150 % flow
- **Field test plotting.** Add an arbitrary number of measured (flow, pressure) test points; they are overlaid on the design curve so you can visually compare a flow test against the manufacturer curve.
- **BHP curve** (dashed, secondary axis) with user-set pump efficiency. Uses `BHP = Q·H / (3960·η)` with `H = P·2.31`.
- **NFPA envelope overlay** — minimum-acceptable curve (green dashed) and 140% churn ceiling (orange dashed).
- **Unit switching** between US (GPM / PSI) and SI (L/min / bar) — converts every value in place.
- **Print / export to PDF** via the browser's print dialog. The print stylesheet hides the input panel and prints the chart + compliance summary on a clean white sheet.
- Responsive layout, dark theme, single-file HTML/CSS/JS, Chart.js loaded from a CDN.

## Usage

1. Open `index.html` in a browser (double-click on macOS, or drag into Chrome / Safari / Firefox).
2. Enter the pump rating (rated flow, rated pressure, churn pressure, pressure at 150 % flow). Optionally set RPM, motor HP, and pump efficiency.
3. Add field test points with **+ Add** in the *Field test points* card. Remove with the **×** button on each row.
4. Toggle the NFPA envelope and BHP overlays from the chart header.
5. Click **Print** for a PDF-friendly report.

The **Load example** button populates a typical 1500 GPM @ 125 PSI horizontal split-case pump scenario with mock test data.

## Files

- `index.html` — markup & layout
- `styles.css` — dark theme, responsive grid, print stylesheet
- `app.js` — curve fitting, BHP, NFPA compliance, Chart.js wiring

## Notes & assumptions

- Specific gravity is assumed to be 1.0 (water). For other fluids, multiply BHP by SG manually.
- The compliance check uses the most commonly cited NFPA 20 limits for centrifugal fire pumps:
  churn ≤ 140 % and 150 %-flow pressure ≥ 65 %. Some pump types (e.g. vertical turbine) may have slightly different rules — confirm against the current edition of NFPA 20 for your jurisdiction.
- The design curve is a quadratic fit through the three rating points; real pump curves can deviate slightly from a pure parabola but this is the conventional approximation used for sizing and pre-test comparison.
