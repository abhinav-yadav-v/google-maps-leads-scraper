/**
 * Live scan UI: the tile and lead layers drawn on the map, and the board
 * docked beside it. The board reads like a departure board: figures in the
 * board's ink, one accent mark for what is live, one warm mark for what is
 * stuck, and a timetable of what just happened.
 */
import L from "leaflet";
import { Download, Globe, Loader2, Pause, Play, Square, Table2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, Rectangle, Tooltip } from "react-leaflet";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/wails";
import {
  baseTileProgress,
  clearLiveScan,
  OUTCOME_LABEL,
  REASON_LABEL,
  selectTile,
  tileCounts,
  useLiveScan,
  type LiveTile,
  type TileStatus,
} from "@/lib/live-scan";
import { useMapPalette, type MapPalette } from "@/lib/map-palette";
import { cn } from "@/lib/utils";

const KM_PER_DEG = 111.32;

type TileKind = "queued" | "scanning" | "done" | "empty" | "blocked" | "trouble" | "stopped";

function kindOf(status: TileStatus): TileKind {
  switch (status) {
    case "queued":
      return "queued";
    case "scanning":
      return "scanning";
    case "ok":
      return "done";
    case "empty":
      return "empty";
    case "rate_limited":
    case "captcha":
    case "html":
    case "http_error":
      return "blocked";
    case "consent":
    case "network":
    case "parse_error":
      return "trouble";
    default:
      return "stopped";
  }
}

function tileStyle(t: LiveTile, selected: boolean, p: MapPalette): L.PathOptions {
  const kind = kindOf(t.status);
  const base: L.PathOptions = {
    color: p.ink,
    weight: 1,
    opacity: 0.5,
    fillColor: p.ink,
    fillOpacity: 0,
  };
  const style: L.PathOptions =
    kind === "scanning"
      ? { ...base, color: p.accent, weight: 2, opacity: 1, fillColor: p.accent, fillOpacity: 0.45 }
      : kind === "done"
        ? { ...base, opacity: 0.7, fillOpacity: Math.min(0.1 + (t.newResults ?? 0) / 60, 0.42) }
        : kind === "empty"
          ? { ...base, color: p.muted, opacity: 0.5, fillColor: p.muted, fillOpacity: 0.08 }
          : kind === "blocked"
            ? { ...base, weight: 2, opacity: 1, fillColor: p.warn, fillOpacity: 0.75 }
            : kind === "trouble"
              ? { ...base, color: p.warn, weight: 2, opacity: 1, dashArray: "3 3" }
              : { ...base, color: p.rule, opacity: 0.8 };
  if (t.saturated) Object.assign(style, { weight: 2, opacity: 1, dashArray: "6 3" });
  if (selected)
    Object.assign(style, { color: p.accent, weight: 3, opacity: 1, dashArray: undefined });
  return style;
}

export function LiveTilesLayer() {
  const live = useLiveScan();
  const palette = useMapPalette();
  const renderer = useMemo(() => L.canvas({ padding: 0.5 }), []);
  // Children last so they draw on top of their split parents.
  const tiles = useMemo(
    () => Array.from(live.tiles.values()).sort((a, b) => a.depth - b.depth),
    [live.tiles]
  );

  return (
    <>
      {tiles.map((t) => {
        const halfLat = t.sizeKm / KM_PER_DEG / 2;
        const halfLon = t.sizeKm / (KM_PER_DEG * Math.cos((t.lat * Math.PI) / 180)) / 2;
        return (
          <Rectangle
            key={t.key}
            renderer={renderer}
            bounds={[
              [t.lat - halfLat, t.lon - halfLon],
              [t.lat + halfLat, t.lon + halfLon],
            ]}
            pathOptions={tileStyle(t, live.selectedTile === t.key, palette)}
            eventHandlers={{ click: () => selectTile(t.key) }}
          >
            <Tooltip direction="top" className="text-xs">
              Tile {t.tile}: {OUTCOME_LABEL[t.status] ?? t.status}
              {t.status === "ok" ? `, ${t.results} (${t.newResults} new)` : ""}
            </Tooltip>
          </Rectangle>
        );
      })}
    </>
  );
}

export function LiveLeadsLayer() {
  const live = useLiveScan();
  const palette = useMapPalette();
  const renderer = useMemo(() => L.canvas({ padding: 0.5 }), []);
  return (
    <>
      {live.leads.map((l, i) => (
        <CircleMarker
          key={i}
          renderer={renderer}
          center={[l.lat, l.lon]}
          radius={l.hasEmail ? 4.5 : 3.5}
          pathOptions={{
            color: l.hasEmail ? palette.paper : palette.ink,
            weight: l.hasEmail ? 1.5 : 1,
            fillColor: l.hasEmail ? palette.accent : palette.paper,
            fillOpacity: 1,
          }}
        >
          <Tooltip direction="top" className="text-xs">
            {l.title}
            {l.email ? `, ${l.email}` : ""}
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  );
}

function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return m > 0 ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${s}s`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Legend rows: the swatch is drawn the way the map draws that kind of tile. */
const LEGEND: Array<{ label: string; kind: TileKind; statuses: TileStatus[] }> = [
  { label: "Results", kind: "done", statuses: ["ok"] },
  { label: "Scanning", kind: "scanning", statuses: ["scanning"] },
  { label: "Empty", kind: "empty", statuses: ["empty"] },
  { label: "Queued", kind: "queued", statuses: ["queued"] },
  {
    label: "Blocked",
    kind: "blocked",
    statuses: ["rate_limited", "captcha", "html", "http_error"],
  },
  { label: "Consent, network", kind: "trouble", statuses: ["consent", "network", "parse_error"] },
];

const SWATCH: Record<TileKind, string> = {
  done: "bg-board-ink/70",
  scanning: "bg-board-live",
  empty: "bg-board-muted/40",
  queued: "border border-board-muted",
  blocked: "bg-board-paused",
  trouble: "border border-dashed border-board-paused",
  stopped: "bg-board-rule",
};

function statusLine(status: string, stopping: null | "pause" | "stop"): string {
  if (stopping === "pause") return "Pausing";
  if (stopping === "stop") return "Stopping";
  return status === "running" || status === "pending"
    ? "Scanning"
    : status[0].toUpperCase() + status.slice(1);
}

export function LiveScanPanel({
  onViewResults,
  onExport,
  onExportGeoJson,
}: {
  onViewResults: (jobId: string, name: string) => void;
  onExport: (jobId: string) => void;
  onExportGeoJson: (jobId: string) => void;
}) {
  const live = useLiveScan();
  const running = live.status === "running" || live.status === "pending";
  const now = useNow(running || !!live.resumeAt);
  const [busy, setBusy] = useState<null | "pause" | "resume" | "stop">(null);
  // Pause/Stop take a moment (in-flight work winds down): show that
  // immediately and clear it when the job's status actually changes.
  const [stopping, setStopping] = useState<null | "pause" | "stop">(null);
  useEffect(() => setStopping(null), [live.status, live.jobId]);

  const counts = useMemo(() => tileCounts(live.tiles), [live.tiles]);
  const progress = useMemo(() => baseTileProgress(live.tiles), [live.tiles]);

  if (!live.jobId) return null;
  const jobId = live.jobId;

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const elapsed = live.startedAt && running ? now - live.startedAt : 0;
  const doneThisRun = Math.max(0, progress.done - live.doneAtStart);
  const ratePerMin = elapsed > 10_000 && doneThisRun > 0 ? doneThisRun / (elapsed / 60000) : 0;
  const eta = ratePerMin > 0 ? ((progress.total - progress.done) / ratePerMin) * 60000 : null;
  const leads = live.summary?.places ?? 0;
  const enriched = live.summary?.placesDone ?? 0;
  const withEmail = live.summary?.withEmail ?? 0;
  const resumeIn = live.resumeAt ? Date.parse(live.resumeAt) - now : 0;
  const resumable = ["paused", "interrupted", "failed", "cancelled"].includes(live.status);
  const attention = ["paused", "interrupted"].includes(live.status) || !!stopping;

  const act = async (kind: "pause" | "resume" | "stop") => {
    setBusy(kind);
    if (kind !== "resume") setStopping(kind);
    try {
      if (kind === "pause") await api.pauseJob(jobId);
      else if (kind === "stop") await api.cancelJob(jobId);
      else await api.resumeJob(jobId);
    } catch (err) {
      setStopping(null);
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const selected = live.selectedTile ? live.tiles.get(live.selectedTile) : undefined;
  const boardButton =
    "border-board-rule bg-board-2 text-board-ink hover:bg-board-rule active:bg-board-2";

  return (
    <aside
      className="flex h-full w-[clamp(18rem,26vw,24rem)] shrink-0 flex-col border-l border-[var(--color-rule)] bg-board text-board-ink"
      aria-label="Live scan"
    >
      {/* Title, state and controls */}
      <div className="border-b border-board-rule p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg" title={live.jobName || live.keyword}>
              {live.jobName || live.keyword || "Scan"}
            </h2>
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span
                className={cn(
                  "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-medium",
                  running && !stopping
                    ? "bg-board-live text-[var(--color-accent-ink)]"
                    : attention
                      ? "bg-[var(--board-tint-warn)] text-[var(--board-paused)]"
                      : live.status === "failed"
                        ? "bg-[var(--board-tint-error)] text-board-error"
                        : "bg-board-2 text-board-muted"
                )}
              >
                {running && !stopping && <Loader2 className="h-3 w-3 motion-safe:animate-spin" />}
                {statusLine(live.status, stopping)}
              </span>
              {live.browser && <span className="truncate text-board-muted">{live.browser}</span>}
            </div>
          </div>
          <div className="flex shrink-0 gap-1">
            {running && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  className={boardButton}
                  onClick={() => void act("pause")}
                  disabled={!!busy || !!stopping}
                  title="Pause, keeping all progress"
                >
                  <Pause /> Pause
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className={cn(boardButton, "w-8 px-0")}
                  onClick={() => void act("stop")}
                  disabled={!!busy || !!stopping}
                  title="Stop this job"
                  aria-label="Stop this job"
                >
                  <Square />
                </Button>
              </>
            )}
            {resumable && (
              <Button
                size="sm"
                className="bg-[var(--color-accent)] text-[var(--color-accent-ink)]"
                onClick={() => void act("resume")}
                disabled={!!busy}
              >
                {busy === "resume" ? <Loader2 className="motion-safe:animate-spin" /> : <Play />}
                Resume
              </Button>
            )}
            {!running && (
              <Button
                size="sm"
                variant="outline"
                className={cn(boardButton, "w-8 px-0")}
                title="Close"
                aria-label="Close the live board"
                onClick={clearLiveScan}
              >
                <X />
              </Button>
            )}
          </div>
        </div>

        {/* Coverage of the base grid */}
        <div
          className="mt-4 h-1 overflow-hidden rounded-full bg-board-rule"
          role="progressbar"
          aria-label="Tiles covered"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full origin-left bg-board-live transition-transform duration-[var(--dur-short)]"
            style={{ transform: `scaleX(${pct / 100})` }}
          />
        </div>

        {/* Figures, like minutes on a board */}
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          <Figure label="Leads" value={leads.toLocaleString()} />
          <Figure label="With email" value={withEmail.toLocaleString()} />
          <Figure label="Tiles" value={`${progress.done}/${progress.total}`} />
          <Figure
            label={running ? "Time left" : "Covered"}
            value={running ? (eta !== null ? fmtDuration(eta) : "…") : `${pct}%`}
          />
        </dl>

        {/* Enrichment keeps pace with discovery */}
        <div className="mt-4 text-xs">
          <div className="flex justify-between text-board-muted">
            <span>Enriched</span>
            <span>
              <span className="text-board-ink">{enriched}</span> of {leads}
              {live.pipeline && running && live.pipeline.active + live.pipeline.queued > 0
                ? `, ${live.pipeline.active} working, ${live.pipeline.queued} waiting`
                : ""}
            </span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-board-rule">
            <div
              className="h-full origin-left bg-board-ink transition-transform duration-[var(--dur-short)]"
              style={{ transform: `scaleX(${leads ? Math.min(1, enriched / leads) : 0})` }}
            />
          </div>
        </div>
      </div>

      {/* Notices: state washes on the board */}
      {live.resumeAt && resumeIn > 0 && (
        <Notice>
          {running ? "Cooling down after a block" : "Resumes on its own"} in {fmtDuration(resumeIn)}
        </Notice>
      )}
      {!running && live.failureReason && (
        <Notice tone={live.status === "failed" ? "error" : "warn"}>
          {REASON_LABEL[live.failureReason] ?? live.failureReason}.{" "}
          {live.failureReason === "time-limit"
            ? "Resume to continue where it stopped."
            : ["captcha", "rate-limited", "html-block"].includes(live.failureReason)
              ? "Progress is saved. Wait it out or add proxies, then resume."
              : ""}
        </Notice>
      )}

      {/* Tile inspector, or the legend */}
      {selected ? (
        <section
          className="m-4 mb-0 rounded-[var(--radius-card)] bg-board-2 p-3 text-xs"
          aria-label="Tile details"
        >
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm">
              Tile {selected.tile}
              {selected.phase !== "base" ? `, split ${selected.depth}` : ""}
            </h3>
            <button
              type="button"
              className="cursor-pointer text-board-muted transition-colors duration-[var(--dur-micro)] hover:text-board-ink"
              onClick={() => selectTile(null)}
              aria-label="Close tile details"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <dl className="space-y-1">
            <Row k="Status" v={OUTCOME_LABEL[selected.status] ?? selected.status} />
            {selected.status === "ok" && (
              <Row k="Results" v={`${selected.results}, ${selected.newResults} new`} />
            )}
            {selected.status === "ok" && selected.inTile !== undefined && (
              <Row
                k="Inside tile"
                v={`${selected.inTile}${selected.saturated ? ", dense, split in four" : ""}`}
              />
            )}
            {!!selected.httpStatus && <Row k="HTTP" v={String(selected.httpStatus)} />}
            {!!selected.attempts && <Row k="Attempts" v={String(selected.attempts)} />}
            <Row k="Centre" v={`${selected.lat.toFixed(5)}, ${selected.lon.toFixed(5)}`} />
            <Row k="Size" v={`${(selected.sizeKm * 1000).toFixed(0)} m`} />
            {selected.detail && <Row k="Detail" v={selected.detail} />}
          </dl>
          {!["ok", "empty", "queued", "scanning"].includes(selected.status) && !running && (
            <p className="mt-2 text-board-muted">Resume retries this tile.</p>
          )}
        </section>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 px-4 pt-4 text-xs" aria-label="Map key">
          {LEGEND.map((l) => (
            <li key={l.label} className="flex items-center gap-2">
              <i className={cn("inline-block h-3 w-3 shrink-0", SWATCH[l.kind])} />
              <span className="min-w-0 flex-1 truncate text-board-muted">{l.label}</span>
              <span>{l.statuses.reduce((n, s) => n + (counts[s] ?? 0), 0)}</span>
            </li>
          ))}
          <li className="flex items-center gap-2">
            <i className="inline-block h-3 w-3 shrink-0 rounded-full border border-board-ink bg-board-live" />
            <span className="text-board-muted">Lead with email</span>
          </li>
          <li className="flex items-center gap-2">
            <i className="inline-block h-3 w-3 shrink-0 rounded-full bg-board-ink" />
            <span className="text-board-muted">Lead</span>
          </li>
        </ul>
      )}

      {/* The timetable: what just happened, newest first */}
      <div className="mt-4 flex min-h-0 flex-1 flex-col border-t border-board-rule">
        <h3 className="px-4 pb-1 pt-3 text-xs font-medium text-board-muted">Activity</h3>
        <ol className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 text-xs" aria-live="polite">
          {live.log.map((l, i) => (
            <li
              key={`${l.ts}-${i}`}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2 border-b border-board-rule py-1.5"
            >
              <time className="text-board-muted">{new Date(l.ts).toLocaleTimeString()}</time>
              <span
                className={cn(
                  "line-clamp-2 break-words",
                  l.level === "warn" && "text-[var(--board-paused)]",
                  l.level === "error" && "text-board-error",
                  l.level === "info" && "text-board-muted"
                )}
                title={l.text}
              >
                {l.text}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-board-rule p-4">
        <Button
          variant="outline"
          size="sm"
          className={cn(boardButton, "col-span-2")}
          disabled={leads === 0}
          onClick={() => onViewResults(jobId, live.jobName)}
        >
          <Table2 /> Results
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={boardButton}
          disabled={leads === 0}
          onClick={() => onExport(jobId)}
        >
          <Download /> Export CSV
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={boardButton}
          disabled={leads === 0}
          onClick={() => onExportGeoJson(jobId)}
        >
          <Globe /> Export GeoJSON
        </Button>
      </div>
    </aside>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-board-muted">{label}</dt>
      <dd className="num truncate text-[1.75rem] font-semibold leading-none tracking-[-0.02em] text-board-ink">
        {value}
      </dd>
    </div>
  );
}

function Notice({
  tone = "warn",
  children,
}: {
  tone?: "warn" | "error";
  children: React.ReactNode;
}) {
  return (
    <p
      role="status"
      className={cn(
        "mx-4 mt-4 rounded-[var(--radius-control)] px-3 py-2 text-xs",
        tone === "error"
          ? "bg-[var(--board-tint-error)] text-[var(--board-error)]"
          : "bg-[var(--board-tint-warn)] text-[var(--board-paused)]"
      )}
    >
      {children}
    </p>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-board-muted">{k}</dt>
      <dd className="truncate text-right" title={v}>
        {v}
      </dd>
    </div>
  );
}
