# 📜 Changelog

All notable changes to "Google Maps Leads Scraper" will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- **GeoJSON export** — Built-in RFC 7946 (`WGS 84`) GeoJSON exporter for jobs, campaigns, auto-export and MCP, with **Export GeoJSON** buttons in New Scrape, Jobs and Campaigns. Leads without valid coordinates are omitted from GeoJSON output.
- **Run Health Summary** — A data-quality report for any job: missing phones and websites, duplicates, unfinished leads and a completeness score. Shown in the data health panel in the Jobs view.

### Fixed
- **Resuming a job shows its settings.** Opening or resuming a job from Jobs left the New Scan form empty (with the default Dubai centre). The form now fills with what the job was started with: name, keywords, centre, radius, strategy, language and the rest.
- **macOS updates.** Checking for updates on a Mac downloaded the new version and then failed with "did not pass validation: code has no resources". The builds are not code-signed, and macOS refuses to install an unsigned update. The app now says a new version is available and opens its download page, so you replace the app yourself.

## [2.4.1] - 2026-12-01

### Added
- **Group jobs as a campaign** — Tick jobs in the Jobs list and group them into a campaign (shown, paused, resumed and exported together); Ungroup takes them apart again. Nothing is started or stopped, and the jobs and leads are kept

### Notes
- Early test builds of 2.4.0 were installed from before Campaigns and the "Scans at once" setting existed, so the updater saw nothing newer. If you cannot see **Campaigns** in the sidebar, install 2.4.1.

## [2.4.0] - 2026-11-29

### Added
- **Campaigns** — Scan a whole city as a group of scans: find a place by name (or load a GeoJSON outline), see how it will be split before anything starts, follow every chunk on one map, and export one de-duplicated CSV. Also available to AI agents (`plan_campaign`, `start_campaign`, `campaign_coverage`, `export_campaign`)
- **Scans at once** — A limit on how many scans run together (default 1); the rest wait in line (Settings → Plugins)
- **100% local extraction** — No APIs, no AI services, no monthly payments
- **macOS build** — Intel (x64) and Apple Silicon (arm64) distributions
- **Tile-by-tile extraction** — Deterministic grid-based approach
- **SQLite checkpoint & resume** — Crash recovery, pause/resume support
- **Adaptive grid** — Circle-clipped, centre-out tiles; auto-refine saturated tiles
- **30+ data points per lead** — Business info, contact, location, ratings, reviews, hours, media, metadata
- **4 extraction strategies** — Quick, Standard, Detailed, Deep (zoom/scroll depth trade-offs)
- **Live tile map** — Real-time status colors, result counts, HTTP codes, activity log
- **Streaming pipeline** — Leads enriched by parallel workers while scanning continues
- **HTTP-first website enrichment** — Emails from mailto, text, JSON-LD, Cloudflare-protected addresses; MX record validation
- **Resilience engine** — 429 handling with Retry-After, consent auto-accept, repeated block pause (20-60 min), browser crash recovery
- **Real browser fingerprint** — Uses installed Google Chrome through Patchright; user agent matches exactly
- **Persistent sessions** — One warmed browser identity per exit IP, reused across keywords and jobs
- **Clear failure reasons** — Every search classified and logged per tile
- **Smart blocking response** — Automatic handling of rate limits, CAPTCHAs, consent walls
- **Proxies support** — http/https/socks5 with auth; website checks go direct
- **Chrome-TLS HTTP (`impit`)** — Optional search transport with Chrome's own TLS/HTTP/2 fingerprint
- **Bot-detector check** — Settings → Plugins runs fingerprint test pages; weekly CI catches regressions
- **MCP plugin system** — Swappable pieces with licence and platform declarations
- **AI agents (MCP)** — App serves MCP on `127.0.0.1` with token; agents can find/filter leads, export, start/pause/stop scans
- **Cross-platform** — Windows (x64), macOS (Intel + Apple Silicon), Linux (AppImage)
- **Interactive map** — Pick centre by clicking, drag marker, see coverage in Leaflet
- **Dark / light theme** — System-aware toggle, applied to map marks
- **Auto-update** — Built-in updater checks GitHub Releases
- **30+ CSV export columns** — The business, contact, location, reputation, hours, ordering & media, identity
- **Improved deduplication** — 5,200 raw results → 224 unique leads (96% duplicate reduction)
- **Enhanced tile math** — 2.5 km at 25.2°N → 36 tiles; 12 km at 26.3°N → 812 tiles
- **New scanner UI** — Apple HIG colourway, hairline borders, rounded controls, system type tags
- **4 scan recording videos** — Tile-by-tile extraction with live counters
- **Block probe CLI** — `npm run probe` for testing connections, fingerprints, transports
- ** improved README** — SEO/GEO/AMD metadata, star history badge, contributing guide, code of conduct
- **Updated website** — Enhanced SEO metadata, social cards, trending elements
- **New branding** — From MapReach to Google Maps Leads Scraper

### Changed
- **Renamed** from MapReach to Google Maps Leads Scraper
- **Updated license** — MIT, © 2026 Abdul Aziz
- **Improved deduplication algorithm** — More accurate across overlapping tiles
- **Enhanced resilience** — Better 429 handling, consent wall acceptance
- **Refined tile math** — Updated estimator for cost planning on website
- **Updated tech stack badges** — Electron 33, React 18, Vite 6, Tailwind 4, Patchright, SQLite

### Fixed
- **Crash recovery** — Jobs properly saved to SQLite on interrupt
- **Resume from last tile** — Interrupted jobs continue from last checkpoint
- **Tile splitting** — Saturated tiles correctly split into four finer tiles
- **Email extraction** — Improved JSON-LD and Cloudflare-obfuscated address parsing
- **Proxy health checks** — Auth, blocked, unreachable reasons properly reported
- **Browser fingerprint** — User agent matches installed Chrome exactly
- **MCP token handling** — Token expiry and refresh improved

---

## [2.3.0] - 2026-05-20

### Added
- **MapReach branding** — Original release name
- **Basic tile extraction** — 36 tiles for 2.5 km radius, Standard strategy
- **Lead deduplication** — Basic duplicate detection across overlapping tiles
- **CSV export** — Column selection for exported leads
- **Simple dashboard** — Job counts, lead totals
- **Basic resilience** — 429 status handling
- **Browser integration** — Uses installed Google Chrome

### Changed
- Initial release setup

---

## Unreleased

- **Pending PRs** — See [open pull requests](https://github.com/userisaziz/google-maps-leads-scraper/pulls)
- **Upcoming features** — Check [roadmap](https://github.com/userisaziz/google-maps-leads-scraper/blob/main/docs/ROADMAP.md) (if exists)

---