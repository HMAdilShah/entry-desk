# Entry Desk

Entry Desk is a personal dashboard for planning daily entries and replanning earlier ones across a 136-symbol focus list: forex majors and crosses, metals, energies, indices, crypto, and stocks.

Plans stay in the browser. Each replan keeps the previous entry, stop, targets, and note. Export and import use a JSON file.

## What the board shows

- Liquid symbols use the saved price snapshot.
- Symbols without that feed use the latest daily close.
- The snapshot is research data for planning. It is not a live order ticket, and the desk does not place trades.
- Refresh prices requests Yahoo Finance chart data directly from the browser. Provider coverage and availability vary; unsupported or failed symbols are reported.
- Price alerts are evaluated when prices are refreshed. They flag the five-day low and nearby or crossed levels on open plans.
- Hidden symbols and plans are saved in this browser.
- The Status only view shows each symbol's signal and tracks when it was updated in Exness. A symbol becomes ready to mark updated again after four hours; status and hidden symbols are saved locally and do not connect to Exness.

## Run locally

```bash
npm install
npm run dev
```

Open the local address printed by the dev server.

## Host on GitHub Pages

1. Put this project in a GitHub repository.
2. In the repository settings, set Pages to deploy from GitHub Actions.
3. Push to `main`. The workflow in `.github/workflows/pages.yml` builds the static site and publishes it.

The site is built with the repository name as its base path, which is what GitHub project pages need.
