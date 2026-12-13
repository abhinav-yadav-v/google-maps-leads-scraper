import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  Globe,
  Group,
  Loader2,
  Map as MapIcon,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Ungroup,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { HealthDialog } from "@/components/health-dialog";
import { ResultsDialog } from "@/components/results-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDeleteJob, useExportJob, useExportJobGeoJson, useJobs } from "@/hooks/use-jobs";
import { campaignStatus, chunkProgress, groupJobs, type JobRow } from "@/lib/campaign-groups";
import { openJob, REASON_LABEL } from "@/lib/live-scan";
import { api, type Job, type JobSummary } from "@/lib/wails";
import type { View } from "@/lib/navigation";
import { relativeTime, truncate } from "@/lib/utils";

export const RESUMABLE = new Set(["paused", "interrupted", "failed", "cancelled"]);

export function StatusBadge({ status }: { status: string }) {
  // Colour carries the state: green done, blue live, orange stuck, red failed.
  const variant =
    status === "completed"
      ? "success"
      : status === "running" || status === "pending"
        ? "default"
        : status === "queued"
          ? "secondary"
          : status === "failed" || status === "error"
            ? "destructive"
            : status === "paused" || status === "interrupted"
              ? "warning"
              : "outline";
  return <Badge variant={variant}>{status}</Badge>;
}

function useCountdown(iso: string | null | undefined): string | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!iso) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [iso]);
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const m = Math.floor(ms / 60000);
  return m > 0 ? `${m}m ${Math.floor((ms % 60000) / 1000)}s` : `${Math.floor(ms / 1000)}s`;
}

function JobReason({ job }: { job: Job }) {
  const countdown = useCountdown(job.status === "paused" ? job.data?.resume_at : null);
  const reason = job.data?.failure_reason;
  if (job.status === "interrupted")
    return <span className="text-[10px] text-muted-foreground">app closed mid-scan</span>;
  if (!reason && !countdown) return null;
  return (
    <span
      className={`text-[10px] ${job.status === "failed" ? "text-destructive/80" : "text-muted-foreground"}`}
      title={job.data?.error || (reason ? REASON_LABEL[reason] : "") || ""}
    >
      {reason ? (REASON_LABEL[reason] ?? reason) : ""}
      {countdown ? `, resumes in ${countdown}` : ""}
    </span>
  );
}

export function JobsView({ onNavigate }: { onNavigate: (view: View) => void }) {
  const { data: jobs, isLoading, refetch, isFetching } = useJobs(true);
  const deleteJob = useDeleteJob();
  const exportJob = useExportJob();
  const exportJobGeoJson = useExportJobGeoJson();
  const [resultsJob, setResultsJob] = useState<Job | null>(null);
  const [healthJob, setHealthJob] = useState<Job | null>(null);
  const [reviewsTracked, setReviewsTracked] = useState<number | null>(null);
  const [resuming, setResuming] = useState<string | null>(null);

  const summaries = useQueries({
    queries: (jobs ?? []).map((job) => ({
      queryKey: ["summary", job.id],
      queryFn: () => api.getJobSummary(job.id),
      refetchInterval: job.status === "running" ? 3000 : (false as const),
    })),
  });
  const summaryOf = (i: number): JobSummary | null | undefined => summaries[i]?.data;

  useEffect(() => {
    api
      .getReviewStats()
      .then((s) => setReviewsTracked(s.total))
      .catch(() => setReviewsTracked(null));
  }, [jobs]);

  const handleDelete = (id: string) => {
    if (window.confirm("Delete this job and all its leads?")) deleteJob.mutate(id);
  };

  const showOnMap = async (job: Job) => {
    try {
      await openJob(job);
      onNavigate("map");
    } catch (err) {
      toast.error(`Couldn't open job: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const resume = async (job: Job) => {
    setResuming(job.id);
    try {
      await openJob(job);
      await api.resumeJob(job.id);
      onNavigate("map");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setResuming(null);
    }
  };

  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [grouping, setGrouping] = useState(false);
  // Only jobs that are not in a campaign yet can be picked.
  const groupable = (jobs ?? []).filter((j) => !j.data?.campaign_id);
  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Drop a pick when its job is deleted or joins a campaign.
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(groupable.map((j) => j.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [jobs]);
  const allSelected = groupable.length > 0 && groupable.every((j) => selected.has(j.id));

  const openGroupDialog = () => {
    // Offer the first picked job's keyword as a starting name.
    const first = (jobs ?? []).find((j) => selected.has(j.id));
    setGroupName(first?.data?.keywords?.[0] ? `${first.data.keywords[0]} campaign` : "");
    setGroupOpen(true);
  };
  const confirmGroup = async () => {
    setGrouping(true);
    try {
      // Keep the order they appear in the list, oldest scan first.
      const ids = (jobs ?? [])
        .filter((j) => selected.has(j.id))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((j) => j.id);
      const made = await api.groupJobs(ids, groupName);
      toast.success(`Grouped ${made.count} jobs into "${groupName.trim()}"`);
      setSelected(new Set());
      setGroupOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setGrouping(false);
    }
  };

  const jobIndex = new Map((jobs ?? []).map((j, i) => [j.id, i] as const));
  const rows = groupJobs(jobs ?? []);
  const [openCampaigns, setOpenCampaigns] = useState<Set<string>>(new Set());
  const toggleCampaign = (id: string) =>
    setOpenCampaigns((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderJob = (job: Job, nested = false) => {
    const i = jobIndex.get(job.id) ?? 0;
    const keywords = job.data?.keywords ?? [];
    const s = summaryOf(i);
    const hasLeads = (s?.places ?? 0) > 0;
    return (
      <TableRow key={job.id} data-state={selected.has(job.id) ? "selected" : undefined}>
        <TableCell className="w-9 pr-0">
          {!nested && !job.data?.campaign_id && (
            <Checkbox
              checked={selected.has(job.id)}
              onCheckedChange={() => toggleSelected(job.id)}
              aria-label={`Select ${job.name || "job"}`}
            />
          )}
        </TableCell>
        <TableCell className={nested ? "pl-9 font-medium" : "font-medium"}>
          {nested ? (job.data?.campaign_chunk ?? job.name) : job.name || "Untitled"}
        </TableCell>
        <TableCell className="whitespace-nowrap text-muted-foreground">
          {relativeTime(job.date)}
        </TableCell>
        <TableCell>
          <div className="flex flex-col items-start gap-0.5">
            <div className="flex items-center gap-1.5">
              <StatusBadge status={job.status} />
              {job.data?.monitor_reviews && (
                <Badge
                  variant="secondary"
                  className="gap-1 text-[10px]"
                  title="Review monitoring enabled"
                >
                  <MessageSquare className="h-3 w-3" />
                  {reviewsTracked !== null ? `${reviewsTracked} tracked` : "reviews"}
                </Badge>
              )}
            </div>
            <JobReason job={job} />
          </div>
        </TableCell>
        <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {s ? (
            <>
              <span className="text-foreground">{s.places}</span> leads, {s.withEmail} ✉
              {s.tilesTotal > 0 && (
                <div className="text-[10px]">
                  {s.tilesDone}/{s.tilesTotal} tiles
                  {s.tilesFailed ? `, ${s.tilesFailed} failed` : ""}
                </div>
              )}
            </>
          ) : (
            "n/a"
          )}
        </TableCell>
        <TableCell className="max-w-[200px] text-muted-foreground">
          <span className="block truncate">
            {truncate(keywords.slice(0, 2).join(", "), 40)}
            {keywords.length > 2 ? "…" : ""}
          </span>
        </TableCell>
        <TableCell>
          <div className="flex items-center justify-end gap-1">
            {RESUMABLE.has(job.status) && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                onClick={() => void resume(job)}
                disabled={resuming === job.id}
                title="Continue from the last checkpoint"
              >
                {resuming === job.id ? (
                  <Loader2 className="h-3 w-3 motion-safe:animate-spin" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
                Resume
              </Button>
            )}
            <IconButton title="Show on map" onClick={() => void showOnMap(job)}>
              <MapIcon className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton title="Data health" disabled={!hasLeads} onClick={() => setHealthJob(job)}>
              <Activity className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              title="View results"
              disabled={!hasLeads}
              onClick={() => setResultsJob(job)}
            >
              <Eye className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              title="Export CSV"
              disabled={!hasLeads || exportJob.isPending}
              onClick={() => exportJob.mutate(job.id)}
            >
              <Download className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton
              title="Export GeoJSON"
              disabled={!hasLeads || exportJobGeoJson.isPending}
              onClick={() => exportJobGeoJson.mutate(job.id)}
            >
              <Globe className="h-3.5 w-3.5" />
            </IconButton>
            <IconButton title="Delete job" danger onClick={() => handleDelete(job.id)}>
              <Trash2 className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b px-6 py-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Jobs</h1>
          <p className="text-xs text-muted-foreground">
            {jobs?.length ?? 0} scrape job{(jobs?.length ?? 0) === 1 ? "" : "s"}. Paused and
            interrupted jobs resume from where they stopped
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
            {isFetching ? <Loader2 className="motion-safe:animate-spin" /> : <RefreshCw />}
            Refresh
          </Button>
          <Button size="sm" onClick={() => onNavigate("map")}>
            <Plus />
            New Scrape
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-6 py-5">
        {isLoading ? (
          <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 motion-safe:animate-spin" />
            Loading jobs…
          </div>
        ) : !jobs || jobs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-[var(--radius-card)] bg-[var(--color-fill-2)]">
              <Search className="h-6 w-6 text-[var(--color-muted)]" />
            </div>
            <p className="text-sm font-medium">No jobs yet</p>
            <p className="mt-1 text-xs text-muted-foreground">Configure a scrape and hit Start.</p>
            <Button size="sm" className="mt-4" onClick={() => onNavigate("map")}>
              <Plus />
              Start your first scrape
            </Button>
          </div>
        ) : (
          <>
            {selected.size > 0 && (
              <div className="mb-3 flex items-center gap-3 rounded-[var(--radius-control)] bg-[var(--color-fill-1)] px-3 py-2 text-xs">
                <span className="tabular-nums">
                  {selected.size} job{selected.size === 1 ? "" : "s"} selected
                </span>
                <Button size="sm" disabled={selected.size < 2} onClick={openGroupDialog}>
                  <Group className="h-3.5 w-3.5" />
                  Group as campaign
                </Button>
                {selected.size < 2 && (
                  <span className="text-muted-foreground">Pick at least two.</span>
                )}
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  Clear
                </Button>
              </div>
            )}
            <div className="overflow-x-auto rounded-[var(--radius-card)] bg-card shadow-[var(--shadow-card)]">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-9 pr-0">
                      {groupable.length > 1 && (
                        <Checkbox
                          checked={allSelected}
                          onCheckedChange={(v) =>
                            setSelected(
                              v === true ? new Set(groupable.map((j) => j.id)) : new Set()
                            )
                          }
                          aria-label="Select all ungrouped jobs"
                        />
                      )}
                    </TableHead>
                    <TableHead className="text-xs">Name</TableHead>
                    <TableHead className="text-xs">Started</TableHead>
                    <TableHead className="text-xs">Status</TableHead>
                    <TableHead className="text-xs">Progress</TableHead>
                    <TableHead className="text-xs">Keywords</TableHead>
                    <TableHead className="text-right text-xs">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) =>
                    row.kind === "job" ? (
                      renderJob(row.job)
                    ) : (
                      <CampaignRows
                        key={row.id}
                        row={row}
                        open={openCampaigns.has(row.id)}
                        onToggle={() => toggleCampaign(row.id)}
                        renderJob={(j) => renderJob(j, true)}
                        summaryOf={(j) => summaryOf(jobIndex.get(j.id) ?? 0)}
                      />
                    )
                  )}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>

      <Dialog open={groupOpen} onOpenChange={(o) => !grouping && setGroupOpen(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Group as campaign</DialogTitle>
            <DialogDescription>
              The {selected.size} selected jobs are shown, paused, resumed and exported together.
              Nothing is started or stopped, and you can ungroup them later.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="Campaign name"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && groupName.trim() && void confirmGroup()}
          />
          <DialogFooter>
            <Button variant="ghost" disabled={grouping} onClick={() => setGroupOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={grouping || groupName.trim().length === 0}
              onClick={() => void confirmGroup()}
            >
              {grouping ? <Loader2 className="motion-safe:animate-spin" /> : <Group />}
              Group
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <HealthDialog
        jobId={healthJob?.id ?? null}
        jobName={healthJob?.name ?? ""}
        onClose={() => setHealthJob(null)}
      />

      <ResultsDialog
        jobId={resultsJob?.id ?? null}
        jobName={resultsJob?.name ?? ""}
        onClose={() => setResultsJob(null)}
      />
    </div>
  );
}

/** A campaign's header row (combined progress and controls), then its chunks when open. */
function CampaignRows({
  row,
  open,
  onToggle,
  renderJob,
  summaryOf,
}: {
  row: Extract<JobRow, { kind: "campaign" }>;
  open: boolean;
  onToggle: () => void;
  renderJob: (job: Job) => React.ReactNode;
  summaryOf: (job: Job) => JobSummary | null | undefined;
}) {
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const ungroup = async () => {
    if (!window.confirm("Ungroup these jobs? The jobs and their leads are kept.")) return;
    setBusy(true);
    try {
      const n = await api.ungroupCampaign(row.id);
      toast.success(`Ungrouped ${n} job${n === 1 ? "" : "s"}`);
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const status = campaignStatus(row.jobs);
  const sums = row.jobs.map(summaryOf);
  const total = (pick: (s: JobSummary) => number) =>
    sums.reduce((n, s) => n + (s ? pick(s) : 0), 0);
  const leads = total((s) => s.places);
  const emails = total((s) => s.withEmail);
  const tilesTotal = total((s) => s.tilesTotal);
  const tilesDone = total((s) => s.tilesDone);
  const first = row.jobs[0];

  const act = async (what: "pause" | "resume" | "cancel") => {
    if (what === "cancel" && !window.confirm("Stop every unfinished chunk of this campaign?"))
      return;
    setBusy(true);
    try {
      const n =
        what === "pause"
          ? await api.pauseCampaign(row.id)
          : what === "resume"
            ? await api.resumeCampaign(row.id)
            : await api.cancelCampaign(row.id);
      toast.success(
        `${n} chunk${n === 1 ? "" : "s"} ${what === "cancel" ? "cancelled" : what + "d"}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TableRow className="bg-muted/40">
        <TableCell className="w-9 pr-0" />
        <TableCell className="font-medium">
          <button
            type="button"
            className="flex items-center gap-1.5 text-left"
            onClick={onToggle}
            aria-expanded={open}
          >
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            {row.name}
            <Badge variant="outline" className="ml-1 text-[10px]">
              {row.jobs.length} chunks
            </Badge>
          </button>
        </TableCell>
        <TableCell className="whitespace-nowrap text-muted-foreground">
          {relativeTime(first.date)}
        </TableCell>
        <TableCell>
          <StatusBadge status={status} />
        </TableCell>
        <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          <span className="text-foreground">{leads}</span> leads, {emails} ✉
          <div className="text-[10px]">
            {chunkProgress(row.jobs)}
            {tilesTotal > 0 ? `, ${tilesDone}/${tilesTotal} tiles` : ""}
          </div>
        </TableCell>
        <TableCell className="max-w-[200px] text-muted-foreground">
          <span className="block truncate">
            {truncate((first.data?.keywords ?? []).slice(0, 2).join(", "), 40)}
          </span>
        </TableCell>
        <TableCell>
          <div className="flex items-center justify-end gap-1">
            {status === "running" && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                disabled={busy}
                onClick={() => void act("pause")}
                title="Pause every running or waiting chunk"
              >
                <Pause className="h-3 w-3" />
                Pause all
              </Button>
            )}
            {(status === "paused" || status === "failed" || status === "cancelled") && (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                disabled={busy}
                onClick={() => void act("resume")}
                title="Resume every stopped chunk"
              >
                <Play className="h-3 w-3" />
                Resume all
              </Button>
            )}
            <IconButton title="Ungroup these jobs" disabled={busy} onClick={() => void ungroup()}>
              <Ungroup className="h-3.5 w-3.5" />
            </IconButton>
            {status !== "completed" && status !== "cancelled" && (
              <IconButton
                title="Cancel the campaign"
                danger
                disabled={busy}
                onClick={() => void act("cancel")}
              >
                <Square className="h-3.5 w-3.5" />
              </IconButton>
            )}
          </div>
        </TableCell>
      </TableRow>
      {open && row.jobs.map((j) => renderJob(j))}
    </>
  );
}

function IconButton({
  title,
  onClick,
  disabled,
  danger,
  children,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className={`h-7 w-7 text-muted-foreground ${danger ? "hover:text-destructive" : "hover:text-foreground"}`}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}
