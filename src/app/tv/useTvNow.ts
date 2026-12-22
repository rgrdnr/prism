'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useVisibilityPolling } from '@/lib/hooks/useVisibilityPolling';
import { useFetchOnMount } from '@/lib/hooks/useFetchOnMount';

export interface TvNowListing {
  title: string;
  subtitle: string | null;
  /** ISO timestamps */
  start: string;
  end: string;
  live: boolean;
}

export interface TvNowChannel {
  number: number;
  name: string;
  section: string;
  country: string;
  logoUrl: string | null;
  listings: TvNowListing[];
}

export interface TvNowSection {
  start: number;
  title: string;
}

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const TICK_MS = 30 * 1000;

export function currentOf(channel: TvNowChannel, now: number): TvNowListing | null {
  return channel.listings.find((l) => Date.parse(l.start) <= now && now < Date.parse(l.end)) ?? null;
}

export function nextOf(channel: TvNowChannel, now: number): TvNowListing | null {
  return channel.listings.find((l) => Date.parse(l.start) > now) ?? null;
}

/** 0–1 of how far through a programme `now` is. */
export function progressOf(l: TvNowListing, now: number): number {
  const s = Date.parse(l.start);
  const e = Date.parse(l.end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 0;
  return Math.min(1, Math.max(0, (now - s) / (e - s)));
}

/** Fork: the TVNow lineup (sections, channels, guide) from /api/tvnow/lineup. */
export function useTvNow() {
  const [channels, setChannels] = useState<TvNowChannel[]>([]);
  const [sections, setSections] = useState<TvNowSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/tvnow/lineup', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        channels?: TvNowChannel[];
        sections?: TvNowSection[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Can't load the channel lineup");
        return;
      }
      setChannels(data.channels ?? []);
      setSections(data.sections ?? []);
      setError(null);
      setNow(Date.now());
    } catch {
      // keep what's on screen; the next poll tries again
      setError("Can't reach Prism");
    } finally {
      setLoading(false);
    }
  }, []);

  useFetchOnMount(load);
  useVisibilityPolling(load, REFRESH_INTERVAL_MS);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, []);

  return { channels, sections, loading, error, now, refresh: load };
}

const RECENT_KEY = 'prism:tvnow:recent';
const RECENT_MAX = 12;

export function readRecent(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [];
  } catch {
    return [];
  }
}

export function pushRecent(number: number): void {
  try {
    const next = [number, ...readRecent().filter((n) => n !== number)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // private mode / storage full: recents are a nicety
  }
}

const noSubscribe = () => () => {};

/** Recently watched channel numbers, read without a setState-in-effect (and empty on the server). */
export function useRecent(): number[] {
  const raw = useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return localStorage.getItem(RECENT_KEY) ?? '[]';
      } catch {
        return '[]';
      }
    },
    () => '[]'
  );
  return useMemo(() => {
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [];
    } catch {
      return [];
    }
  }, [raw]);
}
