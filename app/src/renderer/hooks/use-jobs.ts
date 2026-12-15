import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { api, onEvent, type Job, type ResultsTable } from "@/lib/wails";

export const jobsQueryKey = ["jobs"] as const;

/** Job list with 5s polling + event-driven invalidation. */
export function useJobs(enabled: boolean) {
  const queryClient = useQueryClient();

  // Invalidate on Wails runtime events
  useEffect(() => {
    if (!enabled) return;
    const unsubs = [
      onEvent("job:status", () => void queryClient.invalidateQueries({ queryKey: jobsQueryKey })),
      onEvent("job:completed", () => {
        toast.success("Job completed");
        void queryClient.invalidateQueries({ queryKey: jobsQueryKey });
      }),
      onEvent("job:cancelled", () => {
        toast.info("Job cancelled");
        void queryClient.invalidateQueries({ queryKey: jobsQueryKey });
      }),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, [enabled, queryClient]);

  return useQuery<Job[]>({
    queryKey: jobsQueryKey,
    queryFn: async () => (await api.getJobs()) ?? [],
    enabled,
    refetchInterval: 5000,
  });
}

export function useDeleteJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteJob(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: jobsQueryKey });
      toast.success("Job deleted");
    },
    onError: (err) => toast.error(`Delete failed: ${err}`),
  });
}

export function useExportJob() {
  return useMutation({
    mutationFn: (id: string) => api.exportResults(id),
    onSuccess: (path) => toast.success(`Exported: ${path}`),
    onError: (err) => toast.error(`Export failed: ${err}`),
  });
}

export function useExportJobGeoJson() {
  return useMutation({
    mutationFn: (id: string) => api.exportWith(id, "geojson"),
    onSuccess: (res) => {
      if (res) toast.success(`Exported ${res.exported} features: ${res.location}`);
    },
    onError: (err) => toast.error(`GeoJSON export failed: ${err}`),
  });
}

export function useStartScrape() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: Parameters<typeof api.startScrape>[0]) => api.startScrape(req),
    onSuccess: (job) => {
      toast.success(`Job "${job.name}" started`);
      void queryClient.invalidateQueries({ queryKey: jobsQueryKey });
    },
  });
}

export const RESULTS_PAGE_SIZE = 200;

/** One page of a job's leads, read from the checkpoint DB (live while running). */
export function useResults(jobId: string | null, page = 0, live = false) {
  return useQuery<ResultsTable>({
    queryKey: ["results", jobId, page],
    queryFn: () =>
      api.getResults(jobId!, { limit: RESULTS_PAGE_SIZE, offset: page * RESULTS_PAGE_SIZE }),
    enabled: !!jobId,
    refetchInterval: live ? 3000 : false,
    placeholderData: (prev) => prev,
  });
}
