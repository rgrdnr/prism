/**
 * Fork: TVNow, the curated live-TV lineup published by the sports-channels
 * server (the same box that runs SportsNow). Prism reads the lineup and guide
 * from it, and plays channels through Channels DVR, which converts every
 * channel (MPEG-2 locals included) to H.264/AAC HLS that browsers can play.
 *
 * The server URL comes from the `tvnowUrl` settings row, falling back to
 * TVNOW_URL in the environment. Both it and Channels DVR are LAN addresses, so
 * every call goes through safeFetch(), which needs them in
 * PRISM_ALLOWED_INTERNAL_HOSTS.
 */

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { settings } from '@/lib/db/schema';
import { safeFetch } from '@/lib/utils/safeFetch';

export const TVNOW_URL_SETTING_KEY = 'tvnowUrl';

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
  /** Upstream logo URL (LAN); routes hand the browser /api/tvnow/logo/<number> instead. */
  logo: string;
  listings: TvNowListing[];
}

export interface TvNowLineup {
  generated: string;
  channelsUrl: string;
  sections: { start: number; title: string }[];
  channels: TvNowChannel[];
}

export class TvNowUnconfiguredError extends Error {
  constructor() {
    super('TVNow is not configured (set TVNOW_URL)');
  }
}

async function resolveBaseUrl(): Promise<string | null> {
  try {
    const [row] = await db.select().from(settings).where(eq(settings.key, TVNOW_URL_SETTING_KEY));
    const stored = typeof row?.value === 'string' ? row.value.trim() : '';
    if (stored) return stored.replace(/\/+$/, '');
  } catch {
    // settings table unreachable: fall through to the env default
  }
  const envUrl = process.env.TVNOW_URL?.trim();
  return envUrl ? envUrl.replace(/\/+$/, '') : null;
}

/** The lineup changes every few hours and the guide every half hour: a minute of caching is plenty. */
const CACHE_MS = 60 * 1000;
type Cache = { at: number; lineup: TvNowLineup };
const g = globalThis as typeof globalThis & { __prismTvNow?: Cache; __prismTvNowPending?: Promise<TvNowLineup> };

export async function fetchLineup(): Promise<TvNowLineup> {
  const hit = g.__prismTvNow;
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.lineup;
  if (g.__prismTvNowPending) return g.__prismTvNowPending;

  const run = (async () => {
    const base = await resolveBaseUrl();
    if (!base) throw new TvNowUnconfiguredError();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await safeFetch(`${base}/api/tvnow/lineup`, { signal: controller.signal });
      if (!res.ok) throw new Error(`tvnow lineup -> ${res.status}`);
      const lineup = (await res.json()) as TvNowLineup;
      g.__prismTvNow = { at: Date.now(), lineup };
      return lineup;
    } catch (err) {
      if (hit) return hit.lineup; // keep the last good lineup if the server hiccups
      throw err;
    } finally {
      clearTimeout(timer);
    }
  })();
  g.__prismTvNowPending = run;
  try {
    return await run;
  } finally {
    g.__prismTvNowPending = undefined;
  }
}

/** Where a channel's HLS lives on Channels DVR. */
export function channelHlsBase(channelsUrl: string, number: number): string {
  return `${channelsUrl.replace(/\/+$/, '')}/devices/ANY/channels/${number}/hls/`;
}

/**
 * Point a Channels DVR playlist at Prism's proxy. Master playlists name their
 * variants with absolute Channels URLs; variant playlists name segments
 * relative to themselves, which already resolve under the proxy.
 */
export function rewritePlaylist(body: string, channelsUrl: string, number: number): string {
  const abs = channelHlsBase(channelsUrl, number);
  const rootRel = new URL(abs).pathname;
  const proxied = `/api/tvnow/hls/${number}/`;
  return body
    .split('\n')
    .map((line) => {
      if (line.startsWith(abs)) return proxied + line.slice(abs.length);
      if (line.startsWith(rootRel)) return proxied + line.slice(rootRel.length);
      return line;
    })
    .join('\n');
}

/** Path pieces after /api/tvnow/hls/<number>/: plain names only, never "..". */
export function safeHlsPath(parts: string[]): string | null {
  if (parts.length === 0 || parts.length > 3) return null;
  for (const p of parts) {
    if (!/^[\w.-]+$/.test(p) || p === '.' || p === '..') return null;
  }
  return parts.join('/');
}

