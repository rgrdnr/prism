'use client';

/**
 * Fork: plays a TV favorite inside Prism, so it works on an iPad locked in
 * Guided Access (which can't hand off to VLC or Channels). The server relays
 * the channel as HLS (/api/tv/stream/[id]/index.m3u8): Safari plays that
 * natively, other browsers through hls.js.
 */

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, Tv, VolumeX } from 'lucide-react';
import type Hls from 'hls.js';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageWrapper } from '@/components/layout/PageWrapper';
import { SubpageHeader } from '@/components/layout/SubpageHeader';
import { useTimeFormat } from '@/components/providers';
import { formatDisplayTimeRange } from '@/lib/utils/timeFormat';
import { useTvGuide } from '../../useTvGuide';

type Status = 'starting' | 'playing' | 'error';

function useHlsPlayer(id: string, attempt: number) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [status, setStatus] = React.useState<Status>('starting');
  const [error, setError] = React.useState<string | null>(null);
  const [muted, setMuted] = React.useState(false);

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let hls: Hls | null = null;
    const src = `/api/tv/stream/${encodeURIComponent(id)}/index.m3u8`;
    setStatus('starting');
    setError(null);

    const fail = (message: string) => {
      if (cancelled) return;
      setError(message);
      setStatus('error');
    };

    const play = async () => {
      try {
        video.muted = false;
        await video.play();
        setMuted(false);
      } catch {
        // Autoplay with sound was refused: start muted and offer the sound button.
        video.muted = true;
        setMuted(true);
        await video.play().catch(() => {});
      }
    };

    const onPlaying = () => { if (!cancelled) setStatus('playing'); };
    video.addEventListener('playing', onPlaying);

    (async () => {
      // Ask for the playlist first: it starts the channel on the server and,
      // unlike the video element, tells us why if it can't.
      try {
        const res = await fetch(src, { cache: 'no-store' });
        if (!res.ok) {
          const body = await res.json().catch(() => null) as { error?: string } | null;
          return fail(body?.error || "Couldn't start the channel");
        }
      } catch {
        return fail("Can't reach Prism");
      }
      if (cancelled) return;

      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = src;
        video.addEventListener('error', () => fail('The channel stopped playing'), { once: true });
        void play();
        return;
      }

      const { default: HlsCtor } = await import('hls.js');
      if (cancelled) return;
      if (!HlsCtor.isSupported()) return fail("This browser can't play live TV");
      hls = new HlsCtor({ liveSyncDurationCount: 3, lowLatencyMode: false });
      hls.on(HlsCtor.Events.ERROR, (_e, data) => {
        if (data.fatal) fail('The channel stopped playing');
      });
      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => { void play(); });
      hls.loadSource(src);
      hls.attachMedia(video);
    })();

    return () => {
      cancelled = true;
      video.removeEventListener('playing', onPlaying);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    };
  }, [id, attempt]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    if (video.paused) void video.play().catch(() => {});
  };

  return { videoRef, status, error, muted, toggleMute };
}

export function TvWatchView({ id }: { id: string }) {
  const router = useRouter();
  const { timeFormat, displayTimezone } = useTimeFormat();
  const { channels } = useTvGuide();
  const channel = channels.find((c) => c.id === id);
  const [retry, setRetry] = React.useState(0);
  const { videoRef, status, error, muted, toggleMute } = useHlsPlayer(id, retry);

  return (
    <PageWrapper>
      <div className="flex h-screen flex-col">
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
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-black">
            <video
              ref={videoRef}
              className="h-full w-full object-contain"
              playsInline
              autoPlay
              controls={status === 'playing'}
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
                <Button variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>Try again</Button>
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
                  onClick={() => router.replace(`/tv/watch/${c.id}`)}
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
