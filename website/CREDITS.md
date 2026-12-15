# Credits

Everything `index.html` borrows, and where the claims on the page came from.

## Design and code (MIT License)

This page is built on the [IT support website template by 8B](https://github.com/8bsite/it-support-website-template),
used under its MIT license. The license text is kept verbatim in `TEMPLATE-LICENSE` next to this file.
The template's structure, tokens, motion kit and `data-8b-*` contract are unchanged; its copy, sections,
photographs and pricing calculator are not — see `AGENTS.md`.

The footer carries the template's required "Design: 8B" credit link (`data-8b-credit`).

## Font (SIL Open Font License 1.1)

- **Asta Sans**, loaded from Google Fonts as a single woff2 (latin + latin-ext subsets only, since this page is English):
  https://fonts.google.com/specimen/Asta+Sans — OFL 1.1.
- `Asta Sans Fallback` is a local Arial/Helvetica measurement override declared in the page, not a downloaded font.
- `--font-2` is the system monospace stack (SF Mono / Menlo / Consolas), used for filenames, commands and tile counts.

## Images

Four screenshots of the app itself, taken on the developer's Mac with `screencapture`, resized to 1500×1000 JPEG
(`sips -s format jpeg -s formatOptions 72 -Z 1500`). They live in `/assets` at the repository root and are referenced
from `raw.githubusercontent.com` because the Pages deploy publishes the `website/` folder only.

| File | Shows |
|---|---|
| `assets/screen-scrape.jpg` | New Scrape: the tile grid over Dubai, the cost plate reading 569 searches and 1,138–5,690 leads |
| `assets/screen-dashboard.jpg` | Dashboard: element counts across finished jobs |
| `assets/screen-jobs.jpg` | Jobs: the job table with per-job status |
| `assets/screen-settings.jpg` | Settings: strategy, proxy and scraper-health controls |

`assets/screen-scrape.jpg` is also the `og:image`.

No stock photography is used. The template's ten Unsplash photographs (five offices, five team portraits) were removed
along with the sections that held them.

## Where the numbers came from

Nothing on the page is invented. Each claim has a source in this repository:

- **Tile counts, cell sizes, the 2–10 leads range** — `app/src/main/scraper/grid.ts` (`planBaseTiles`,
  `cellSizeKmForZoom`, `MAX_BASE_CELLS = 2000`, `clipAndOrderCells`) and the cost plate in
  `app/src/renderer/components/scrape-config-panel.tsx`. The page's estimator is a transcription of that code and reproduces
  finished jobs exactly: 2.5 km at 25.2048 N → 36 tiles, 12 km at 26.304 N → 812 tiles, 10 km at 25.2 N → 569 tiles.
- **Business, phone, email and search counts** — the app's own SQLite stores under `~/.gmaps-scraper`
  (`jobs.db`, `scan.db`), read after the jobs ran.
- **Chrome, Patchright, identities, 429/CAPTCHA handling, the pause-and-resume window** — `app/src/main/scraper/browser.ts`,
  `identity.ts`, `resilience.ts` and `README.md`.
- **Artifact names, sizes and links** — `https://api.github.com/repos/userisaziz/google-maps-leads-scraper/releases/latest`
  at runtime; the static text in the HTML is the same data for v2.3.0, in MiB.
- **The scan recording and its counts (`#watch`)** — `assets/scan-tiles.gif` / `.mp4`, recorded in the app; the
  52 / 5,200 / 224 / 210 / 88 / 106 s figures are the README's "What that run actually produced" table, read from `scan.db`.
- **Strategies and CSV columns (`#spec`)** — `app/src/main/scraper/strategy.ts`, `grid.ts` (`planBaseTiles`,
  `cellSizeKmForZoom`) and `CSV_HEADERS` in `app/src/main/scraper/entry.ts`; the *Full place pages* and *Monitor reviews*
  options are in `scrape-config-panel.tsx`.
- **The GeoJSON export** — `app/src/main/plugins/exporters/file.ts` (`geojsonExporter`, `hasValidCoordinates`,
  `entryToGeoJsonFeature`) and `app/src/main/campaign-export.ts`; the format is RFC 7946, `EPSG:4326` (WGS 84).
- **The first-launch commands** — `README.md`, "Installation troubleshooting".
