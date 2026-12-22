'use client';

/**
 * Fork: plays a TV favorite inside Prism, so it works on an iPad locked in
 * Guided Access (which can't hand off to VLC or Channels). The server relays
 * the channel as HLS (/api/tv/stream/[id]/index.m3u8): Safari plays that
 * natively, other browsers through hls.js.
 *
 * - While a channel plays, the screen is held awake (no screensaver, Away
 *   Mode or redirect home); pausing, an error or leaving lets it idle again.
 * - The browser's own video controls are off: on an iPad in Guided Access or
 *   an installed app their full-screen button does nothing. Full screen here
 *   asks the browser for full screen on the player and, whatever it answers,
 *   also fills the window with the player above the header and dock, so it
 *   always works.
 */

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Maximize, Minimize, Pause, Play, Tv, Volume2, VolumeX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageWrapper } from '@/components/layout/PageWrapper';
import { SubpageHeader } from '@/components/layout/SubpageHeader';
import { useTimeFormat } from '@/components/providers';
import { formatDisplayTimeRange } from '@/lib/utils/timeFormat';
import { CONTROLS_HIDE_MS, useFullscreen, useHlsPlayer } from '@/lib/tv/player';
import { useTvGuide } from '../../useTvGuide';

export function TvWatchView({ id }: { id: string }) {
  const router = useRouter();
  const { timeFormat, displayTimezone } = useTimeFormat();
  const { channels } = useTvGuide();
  const channel = channels.find((c) => c.id === id);
  const [retry, setRetry] = React.useState(0);
  const { videoRef, status, error, muted, paused, toggleMute, togglePause } = useHlsPlayer(`/api/tv/stream/${encodeURIComponent(id)}/index.m3u8`, retry);
  const playerRef = React.useRef<HTMLDivElement>(null);
  const { full, toggle: toggleFull, exit: exitFull } = useFullscreen(playerRef);

  // In full screen the controls hide after a moment; a tap brings them back.
  // Outside full screen they always show.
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

  const switchTo = (next: string) => {
    if (next !== id) router.replace(`/tv/watch/${next}`);
  };

  return (
    <PageWrapper>
      <div className="flex h-page flex-col">
        <SubpageHeader
          icon={<Tv className="h-5 w-5" />}
          title={channel?.channelName ?? 'Watch TV'}
          actions={
            <Button variant="ghost" size="sm" asChild>
              <Link href="/tv"><ArrowLeft className="mr-1 h-4 w-4" />Guide</Link>
            </Button>
          }
        />

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <div
            ref={playerRef}
            onPointerDown={showControls}
            className={cn(
              'relative min-h-0 flex-1 overflow-hidden bg-black',
              // Above the header and the dock (z-40), whether or not the browser granted full screen.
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
                <span className="text-sm">Tuning {channel?.channelName ?? 'the channel'}…</span>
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
              <Button
                variant="secondary"
                className="absolute left-1/2 top-4 -translate-x-1/2"
                onClick={toggleMute}
              >
                <VolumeX className="mr-2 h-4 w-4" />Tap for sound
              </Button>
            )}

            {status === 'playing' && (
              <div
                className={cn(
                  'absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/70 to-transparent p-3 transition-opacity duration-300',
                  full && 'pb-[max(0.75rem,env(safe-area-inset-bottom))]',
                  controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
                )}
                data-tv-controls
              >
                <Button variant="ghost" size="icon" className="text-white hover:bg-white/20 hover:text-white" onClick={togglePause} aria-label={paused ? 'Play' : 'Pause'}>
                  {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </Button>
                <Button variant="ghost" size="icon" className="text-white hover:bg-white/20 hover:text-white" onClick={toggleMute} aria-label={muted ? 'Sound on' : 'Sound off'}>
                  {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
                </Button>
                {full && channel && (
                  <span className="min-w-0 flex-1 truncate text-sm text-white/90">
                    {channel.channelName}{channel.current ? ` · ${channel.current.title}` : ''}
                  </span>
                )}
                <Button variant="ghost" size="icon" className="ml-auto text-white hover:bg-white/20 hover:text-white" onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'}>
                  {full ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
                </Button>
              </div>
            )}
          </div>

          {channel?.current && (
            <div className="shrink-0 px-1">
              <div className="truncate text-sm font-semibold">{channel.current.title}</div>
              <div className="text-xs text-muted-foreground">
                {formatDisplayTimeRange(new Date(channel.current.start), new Date(channel.current.end), timeFormat, displayTimezone)}
                {channel.next && <> · Next: {channel.next.title}</>}
              </div>
            </div>
          )}

          {channels.length > 1 && (
            <div className="flex shrink-0 gap-2 overflow-x-auto pb-1" role="list" aria-label="Other channels">
              {channels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="listitem"
                  onClick={() => switchTo(c.id)}
                  aria-current={c.id === id}
                  className={cn(
                    'flex w-20 shrink-0 flex-col items-center gap-1 rounded-lg p-2 text-center transition-colors',
                    c.id === id ? 'bg-primary/15 ring-1 ring-primary' : 'bg-muted/50 hover:bg-muted'
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.logoUrl} alt="" className="h-8 w-8 rounded object-contain" />
                  <span className="w-full truncate text-3xs">{c.channelName}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </PageWrapper>
  );
}
