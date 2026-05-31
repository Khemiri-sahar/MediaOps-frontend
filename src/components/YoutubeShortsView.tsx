import { useEffect, useRef, useState } from "react";
import {
  YoutubeIcon,
  Play,
  RefreshCw,
  AlertCircle,
  X,
} from "lucide-react";
import apiFetch, { BASE } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import ShadcnVideo from "@/components/ShadcnVideo";
import { Link } from "@tanstack/react-router";

const MOCK_MODE = false

export const DEFAULT_COUNT = 3;
export const DEFAULT_CLIP_DURATION = 15;
export const MAX_COUNT = 8;

type Mode = "split" | "teaser";
type StylePreset = "energetic" | "minimal" | "dramatic" | "chill";
type JobStatus = "queued" | "processing" | "completed" | "failed";

type GeneratedClip = {
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  thumbnailHue: number;
  downloadUrl?: string;
};

type Job = {
  jobId: string;
  estimatedSec: number;
  status: JobStatus;
  progress?: number;
  clips?: GeneratedClip[];
  error?: string;
};

function getYouTubeVideoId(raw: string): string | null {
  const s = raw.trim();
  const short = s.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
  if (short) return short[1];
  const full = s.match(/youtube\.com\/(?:watch\?v=|shorts\/)([A-Za-z0-9_-]{11})/);
  if (full) return full[1];
  return null;
}

function normalizeYouTubeUrl(raw: string): string | null {
  const id = getYouTubeVideoId(raw);
  if (!id) return null;
  return `https://www.youtube.com/watch?v=${id}`;
}

function youtubeThumbnail(id: string): string {
  return `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
}

function jobStatusLabel(job: Job): string {
  switch (job.status) {
    case "queued":
      return "Queued";
    case "processing":
      return `Processing — ${job.progress ?? 0}%`;
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
  }
}

function mockClips(n: number): GeneratedClip[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `mock-${i}`,
    title: `Clip ${i + 1}`,
    startSec: i * 30,
    endSec: i * 30 + DEFAULT_CLIP_DURATION,
    durationSec: DEFAULT_CLIP_DURATION,
    thumbnailHue: (180 + i * 45) % 360,
  }));
}

export function YoutubeShortsView() {
  const { isAuthenticated, isLoading } = useAuth();

  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<Mode>("split");
  const [count, setCount] = useState(DEFAULT_COUNT);
  const [stylePreset, setStylePreset] = useState<StylePreset | "">("");

  const [job, setJob] = useState<Job | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [youtubePreviewId, setYoutubePreviewId] = useState<string | null>(null);
  const [youtubePreviewPlaying, setYoutubePreviewPlaying] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollJobIdRef = useRef<string | null>(null);
  const jobRef = useRef<Job | null>(null);

  // Keep jobRef in sync so the MOCK_MODE poller can read current state without stale closure
  useEffect(() => {
    jobRef.current = job;
  }, [job]);

  useEffect(
    () => () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    },
    []
  );

  useEffect(() => {
    setYoutubePreviewPlaying(false);
  }, [youtubePreviewId]);

  function stopPolling() {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
    pollJobIdRef.current = null;
  }

  function startPolling(jobId: string, delay = 2000) {
    stopPolling();
    pollJobIdRef.current = jobId;

    pollTimerRef.current = setTimeout(async () => {
      if (pollJobIdRef.current !== jobId) return;

      if (MOCK_MODE) {
        const current = jobRef.current;
        if (!current || current.jobId !== jobId) return;
        const progress = Math.min((current.progress ?? 0) + 30, 100);
        if (progress >= 100) {
          setJob({ ...current, status: "completed", progress: 100, clips: mockClips(current.estimatedSec) });
        } else {
          setJob({ ...current, status: "processing", progress });
          startPolling(jobId, Math.min(delay * 1.5, 10000));
        }
        return;
      }

      try {
        const res = await apiFetch(`/api/videos/jobs/${jobId}`);
        const data = await res.json();
        setJob((prev) => (prev ? { ...prev, ...data } : prev));
        if (data.status !== "completed" && data.status !== "failed") {
          startPolling(jobId, Math.min(delay * 1.5, 10000));
        }
      } catch {
        startPolling(jobId, Math.min(delay * 1.5, 10000));
      }
    }, delay);
  }

  function validate(): Record<string, string> {
    const errs: Record<string, string> = {};

    if (!normalizeYouTubeUrl(url)) {
      errs.url = "Enter a valid YouTube URL (youtube.com or youtu.be)";
    }
    if (mode === "split") {
      if (count < 1 || count > MAX_COUNT) {
        errs.count = `Count must be between 1 and ${MAX_COUNT}`;
      }
    }

    return errs;
  }

  async function handleGenerate() {
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const normalizedUrl = normalizeYouTubeUrl(url)!;
    setSubmitting(true);
    setJob(null);
    stopPolling();

    try {
      if (MOCK_MODE) {
        await new Promise((r) => setTimeout(r, 400));
        const mockJob: Job = {
          jobId: `mock-${Date.now()}`,
          estimatedSec: mode === "split" ? count * 5 : 10,
          status: "queued",
          progress: 0,
        };
        // Sync jobRef before polling so the first tick can read it
        jobRef.current = mockJob;
        setJob(mockJob);
        startPolling(mockJob.jobId);
        return;
      }

      // Build payload matching backend expectations. Only include fields the backend cares about.
      const token = localStorage.getItem("token");
      const payload: Record<string, unknown> = {
        video_url: normalizedUrl,
        nb_shorts: count,
        ...(stylePreset ? { stylePreset } : {}),
      };

      const res = await apiFetch("/api/generation/clip", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Request failed" }));
        setErrors({ submit: err.message || `Error ${res.status}` });
        return;
      }

      const responseBody = await res.json();
      const backendData = responseBody?.data ?? responseBody;

      // Backend returns { job, reels, response } inside the interceptor envelope.
      const backendJob = backendData.job as Record<string, unknown> | undefined;
      const reels = Array.isArray(backendData.reels) ? backendData.reels : [];

      const clips: GeneratedClip[] = reels.map((reel: any, i: number) => ({
        id: reel.id,
        title: reel.title || `Clip ${i + 1}`,
        startSec: 0,
        endSec: 0,
        durationSec: 0,
        thumbnailHue: (180 + i * 45) % 360,
        downloadUrl:
          typeof reel.videoUrl === "string" && reel.videoUrl.trim()
            ? (/^https?:\/\//i.test(reel.videoUrl) ? reel.videoUrl : `${BASE}/api/reels/${reel.id}/stream`)
            : reel.id
              ? `${BASE}/api/reels/${reel.id}/stream`
              : undefined,
      }));

      // Set job as completed immediately for clipper (no polling needed)
      setJob({
        jobId: backendJob?.jobId || backendJob?.id || `clip-${Date.now()}`,
        estimatedSec: Math.max(1, count),
        status: "completed",
        progress: 100,
        clips,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Network error";
      setErrors({ submit: msg });
    } finally {
      setSubmitting(false);
    }
  }

  if (isLoading) return null;

  if (!isAuthenticated) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 ring-1 ring-primary/30">
          <YoutubeIcon className="h-7 w-7 text-primary" />
        </div>
        <h2 className="text-xl font-semibold">Sign in to generate Shorts</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Turn any YouTube video into bite-sized clips — sign in to get started.
        </p>
        <Button asChild className="mt-2">
          <Link to="/login">Sign in</Link>
        </Button>
      </div>
    );
  }

  const isProcessing = job != null && (job.status === "queued" || job.status === "processing");
  const youtubePreviewSrc = youtubePreviewId ? `https://www.youtube.com/embed/${youtubePreviewId}?rel=0&autoplay=1` : null;

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-border px-6">
        <div className="flex items-center gap-3">
          <YoutubeIcon className="h-5 w-5 text-primary" />
          <span className="text-sm font-semibold tracking-tight">Generate Shorts from YouTube</span>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {job?.status === "completed"
            ? `${job.clips?.length ?? 0} clips ready`
            : "youtube → shorts"}
        </span>
      </header>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-6 py-8">
        <div className="mx-auto max-w-3xl space-y-7">
          <p className="text-sm text-muted-foreground">
          </p>

          {/* URL */}
          <div className="space-y-2">
            <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              YouTube URL
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (errors.url) setErrors((p) => ({ ...p, url: "" }));
              }}
              placeholder="https://youtube.com/watch?v=..."
              className="w-full rounded-xl border border-border bg-card px-4 py-3 text-sm placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none focus:shadow-[0_0_0_4px_color-mix(in_oklab,var(--glow)_15%,transparent)]"
            />
            {errors.url && (
              <p className="flex items-center gap-1 text-xs text-destructive">
                <AlertCircle className="h-3 w-3 shrink-0" />
                {errors.url}
              </p>
            )}
          </div>

          {/* Mode */}
          <div className="space-y-2">
            <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Mode
            </label>
            <div className="flex gap-2">
              {(["split", "teaser"] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`rounded-lg border px-4 py-2 font-mono text-xs transition-all ${
                    mode === m
                      ? "border-primary/60 bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }`}
                >
                  {m === "split" ? "Split into reels" : "Generate teaser"}
                </button>
              ))}
            </div>
          </div>

          {/* Params */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {mode === "split" && (
              <div className="space-y-2">
                <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  max clips (1–{MAX_COUNT})
                </label>
                <input
                  type="number"
                  min={1}
                  max={MAX_COUNT}
                  value={count}
                  onChange={(e) => {
                    setCount(Math.max(1, Math.min(MAX_COUNT, Number(e.target.value))));
                    if (errors.count) setErrors((p) => ({ ...p, count: "" }));
                  }}
                  className="w-full rounded-xl border border-border bg-card px-4 py-3 text-sm focus:border-primary/60 focus:outline-none"
                />
                {errors.count && (
                  <p className="flex items-center gap-1 text-xs text-destructive">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    {errors.count}
                  </p>
                )}
              </div>
            )}

            {/* duration controls removed (not used) */}
          </div>

          {/* Auto-highlights toggle */}
            {/* Removed duration and manual timestamp controls (not used) */}

          {/* Style preset */}
          <div className="space-y-2">
            <label className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              Style preset{" "}
              <span className="font-normal normal-case text-muted-foreground/60">(optional)</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {(["", "energetic", "minimal", "dramatic", "chill"] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => setStylePreset(p)}
                  className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] capitalize transition-all ${
                    stylePreset === p
                      ? "border-primary/60 bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground"
                  }`}
                >
                  {p === "" ? "None" : p}
                </button>
              ))}
            </div>
          </div>

          {/* Preview and Submit error */}
          <div className="flex items-center justify-between">
            <div />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  const id = getYouTubeVideoId(url);
                  setYoutubePreviewId(id);
                  setYoutubePreviewPlaying(false);
                }}
                disabled={!normalizeYouTubeUrl(url)}
                className="px-3 py-1 font-mono text-xs"
              >
                Preview
              </Button>
            </div>
          </div>

          {/* Submit error */}
          {errors.submit && (
            <div className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{errors.submit}</span>
              <button
                onClick={() => setErrors((p) => ({ ...p, submit: "" }))}
                aria-label="Dismiss error"
                className="shrink-0 opacity-70 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          )}

          {/* Job status card */}
          {job && (
            <div
              className="fade-in space-y-3 rounded-xl border border-border bg-card p-4"
              aria-live="polite"
              aria-atomic="true"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block h-2 w-2 rounded-full ${
                      job.status === "queued"
                        ? "animate-pulse bg-amber-400"
                        : job.status === "processing"
                          ? "animate-pulse bg-primary shadow-[0_0_8px_var(--glow)]"
                          : job.status === "completed"
                            ? "bg-emerald-400"
                            : "bg-destructive"
                    }`}
                  />
                  <span className="font-mono text-xs font-medium text-foreground">
                    {jobStatusLabel(job)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                  <span>Max {count} hooks</span>
                </div>
              </div>

              {job.status === "processing" && typeof job.progress === "number" && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-primary shadow-[0_0_8px_var(--glow)] transition-all duration-500"
                    style={{ width: `${job.progress}%` }}
                  />
                </div>
              )}

              {job.status === "failed" && (
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-sm text-destructive">{job.error ?? "Generation failed."}</p>
                  <button
                    onClick={handleGenerate}
                    className="font-mono text-[10px] uppercase tracking-widest text-primary hover:underline"
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          )}

          {/* YouTube preview inline panel */}
          {youtubePreviewId && (
            <div className="fade-in space-y-3 rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">YouTube Preview</h3>
                  <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    inline preview · same frame style as library
                  </p>
                </div>
                <button
                  onClick={() => {
                    setYoutubePreviewId(null);
                    setYoutubePreviewPlaying(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/60 px-2.5 py-1 font-mono text-[11px] text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <X className="h-3 w-3" />
                  Clear
                </button>
              </div>

              <div className="overflow-hidden rounded-xl border border-border bg-black">
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-black">
                  {youtubePreviewPlaying ? (
                    youtubePreviewSrc && (
                      <iframe
                        title="YouTube Preview"
                        src={youtubePreviewSrc}
                        className="h-full w-full"
                        frameBorder="0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    )
                  ) : (
                    <>
                      <img
                        src={youtubeThumbnail(youtubePreviewId)}
                        alt="YouTube preview thumbnail"
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/20" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <button
                          onClick={() => setYoutubePreviewPlaying(true)}
                          className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/45 backdrop-blur-md transition-all hover:scale-110 hover:border-primary"
                          aria-label="Play preview"
                        >
                          <Play className="h-5 w-5 translate-x-0.5 fill-white text-white" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Returned videos */}
          {job?.status === "completed" && job.clips && (
            <div className="fade-in space-y-4">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Returned videos
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {job.clips.map((clip) => (
                  <div key={clip.id} className="space-y-3 rounded-xl border border-border bg-card p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="line-clamp-1 text-sm font-medium text-foreground">{clip.title}</h3>
                        <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                          inline playback
                        </p>
                      </div>
                      <button
                        onClick={handleGenerate}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-2.5 py-1 font-mono text-[11px] text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Regenerate
                      </button>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-border bg-black">
                      {clip.downloadUrl ? (
                        <ShadcnVideo src={clip.downloadUrl} className="h-full w-full" />
                      ) : (
                        <div
                          className="relative aspect-[9/16] w-full overflow-hidden"
                          style={{
                            background: `radial-gradient(circle at 30% 30%, oklch(0.45 0.18 ${clip.thumbnailHue}) 0%, oklch(0.18 0.04 ${clip.thumbnailHue + 20}) 60%, oklch(0.12 0.02 260) 100%)`,
                          }}
                        >
                          <div className="absolute inset-0 opacity-40 mix-blend-overlay shimmer" />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom bar with Generate button */}
      <div className="shrink-0 border-t border-border bg-background/60 px-6 py-4 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            {mode === "split"
              ? `split · up to ${count} clips`
              : `teaser`}
          </span>
          <Button
            onClick={handleGenerate}
            disabled={submitting || isProcessing}
            className="px-8 font-mono text-xs uppercase tracking-widest"
          >
            {submitting || isProcessing ? (
              <span className="flex items-center gap-2">
                <span className="pulse-dot inline-block h-1.5 w-1.5 rounded-full bg-primary-foreground" />
                Generating...
              </span>
            ) : (
              "Generate"
            )}
          </Button>
        </div>
      </div>

    </div>
  );
}
