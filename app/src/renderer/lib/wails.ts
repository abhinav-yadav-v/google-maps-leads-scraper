/**
 * Typed wrapper around the Electron preload API (window.api).
 * All frontend→main communication flows through this module.
 */
import type {
  ApiEvent,
  ApiInterface,
  AreaCampaignRequest,
  BoundaryCandidate,
  CampaignDetailsInfo,
  CampaignPlanInfo,
  CampaignRequest,
  CampaignSummary,
  DetectorReport,
  ExportResult,
  Job,
  McpStatus,
  PluginInfo,
  PluginSettings,
  JobSummary,
  HealthSummary,
  ResultsTable,
  ReviewStats,
  ScrapeRequest,
  SelectorStat,
  TileRow,
} from "../../preload/api-types";

export type {
  ApiInterface,
  AreaCampaignRequest,
  BoundaryCandidate,
  CampaignChunk,
  CampaignCoverageInfo,
  CampaignDetailsInfo,
  CampaignPlanInfo,
  GeoJsonOutline,
  CampaignRequest,
  CampaignSummary,
  ConfigField,
  DetectorReport,
  DetectorSiteResult,
  ExporterConfig,
  ExportResult,
  InstallProgressEvent,
  Job,
  McpStatus,
  PluginInfo,
  PluginSettings,
  JobData,
  JobSummary,
  HealthSummary,
  ProxyHealthInfo,
  ResultsTable,
  ReviewStats,
  ScrapeRequest,
  SelectorStat,
  TileRow,
} from "../../preload/api-types";

declare global {
  interface Window {
    api?: ApiInterface;
  }
}

// ─── Electron API accessor ──────────────────────────────────────────────────

/**
 * Resolve the real Electron preload bridge. Rejects immediately if the
 * preload script did not expose window.api (i.e. not running inside Electron).
 */
function callApi<T>(fn: (api: ApiInterface) => Promise<T>): Promise<T> {
  const electronApi = window.api;
  if (!electronApi) {
    return Promise.reject(
      new Error(
        "Electron preload bridge not found (window.api is undefined). " +
          "This app must run inside the Electron shell. Start it with `npm run dev`."
      )
    );
  }
  return fn(electronApi);
}

// ─── API ────────────────────────────────────────────────────────────────────

export const api = {
  startScrape: (req: ScrapeRequest): Promise<Job> => callApi((a) => a.startScrape(req)),
  getJobs: (): Promise<Job[]> => callApi((a) => a.getJobs()),
  openReleasePage: (version?: string): Promise<void> => callApi((a) => a.openReleasePage(version)),
  groupJobs: (jobIds: string[], name: string): Promise<{ campaignId: string; count: number }> =>
    callApi((a) => a.groupJobs(jobIds, name)),
  ungroupCampaign: (id: string): Promise<number> => callApi((a) => a.ungroupCampaign(id)),
  searchBoundary: (query: string): Promise<BoundaryCandidate[]> =>
    callApi((a) => a.searchBoundary(query)),
  planCampaign: (
    area: unknown,
    opts?: { strategy?: string; targetTiles?: number }
  ): Promise<CampaignPlanInfo> => callApi((a) => a.planCampaign(area, opts)),
  createCampaignFromArea: (
    req: AreaCampaignRequest
  ): Promise<{ campaignId: string; jobs: Job[]; plan: CampaignPlanInfo }> =>
    callApi((a) => a.createCampaignFromArea(req)),
  getCampaignDetails: (id: string): Promise<CampaignDetailsInfo | null> =>
    callApi((a) => a.getCampaignDetails(id)),
  exportCampaign: (id: string) => callApi((a) => a.exportCampaign(id)),
  exportCampaignGeoJson: (id: string) => callApi((a) => a.exportCampaignGeoJson(id)),
  createCampaign: (req: CampaignRequest): Promise<{ campaignId: string; jobs: Job[] }> =>
    callApi((a) => a.createCampaign(req)),
  listCampaigns: (): Promise<CampaignSummary[]> => callApi((a) => a.listCampaigns()),
  pauseCampaign: (id: string): Promise<number> => callApi((a) => a.pauseCampaign(id)),
  resumeCampaign: (id: string): Promise<number> => callApi((a) => a.resumeCampaign(id)),
  cancelCampaign: (id: string): Promise<number> => callApi((a) => a.cancelCampaign(id)),
  deleteJob: (id: string): Promise<void> => callApi((a) => a.deleteJob(id)),
  cancelJob: (id: string): Promise<void> => callApi((a) => a.cancelJob(id)),
  pauseJob: (id: string): Promise<void> => callApi((a) => a.pauseJob(id)),
  resumeJob: (id: string): Promise<void> => callApi((a) => a.resumeJob(id)),
  getJobSummary: (id: string): Promise<JobSummary | null> => callApi((a) => a.getJobSummary(id)),
  getJobHealth: (id: string): Promise<HealthSummary | null> => callApi((a) => a.getJobHealth(id)),
  getJobTiles: (id: string): Promise<TileRow[]> => callApi((a) => a.getJobTiles(id)),
  getResults: (jobId: string, page?: { limit?: number; offset?: number }): Promise<ResultsTable> =>
    callApi((a) => a.getResults(jobId, page)),
  exportResults: (jobId: string): Promise<string> => callApi((a) => a.exportResults(jobId)),

  openDataFolder: (): Promise<void> => callApi((a) => a.openDataFolder()),
  getAppInfo: (): Promise<Record<string, string>> => callApi((a) => a.getAppInfo()),
  checkForUpdate: (): Promise<{ triggered: boolean }> => callApi((a) => a.checkForUpdate()),
  installUpdate: (): Promise<void> => callApi((a) => a.installUpdate()),

  checkPlaywrightInstalled: (): Promise<boolean> => callApi((a) => a.checkPlaywrightInstalled()),
  installPlaywright: (): Promise<void> => callApi((a) => a.installPlaywright()),

  getSelectorHealth: (): Promise<SelectorStat[]> => callApi((a) => a.getSelectorHealth()),
  getReviewStats: (placeRef?: string): Promise<ReviewStats> =>
    callApi((a) => a.getReviewStats(placeRef)),

  listPlugins: (): Promise<PluginInfo[]> => callApi((a) => a.listPlugins()),
  getPluginSettings: (): Promise<PluginSettings> => callApi((a) => a.getPluginSettings()),
  savePluginSettings: (patch: Partial<PluginSettings>): Promise<PluginSettings> =>
    callApi((a) => a.savePluginSettings(patch)),
  exportWith: (jobId: string, exporterId: string): Promise<ExportResult | null> =>
    callApi((a) => a.exportWith(jobId, exporterId)),
  runDetectors: (): Promise<DetectorReport> => callApi((a) => a.runDetectors()),
  installPlugin: (id: string): Promise<void> => callApi((a) => a.installPlugin(id)),
  uninstallPlugin: (id: string): Promise<void> => callApi((a) => a.uninstallPlugin(id)),
  getMcpStatus: (): Promise<McpStatus> => callApi((a) => a.getMcpStatus()),
  getMcpToken: (): Promise<string> => callApi((a) => a.getMcpToken()),
  regenerateMcpToken: (): Promise<McpStatus> => callApi((a) => a.regenerateMcpToken()),
};

/** Secret fields come back from getPluginSettings masked as this value. */
export const SECRET_MASK = "••••••••";

/** True when every required field of an exporter has a value saved. */
export function exporterConfigured(plugin: PluginInfo, settings: PluginSettings | null): boolean {
  const config = settings?.exporters[plugin.id]?.config ?? {};
  return (plugin.configFields ?? [])
    .filter((f) => f.required)
    .every((f) => {
      const v = config[f.key];
      return v !== undefined && v !== null && String(v).trim() !== "";
    });
}

// ─── Events ─────────────────────────────────────────────────────────────────

/** Kept for existing imports; same as ApiEvent. */
export type WailsEvent = ApiEvent;

/**
 * Subscribe to an Electron IPC event. Returns an unsubscribe function.
 * No-ops if the preload bridge is unavailable (e.g. HMR-only browser tab).
 */
export function onEvent(event: WailsEvent, callback: (...data: unknown[]) => void): () => void {
  const electronApi = window.api;
  if (!electronApi || typeof electronApi.onEvent !== "function") {
    return () => {};
  }
  return electronApi.onEvent(event, callback);
}
