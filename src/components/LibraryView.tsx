import { useMemo, useState, useEffect, useCallback } from "react";
import { Play, Globe, Lock, Zap, MessageSquare, RefreshCw, X, Youtube, Instagram, Share2, Download, Check, Loader2, Maximize2 } from "lucide-react";
import apiFetch, { BASE } from "@/lib/api";
import { type Reel } from "@/lib/mock-data";
import { useAuth } from "@/lib/auth-context";
import { Button } from "./ui/button";
import ShadcnVideo from "./ShadcnVideo";

type Props = {
  onOpen: (sessionId: string) => void;
  onUpdateReel: (sessionId: string, reel: Reel) => void;
};

type StatusFilter = "all" | "published" | "unpublished";
type OriginFilter = "all" | "prompt" | "autopilot" | "clipper" | "planner" | "worker";

function timeAgo(t: string | number | Date) {
  const date = typeof t === 'number' ? new Date(t) : new Date(t);
  const diff = Date.now() - date.getTime();
  const h = Math.floor(diff / 36e5);
  if (h < 1) return "just now";
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

type FlatReel = { reel: Reel; sessionId: string; sessionTitle: string; createdAt: string | number | Date };

export function LibraryView({ onOpen, onUpdateReel }: Props) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [origin, setOrigin] = useState<OriginFilter>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [publishingReel, setPublishingReel] = useState<FlatReel | null>(null);
  const [playingReel, setPlayingReel] = useState<FlatReel | null>(null);
  const [reels, setReels] = useState<FlatReel[]>([]);
  const { user } = useAuth();

  const fetchReels = useCallback(async () => {
    if (!user) return;
    setIsRefreshing(true);
    try {
      const resp = await apiFetch(`/api/reels?creatorId=${user.id}`);
      const body = await resp.json();
      const items = body.data?.items ?? body.items ?? [];
      
      const flat = items.map((r: any) => ({
        reel: {
          ...r,
          duration: r.duration || "0:15",
          thumbnailHue: parseInt(r.thumbnailHue) || 220,
          videoUrl: r.videoUrl?.startsWith('http') ? r.videoUrl : `${BASE}/api/reels/${r.id}/stream`
        },
        sessionId: r.sessionId || 'library',
        sessionTitle: r.sessionTitle || 'Direct Upload',
        createdAt: r.createdAt
      }));
      setReels(flat);
    } catch (e) {
      console.error("Failed to fetch library reels", e);
    } finally {
      setIsRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    void fetchReels();
  }, [fetchReels]);

  const filtered = useMemo(() => {
    return reels.filter((f) => {
      if (status === "published" && !f.reel.published) return false;
      if (status === "unpublished" && f.reel.published) return false;
      const o = f.reel.origin ?? "prompt";
      if (origin !== "all" && o !== origin) return false;
      return true;
    });
  }, [reels, status, origin]);

  const togglePublish = (f: FlatReel) => {
    if (!f.reel.published) {
      setPublishingReel(f);
    } else {
      const updatedReel = { ...f.reel, published: false };
      onUpdateReel(f.sessionId, updatedReel);
      // Local update
      setReels(prev => prev.map(item => item.reel.id === f.reel.id ? { ...item, reel: updatedReel } : item));
    }
  };

  const confirmPublish = async () => {
    if (publishingReel) {
      const updatedReel = { ...publishingReel.reel, published: true };
      await onUpdateReel(publishingReel.sessionId, updatedReel);
      // Local update
      setReels(prev => prev.map(item => item.reel.id === publishingReel.reel.id ? { ...item, reel: updatedReel } : item));
      setPublishingReel(null);
    }
  };

  const handleRefresh = () => {
    void fetchReels();
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-16 shrink-0 items-center border-b border-border px-6">
        <div className="flex flex-1 items-center justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Library</h1>
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              {reels.length} reels · {reels.filter((f) => f.reel.published).length} published
            </p>
          </div>
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="group flex items-center gap-2 rounded-lg border border-border bg-secondary/50 px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-all hover:border-primary/40 hover:text-primary disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin text-primary" : "group-hover:rotate-180 transition-transform duration-500"}`} />
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-6xl">
          {/* Filter bar */}
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <FilterGroup
              label="status"
              value={status}
              onChange={(v) => setStatus(v as StatusFilter)}
              options={[
                { v: "all", l: "All" },
                { v: "published", l: "Published" },
                { v: "unpublished", l: "Unpublished" },
              ]}
            />
            <div className="hidden h-6 w-px bg-border sm:block" />
            <FilterGroup
              label="origin"
              value={origin}
              onChange={(v) => setOrigin(v as OriginFilter)}
              options={[
                { v: "all", l: "All" },
                { v: "prompt", l: "Prompt" },
                { v: "planner", l: "Planner" },
                { v: "worker", l: "Worker" },
                { v: "clipper", l: "Clipper" },
                { v: "autopilot", l: "Autopilot" },
              ]}
            />
            <div className="ml-auto font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              {filtered.length} match
            </div>
          </div>

          {/* Reel grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((f) => {
              const r = f.reel;
              const o = r.origin ?? "prompt";
              return (
                <div
                  key={r.id}
                  className="card-hover fade-in group flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                >
                  {/* Thumbnail area */}
                  <div className="relative aspect-[9/16] w-full overflow-hidden border-b border-border bg-black/20">
                    <ShadcnVideo 
                      src={r.videoUrl} 
                      className="h-full w-full"
                    />
                    
                    {/* Maximize overlay */}
                    <button
                      onClick={() => setPlayingReel(f)}
                      className="absolute top-2 right-2 z-20 flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-black/40 backdrop-blur-md transition-all hover:scale-110 hover:border-primary opacity-0 group-hover:opacity-100"
                    >
                      <Maximize2 className="h-4 w-4 text-white" />
                    </button>

                    {/* Origin badge */}
                    <div className="absolute left-2 top-2 z-20">
                      <OriginBadge origin={o} />
                    </div>
                  </div>

                  {/* Body */}
                  <div className="flex flex-1 flex-col p-3">
                    <h3 className="line-clamp-1 text-sm font-medium">{r.title}</h3>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                      <span>{timeAgo(f.createdAt)}</span>
                      <span className="h-1 w-1 rounded-full bg-border" />
                      <span className="truncate normal-case tracking-normal">{f.sessionTitle}</span>
                    </div>

                    {/* Publish toggle */}
                    <div className="mt-3 flex items-center justify-between">
                      <button
                        onClick={() => togglePublish(f)}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] transition-all ${
                          r.published
                            ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/25"
                            : "border-border bg-secondary/60 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                        }`}
                      >
                        {r.published ? (
                          <>
                            <Globe className="h-3 w-3" />
                            Published
                          </>
                        ) : (
                          <>
                            <Lock className="h-3 w-3" />
                            Publish
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => onOpen(f.sessionId)}
                        className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground transition-colors hover:text-primary"
                      >
                        open →
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filtered.length === 0 && (
            <div className="py-20 text-center font-mono text-sm text-muted-foreground">
              {isRefreshing ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  <span>Fetching your media...</span>
                </div>
              ) : (
                reels.length === 0
                  ? "no reels found in your library."
                  : "no reels match these filters."
              )}
            </div>
          )}
        </div>
      </div>

      {/* Publish Modal */}
      {publishingReel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-background/60 backdrop-blur-xl" onClick={() => setPublishingReel(null)} />
          <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card shadow-2xl fade-in zoom-in">
            <div className="flex items-center justify-between border-b border-border p-4">
              <h2 className="font-mono text-sm font-bold uppercase tracking-widest text-foreground">Publish Reel</h2>
              <button onClick={() => setPublishingReel(null)} className="rounded-md p-1 hover:bg-secondary/80">
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            
            <div className="p-6">
              <div className="mb-6 flex gap-4">
                <div 
                  className="aspect-[9/16] w-20 shrink-0 rounded-lg border border-border"
                  style={{
                    background: `radial-gradient(circle at 30% 30%, oklch(0.45 0.18 ${publishingReel.reel.thumbnailHue}) 0%, oklch(0.18 0.04 ${publishingReel.reel.thumbnailHue + 20}) 60%)`,
                  }}
                />
                <div>
                  <h3 className="line-clamp-2 text-sm font-medium text-foreground">{publishingReel.reel.title}</h3>
                  <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{publishingReel.reel.duration} · {publishingReel.reel.origin}</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground mb-3">Select Platforms</p>
                <div className="grid grid-cols-2 gap-2">
                  <PublishOption icon={Youtube} label="YouTube Shorts" />
                  <PublishOption icon={Instagram} label="Insta/FB Reels" />
                  <PublishOption icon={Share2} label="TikTok" />
                  <PublishOption icon={Download} label="Local Storage" active />
                </div>
              </div>

              <div className="mt-8 flex items-center gap-3">
                <Button 
                  variant="outline" 
                  className="flex-1 font-mono text-[11px] uppercase tracking-widest"
                  onClick={() => setPublishingReel(null)}
                >
                  Cancel
                </Button>
                <Button 
                  className="flex-1 bg-primary text-primary-foreground font-mono text-[11px] uppercase tracking-widest shadow-[0_0_20px_rgba(var(--primary-rgb),0.3)]"
                  onClick={confirmPublish}
                >
                  Publish Now
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Video Player Modal */}
      {playingReel && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={() => setPlayingReel(null)} />
          <div className="relative h-full max-h-[90vh] aspect-[9/16] overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl fade-in zoom-in group/player">
            <button 
              onClick={() => setPlayingReel(null)} 
              className="absolute right-4 top-4 z-20 rounded-full bg-black/50 p-2 text-white/70 backdrop-blur-md transition-all hover:bg-black/80 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <ShadcnVideo
              src={playingReel.reel.videoUrl}
              className="h-full w-full"
            />

            <div className="absolute bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-black/80 to-transparent pointer-events-none opacity-0 group-hover/player:opacity-100 transition-opacity z-10">
               <h2 className="text-white font-medium text-lg mb-1">{playingReel.reel.title}</h2>
               <p className="text-white/60 font-mono text-xs uppercase tracking-widest">{playingReel.sessionTitle}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function OriginBadge({ origin }: { origin: string }) {
  const config: Record<string, { icon: any; color: string; label: string }> = {
    autopilot: { icon: Zap, color: "text-primary border-primary/40 bg-primary/10", label: "Autopilot" },
    planner: { icon: Check, color: "text-blue-400 border-blue-400/40 bg-blue-400/10", label: "Planner" },
    worker: { icon: Zap, color: "text-amber-400 border-amber-400/40 bg-amber-400/10", label: "Worker" },
    clipper: { icon: Play, color: "text-emerald-400 border-emerald-400/40 bg-emerald-400/10", label: "Clipper" },
    prompt: { icon: MessageSquare, color: "text-white/80 border-white/15 bg-black/50", label: "Prompt" },
  };

  const c = config[origin] || config.prompt;
  const Icon = c.icon;

  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest backdrop-blur ${c.color}`}>
      <Icon className="h-2.5 w-2.5" />
      {c.label}
    </span>
  );
}

function PublishOption({ icon: Icon, label, active }: { icon: any; label: string; active?: boolean }) {
  return (
    <button className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-all ${
      active 
        ? "border-primary/50 bg-primary/10 text-foreground" 
        : "border-border bg-secondary/20 text-muted-foreground hover:border-primary/30 hover:bg-secondary/40"
    }`}>
      <Icon className={`h-4 w-4 ${active ? "text-primary" : ""}`} />
      <span className="font-mono text-[10px] uppercase tracking-widest">{label}</span>
    </button>
  );
}

function FilterGroup({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { v: string; l: string }[];
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
        {options.map((o) => (
          <button
            key={o.v}
            onClick={() => onChange(o.v)}
            className={`rounded-md px-2.5 py-1 font-mono text-[11px] uppercase tracking-widest transition-all ${
              value === o.v
                ? "bg-primary text-primary-foreground shadow-[0_4px_20px_-4px_var(--glow)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}
