import { createReadStream, promises as fs } from 'node:fs';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDisplayAuth } from '@/lib/auth';
import { db } from '@/lib/db/client';
import { dispatcharrFavorites } from '@/lib/db/schema';
import { fetchInstances, buildWatchUrl } from '@/lib/integrations/dispatcharrNow';
import { getPlaylist, segmentPath, PLAYLIST_NAME, TvStreamError } from '@/lib/tv/hlsSessions';
import { logError } from '@/lib/utils/logError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Fork: serves a TV favorite as HLS for the in-app player (/tv/watch/[id]).
 * `index.m3u8` starts or joins the channel's ffmpeg session; `segNNNNN.ts`
 * returns one of its segments.
 */

// Instance URLs rarely change; don't ask dispatcharr-now on every 2-second playlist poll.
const INSTANCE_TTL_MS = 5 * 60_000;
let instanceCache: { at: number; urls: Map<string, string> } | null = null;

async function instanceUrl(instanceId: string): Promise<string | undefined> {
  if (!instanceCache || Date.now() - instanceCache.at > INSTANCE_TTL_MS) {
    try {
      const instances = await fetchInstances();
      instanceCache = { at: Date.now(), urls: new Map(instances.map((i) => [i.id, i.url])) };
    } catch (error) {
      // Keep using the last known URLs if dispatcharr-now is briefly away.
      if (!instanceCache) throw error;
    }
  }
  return instanceCache.urls.get(instanceId);
}

async function sourceFor(id: string): Promise<string | null> {
  const [fav] = await db.select().from(dispatcharrFavorites).where(eq(dispatcharrFavorites.id, id)).limit(1);
  if (!fav) return null;
  const base = await instanceUrl(fav.instanceId);
  return base ? buildWatchUrl(base, fav.channelUuid) : null;
}

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; file: string }> }
) {
  const auth = await getDisplayAuth();
  if (!auth) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { id, file } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  if (file === PLAYLIST_NAME) {
    try {
      const source = await sourceFor(id);
      if (!source) {
        return NextResponse.json({ error: 'Channel not available' }, { status: 404, headers: NO_STORE });
      }
      const playlist = await getPlaylist(id, source);
      return new NextResponse(playlist, {
        headers: { ...NO_STORE, 'Content-Type': 'application/vnd.apple.mpegurl' },
      });
    } catch (error) {
      if (error instanceof TvStreamError) {
        return NextResponse.json({ error: error.message }, { status: 502, headers: NO_STORE });
      }
      logError('TV stream failed to start:', error);
      return NextResponse.json({ error: "Can't reach the TV service" }, { status: 503, headers: NO_STORE });
    }
  }

  const seg = segmentPath(id, file);
  if (!seg) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  try {
    const { size } = await fs.stat(seg);
    const body = Readable.toWeb(createReadStream(seg)) as ReadableStream;
    return new NextResponse(body, {
      headers: { ...NO_STORE, 'Content-Type': 'video/mp2t', 'Content-Length': String(size) },
    });
  } catch {
    // Already rolled off the playlist.
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  }
}
