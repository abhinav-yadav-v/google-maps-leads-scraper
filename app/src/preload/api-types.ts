/**
 * Types shared by the preload bridge and the renderer. Types only (no runtime
 * code), so both the preload build and the renderer bundle can import it.
 */

export interface JobData {
  keywords: string[];
  lang: string;
  zoom: number;
  lat: string;
  lon: string;
  depth: number;
  email: boolean;
  fast_mode: boolean;
  radius: number;
  max_time: number;
  proxies: string[];
  delay: number;
  /** Strategy preset the job was started with (absent for legacy jobs). */
  strategy?: string;
  monitor_reviews?: boolean;
  reviews_after?: string;
  reviews_before?: string;
  /** Why the job failed or paused (e.g. "captcha", "rate-limited", "time-limit"). */
  failure_reason?: string | null;
  /** When a blocked job will auto-resume (ISO time). */
  resume_at?: string | null;
  /** Last error message for failed jobs. */
  error?: string;
  place_pages?: boolean;
  search_transport?: "api" | "page" | "impit";
  /** Set on every job that belongs to a campaign (one big area scanned in chunks). */
  campaign_id?: string;
  campaign_name?: string;
  /** This job's chunk of the campaign area. */
  campaign_chunk?: string;
  /** Position of the chunk in the campaign; sets the order they run in. */
  campaign_index?: number;
}

export interface Job {
  id: string;
  name: string;
  date: string;
  status: string;
  data: JobData;
}

export interface JobSummary {
  tilesTotal: number;
  tilesDone: number;
  tilesFailed: number;
  places: number;
  placesDone: number;
  withEmail: number;
  withPhone: number;
}

/** Run Health Summary. Same shape as main/store/health-summary.ts (keep in step). */
export interface HealthSummary {
  tilesTotal: number;
  tilesScanned: number;
  avgResultsPerTile: number;
  leadsTotal: number;
  missingPhonePct: number;
  missingWebsitePct: number;
  duplicatesSkipped: number;
  skippedLeads: number;
  flaggedLeads: number;
  completenessScore: number;
}

export interface TileRow {
  keyword: string;
  tile: number;
  parent: number | null;
  phase: string;
  depth: number;
  lat: number;
  lon: number;
  zoom: number;
  sizeKm: number;
  status: string;
  results: number;
  newResults: number;
  /** Results inside the tile's own footprint (density signal). */
  inTile?: number;
  attempts: number;
  httpStatus: number;
  detail: string | null;
}

export interface ResultsTable {
  columns: string[];
  rows: string[][];
  total: number;
}

export interface ScrapeRequest {
  name: string;
  keywords: string;
  lang: string;
  zoom: number;
  lat: string;
  lon: string;
  depth: number;
  email: boolean;
  fast_mode: boolean;
  radius: number;
  max_time: string;
  proxies: string;
  delay: number;
  strategy: string;
  monitor_reviews: boolean;
  search_transport?: "api" | "page" | "impit";
  place_pages?: boolean;
  reviews_after?: string;
  reviews_before?: string;
}

export interface ProxyHealthInfo {
  total: number;
  healthy: number;
}

export interface SelectorStat {
  selector: string;
  hits: number;
  misses: number;
  last_seen: string;
  /** misses / (hits + misses), 0–1. */
  miss_rate: number;
}

export interface ReviewStats {
  total: number;
  by_status: Record<string, number>;
  by_rating: Record<string, number>;
}

export type ApiEvent =
  | "job:status"
  | "job:completed"
  | "job:cancelled"
  | "job:resume-scheduled"
  | "playwright:installing"
  | "playwright:installed"
  | "scrape:error"
  | "scrape:progress"
  | "scrape:entry"
  | "scrape:grid"
  | "scrape:tile"
  | "scrape:browser"
  | "scrape:pipeline"
  | "scrape:counts"
  | "scrape:log"
  | "proxy:health"
  | "scrape:blocked"
  | "reviews:synced"
  | "updater:status"
  | "plugins:exported"
  | "plugins:export-failed"
  | "plugins:export-progress"
  | "plugins:detector-site"
  | "plugins:install-progress"
  | "mcp:status";

// ─── Plugins (mirrors src/main/plugins/types.ts) ───────────────────────────

export type PluginKind = "http-client" | "browser-engine" | "exporter";
export type BrowserRole = "google" | "enrich";

export interface PluginStatus {
  available: boolean;
  reason?: string;
}

export interface ConfigField {
  key: string;
  label: string;
  type: "text" | "secret" | "url" | "textarea" | "boolean" | "number";
  required?: boolean;
  placeholder?: string;
  help?: string;
  default?: string | number | boolean;
}

export interface PluginInfo {
  id: string;
  kind: PluginKind;
  name: string;
  description: string;
  licence: string;
  homepage?: string;
  platforms: string[];
  status: PluginStatus;
  roles?: BrowserRole[];
  /** Can be downloaded and removed from inside the app. */
  installable?: boolean;
  installSizeHint?: string;
  target?: "file" | "remote";
  fileExtension?: string;
  configFields?: ConfigField[];
}

export type ExporterConfig = Record<string, string | number | boolean | undefined>;

export interface PluginSettings {
  googleBrowser: string;
  enrichBrowser: string;
  enrichHttp: string;
  searchTransport: "api" | "page" | "impit";
  exporters: Record<string, { config: ExporterConfig; autoOnComplete: boolean }>;
  mcp: { enabled: boolean; port: number; token: string; allowControl: boolean };
  /** How many scans run at the same time (1 to 8); the rest wait in line. */
  maxConcurrentJobs: number;
}

/**
 * Secret fields come back from getPluginSettings as "••••••••" (or "" when
 * unset); sending the mask back keeps the stored value. Defined as a type
 * because this file is types-only.
 */
export type SecretMask = "••••••••";

/** Payload of the `plugins:install-progress` event. */
export interface InstallProgressEvent {
  id: string;
  /** prepare: resolving the build · download · unpack: verify + extract · done · error. */
  phase: "prepare" | "download" | "unpack" | "done" | "error";
  received: number;
  /** 0 until the size is known. */
  total: number;
  message?: string;
}

export interface ExportResult {
  exported: number;
  location: string;
  errors?: string[];
}

export interface McpStatus {
  enabled: boolean;
  running: boolean;
  url: string;
  port: number;
  allowControl: boolean;
  error: string | null;
  stdio: { command: string; args: string[]; env: Record<string, string> };
}

export interface DetectorSiteResult {
  id: string;
  name: string;
  url: string;
  verdict: "pass" | "fail" | "unknown" | "error";
  detail: string;
  screenshot?: string;
}

export interface DetectorReport {
  engine: string;
  flavor: string;
  startedAt: string;
  local: Array<{ id: string; ok: boolean; detail: string }>;
  sites: DetectorSiteResult[];
  localOk: boolean;
}

export interface CampaignChunk {
  label: string;
  lat: number;
  lon: number;
  radius_m: number;
}

export interface CampaignRequest {
  name: string;
  keywords: string[];
  strategy?: "quick" | "standard" | "detailed" | "deep";
  lang?: string;
  email?: boolean;
  max_minutes?: number;
  chunks: CampaignChunk[];
}

export interface CampaignSummary {
  id: string;
  name: string;
  created: string;
  status: "running" | "paused" | "completed" | "failed" | "cancelled";
  /** Jobs by status, plus the total. */
  jobs: { total: number } & Record<string, number>;
  tilesTotal: number;
  tilesDone: number;
  leads: number;
  withEmail: number;
  withPhone: number;
}

export interface GeoJsonOutline {
  type: "MultiPolygon";
  coordinates: number[][][][];
}

export interface BoundingBoxInfo {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

/** A place's outline found by name, to preview on the map. */
export interface BoundaryCandidate {
  label: string;
  kind: string;
  geojson: GeoJsonOutline;
  bounds: BoundingBoxInfo;
  areaKm2: number;
}

/** The chunks planned for an outline, before anything starts. */
export interface CampaignPlanInfo {
  strategy: string;
  areaKm2: number;
  radiusM: number;
  chunkCount: number;
  /** Empty when the area needs more chunks than allowed (tooMany). */
  chunks: CampaignChunk[];
  tooMany: boolean;
  totalTiles: number;
  estimatedMinutes: number;
  warnings: string[];
  areaGeoJson: GeoJsonOutline;
  bounds: BoundingBoxInfo;
}

export interface AreaCampaignRequest {
  name: string;
  keywords: string[];
  /** A GeoJSON outline (Polygon, MultiPolygon, Feature or FeatureCollection). */
  area: unknown;
  strategy?: "quick" | "standard" | "detailed" | "deep";
  /** Aim for about this many tile searches per chunk. */
  targetTiles?: number;
  lang?: string;
  email?: boolean;
  max_minutes?: number;
}

export interface CampaignCoverageInfo {
  tilesPlanned: number;
  tilesFinished: number;
  tilesUnfinished: number;
  /** Full tiles never split finer: businesses may hide there. */
  tilesAtCap: number;
  percentFinished: number;
  complete: boolean;
}

export interface CampaignDetailsInfo {
  summary: CampaignSummary;
  areaGeoJson: GeoJsonOutline | null;
  chunks: Array<{
    jobId: string;
    label: string;
    lat: number;
    lon: number;
    radius_m: number;
    status: string;
  }>;
  coverage: CampaignCoverageInfo | null;
}

/** The API the preload script exposes as `window.api`. */
export interface ApiInterface {
  /** Group existing jobs into one campaign (nothing is started or stopped). */
  groupJobs(jobIds: string[], name: string): Promise<{ campaignId: string; count: number }>;
  /** Take the jobs out of a campaign; the jobs and their leads are kept. Returns how many. */
  ungroupCampaign(id: string): Promise<number>;
  searchBoundary(query: string): Promise<BoundaryCandidate[]>;
  planCampaign(
    area: unknown,
    opts?: { strategy?: string; targetTiles?: number }
  ): Promise<CampaignPlanInfo>;
  createCampaignFromArea(
    req: AreaCampaignRequest
  ): Promise<{ campaignId: string; jobs: Job[]; plan: CampaignPlanInfo }>;
  getCampaignDetails(id: string): Promise<CampaignDetailsInfo | null>;
  /** Asks where to save; null when cancelled. */
  exportCampaign(id: string): Promise<{
    path: string;
    count: number;
    duplicatesRemoved: number;
    outsideArea: number;
  } | null>;
  /** Asks where to save GeoJSON; null when cancelled. */
  exportCampaignGeoJson(id: string): Promise<{
    path: string;
    count: number;
    skipped: number;
    duplicatesRemoved: number;
    outsideArea: number;
  } | null>;
  startScrape(req: ScrapeRequest): Promise<Job>;
  createCampaign(req: CampaignRequest): Promise<{ campaignId: string; jobs: Job[] }>;
  listCampaigns(): Promise<CampaignSummary[]>;
  /** Each returns how many chunks it acted on. */
  pauseCampaign(id: string): Promise<number>;
  resumeCampaign(id: string): Promise<number>;
  cancelCampaign(id: string): Promise<number>;
  getJobs(): Promise<Job[]>;
  deleteJob(id: string): Promise<void>;
  cancelJob(id: string): Promise<void>;
  pauseJob(id: string): Promise<void>;
  resumeJob(id: string): Promise<void>;
  getJobSummary(id: string): Promise<JobSummary | null>;
  getJobHealth(id: string): Promise<HealthSummary | null>;
  getJobTiles(id: string): Promise<TileRow[]>;
  getResults(id: string, page?: { limit?: number; offset?: number }): Promise<ResultsTable>;
  exportResults(id: string): Promise<string>;
  checkPlaywrightInstalled(): Promise<boolean>;
  installPlaywright(): Promise<void>;
  openDataFolder(): Promise<void>;
  getAppInfo(): Promise<Record<string, string>>;
  getSelectorHealth(): Promise<SelectorStat[]>;
  getReviewStats(placeRef?: string): Promise<ReviewStats>;
  checkForUpdate(): Promise<{ triggered: boolean }>;
  installUpdate(): Promise<void>;
  /** Open the download page of a release (or the latest) in the browser. */
  openReleasePage(version?: string): Promise<void>;
  listPlugins(): Promise<PluginInfo[]>;
  getPluginSettings(): Promise<PluginSettings>;
  savePluginSettings(patch: Partial<PluginSettings>): Promise<PluginSettings>;
  /** Export a job with a plugin; null when the user cancelled the save dialog. */
  exportWith(jobId: string, exporterId: string): Promise<ExportResult | null>;
  runDetectors(): Promise<DetectorReport>;
  /** Download an installable plugin; resolves once it is ready to use. */
  installPlugin(id: string): Promise<void>;
  uninstallPlugin(id: string): Promise<void>;
  getMcpStatus(): Promise<McpStatus>;
  getMcpToken(): Promise<string>;
  regenerateMcpToken(): Promise<McpStatus>;
  onEvent(event: ApiEvent, callback: (...args: unknown[]) => void): () => void;
}
