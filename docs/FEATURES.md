# Features

Everything the app does, in detail. Back to the [README](../README.md).

## 🎁 What you get per lead

Each scraped business includes 30+ data points:

| Data | Details |
|------|---------|
| **Business Info** | Name, category, description, status, price range |
| **Contact** | Phone, website, emails (from the website), additional phones |
| **Location** | Full address, lat/lng, plus code, timezone, street view URL |
| **Social & Web** | Social media profiles, website description, key people |
| **Ratings** | Overall rating, review count; per-rating breakdown and sub-ratings with *Full place pages* |
| **Reviews** | Review snippets with *Full place pages*; full review history with *Monitor reviews* |
| **Hours** | Opening hours per day, popular times heatmap |
| **Media** | Photos, thumbnails, menu links, reservation & ordering links |
| **Metadata** | Google Maps link, place ID, CID, credit cards accepted; owner info with *Full place pages* |

---

## ✨ Features

### Scraping engine

| Feature | Description |
|---------|-------------|
| **Live tile map** | Every grid tile shows its status, result count, HTTP code and retries in real time; the board shows leads, emails found, ETA and an activity log |
| **Checkpoint & resume** | Tiles and leads are saved in SQLite as they happen. Pause / Resume, crash and restart recovery (`interrupted` jobs), resume after a time limit |
| **Adaptive grid** | Circle-clipped, centre-out tiles; dense areas re-plan one zoom finer, and tiles whose results are genuinely packed inside them split into four |
| **Full details without page visits** | Name, phone, website, address, hours, rating, categories, place ID and more come straight out of the search response |
| **Streaming pipeline** | Leads are enriched by parallel workers while scanning continues, so the first leads arrive in seconds |
| **HTTP-first website enrichment** | Emails from mailto, text, JSON-LD and Cloudflare-protected addresses; phones, socials, contact and team pages; email domains checked for MX records; browser fallback only for JavaScript-only sites |
| **Optional full place pages** | Owner, review snippets and rating breakdown (slower), plus review monitoring across runs |
| **Exports** | Paged results view with filters; CSV export with Excel-friendly UTF-8; GeoJSON (RFC 7946, WGS 84) for QGIS, Kepler.gl, PostGIS and other map tools |

### Resilience & anti-detection

| Feature | Description |
|---------|-------------|
| **Real browser fingerprint** | Uses your installed Google Chrome when available, through Patchright (a patched Playwright without the usual automation leaks), with a user agent that matches the browser exactly |
| **Persistent sessions** | One warmed browser identity (cookies, consent) per exit IP, reused across keywords and jobs |
| **Clear failure reasons** | Every search is classified (ok, empty, consent, 429, CAPTCHA, block page, parse error, network) and logged per tile |
| **Smart blocking response** | Consent walls are accepted automatically; 429s honour `Retry-After`; repeated blocks pause the job and auto-resume after 20–60 min instead of hammering Google |
| **Proxies** | http / https / socks5 with username and password; each proxy health-checked with a reason (auth, blocked, unreachable). Website checks go direct, saving proxy bandwidth |
| **Browser crash recovery** | Relaunches the browser and continues |
| **Chrome-TLS HTTP (`impit`)** | Optional search transport and website client that sends Chrome's own TLS, HTTP/2 and header fingerprint, with no browser process |
| **Bot-detector check** | Settings → Plugins (or `npm run probe -- --detectors`) runs public fingerprint test pages against the shipped browser; a weekly CI job catches regressions |

### Plugins and integrations

Every swappable piece is a plugin with its licence and platforms declared, and Settings → Plugins only offers what can run on your machine. Full design and measurements: [`docs/PLUGINS_PLAN.md`](docs/PLUGINS_PLAN.md).

| Kind | Plugins |
|------|---------|
| **HTTP client** | Node fetch (default) · **impit** (Chrome TLS impersonation, bundled) |
| **Browser engine** | **Chrome via Patchright** (default) · Camoufox (Firefox, one-click download inside the app with a progress bar) |
| **Exporter** | CSV · JSON · NDJSON · GeoJSON (RFC 7946, WGS 84) · Webhook (HMAC-signed) · HubSpot · Google Sheets. Any of them can run automatically when a job completes |
| **AI agents (MCP)** | The app serves MCP on `127.0.0.1` with a token: agents can find and filter leads, export them, and start, pause or stop scans. Claude Desktop can use a read-and-export stdio server |

Connect Claude Code to the running app (Settings → Plugins → AI agents copies this with your token):

```bash
claude mcp add --transport http google-maps-leads http://127.0.0.1:7823/mcp \
  --header "Authorization: Bearer <token>"
```

### Desktop app

| Feature | Description |
|---------|-------------|
| **Cross-platform** | Windows (x64), macOS (Intel + Apple Silicon), Linux (AppImage) |
| **Interactive map** | Pick the centre by clicking, drag the marker, see coverage and the tile grid in Leaflet |
| **Dark / light theme** | System-aware toggle, applied to the map's own marks as well |
| **Run health summary** | A data-quality report for any job: missing phones and websites, duplicates, unfinished leads and a completeness score ([details](HEALTH-SUMMARY.md)) |
| **Update check** | Checks GitHub Releases. Windows and Linux install updates in the background. On macOS the builds are not code-signed, so the app tells you a new version is available and opens its download page; you replace the app yourself |

