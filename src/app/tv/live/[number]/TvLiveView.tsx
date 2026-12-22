'use client';

/**
 * Fork: plays a TVNow channel inside Prism. The stream comes from Channels DVR
 * through /api/tvnow/hls/<number>/ (already H.264/AAC, so nothing to convert
 * here). Same player as TV favorites: own controls, full screen that works in
 * Guided Access, screen held awake while playing. Channel up/down and a strip
 * of the section's channels switch without leaving the page.
 */

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageWrapper } from '@/components/layout/PageWrapper';
import { SubpageHeader } from '@/components/layout/SubpageHeader';
import { useTimeFormat } from '@/components/providers';
import { formatDisplayTimeRange } from '@/lib/utils/timeFormat';
import { CONTROLS_HIDE_MS, useFullscreen, useHlsPlayer } from '@/lib/tv/player';
import { currentOf, nextOf, pushRecent, useTvNow } from '../../useTvNow';

const iconBtn = 'text-white hover:bg-white/20 hover:text-white';

export function TvLiveView({ number }: { number: number }) {
  const router = useRouter();
  const { timeFormat, displayTimezone } = useTimeFormat();
  const { channels, now } = useTvNow();
  const index = channels.findIndex((c) => c.number === number);
  const channel = index >= 0 ? channels[index] : undefined;
  const [retry, setRetry] = React.useState(0);
  const src = `/api/tvnow/hls/${number}/master.m3u8?vcodec=h264&acodec=aac`;
  const { videoRef, status, error, muted, paused, toggleMute, togglePause } = useHlsPlayer(src, retry);
  const playerRef = React.useRef<HTMLDivElement>(null);
  const { full, toggle: toggleFull, exit: exitFull } = useFullscreen(playerRef);

  React.useEffect(() => {
    if (status === 'playing') pushRecent(number);
  }, [status, number]);

  const [controlsShown, setControlsShown] = React.useState(true);
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleHide = React.useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControlsShown(false), CONTROLS_HIDE_MS);
  }, []);
  const showControls = () => {
    setControlsShown(true);
    if (full) scheduleHide();
  };
  React.useEffect(() => {
    if (full) scheduleHide();
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [full, scheduleHide]);
  const controlsVisible = !full || controlsShown;

  const switchTo = (n: number) => {
    if (n !== number) router.replace(`/tv/live/${n}`);
  };
  const step = (by: number) => {
    if (channels.length === 0 || index < 0) return;
    const target = channels[(index + by + channels.length) % channels.length];
    if (target) switchTo(target.number);
  };

  const cur = channel ? currentOf(channel, now) : null;
  const next = channel ? nextOf(channel, now) : null;
  const strip = channel ? channels.filter((c) => c.section === channel.section) : [];

  return (
    <PageWrapper>
      <div className="flex h-page flex-col">
        <SubpageHeader
          icon={<Tv className="h-5 w-5" />}
          title={channel ? `${channel.number} · ${channel.name}` : 'Live TV'}
          actions={
            <Button variant="ghost" size="sm" asChild>
              <Link href="/tv"><ArrowLeft className="mr-1 h-4 w-4" />Live TV</Link>
            </Button>
          }
        />

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <div
            ref={playerRef}
            onPointerDown={showControls}
            className={cn(
              'relative min-h-0 flex-1 overflow-hidden bg-black',
              full ? 'fixed inset-0 z-[1000] rounded-none' : 'rounded-lg'
            )}
            data-tv-player
            data-fullscreen={full || undefined}
          >
            <video
              ref={videoRef}
              className="h-full w-full object-contain"
              playsInline
              autoPlay
              onDoubleClick={toggleFull}
            />

            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80">
                <Loader2 className="h-8 w-8 animate-spin" />
                <span className="text-sm">Tuning {channel?.name ?? 'the channel'}…</span>
              </div>
            )}

            {status === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white/90">
                <Tv className="h-8 w-8" />
                <p className="text-sm">{error}</p>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>Try again</Button>
                  {full && <Button variant="secondary" size="sm" onClick={exitFull}>Exit full screen</Button>}
                </div>
              </div>
            )}

            {status === 'playing' && muted && (
              <Button variant="secondary" className="absolute left-1/2 top-4 -translate-x-1/2" onClick={toggleMute}>
                <VolumeX className="mr-2 h-4 w-4" />Tap for sound
              </Button>
            )}

            {status !== 'starting' && (
              <div
                className={cn(
                  'absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 to-transparent p-3 transition-opacity duration-300',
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
                {full && channel && (
                  <span className="min-w-0 flex-1 truncate text-sm text-white/90">
                    {channel.number} · {channel.name}{cur ? ` · ${cur.title}` : ''}
                  </span>
                )}
                <Button variant="ghost" size="icon" className={cn('ml-auto', iconBtn)} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'}>
                  {full ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
                </Button>
              </div>
            )}
          </div>

          {cur && (
            <div className="shrink-0 px-1">
              <div className="truncate text-sm font-semibold">
                {cur.title}{cur.subtitle && <span className="font-normal text-muted-foreground"> · {cur.subtitle}</span>}
              </div>
              <div className="text-xs text-muted-foreground">
                {formatDisplayTimeRange(new Date(cur.start), new Date(cur.end), timeFormat, displayTimezone)}
                {next && <> · Next: {next.title}</>}
              </div>
            </div>
          )}

          {strip.length > 1 && (
            <div className="flex shrink-0 gap-2 overflow-x-auto pb-1" role="list" aria-label={`${channel?.section ?? ''} channels`}>
              {strip.map((c) => (
                <button
                  key={c.number}
                  type="button"
                  role="listitem"
                  onClick={() => switchTo(c.number)}
                  aria-current={c.number === number}
                  className={cn(
                    'flex w-20 shrink-0 flex-col items-center gap-1 rounded-lg p-2 text-center transition-colors',
                    c.number === number ? 'bg-primary/15 ring-1 ring-primary' : 'bg-muted/50 hover:bg-muted'
                  )}
                >
                  {c.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.logoUrl} alt="" loading="lazy" className="h-8 w-8 rounded object-contain" />
                  ) : (
                    <Tv className="h-8 w-8 text-muted-foreground" />
                  )}
                  <span className="w-full truncate text-3xs">{c.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </PageWrapper>
  );
}
