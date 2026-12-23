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


/**
 * A channel's individual provider feeds, in the order the TVNow server would
 * fail over through them. Normally Prism plays the channel through Channels
 * DVR, which picks the feed itself; choosing one of these plays it through
 * Prism's own relay instead (src/lib/tv/hlsSessions.ts).
 */
export interface TvNowFeed {
  id: number;
  /** Provider: TPS, Moz or RJ */
  source: string;
  /** The provider's name for the feed, e.g. "US: ESPN FHD" */
  name: string;
  /** The provider's group, e.g. "US | Locals" */
  group: string;
  /** Stream URL on the provider's Dispatcharr (LAN). Never sent to the browser. */
  url: string;
}

interface AppChannel {
  number: number;
  streams: { id: number; source: string; name: string; quality: string; url: string }[];
}

/** Feeds change only when the lineup is re-synced (every few hours). */
const FEEDS_CACHE_MS = 5 * 60 * 1000;
type FeedCache = { at: number; feeds: Map<number, TvNowFeed[]> };
const gf = globalThis as typeof globalThis & { __prismTvNowFeeds?: FeedCache; __prismTvNowFeedsPending?: Promise<Map<number, TvNowFeed[]>> };

async function loadFeeds(): Promise<Map<number, TvNowFeed[]>> {
  const hit = gf.__prismTvNowFeeds;
  if (hit && Date.now() - hit.at < FEEDS_CACHE_MS) return hit.feeds;
  if (gf.__prismTvNowFeedsPending) return gf.__prismTvNowFeedsPending;

  const run = (async () => {
    const base = await resolveBaseUrl();
    if (!base) throw new TvNowUnconfiguredError();
    try {
      const res = await safeFetch(`${base}/api/tvnow/app/channels`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`tvnow feeds -> ${res.status}`);
      const body = (await res.json()) as { channels: AppChannel[] };
      const feeds = new Map<number, TvNowFeed[]>();
      for (const c of body.channels) {
        feeds.set(
          c.number,
          c.streams.map((s) => ({ id: s.id, source: s.source, name: s.name, group: s.quality, url: s.url }))
        );
      }
      gf.__prismTvNowFeeds = { at: Date.now(), feeds };
      return feeds;
    } catch (err) {
      if (hit) return hit.feeds;
      throw err;
    }
  })();
  gf.__prismTvNowFeedsPending = run;
  try {
    return await run;
  } finally {
    gf.__prismTvNowFeedsPending = undefined;
  }
}

export async function fetchFeeds(number: number): Promise<TvNowFeed[]> {
  return (await loadFeeds()).get(number) ?? [];
}

/**
 * Declare the in-band (CEA-608) captions in a master playlist. Most US
 * channels carry them inside the video, and Safari only offers them as a
 * caption track when the master playlist says they're there; hls.js finds
 * them either way.
 */
export function withClosedCaptions(master: string): string {
  if (!master.includes('#EXT-X-STREAM-INF') || master.includes('CLOSED-CAPTIONS')) return master;
  const media = '#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="English",LANGUAGE="en",INSTREAM-ID="CC1",DEFAULT=YES,AUTOSELECT=YES';
  const out: string[] = [];
  let added = false;
  for (const line of master.split('\n')) {
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      if (!added) { out.push(media); added = true; }
      out.push(`${line},CLOSED-CAPTIONS="cc"`);
    } else {
      out.push(line.replace(/^#EXT-X-VERSION:[1-3]$/, '#EXT-X-VERSION:4'));
    }
  }
  return out.join('\n');
}

/** Master playlist for a feed played through Prism's relay. */
export function feedMasterPlaylist(): string {
  return withClosedCaptions('#EXTM3U\n#EXT-X-VERSION:4\n#EXT-X-STREAM-INF:BANDWIDTH=6000000\nindex.m3u8\n');
}
