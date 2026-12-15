import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from "electron";
import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { ScraperEngine } from "./scraper/engine";
import { MAX_CONCURRENT_JOBS } from "./scraper/slot-queue";
import { SelectorTelemetry } from "./scraper/telemetry";
import { JobStore, type JobData } from "./store/jobs";
import { ReviewStore } from "./store/reviews";
import { ScanStore } from "./store/scan-store";
import { CSV_HEADERS, entryToCsvRow, type Entry } from "./scraper/entry";
import { escapeCsvField } from "./scraper/csv-writer";
import { hasSystemChrome } from "./scraper/browser";
import { JobIdSchema } from "./schemas";
import { buildJob } from "./jobs-service";
import { CampaignService } from "./campaign-service";
import { fileStem, writeCampaignCsv, writeCampaignGeoJson } from "./campaign-export";
import { searchBoundaries } from "./geo-search";
import { AreaCampaignStartSchema, CampaignStartSchema, GroupJobsSchema } from "./schemas";
import { CampaignStore } from "./store/campaigns";
import { SATURATION_MIN_IN_TILE } from "./scraper/grid-scan";
import { MAX_RESULTS_PER_SEARCH } from "./scraper/search-job";
import { leadSource, runExport } from "./plugins/export-runner";
import { getExporter, getInstallable, listPlugins, resolveBrowserEngine } from "./plugins/registry";
import { PluginSettingsStore, type Cipher, type PluginSettings } from "./plugins/settings";
import { identityContextOptions } from "./scraper/browser";
import { runDetectors, type DetectorReport } from "./scraper/detectors";
import { startMcpHttpServer, type McpHttpHandle } from "./mcp/http-server";
import type { McpBackend } from "./mcp/tools";
import { moduleLogger } from "./logger";
import {
  checkForUpdateManual,
  openReleasePage,
  quitAndInstall,
  setUpdateStatusCallback,
} from "./updater";

const execFileAsync = promisify(execFile);

const log = moduleLogger("ipc");

const DATA_DIR = path.join(os.homedir(), ".gmaps-scraper");
const DATA_FOLDER = path.join(DATA_DIR, "data");
const DB_PATH = path.join(DATA_DIR, "jobs.db");
const TELEMETRY_DB_PATH = path.join(DATA_DIR, "telemetry.db");
const REVIEWS_DB_PATH = path.join(DATA_DIR, "reviews.db");
const SCAN_DB_PATH = path.join(DATA_DIR, "scan.db");
const PLUGINS_PATH = path.join(DATA_DIR, "plugins.json");
const EXPORTS_FOLDER = path.join(DATA_DIR, "exports");

let jobStore: JobStore | null = null;
let telemetry: SelectorTelemetry | null = null;
let reviewStore: ReviewStore | null = null;
let scanStore: ScanStore | null = null;
let engine: ScraperEngine | null = null;
let pluginSettings: PluginSettingsStore | null = null;
let mcpHandle: McpHttpHandle | null = null;
let mcpError: string | null = null;
let detectorRun: Promise<DetectorReport> | null = null;

/** Secrets at rest go through the OS keychain (Keychain, DPAPI, libsecret). */
/**
 * Secrets at rest go through the OS keychain (Keychain, DPAPI, libsecret).
 * Lazy: safeStorage is only touched when a secret is saved or used, because
 * the first keychain access can block on a system permission prompt.
 */
function keychainCipher(): Cipher {
  const ready = () => {
    if (!safeStorage.isEncryptionAvailable()) throw new Error("OS keychain unavailable");
  };
  return {
    encrypt: (plain) => {
      ready();
      return safeStorage.encryptString(plain).toString("base64");
    },
    decrypt: (stored) => {
      ready();
      return safeStorage.decryptString(Buffer.from(stored, "base64"));
    },
  };
}

/** Command an MCP client should run to use the stdio server of this install. */
function mcpStdioCommand(): { command: string; args: string[]; env: Record<string, string> } {
  const script = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar", "dist", "main", "mcp-cli.js")
    : path.join(app.getAppPath(), "dist", "main", "mcp-cli.js");
  return { command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: "1" } };
}

function ensureDirs(): void {
  fs.mkdirSync(DATA_FOLDER, { recursive: true });
}

function emit(win: BrowserWindow | null, channel: string, data?: unknown): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, data);
  }
}

export function registerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  ensureDirs();

  // Initialize services
  jobStore = new JobStore(DB_PATH);
  telemetry = new SelectorTelemetry(TELEMETRY_DB_PATH);
  reviewStore = new ReviewStore(REVIEWS_DB_PATH);
  scanStore = new ScanStore(SCAN_DB_PATH);
  // Jobs left running by a previous session become "interrupted" (resumable).
  jobStore.resetStaleJobs();
  pluginSettings = new PluginSettingsStore(PLUGINS_PATH, keychainCipher());
  engine = new ScraperEngine(
    DATA_FOLDER,
    (channel, data) => {
      emit(getWindow(), channel, data);
      if (channel === "job:completed" && typeof data === "string") void autoExport(data);
    },
    jobStore,
    telemetry,
    reviewStore,
    scanStore,
    () => pluginSettings?.getPublic() ?? null
  );
  engine.setMaxConcurrent(pluginSettings.getPublic().maxConcurrentJobs);

  /** Run every exporter marked "auto" once a job completes. */
  async function autoExport(jobId: string): Promise<void> {
    const job = jobStore?.get(jobId);
    if (!job || !scanStore || !pluginSettings) return;
    for (const [id, ex] of Object.entries(pluginSettings.getPublic().exporters)) {
      const exporter = getExporter(id);
      if (!ex.autoOnComplete || !exporter) continue;
      const filePath =
        exporter.target === "file"
          ? path.join(EXPORTS_FOLDER, `${jobId}.${exporter.fileExtension}`)
          : undefined;
      if (filePath) fs.mkdirSync(EXPORTS_FOLDER, { recursive: true });
      try {
        const result = await runExport(id, leadSource(scanStore, jobId, job.name), {
          config: pluginSettings.exporterConfig(id),
          filePath,
        });
        log.info(`Auto-export ${id} for ${jobId}: ${result.exported} leads → ${result.location}`);
        emit(getWindow(), "plugins:exported", { jobId, exporter: id, auto: true, ...result });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        log.warn(`Auto-export ${id} for ${jobId} failed: ${message}`);
        emit(getWindow(), "plugins:export-failed", { jobId, exporter: id, auto: true, message });
      }
    }
  }

  // ─── MCP server ─────────────────────────────────────────────────────────────

  const mcpBackend = (): McpBackend => {
    const s = pluginSettings!.getPublic();
    return {
      jobs: jobStore!,
      places: scanStore!,
      exportDir: EXPORTS_FOLDER,
      exporterConfig: (id) => pluginSettings!.exporterConfig(id),
      version: app.getVersion(),
      boundary: async (query) =>
        (await searchBoundaries(query)).map((c) => ({
          label: c.label,
          kind: c.kind,
          geojson: c.geojson,
          areaKm2: c.areaKm2,
        })),
      campaigns: {
        list: () => campaigns.list(),
        get: (id) => campaigns.get(id),
        coverage: (id) => campaigns.coverage(id),
        plan: (area, opts) => campaigns.planArea(area, opts),
        exportCsv: (id, filePath) => {
          const details = campaigns.details(id);
          const merged = campaigns.mergedLeads(id);
          if (!details || merged.leads.length === 0) throw new Error("No leads to export yet");
          const out =
            filePath ?? path.join(EXPORTS_FOLDER, `${fileStem(details.summary.name)}.csv`);
          writeCampaignCsv(out, merged.leads);
          return {
            path: out,
            count: merged.leads.length,
            duplicatesRemoved: merged.duplicatesRemoved,
            outsideArea: merged.outsideArea,
          };
        },
      },
      ...(s.mcp.allowControl
        ? {
            control: {
              start: (request) => startJob(request),
              pause: (id) => engine!.pause(id),
              cancel: (id) => engine!.cancel(id),
              resume: (id) => engine!.resume(id),
              campaign: {
                start: (request) => campaigns.create(request),
                startFromArea: (request) => campaigns.createFromArea(request),
                pause: (id) => campaigns.pause(id),
                resume: (id) => campaigns.resume(id),
                cancel: (id) => campaigns.cancel(id),
              },
            },
          }
        : {}),
    };
  };

  let mcpRunningToken: string | null = null;
  async function applyMcpSettings(): Promise<void> {
    const s = pluginSettings!.getPublic().mcp;
    const running = mcpHandle;
    const wantsRestart =
      !s.enabled || !running || running.port !== s.port || mcpRunningToken !== s.token;
    if (running && wantsRestart) {
      await running.close().catch(() => {});
      mcpHandle = null;
    }
    mcpError = null;
    if (s.enabled && !mcpHandle) {
      try {
        mcpHandle = await startMcpHttpServer(mcpBackend, {
          port: s.port,
          token: s.token,
          onError: (err) => log.warn("MCP request failed:", err),
        });
        mcpRunningToken = s.token;
        log.info(`MCP server listening on ${mcpHandle.url}`);
      } catch (err) {
        mcpError =
          (err as { code?: string }).code === "EADDRINUSE"
            ? `Port ${s.port} is already in use — pick another port.`
            : err instanceof Error
              ? err.message
              : String(err);
        log.warn(`MCP server failed to start: ${mcpError}`);
      }
    }
    emit(getWindow(), "mcp:status", mcpStatus());
  }
  function mcpStatus() {
    const s = pluginSettings!.getPublic().mcp;
    return {
      enabled: s.enabled,
      running: !!mcpHandle,
      url: mcpHandle?.url ?? `http://127.0.0.1:${s.port}/mcp`,
      port: s.port,
      allowControl: s.allowControl,
      error: mcpError,
      stdio: mcpStdioCommand(),
    };
  }
  void applyMcpSettings();
  app.on("before-quit", () => void mcpHandle?.close());

  /** Validate, persist and start a job (renderer and MCP share this path). */
  function startJob(req: unknown, extra?: Partial<JobData>) {
    if (!engine || !jobStore) throw new Error("Service not initialized");
    const job = buildJob(req);
    // Campaign jobs carry their campaign's id, name and chunk from the start.
    if (extra) job.data = { ...job.data, ...extra };
    // Fail fast with a clear, actionable message if the browser is missing,
    // instead of creating a job that is guaranteed to crash on launch.
    if (!engine.isBrowserReady()) {
      throw new Error(
        "Playwright browsers are not installed. Open Settings → Playwright Browsers and click Install Now, then try again."
      );
    }
    jobStore.create(job);
    log.info(`Job ${job.id} created: "${job.name}" (${job.data.keywords?.length ?? 0} keywords)`);
    // Announce "pending" first: run() may mark the job "queued" straight away
    // when the app is already running as many jobs as it is allowed to.
    emit(getWindow(), "job:status", { id: job.id, status: "pending" });
    engine.run(job).catch((err) => {
      log.error(`Job ${job.id} unhandled error:`, err);
      emit(getWindow(), "scrape:error", err instanceof Error ? err.message : "Unknown error");
    });
    return job;
  }
  // Blocked jobs waiting for their cooldown resume on their own.
  engine.restoreResumeTimers();

  // A campaign is one big area scanned as several jobs; the engine's queue
  // runs them one after another (or as many at once as the user allows).
  const campaignStore = new CampaignStore(DB_PATH);
  const campaigns = new CampaignService({
    jobs: {
      all: () => jobStore!.all(),
      get: (id) => jobStore!.get(id),
      patch: (id, data) => jobStore!.updateData(id, data),
    },
    store: campaignStore,
    summary: (id) => scanStore?.summary(id) ?? null,
    // Page through the checkpoint instead of holding one huge read open.
    entries: (id) => {
      const all: Entry[] = [];
      for (let offset = 0; ; offset += 1000) {
        const batch = scanStore!.places(id, { limit: 1000, offset });
        if (batch.length === 0) break;
        all.push(...batch);
      }
      return all;
    },
    coverage: (id) => scanStore!.coverage(id, MAX_RESULTS_PER_SEARCH, SATURATION_MIN_IN_TILE),
    start: (request, extra) => startJob(request, extra),
    pause: (id) => engine!.pause(id),
    resume: (id) => engine!.resume(id),
    cancel: (id) => engine!.cancel(id),
  });

  // ─── Scraping ───────────────────────────────────────────────────────────────

  ipcMain.handle("scrape:start", (_e, req) => startJob(req));

  // ─── Campaigns ──────────────────────────────────────────────────────────────

  ipcMain.handle("campaign:create", (_e, req) => {
    if (!engine?.isBrowserReady()) {
      throw new Error(
        "No usable browser found. Install Google Chrome, or open Settings → Browser and click Install."
      );
    }
    const parsed = CampaignStartSchema.safeParse(req);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
    return campaigns.create(parsed.data);
  });
  ipcMain.handle("campaign:boundary", (_e, query: string) => searchBoundaries(String(query)));
  ipcMain.handle(
    "campaign:plan",
    (_e, area: unknown, opts?: { strategy?: string; targetTiles?: number }) =>
      campaigns.planArea(area, { strategy: opts?.strategy, targetTiles: opts?.targetTiles })
  );
  ipcMain.handle("campaign:createFromArea", (_e, req) => {
    if (!engine?.isBrowserReady()) {
      throw new Error(
        "No usable browser found. Install Google Chrome, or open Settings → Browser and click Install."
      );
    }
    const parsed = AreaCampaignStartSchema.safeParse(req);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
    return campaigns.createFromArea(parsed.data);
  });
  ipcMain.handle("campaign:details", (_e, id: string) => campaigns.details(String(id)));
  ipcMain.handle("campaign:export", async (_e, id: string) => {
    const win = getWindow();
    if (!win) return null;
    const details = campaigns.details(String(id));
    if (!details) throw new Error("Campaign not found");
    const merged = campaigns.mergedLeads(String(id));
    if (merged.leads.length === 0) throw new Error("No leads to export yet");
    const { filePath } = await dialog.showSaveDialog(win, {
      title: "Export campaign",
      defaultPath: `${fileStem(details.summary.name)}.csv`,
      filters: [
        { name: "CSV Files", extensions: ["csv"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!filePath) return null;
    writeCampaignCsv(filePath, merged.leads);
    return {
      path: filePath,
      count: merged.leads.length,
      duplicatesRemoved: merged.duplicatesRemoved,
      outsideArea: merged.outsideArea,
    };
  });
  ipcMain.handle("campaign:exportGeoJson", async (_e, id: string) => {
    const win = getWindow();
    if (!win) return null;
    const details = campaigns.details(String(id));
    if (!details) throw new Error("Campaign not found");
    const merged = campaigns.mergedLeads(String(id));
    if (merged.leads.length === 0) throw new Error("No leads to export yet");
    const { filePath } = await dialog.showSaveDialog(win, {
      title: "Export campaign as GeoJSON",
      defaultPath: `${fileStem(details.summary.name)}.geojson`,
      filters: [
        { name: "GeoJSON Files", extensions: ["geojson"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!filePath) return null;
    const { exported, skipped } = writeCampaignGeoJson(filePath, merged.leads);
    return {
      path: filePath,
      count: exported,
      skipped,
      duplicatesRemoved: merged.duplicatesRemoved,
      outsideArea: merged.outsideArea,
    };
  });
  ipcMain.handle("campaign:group", (_e, jobIds: unknown, name: unknown) => {
    const parsed = GroupJobsSchema.safeParse({ jobIds, name });
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join("; "));
    const made = campaigns.group(parsed.data.jobIds, parsed.data.name);
    return { campaignId: made.campaignId, count: made.jobs.length };
  });
  ipcMain.handle("campaign:ungroup", (_e, id: string) => campaigns.ungroup(String(id)));
  ipcMain.handle("campaign:list", () => campaigns.list());
  ipcMain.handle("campaign:pause", (_e, id: string) => campaigns.pause(String(id)));
  ipcMain.handle("campaign:resume", (_e, id: string) => campaigns.resume(String(id)));
  ipcMain.handle("campaign:cancel", (_e, id: string) => campaigns.cancel(String(id)));

  const validId = (id: unknown): string => {
    const parsed = JobIdSchema.safeParse(id);
    if (!parsed.success) throw new Error("Invalid job ID");
    return parsed.data;
  };

  ipcMain.handle("scrape:cancel", (_e, id: string) => {
    engine?.cancel(validId(id));
  });

  ipcMain.handle("scrape:pause", (_e, id: string) => {
    engine?.pause(validId(id));
  });

  ipcMain.handle("scrape:resume", (_e, id: string) => {
    if (!engine) throw new Error("Service not initialized");
    if (!engine.isBrowserReady()) {
      throw new Error(
        "No usable browser found. Install Google Chrome, or open Settings → Browser and click Install."
      );
    }
    if (!engine.resume(validId(id)))
      throw new Error("This job can't be resumed (already running or completed).");
  });

  ipcMain.handle("scrape:summary", (_e, id: string) => {
    return scanStore?.summary(validId(id)) ?? null;
  });

  /** Run Health Summary: data-quality numbers for one job (see docs/HEALTH-SUMMARY.md). */
  ipcMain.handle("scrape:health", (_e, id: string) => {
    return scanStore?.healthSummary(validId(id)) ?? null;
  });

  /** Every tile of a job (for drawing a past/paused job on the map). */
  ipcMain.handle("scrape:tiles", (_e, id: string) => {
    return scanStore?.tiles(validId(id)) ?? [];
  });

  ipcMain.handle("scrape:jobs", () => {
    if (!jobStore) return [];
    return jobStore.all();
  });

  ipcMain.handle("scrape:delete", (_e, id: string) => {
    if (!jobStore) return;
    const parsed = JobIdSchema.safeParse(id);
    if (!parsed.success) throw new Error("Invalid job ID");
    if (engine) engine.cancel(id);
    jobStore.delete(id);
    scanStore?.deleteJob(id);
    for (const f of [`${id}.csv`, `${id}.tiles.jsonl`])
      fs.rmSync(path.join(DATA_FOLDER, f), { force: true });
    log.info(`Job ${id} deleted`);
  });

  ipcMain.handle("scrape:results", (_e, id: string, page?: { limit?: number; offset?: number }) => {
    const jobId = validId(id);
    if (!scanStore) throw new Error("Service not initialized");
    const limit = Math.min(Math.max(page?.limit ?? 500, 1), 5000);
    const offset = Math.max(page?.offset ?? 0, 0);
    const rows = scanStore.places(jobId, { limit, offset }).map(entryToCsvRow);
    return { columns: CSV_HEADERS, rows, total: scanStore.summary(jobId).places };
  });

  ipcMain.handle("scrape:export", async (_e, id: string) => {
    const parsed = JobIdSchema.safeParse(id);
    if (!parsed.success) throw new Error("Invalid job ID");
    const win = getWindow();
    if (!win) return "";

    if (!scanStore || scanStore.summary(id).places === 0) throw new Error("No results found");

    const { filePath } = await dialog.showSaveDialog(win, {
      title: "Export Results",
      defaultPath: `results-${id.slice(0, 8)}.csv`,
      filters: [
        { name: "CSV Files", extensions: ["csv"] },
        { name: "All Files", extensions: ["*"] },
      ],
    });

    if (!filePath) return "";
    // Stream from the checkpoint DB (includes leads still being enriched).
    // UTF-8 BOM so Excel opens non-Latin text (Arabic, accents) correctly.
    const out = fs.createWriteStream(filePath, { encoding: "utf-8" });
    out.write("\uFEFF" + CSV_HEADERS.map(escapeCsvField).join(",") + "\n");
    // Page through rows instead of holding a statement iterator open across
    // awaits: a running job writes on the same connection, and better-sqlite3
    // rejects writes while an iterator is open ("connection is busy").
    for (let offset = 0; ; offset += 1000) {
      const batch = scanStore.places(id, { limit: 1000, offset });
      if (batch.length === 0) break;
      const chunk =
        batch.map((e) => entryToCsvRow(e).map(escapeCsvField).join(",")).join("\n") + "\n";
      if (!out.write(chunk)) await new Promise<void>((r) => out.once("drain", () => r()));
    }
    await new Promise<void>((resolve, reject) =>
      out.end((err?: Error | null) => (err ? reject(err) : resolve()))
    );
    return filePath;
  });

  // ─── Plugins ────────────────────────────────────────────────────────────────

  ipcMain.handle("plugins:list", () => listPlugins());

  ipcMain.handle("plugins:settings", () => pluginSettings!.getMasked());

  ipcMain.handle("plugins:save", async (_e, patch: Partial<PluginSettings>) => {
    if (!patch || typeof patch !== "object") throw new Error("Invalid settings");
    const port = patch.mcp?.port;
    if (port !== undefined && (!Number.isInteger(port) || port < 1024 || port > 65535))
      throw new Error("MCP port must be a number between 1024 and 65535");
    for (const [id, ex] of Object.entries(patch.exporters ?? {}))
      if (!getExporter(id)) throw new Error(`Unknown exporter "${id}"`);
      else if (typeof ex?.config !== "object") throw new Error(`Invalid config for ${id}`);
    const jobs = patch.maxConcurrentJobs;
    if (jobs !== undefined && (!Number.isInteger(jobs) || jobs < 1 || jobs > MAX_CONCURRENT_JOBS))
      throw new Error(`Jobs at once must be a whole number from 1 to ${MAX_CONCURRENT_JOBS}`);
    const saved = pluginSettings!.update(patch);
    if (jobs !== undefined) engine?.setMaxConcurrent(saved.maxConcurrentJobs);
    if (patch.mcp) await applyMcpSettings();
    return saved;
  });

  ipcMain.handle("plugins:export", async (_e, id: string, exporterId: string) => {
    const jobId = validId(id);
    const job = jobStore?.get(jobId);
    const exporter = getExporter(String(exporterId));
    if (!job || !scanStore) throw new Error("Job not found");
    if (!exporter) throw new Error(`Unknown exporter "${exporterId}"`);
    let filePath: string | undefined;
    if (exporter.target === "file") {
      const win = getWindow();
      if (!win) return null;
      const ext = exporter.fileExtension ?? "txt";
      const picked = await dialog.showSaveDialog(win, {
        title: `Export as ${exporter.meta.name}`,
        defaultPath: `results-${jobId.slice(0, 8)}.${ext}`,
        filters: [
          { name: exporter.meta.name, extensions: [ext] },
          { name: "All Files", extensions: ["*"] },
        ],
      });
      if (!picked.filePath) return null;
      filePath = picked.filePath;
    }
    const config = pluginSettings!.exporterConfig(exporter.meta.id);
    let last = 0;
    const result = await runExport(exporter.meta.id, leadSource(scanStore, jobId, job.name), {
      config,
      filePath,
      onProgress: (done, total) => {
        if (Date.now() - last < 250 && done < total) return;
        last = Date.now();
        emit(getWindow(), "plugins:export-progress", {
          jobId,
          exporter: exporter.meta.id,
          done,
          total,
        });
      },
    });
    emit(getWindow(), "plugins:exported", { jobId, exporter: exporter.meta.id, ...result });
    return result;
  });

  /** Visit public bot-detection pages with the configured Google engine. */
  ipcMain.handle("plugins:detectors", async () => {
    if (detectorRun) return detectorRun;
    detectorRun = (async () => {
      const { plugin, fallbackReason } = resolveBrowserEngine(
        pluginSettings!.getPublic().googleBrowser,
        "google"
      );
      if (fallbackReason) emit(getWindow(), "plugins:detector-site", { note: fallbackReason });
      const launched = await plugin.launch({ headless: true });
      const ctx = await launched.browser.newContext(identityContextOptions(launched));
      try {
        return await runDetectors(() => ctx.newPage(), {
          engine: launched.engine,
          flavor: launched.flavor,
          outDir: path.join(DATA_DIR, "detectors", new Date().toISOString().replace(/[:.]/g, "-")),
          onSite: (r) => emit(getWindow(), "plugins:detector-site", r),
        });
      } finally {
        await ctx.close().catch(() => {});
        await launched.close();
      }
    })().finally(() => {
      detectorRun = null;
    });
    return detectorRun;
  });

  /**
   * Download an installable plugin (Camoufox) inside the app. Progress goes to
   * the renderer as `plugins:install-progress`; the promise settles when the
   * browser is unpacked and ready, so the UI can refresh the plugin list.
   */
  ipcMain.handle("plugins:install", async (_e, id: string) => {
    const plugin = getInstallable(String(id));
    if (!plugin) throw new Error(`"${id}" can't be installed from the app`);
    const send = (p: object) => emit(getWindow(), "plugins:install-progress", { id, ...p });
    let last = 0;
    try {
      await plugin.install((p) => {
        if (p.phase === "download" && Date.now() - last < 200) return;
        last = Date.now();
        send(p);
      });
      send({ phase: "done", received: 0, total: 0 });
      log.info(`Plugin ${id} installed`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.warn(`Plugin ${id} install failed: ${message}`);
      send({ phase: "error", received: 0, total: 0, message });
      throw new Error(`Download failed: ${message}`, { cause: err });
    }
  });

  ipcMain.handle("plugins:uninstall", async (_e, id: string) => {
    const plugin = getInstallable(String(id));
    if (!plugin) throw new Error(`"${id}" can't be removed from the app`);
    await plugin.uninstall();
    log.info(`Plugin ${id} removed`);
  });

  ipcMain.handle("mcp:status", () => mcpStatus());

  /** The bearer token, for the "copy config" button (never stored in the page). */
  ipcMain.handle("mcp:token", () => pluginSettings!.getPublic().mcp.token);

  ipcMain.handle("mcp:regenerateToken", async () => {
    pluginSettings!.regenerateMcpToken();
    await applyMcpSettings();
    return mcpStatus();
  });

  // ─── Playwright ─────────────────────────────────────────────────────────────

  ipcMain.handle("playwright:check", () => {
    // Precise check: does the exact Chromium executable Playwright will
    // launch actually exist on disk?
    if (engine) return engine.isBrowserReady();
    return false;
  });

  ipcMain.handle("playwright:install", async () => {
    const win = getWindow();
    emit(win, "playwright:installing", null);
    try {
      await execFileAsync("npx", ["patchright", "install", "chromium"], { timeout: 300000 });
      emit(win, "playwright:installed", null);
      log.info("Playwright browsers installed");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unknown error";
      log.error(`Playwright install failed: ${msg}`);
      throw new Error(`Playwright install failed: ${msg}`, { cause: err });
    }
  });

  // ─── App ────────────────────────────────────────────────────────────────────

  ipcMain.handle("telemetry:stats", () => {
    if (!telemetry) return [];
    return telemetry.stats();
  });

  ipcMain.handle("reviews:stats", (_e, placeRef?: string) => {
    if (!reviewStore) return { total: 0, by_status: {}, by_rating: {} };
    return reviewStore.stats(placeRef);
  });

  ipcMain.handle("app:openDataFolder", () => {
    void shell.openPath(DATA_FOLDER);
  });

  ipcMain.handle("app:info", () => {
    return {
      version: app.getVersion(),
      dataFolder: DATA_FOLDER,
      // Which browser scrapes: the user's Chrome is the least detectable.
      browser: hasSystemChrome()
        ? "system-chrome"
        : engine?.isBrowserReady()
          ? "bundled"
          : "missing",
    };
  });

  ipcMain.handle("app:checkUpdate", async () => {
    return checkForUpdateManual();
  });

  ipcMain.handle("app:installUpdate", () => {
    quitAndInstall();
  });

  ipcMain.handle("app:openReleasePage", (_e, version?: string) =>
    openReleasePage(typeof version === "string" ? version : undefined)
  );

  // Forward updater status events to the renderer
  setUpdateStatusCallback((status) => {
    emit(getWindow(), "updater:status", status);
  });
}
