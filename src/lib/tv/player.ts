'use client';

/**
 * Fork: shared pieces of Prism's in-app TV players (TV favorites and TVNow).
 *
 * - useHlsPlayer plays an HLS URL: Safari natively, other browsers through
 *   hls.js. It asks for the playlist first (that starts the channel and tells
 *   us why if it can't), falls back to muted when autoplay with sound is
 *   refused, and holds the screen awake only while video is playing. It
 *   also finds the channel's closed captions (CEA-608 inside the video) and
 *   turns them on or off; the choice is remembered on this device.
 * - useFullscreen asks the browser for real full screen and, whatever it
 *   answers, also reports "full" so the page can fill the window: on an iPad in
 *   Guided Access or an installed app the browser refuses.
 */

import * as React from 'react';
import type Hls from 'hls.js';
import { holdAwake } from '@/lib/hooks/stayAwake';

export type PlayerStatus = 'starting' | 'playing' | 'error';

/** How long the controls stay up after a tap while full screen. */
export const CONTROLS_HIDE_MS = 3000;

const CAPTIONS_KEY = 'prism.tv.captions';

function captionTracks(video: HTMLVideoElement): TextTrack[] {
  return Array.from(video.textTracks).filter((t) => t.kind === 'captions' || t.kind === 'subtitles');
}

/** Shows the first caption track (or none) and hides the rest. */
function applyCaptions(video: HTMLVideoElement, on: boolean): boolean {
  const tracks = captionTracks(video);
  tracks.forEach((t, i) => { t.mode = on && i === 0 ? 'showing' : 'hidden'; });
  return tracks.length > 0;
}

function storedCaptions(): boolean {
  try { return window.localStorage.getItem(CAPTIONS_KEY) === 'on'; } catch { return false; }
}

export function useHlsPlayer(src: string, attempt: number) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const [status, setStatus] = React.useState<PlayerStatus>('starting');
  const [error, setError] = React.useState<string | null>(null);
  const [muted, setMuted] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const [captionsOn, setCaptionsOn] = React.useState(false);
  const [captionsAvailable, setCaptionsAvailable] = React.useState(false);
  const captionsWanted = React.useRef(false);

  React.useEffect(() => {
    captionsWanted.current = storedCaptions();
    setCaptionsOn(captionsWanted.current);
  }, []);

  // Caption tracks show up a little after playback starts (hls.js adds them
  // when it first meets caption data); keep applying the choice as they do.
  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setCaptionsAvailable(false);
    const sync = () => setCaptionsAvailable(applyCaptions(video, captionsWanted.current));
    video.textTracks.addEventListener('addtrack', sync);
    video.textTracks.addEventListener('removetrack', sync);
    const poll = setInterval(sync, 2000);
    return () => {
      video.textTracks.removeEventListener('addtrack', sync);
      video.textTracks.removeEventListener('removetrack', sync);
      clearInterval(poll);
    };
  }, [src, attempt]);

  React.useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let hls: Hls | null = null;
    let release: (() => void) | null = null;
    setStatus('starting');
    setError(null);

    const stayAwake = (on: boolean) => {
      if (on && !release) release = holdAwake();
      if (!on && release) { release(); release = null; }
    };

    const fail = (message: string) => {
      if (cancelled) return;
      stayAwake(false);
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

    const onPlaying = () => {
      if (cancelled) return;
      setStatus('playing');
      setPaused(false);
      stayAwake(true);
    };
    const onPause = () => {
      setPaused(true);
      stayAwake(false);
    };
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);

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
      hls = new HlsCtor({ liveSyncDurationCount: 3, lowLatencyMode: false, enableCEA708Captions: true });
      hls.on(HlsCtor.Events.ERROR, (_e, data) => {
        if (data.fatal) fail('The channel stopped playing');
      });
      hls.on(HlsCtor.Events.MANIFEST_PARSED, () => { void play(); });
      hls.loadSource(src);
      hls.attachMedia(video);
    })();

    return () => {
      cancelled = true;
      stayAwake(false);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('pause', onPause);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    };
  }, [src, attempt]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    if (video.paused) void video.play().catch(() => {});
  };

  const toggleCaptions = () => {
    const on = !captionsWanted.current;
    captionsWanted.current = on;
    setCaptionsOn(on);
    try { window.localStorage.setItem(CAPTIONS_KEY, on ? 'on' : 'off'); } catch { /* private mode */ }
    const video = videoRef.current;
    if (video) setCaptionsAvailable(applyCaptions(video, on));
  };

  const togglePause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => {});
    else video.pause();
  };

  return {
    videoRef, status, error, muted, paused, toggleMute, togglePause,
    captionsOn, captionsAvailable, toggleCaptions,
  };
}

type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

export function useFullscreen(targetRef: React.RefObject<HTMLElement | null>) {
  const [full, setFull] = React.useState(false);

  const nativeElement = () => {
    const d = document as FullscreenDocument;
    return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
  };

  const enter = () => {
    setFull(true);
    const el = targetRef.current as FullscreenElement | null;
    try {
      const req = el?.requestFullscreen?.bind(el) ?? el?.webkitRequestFullscreen?.bind(el);
      const result = req?.();
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => {}); // refused: the in-window full screen still applies
      }
    } catch {
      // not allowed here (Guided Access, an installed app): in-window full screen only
    }
  };

  const exit = () => {
    setFull(false);
    if (nativeElement()) {
      const d = document as FullscreenDocument;
      try {
        const result = (d.exitFullscreen?.bind(d) ?? d.webkitExitFullscreen?.bind(d))?.();
        if (result && typeof (result as Promise<void>).catch === 'function') (result as Promise<void>).catch(() => {});
      } catch {
        // ignore
      }
    }
  };

  // Leaving the browser's full screen (swipe, Esc) leaves ours too.
  React.useEffect(() => {
    const onChange = () => { if (!nativeElement()) setFull(false); };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  return { full, enter, exit, toggle: () => (full ? exit() : enter()) };
}
