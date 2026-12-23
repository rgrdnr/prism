'use client';

/**
 * Fork: the app-wide TVNow player (see src/lib/tv/TvPlayerContext.tsx).
 *
 * Page mode: over the channel page's video area, with the full controls —
 * play/pause, sound, captions, feed picker, channel up/down, mini player,
 * picture in picture (where the browser allows it) and full screen.
 * Mini mode: a small video in a corner of every page; drag it to another
 * corner, tap it for its controls (back to the channel, pause, sound, close).
 */

import * as React from 'react';
import { useRouter } from 'next/navigation';
import {
  Captions,
  CaptionsOff,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  Maximize,
  Maximize2,
  Minimize,
  Minimize2,
  Pause,
  PictureInPicture2,
  Play,
  Tv,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PAGE_DOCK_ROOM } from '@/components/layout/AppShell';
import { CONTROLS_HIDE_MS, useFullscreen, useHlsPlayer } from '@/lib/tv/player';
import { useTvPlayer } from '@/lib/tv/TvPlayerContext';
import { currentOf, pushRecent, useTvNow } from '@/app/tv/useTvNow';

const iconBtn = 'text-white hover:bg-white/20 hover:text-white';

interface Feed { id: number; source: string; name: string; group: string }

type Corner = 'br' | 'bl' | 'tr' | 'tl';
const CORNER_KEY = 'prism.tv.miniCorner';

function readCorner(): Corner {
  try {
    const v = window.localStorage.getItem(CORNER_KEY);
    return v === 'bl' || v === 'tr' || v === 'tl' ? v : 'br';
  } catch {
    return 'br';
  }
}

const cornerStyle = (c: Corner): React.CSSProperties => ({
  ...(c[0] === 'b' ? { bottom: `calc(${PAGE_DOCK_ROOM} + 0.25rem)` } : { top: 'calc(env(safe-area-inset-top, 0px) + 0.75rem)' }),
  ...(c[1] === 'r' ? { right: '0.75rem' } : { left: '0.75rem' }),
});

type PipVideo = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
};

function pipSupported(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  const v = video as PipVideo;
  return (typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled)
    || (typeof v.webkitSupportsPresentationMode === 'function' && v.webkitSupportsPresentationMode('picture-in-picture'));
}

function togglePip(video: HTMLVideoElement | null): void {
  if (!video) return;
  const v = video as PipVideo;
  if (document.pictureInPictureElement) {
    void document.exitPictureInPicture().catch(() => {});
  } else if (typeof video.requestPictureInPicture === 'function' && document.pictureInPictureEnabled) {
    void video.requestPictureInPicture().catch(() => {});
  } else if (typeof v.webkitSetPresentationMode === 'function') {
    v.webkitSetPresentationMode(v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
  }
}

export function TvNowPlayer() {
  const router = useRouter();
  const { session, mode, anchor, setFeed, minimize, close } = useTvPlayer();
  const { channels, now } = useTvNow();
  const number = session?.number ?? 0;
  const feed = session?.feed ?? null;
  const index = channels.findIndex((c) => c.number === number);
  const channel = index >= 0 ? channels[index] : undefined;
  const [retry, setRetry] = React.useState(0);

  const src = feed
    ? `/api/tvnow/feed/${number}/${feed}/master.m3u8`
    : `/api/tvnow/hls/${number}/master.m3u8?vcodec=h264&acodec=aac`;
  const {
    videoRef, status, error, muted, paused, toggleMute, togglePause,
    captionsOn, captionsAvailable, toggleCaptions,
  } = useHlsPlayer(src, retry);
  const boxRef = React.useRef<HTMLDivElement>(null);
  const { full, toggle: toggleFull, exit: exitFull } = useFullscreen(boxRef);
  const mini = mode === 'mini' && !full;

  React.useEffect(() => {
    if (status === 'playing' && number) pushRecent(number);
  }, [status, number]);

  // Page mode: sit exactly over the page's video area.
  const [anchorRect, setRect] = React.useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const rect = mode === 'page' && anchor ? anchorRect : null;
  React.useLayoutEffect(() => {
    if (mode !== 'page' || !anchor) return;
    const update = () => {
      const r = anchor.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(anchor);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [mode, anchor]);

  // Controls: always up on the page; after a tap for a few seconds full screen and in the mini player.
  const [controlsShown, setControlsShown] = React.useState(true);
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleHide = React.useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControlsShown(false), CONTROLS_HIDE_MS);
  }, []);
  const autoHide = full || mini;
  React.useEffect(() => {
    if (autoHide) scheduleHide();
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [autoHide, scheduleHide]);
  const showControls = () => {
    setControlsShown(true);
    if (autoHide) scheduleHide();
  };
  const controlsVisible = !autoHide || controlsShown;

  // Feed picker
  // Kept per channel, so changing channel closes the picker and forgets the old list.
  const [feedsOpenFor, setFeedsOpenFor] = React.useState<number | null>(null);
  const [feedList, setFeedList] = React.useState<{ number: number; feeds: Feed[] | null; error: string | null } | null>(null);
  const feedsOpen = feedsOpenFor === number;
  const feeds = feedList?.number === number ? feedList.feeds : null;
  const feedsError = feedList?.number === number ? feedList.error : null;
  const setFeedsOpen = (open: boolean | ((o: boolean) => boolean)) => {
    const next = typeof open === 'function' ? open(feedsOpen) : open;
    setFeedsOpenFor(next ? number : null);
  };
  React.useEffect(() => {
    if (!feedsOpen || feeds) return;
    let cancelled = false;
    fetch(`/api/tvnow/feeds/${number}`, { cache: 'no-store' })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { feeds?: Feed[]; error?: string };
        if (cancelled) return;
        setFeedList(res.ok
          ? { number, feeds: body.feeds ?? [], error: null }
          : { number, feeds: null, error: body.error || "Couldn't load the feeds" });
      })
      .catch(() => { if (!cancelled) setFeedList({ number, feeds: null, error: "Can't reach Prism" }); });
    return () => { cancelled = true; };
  }, [feedsOpen, feeds, number]);
  const pickFeed = (id: number | null) => {
    setFeedsOpen(false);
    setFeed(id);
    setRetry((n) => n + 1);
  };
  const feedLabel = feed && feeds ? feeds.find((f) => f.id === feed) : undefined;

  // Mini player: drag to a corner, tap for controls.
  // Client-only component (loaded with ssr: false), so localStorage is there on first render.
  const [corner, setCorner] = React.useState<Corner>(readCorner);
  const drag = React.useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [dragOffset, setDragOffset] = React.useState<{ x: number; y: number } | null>(null);
  const onMiniDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMiniMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) > 8) d.moved = true;
    if (d.moved) setDragOffset({ x: dx, y: dy });
  };
  const onMiniUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragOffset(null);
    if (!d) return;
    if (!d.moved) { showControls(); return; }
    const next: Corner = `${e.clientY > window.innerHeight / 2 ? 'b' : 't'}${e.clientX > window.innerWidth / 2 ? 'r' : 'l'}` as Corner;
    setCorner(next);
    try { window.localStorage.setItem(CORNER_KEY, next); } catch { /* private mode */ }
  };

  const goToChannel = (n: number) => router.push(`/tv/live/${n}`);
  const step = (by: number) => {
    if (channels.length === 0 || index < 0) return;
    const target = channels[(index + by + channels.length) % channels.length];
    if (target) router.replace(`/tv/live/${target.number}`);
  };
  const toMini = () => {
    if (full) exitFull();
    minimize();
    router.push('/');
  };

  const [canPip, setCanPip] = React.useState(false);
  React.useEffect(() => { setCanPip(pipSupported(videoRef.current)); }, [videoRef, status]);

  const cur = channel ? currentOf(channel, now) : null;

  // Where the box goes
  let boxClass: string;
  let boxStyle: React.CSSProperties | undefined;
  if (full) {
    boxClass = 'fixed inset-0 z-[1000] rounded-none';
  } else if (mini) {
    boxClass = 'fixed z-[45] aspect-video w-[min(22rem,55vw)] rounded-xl shadow-2xl ring-1 ring-white/15 touch-none';
    boxStyle = {
      ...cornerStyle(corner),
      ...(dragOffset ? { transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` } : {}),
    };
  } else if (rect) {
    boxClass = 'fixed z-[30] rounded-lg';
    boxStyle = { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
  } else {
    // Page mode before the page has laid out (or between pages): keep playing, out of sight.
    boxClass = 'pointer-events-none fixed left-0 top-0 z-[30] h-px w-px opacity-0';
  }

  return (
    <div
      ref={boxRef}
      className={cn('overflow-hidden bg-black', boxClass)}
      style={boxStyle}
      onPointerDown={mini ? onMiniDown : showControls}
      onPointerMove={mini ? onMiniMove : undefined}
      onPointerUp={mini ? onMiniUp : undefined}
      data-tv-player
      data-tv-mode={full ? 'full' : mode}
    >
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        playsInline
        autoPlay
        onDoubleClick={mini ? undefined : toggleFull}
      />

      {status === 'starting' && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80">
          <Loader2 className={mini ? 'h-6 w-6 animate-spin' : 'h-8 w-8 animate-spin'} />
          {!mini && <span className="text-sm">Tuning {channel?.name ?? 'the channel'}{feedLabel ? ` (${feedLabel.source})` : ''}…</span>}
        </div>
      )}

      {status === 'error' && !mini && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white/90">
          <Tv className="h-8 w-8" />
          <p className="text-sm">{error}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>Try again</Button>
            <Button variant="secondary" size="sm" onClick={() => setFeedsOpen(true)}>Try another feed</Button>
            {full && <Button variant="secondary" size="sm" onClick={exitFull}>Exit full screen</Button>}
          </div>
        </div>
      )}
      {status === 'error' && mini && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-2 text-center text-xs text-white/90">
          {error}
        </div>
      )}

      {status === 'playing' && muted && !mini && (
        <Button variant="secondary" className="absolute left-1/2 top-4 -translate-x-1/2" onClick={toggleMute}>
          <VolumeX className="mr-2 h-4 w-4" />Tap for sound
        </Button>
      )}

      {/* Mini player controls */}
      {mini && (
        <div
          className={cn(
            'absolute inset-0 flex flex-col justify-between bg-black/40 p-1 transition-opacity duration-300',
            controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
          )}
        >
          <div className="flex items-center gap-1">
            <span className="min-w-0 flex-1 truncate px-1 text-xs font-medium text-white">
              {channel ? `${channel.number} · ${channel.name}` : ''}
            </span>
            <Button variant="ghost" size="icon" className={cn('h-8 w-8', iconBtn)} onClick={close} aria-label="Stop watching">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="flex items-center justify-center gap-2">
            {status === 'playing' && (
              <Button variant="ghost" size="icon" className={iconBtn} onClick={togglePause} aria-label={paused ? 'Play' : 'Pause'}>
                {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
              </Button>
            )}
            <Button variant="ghost" size="icon" className={iconBtn} onClick={() => goToChannel(number)} aria-label="Back to the channel">
              <Maximize2 className="h-5 w-5" />
            </Button>
          </div>
          <div className="flex items-center justify-between">
            <Button variant="ghost" size="icon" className={cn('h-8 w-8', iconBtn)} onClick={toggleMute} aria-label={muted ? 'Sound on' : 'Sound off'}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </Button>
            {captionsAvailable && (
              <Button variant="ghost" size="icon" className={cn('h-8 w-8', iconBtn)} onClick={toggleCaptions} aria-label={captionsOn ? 'Captions off' : 'Captions on'}>
                {captionsOn ? <Captions className="h-4 w-4" /> : <CaptionsOff className="h-4 w-4" />}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Feed picker */}
      {feedsOpen && !mini && (
        <div className="absolute bottom-16 right-3 z-10 max-h-[70%] w-[min(22rem,90%)] overflow-y-auto rounded-lg bg-black/90 p-1 text-sm text-white shadow-xl ring-1 ring-white/15" role="menu" aria-label="Feeds">
          <div className="flex items-center justify-between px-2 py-1.5 text-xs uppercase tracking-wide text-white/60">
            Feeds
            <button type="button" className="rounded p-1 hover:bg-white/15" onClick={() => setFeedsOpen(false)} aria-label="Close feeds">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <FeedRow selected={feed === null} onClick={() => pickFeed(null)} title="Automatic" detail="Channels DVR picks the feed" />
          {feedsError && <div className="px-2 py-2 text-white/70">{feedsError}</div>}
          {!feeds && !feedsError && <div className="flex items-center gap-2 px-2 py-2 text-white/70"><Loader2 className="h-4 w-4 animate-spin" />Loading…</div>}
          {feeds?.map((f) => (
            <FeedRow key={f.id} selected={feed === f.id} onClick={() => pickFeed(f.id)} title={`${f.source} · ${f.name}`} detail={f.group} />
          ))}
        </div>
      )}

      {/* Page and full-screen controls */}
      {!mini && status !== 'starting' && (
        <div
          className={cn(
            'absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/70 to-transparent p-3 transition-opacity duration-300',
            full && 'pb-[max(0.75rem,env(safe-area-inset-bottom))]',
            controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
          )}
          data-tv-controls
        >
          {status === 'playing' && (
            <>
              <Button variant="ghost" size="icon" className={iconBtn} onClick={togglePause} aria-label={paused ? 'Play' : 'Pause'}>
                {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
              </Button>
              <Button variant="ghost" size="icon" className={iconBtn} onClick={toggleMute} aria-label={muted ? 'Sound on' : 'Sound off'}>
                {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </Button>
            </>
          )}
          <Button variant="ghost" size="icon" className={iconBtn} onClick={() => step(-1)} aria-label="Channel down">
            <ChevronDown className="h-5 w-5" />
          </Button>
          <Button variant="ghost" size="icon" className={iconBtn} onClick={() => step(1)} aria-label="Channel up">
            <ChevronUp className="h-5 w-5" />
          </Button>
          <span className="min-w-0 flex-1 truncate px-1 text-sm text-white/90">
            {full && channel ? `${channel.number} · ${channel.name}${cur ? ` · ${cur.title}` : ''}` : ''}
            {feedLabel ? `${full ? ' · ' : ''}${feedLabel.source} feed` : ''}
          </span>
          {status === 'playing' && (
            <Button
              variant="ghost"
              size="icon"
              className={cn(iconBtn, !captionsAvailable && 'opacity-40')}
              onClick={toggleCaptions}
              aria-label={captionsOn ? 'Captions off' : 'Captions on'}
              aria-pressed={captionsOn}
              title={captionsAvailable ? undefined : 'No captions found on this channel yet'}
            >
              {captionsOn ? <Captions className="h-5 w-5" /> : <CaptionsOff className="h-5 w-5" />}
            </Button>
          )}
          <Button variant="ghost" size="icon" className={iconBtn} onClick={() => setFeedsOpen((o) => !o)} aria-label="Feeds" aria-expanded={feedsOpen}>
            <Layers className="h-5 w-5" />
          </Button>
          {canPip && status === 'playing' && (
            <Button variant="ghost" size="icon" className={iconBtn} onClick={() => togglePip(videoRef.current)} aria-label="Picture in picture">
              <PictureInPicture2 className="h-5 w-5" />
            </Button>
          )}
          <Button variant="ghost" size="icon" className={iconBtn} onClick={toMini} aria-label="Mini player">
            <Minimize2 className="h-5 w-5" />
          </Button>
          <Button variant="ghost" size="icon" className={iconBtn} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'}>
            {full ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
          </Button>
        </div>
      )}
    </div>
  );
}

function FeedRow({ selected, onClick, title, detail }: { selected: boolean; onClick: () => void; title: string; detail: string }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onClick}
      className={cn('flex w-full items-start gap-2 rounded px-2 py-1.5 text-left hover:bg-white/15', selected && 'bg-white/10')}
    >
      <Check className={cn('mt-0.5 h-4 w-4 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
      <span className="min-w-0">
        <span className="block truncate">{title}</span>
        <span className="block truncate text-xs text-white/60">{detail}</span>
      </span>
    </button>
  );
}
