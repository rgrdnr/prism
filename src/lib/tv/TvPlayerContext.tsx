'use client';

/**
 * Fork: one TVNow player for the whole app, so a channel keeps playing while
 * you move around Prism. It lives in the global providers (pages each render
 * their own AppShell, so anything inside a page is torn down on navigation).
 *
 * - On /tv/live/<number> the player sits over the page's video area ("page"),
 *   which the page marks with setAnchor().
 * - Anywhere else it floats in a corner ("mini"): leaving the channel page, or
 *   its mini-player button, puts it there. Tap it to go back to the channel;
 *   its × stops it.
 *
 * The same <video> element stays mounted through every change, so switching
 * between page and mini doesn't re-tune.
 */

import * as React from 'react';
import dynamic from 'next/dynamic';

const TvNowPlayer = dynamic(() => import('@/components/tv/TvNowPlayer').then((m) => m.TvNowPlayer), { ssr: false });

export type TvPlayerMode = 'page' | 'mini';

export interface TvSession {
  number: number;
  /** A chosen provider feed, or null for the channel as Channels DVR plays it. */
  feed: number | null;
}

interface TvPlayerContextValue {
  session: TvSession | null;
  mode: TvPlayerMode;
  anchor: HTMLElement | null;
  /** Show a channel on its page (keeps the chosen feed if it's the same channel). */
  watch: (number: number) => void;
  setFeed: (feed: number | null) => void;
  minimize: () => void;
  close: () => void;
  setAnchor: (el: HTMLElement | null) => void;
}

const TvPlayerContext = React.createContext<TvPlayerContextValue | null>(null);

/** Leaving the channel page shrinks the player unless another page takes it within this long. */
const ANCHOR_GRACE_MS = 400;

export function TvPlayerProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<TvSession | null>(null);
  const [mode, setMode] = React.useState<TvPlayerMode>('page');
  const [anchor, setAnchorState] = React.useState<HTMLElement | null>(null);
  const graceTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const watch = React.useCallback((number: number) => {
    setSession((s) => (s && s.number === number ? s : { number, feed: null }));
    setMode('page');
  }, []);

  const setFeed = React.useCallback((feed: number | null) => {
    setSession((s) => (s ? { ...s, feed } : s));
  }, []);

  const minimize = React.useCallback(() => setMode('mini'), []);
  const close = React.useCallback(() => {
    setSession(null);
    setMode('page');
  }, []);

  const setAnchor = React.useCallback((el: HTMLElement | null) => {
    if (graceTimer.current) {
      clearTimeout(graceTimer.current);
      graceTimer.current = null;
    }
    setAnchorState(el);
    if (!el) {
      graceTimer.current = setTimeout(() => setMode('mini'), ANCHOR_GRACE_MS);
    }
  }, []);

  React.useEffect(() => () => { if (graceTimer.current) clearTimeout(graceTimer.current); }, []);

  const value = React.useMemo(
    () => ({ session, mode, anchor, watch, setFeed, minimize, close, setAnchor }),
    [session, mode, anchor, watch, setFeed, minimize, close, setAnchor]
  );

  return (
    <TvPlayerContext.Provider value={value}>
      {children}
      {session && <TvNowPlayer />}
    </TvPlayerContext.Provider>
  );
}

export function useTvPlayer(): TvPlayerContextValue {
  const ctx = React.useContext(TvPlayerContext);
  if (!ctx) throw new Error('useTvPlayer needs TvPlayerProvider');
  return ctx;
}
