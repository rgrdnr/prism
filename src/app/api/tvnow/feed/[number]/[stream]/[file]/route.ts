import { createReadStream, promises as fs } from 'node:fs';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { getDisplayAuth } from '@/lib/auth';
import { feedMasterPlaylist, fetchFeeds } from '@/lib/integrations/tvnow';
import { getPlaylist, segmentPath, PLAYLIST_NAME, TvStreamError } from '@/lib/tv/hlsSessions';
import { logError } from '@/lib/utils/logError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Fork: plays one chosen provider feed of a TVNow channel through Prism's own
 * relay (ffmpeg → HLS), for when the feed Channels DVR picked is bad.
 * `master.m3u8` declares the captions, `index.m3u8` starts or joins the
 * relay, `segNNNNN.ts` is one of its segments.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
const HLS = 'application/vnd.apple.mpegurl';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ number: string; stream: string; file: string }> }
) {
  const auth = await getDisplayAuth();
  if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const { number, stream, file } = await params;
  if (!/^\d{6}$/.test(number) || !/^\d{1,12}$/.test(stream)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const sessionId = `tvnow-${number}-${stream}`;

  if (file === 'master.m3u8' || file === PLAYLIST_NAME) {
    try {
      const feed = (await fetchFeeds(Number(number))).find((f) => f.id === Number(stream));
      if (!feed) return NextResponse.json({ error: 'That feed is gone' }, { status: 404, headers: NO_STORE });
      // Both start (or join) the relay, so the player's first request reports a feed that won't play.
      const playlist = await getPlaylist(sessionId, feed.url);
      const body = file === 'master.m3u8' ? feedMasterPlaylist() : playlist;
      return new NextResponse(body, { headers: { ...NO_STORE, 'Content-Type': HLS } });
    } catch (error) {
      if (error instanceof TvStreamError) {
        return NextResponse.json({ error: error.message }, { status: 502, headers: NO_STORE });
      }
      logError('TVNow feed failed to start:', error);
      return NextResponse.json({ error: "Can't reach the TVNow server" }, { status: 503, headers: NO_STORE });
    }
  }

  const seg = segmentPath(sessionId, file);
  if (!seg) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  try {
    const { size } = await fs.stat(seg);
    const body = Readable.toWeb(createReadStream(seg)) as ReadableStream;
    return new NextResponse(body, {
      headers: { ...NO_STORE, 'Content-Type': 'video/mp2t', 'Content-Length': String(size) },
    });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  }
}
