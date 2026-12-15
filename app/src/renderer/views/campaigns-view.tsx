/**
 * Campaigns: scan a whole city or province as a group of scans.
 *
 * Left: plan a new campaign (name, keywords, an area found by place name or
 * loaded from GeoJSON, a preview of the chunks) or pick one that is running.
 * Right: the map, showing the outline and one circle per chunk, coloured by
 * how that chunk is doing.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Globe, Loader2, Pause, Play, Search, Square, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Circle, GeoJSON, MapContainer, TileLayer, useMap } from "react-leaflet";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useMapPalette, type MapPalette } from "@/lib/map-palette";
import {
  api,
  type BoundaryCandidate,
  type CampaignDetailsInfo,
  type CampaignPlanInfo,
  type CampaignSummary,
} from "@/lib/wails";
import { StatusBadge } from "@/views/jobs-view";

type Strategy = "quick" | "standard" | "detailed" | "deep";

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** One colour per chunk state, taken from the theme. */
function chunkColour(status: string, p: MapPalette): { color: string; fill: number } {
  switch (status) {
    case "completed":
      return { color: p.accent, fill: 0.3 };
    case "running":
    case "pending":
      return { color: p.accent, fill: 0.15 };
    case "queued":
      return { color: p.muted, fill: 0.05 };
    case "paused":
    case "interrupted":
      return { color: p.warn, fill: 0.2 };
    case "failed":
      return { color: p.error, fill: 0.2 };
    default:
      return { color: p.muted, fill: 0.02 };
  }
}

function Fit({ bounds }: { bounds: [[number, number], [number, number]] | null }) {
  const map = useMap();
  useEffect(() => {
    if (bounds) map.fitBounds(bounds, { padding: [24, 24], animate: false });
  }, [map, bounds]);
  return null;
}

interface MapChunk {
  key: string;
  lat: number;
  lon: number;
  radius_m: number;
  status: string;
  label: string;
}

function CampaignMap({
  outline,
  chunks,
  bounds,
}: {
  outline: object | null;
  chunks: MapChunk[];
  bounds: [[number, number], [number, number]] | null;
}) {
  const palette = useMapPalette();
  return (
    <MapContainer
      center={[24.7, 46.7]}
      zoom={6}
      zoomControl={false}
      attributionControl={false}
      className="h-full w-full"
    >
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
      <Fit bounds={bounds} />
      {outline && (
        <GeoJSON
          // The outline changes as a whole, so key it to redraw.
          key={JSON.stringify(outline).length + String(bounds?.[0]?.[0])}
          data={outline as never}
          style={{ color: palette.ink, weight: 2, fillOpacity: 0, dashArray: "4 4" }}
        />
      )}
      {chunks.map((c) => {
        const { color, fill } = chunkColour(c.status, palette);
        return (
          <Circle
            key={c.key}
            center={[c.lat, c.lon]}
            radius={c.radius_m}
            pathOptions={{ color, fillColor: color, fillOpacity: fill, weight: 1 }}
          />
        );
      })}
    </MapContainer>
  );
}

const toBounds = (b: {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}): [[number, number], [number, number]] => [
  [b.minLat, b.minLon],
  [b.maxLat, b.maxLon],
];

/** How many chunks are in each state, as small badges. */
function StateCounts({ jobs }: { jobs: CampaignSummary["jobs"] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {Object.entries(jobs)
        .filter(([k, v]) => k !== "total" && v > 0)
        .map(([k, v]) => (
          <Badge key={k} variant="outline" className="text-[10px]">
            {v} {k}
          </Badge>
        ))}
    </div>
  );
}

export function CampaignsView() {
  const queryClient = useQueryClient();

  // ── New campaign form ──
  const [name, setName] = useState("");
  const [keywords, setKeywords] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  const [candidates, setCandidates] = useState<BoundaryCandidate[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [uploaded, setUploaded] = useState<{ name: string; area: unknown } | null>(null);
  const [strategy, setStrategy] = useState<Strategy>("standard");
  const [targetTiles, setTargetTiles] = useState(400);
  const [searching, setSearching] = useState(false);
  const [plan, setPlan] = useState<CampaignPlanInfo | null>(null);
  const [planning, setPlanning] = useState(false);
  const [starting, setStarting] = useState(false);

  // ── A running campaign, shown on the map ──
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const area: unknown =
    uploaded?.area ?? (picked !== null ? candidates[picked]?.geojson : undefined);

  const campaigns = useQuery({
    queryKey: ["campaigns"],
    queryFn: () => api.listCampaigns(),
    refetchInterval: 5000,
  });
  const details = useQuery<CampaignDetailsInfo | null>({
    queryKey: ["campaign", selected],
    queryFn: () => api.getCampaignDetails(selected!),
    enabled: !!selected,
    refetchInterval: 5000,
  });

  // Re-plan whenever the area, strategy or chunk size changes.
  useEffect(() => {
    if (!area) {
      setPlan(null);
      return;
    }
    let cancelled = false;
    setPlanning(true);
    api
      .planCampaign(area, { strategy, targetTiles })
      .then((p) => !cancelled && setPlan(p))
      .catch((err) => {
        if (!cancelled) {
          setPlan(null);
          toast.error(message(err));
        }
      })
      .finally(() => !cancelled && setPlanning(false));
    return () => {
      cancelled = true;
    };
  }, [area, strategy, targetTiles]);

  const findPlace = async () => {
    setSearching(true);
    try {
      const found = await api.searchBoundary(placeQuery);
      setCandidates(found);
      setUploaded(null);
      setPicked(found.length > 0 ? 0 : null);
      if (found.length === 0) toast.info("No outline found. Try a more specific name.");
    } catch (err) {
      toast.error(message(err));
    } finally {
      setSearching(false);
    }
  };

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setUploaded({ name: file.name, area: JSON.parse(text) });
      setPicked(null);
    } catch {
      toast.error("That file is not valid JSON.");
    }
  };

  const start = async () => {
    if (!area || !plan) return;
    setStarting(true);
    try {
      const made = await api.createCampaignFromArea({
        name,
        keywords: keywords
          .split("\n")
          .map((k) => k.trim())
          .filter(Boolean),
        area,
        strategy,
        targetTiles,
      });
      toast.success(`Campaign started: ${made.jobs.length} chunks`);
      setSelected(made.campaignId);
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    } catch (err) {
      toast.error(message(err));
    } finally {
      setStarting(false);
    }
  };

  const act = async (what: "pause" | "resume" | "cancel") => {
    if (!selected) return;
    if (what === "cancel" && !window.confirm("Stop every unfinished chunk of this campaign?"))
      return;
    setBusy(true);
    try {
      const n = await (what === "pause"
        ? api.pauseCampaign(selected)
        : what === "resume"
          ? api.resumeCampaign(selected)
          : api.cancelCampaign(selected));
      toast.success(`${n} chunk${n === 1 ? "" : "s"} affected`);
      void queryClient.invalidateQueries({ queryKey: ["campaign", selected] });
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const r = await api.exportCampaign(selected);
      if (r)
        toast.success(
          `Exported ${r.count} leads (${r.duplicatesRemoved} duplicates removed, ${r.outsideArea} outside the area left out)`
        );
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  };

  const exportGeoJson = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const r = await api.exportCampaignGeoJson(selected);
      if (r) {
        const skippedNote = r.skipped > 0 ? `, ${r.skipped} without coordinates omitted` : "";
        toast.success(
          `Exported ${r.count} GeoJSON features (${r.duplicatesRemoved} duplicates removed, ${r.outsideArea} outside the area left out${skippedNote})`
        );
      }
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
    }
  };

  // What the map shows: the selected campaign, else the plan being made.
  const view = useMemo(() => {
    if (selected && details.data) {
      const d = details.data;
      const chunks: MapChunk[] = d.chunks.map((c) => ({
        key: c.jobId,
        lat: c.lat,
        lon: c.lon,
        radius_m: c.radius_m,
        status: c.status,
        label: c.label,
      }));
      let bounds: [[number, number], [number, number]] | null = null;
      if (chunks.length > 0) {
        const lat = chunks.map((c) => c.lat);
        const lon = chunks.map((c) => c.lon);
        bounds = [
          [Math.min(...lat) - 0.05, Math.min(...lon) - 0.05],
          [Math.max(...lat) + 0.05, Math.max(...lon) + 0.05],
        ];
      }
      return { outline: d.areaGeoJson, chunks, bounds };
    }
    if (plan) {
      const chunks: MapChunk[] = plan.chunks.map((c, i) => ({
        key: `p${i}`,
        lat: c.lat,
        lon: c.lon,
        radius_m: c.radius_m,
        status: "queued",
        label: c.label,
      }));
      return { outline: plan.areaGeoJson, chunks, bounds: toBounds(plan.bounds) };
    }
    return { outline: null, chunks: [] as MapChunk[], bounds: null };
  }, [selected, details.data, plan]);

  const cov = details.data?.coverage ?? null;
  const sel = details.data?.summary ?? null;
  const canStart =
    !!plan &&
    !plan.tooMany &&
    plan.chunkCount > 0 &&
    name.trim().length > 0 &&
    keywords.trim().length > 0;

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex w-[380px] shrink-0 flex-col gap-5 overflow-y-auto border-r px-5 py-5 max-lg:w-[320px]">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Campaigns</h1>
          <p className="text-xs text-muted-foreground">
            Scan a whole city or province as a group of scans that run one after another.
          </p>
        </div>

        {/* Existing campaigns */}
        {(campaigns.data?.length ?? 0) > 0 && (
          <section className="space-y-2">
            <Label className="text-xs">Your campaigns</Label>
            <div className="space-y-1.5">
              {campaigns.data!.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelected(selected === c.id ? null : c.id)}
                  className={`w-full rounded-[var(--radius-control)] border px-3 py-2 text-left text-xs ${
                    selected === c.id ? "border-[var(--color-accent)] bg-[var(--color-fill-1)]" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{c.name}</span>
                    <StatusBadge status={c.status} />
                  </div>
                  <div className="mt-1 tabular-nums text-muted-foreground">
                    {c.leads} leads, {c.withEmail} ✉, {c.jobs.completed ?? 0} of {c.jobs.total}{" "}
                    chunks done
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* The selected campaign */}
        {selected && sel && (
          <section className="space-y-3 rounded-[var(--radius-card)] bg-[var(--color-fill-1)] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium">{sel.name}</span>
              <StatusBadge status={sel.status} />
            </div>
            <StateCounts jobs={sel.jobs} />
            <div className="tabular-nums text-muted-foreground">
              {sel.leads} leads, {sel.withEmail} with email, {sel.tilesDone}/{sel.tilesTotal} tiles
            </div>
            {cov && (
              <div className="space-y-1 border-t pt-2">
                <div className="font-medium">Coverage</div>
                <div className="tabular-nums text-muted-foreground">
                  {cov.percentFinished}% of planned tiles finished
                  {cov.tilesUnfinished > 0 && `, ${cov.tilesUnfinished} not finished`}
                </div>
                {cov.tilesAtCap > 0 && (
                  <div className="text-muted-foreground">
                    {cov.tilesAtCap} full tile{cov.tilesAtCap === 1 ? "" : "s"} could not be split
                    finer: some businesses may be missing there.
                  </div>
                )}
                {cov.complete && cov.tilesAtCap === 0 && (
                  <div className="text-muted-foreground">Every planned tile finished.</div>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {sel.status === "running" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act("pause")}
                >
                  <Pause className="h-3 w-3" /> Pause all
                </Button>
              )}
              {["paused", "failed", "cancelled"].includes(sel.status) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act("resume")}
                >
                  <Play className="h-3 w-3" /> Resume all
                </Button>
              )}
              {!["completed", "cancelled"].includes(sel.status) && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void act("cancel")}
                >
                  <Square className="h-3 w-3" /> Cancel
                </Button>
              )}
              <Button size="sm" disabled={busy || sel.leads === 0} onClick={() => void exportCsv()}>
                <Download className="h-3 w-3" /> Export CSV
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || sel.leads === 0}
                onClick={() => void exportGeoJson()}
              >
                <Globe className="h-3 w-3" /> Export GeoJSON
              </Button>
            </div>
          </section>
        )}

        {/* New campaign */}
        <section className="space-y-3">
          <Label className="text-xs">New campaign</Label>
          <Input
            placeholder="Name, e.g. Riyadh IT companies"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-9 text-xs"
          />
          <Textarea
            placeholder={"Keywords, one per line\nIT company\nsoftware company"}
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            className="min-h-[84px] text-xs"
          />

          <div className="space-y-1.5">
            <Label className="text-xs">Area</Label>
            <div className="flex gap-1.5">
              <Input
                placeholder="A city or province, e.g. Riyadh"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                onKeyDown={(e) =>
                  e.key === "Enter" && placeQuery.trim().length > 1 && void findPlace()
                }
                className="h-9 text-xs"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={searching || placeQuery.trim().length < 2}
                onClick={() => void findPlace()}
              >
                {searching ? <Loader2 className="motion-safe:animate-spin" /> : <Search />}
                Find
              </Button>
            </div>
            {candidates.length > 0 && (
              <div className="space-y-1">
                {candidates.map((c, i) => (
                  <label
                    key={i}
                    className="flex cursor-pointer items-start gap-2 rounded-[var(--radius-control)] px-2 py-1 text-xs hover:bg-[var(--color-fill-1)]"
                  >
                    <input
                      type="radio"
                      name="area"
                      checked={picked === i && !uploaded}
                      onChange={() => {
                        setPicked(i);
                        setUploaded(null);
                      }}
                      className="mt-0.5"
                    />
                    <span>
                      {c.label}
                      <span className="block text-[10px] text-muted-foreground">
                        {c.areaKm2.toLocaleString()} km²
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <Upload className="h-3.5 w-3.5" />
              {uploaded ? `Using ${uploaded.name}` : "Or load a GeoJSON outline"}
              <input
                type="file"
                accept=".geojson,.json,application/json"
                className="hidden"
                onChange={(e) => void loadFile(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Strategy</Label>
              <Select value={strategy} onValueChange={(v) => setStrategy(v as Strategy)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["quick", "standard", "detailed", "deep"] as const).map((s) => (
                    <SelectItem key={s} value={s} className="text-xs capitalize">
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tiles per chunk</Label>
              <Input
                type="number"
                min={20}
                max={1500}
                value={targetTiles}
                onChange={(e) =>
                  setTargetTiles(Math.max(20, Math.min(1500, Number(e.target.value) || 400)))
                }
                className="h-9 text-xs"
              />
            </div>
          </div>

          {planning && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 motion-safe:animate-spin" /> Planning…
            </p>
          )}
          {plan && !planning && (
            <div className="space-y-1.5 rounded-[var(--radius-control)] bg-[var(--color-fill-1)] p-3 text-xs">
              <div className="font-medium tabular-nums">
                {plan.tooMany
                  ? `${plan.chunkCount.toLocaleString()} chunks needed`
                  : `${plan.chunkCount} chunk${plan.chunkCount === 1 ? "" : "s"} of ${(plan.radiusM / 1000).toFixed(1)} km`}
              </div>
              <div className="tabular-nums text-muted-foreground">
                {Math.round(plan.areaKm2).toLocaleString()} km², about{" "}
                {plan.totalTiles.toLocaleString()} tile searches, roughly{" "}
                {plan.estimatedMinutes >= 120
                  ? `${(plan.estimatedMinutes / 60).toFixed(1)} hours`
                  : `${plan.estimatedMinutes} minutes`}{" "}
                one scan at a time. Busy tiles are searched again in finer pieces, so the real time
                is longer.
              </div>
              {plan.warnings.map((w) => (
                <p key={w} className="text-[var(--color-accent-2)]">
                  {w}
                </p>
              ))}
            </div>
          )}

          <Button className="w-full" disabled={!canStart || starting} onClick={() => void start()}>
            {starting ? <Loader2 className="motion-safe:animate-spin" /> : <Play />}
            Start campaign
          </Button>
        </section>
      </div>

      <div className="relative min-w-0 flex-1">
        <CampaignMap outline={view.outline} chunks={view.chunks} bounds={view.bounds} />
        {!view.outline && view.chunks.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-[var(--radius-control)] bg-card/90 px-3 py-2 text-xs text-muted-foreground shadow-[var(--shadow-card)]">
              Find a place or load an outline to see how it will be split.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
