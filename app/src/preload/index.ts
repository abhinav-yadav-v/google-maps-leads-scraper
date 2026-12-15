import { contextBridge, ipcRenderer } from "electron";

import type { ApiInterface } from "./api-types";

export type { ApiInterface };

const api: ApiInterface = {
  startScrape: (req) => ipcRenderer.invoke("scrape:start", req),
  groupJobs: (jobIds, name) => ipcRenderer.invoke("campaign:group", jobIds, name),
  ungroupCampaign: (id) => ipcRenderer.invoke("campaign:ungroup", id),
  searchBoundary: (query) => ipcRenderer.invoke("campaign:boundary", query),
  planCampaign: (area, opts) => ipcRenderer.invoke("campaign:plan", area, opts),
  createCampaignFromArea: (req) => ipcRenderer.invoke("campaign:createFromArea", req),
  getCampaignDetails: (id) => ipcRenderer.invoke("campaign:details", id),
  exportCampaign: (id) => ipcRenderer.invoke("campaign:export", id),
  exportCampaignGeoJson: (id) => ipcRenderer.invoke("campaign:exportGeoJson", id),
  createCampaign: (req) => ipcRenderer.invoke("campaign:create", req),
  listCampaigns: () => ipcRenderer.invoke("campaign:list"),
  pauseCampaign: (id) => ipcRenderer.invoke("campaign:pause", id),
  resumeCampaign: (id) => ipcRenderer.invoke("campaign:resume", id),
  cancelCampaign: (id) => ipcRenderer.invoke("campaign:cancel", id),
  getJobs: () => ipcRenderer.invoke("scrape:jobs"),
  deleteJob: (id) => ipcRenderer.invoke("scrape:delete", id),
  cancelJob: (id) => ipcRenderer.invoke("scrape:cancel", id),
  pauseJob: (id) => ipcRenderer.invoke("scrape:pause", id),
  resumeJob: (id) => ipcRenderer.invoke("scrape:resume", id),
  getJobSummary: (id) => ipcRenderer.invoke("scrape:summary", id),
  getJobHealth: (id) => ipcRenderer.invoke("scrape:health", id),
  getJobTiles: (id) => ipcRenderer.invoke("scrape:tiles", id),
  getResults: (id, page) => ipcRenderer.invoke("scrape:results", id, page),
  exportResults: (id) => ipcRenderer.invoke("scrape:export", id),

  checkPlaywrightInstalled: () => ipcRenderer.invoke("playwright:check"),
  installPlaywright: () => ipcRenderer.invoke("playwright:install"),

  openDataFolder: () => ipcRenderer.invoke("app:openDataFolder"),
  getAppInfo: () => ipcRenderer.invoke("app:info"),
  checkForUpdate: () => ipcRenderer.invoke("app:checkUpdate"),
  installUpdate: () => ipcRenderer.invoke("app:installUpdate"),
  openReleasePage: (version) => ipcRenderer.invoke("app:openReleasePage", version),

  getSelectorHealth: () => ipcRenderer.invoke("telemetry:stats"),
  getReviewStats: (placeRef) => ipcRenderer.invoke("reviews:stats", placeRef),

  listPlugins: () => ipcRenderer.invoke("plugins:list"),
  getPluginSettings: () => ipcRenderer.invoke("plugins:settings"),
  savePluginSettings: (patch) => ipcRenderer.invoke("plugins:save", patch),
  exportWith: (jobId, exporterId) => ipcRenderer.invoke("plugins:export", jobId, exporterId),
  runDetectors: () => ipcRenderer.invoke("plugins:detectors"),
  installPlugin: (id) => ipcRenderer.invoke("plugins:install", id),
  uninstallPlugin: (id) => ipcRenderer.invoke("plugins:uninstall", id),
  getMcpStatus: () => ipcRenderer.invoke("mcp:status"),
  getMcpToken: () => ipcRenderer.invoke("mcp:token"),
  regenerateMcpToken: () => ipcRenderer.invoke("mcp:regenerateToken"),

  onEvent: (event, callback) => {
    const handler = (_e: Electron.IpcRendererEvent, ...args: unknown[]) => callback(...args);
    ipcRenderer.on(event, handler);
    return () => {
      ipcRenderer.removeListener(event, handler);
    };
  },
};

contextBridge.exposeInMainWorld("api", api);
