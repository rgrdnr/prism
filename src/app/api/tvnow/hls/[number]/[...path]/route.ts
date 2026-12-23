import { NextRequest, NextResponse } from 'next/server';
import { getDisplayAuth } from '@/lib/auth';
import { channelHlsBase, fetchLineup, rewritePlaylist, safeHlsPath, withClosedCaptions } from '@/lib/integrations/tvnow';
import { safeFetch } from '@/lib/utils/safeFetch';
import { logError } from '@/lib/utils/logError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Fork: plays a TVNow channel through Channels DVR. Prism passes its HLS
 * through (so it works away from home over the tunnel, and on https pages),
 * rewriting playlists to point back here. Channels DVR does the conversion to
 * H.264/AAC, so every channel plays in Safari and hls.js alike.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ number: string; path: string[] }> }
) {
  const auth = await getDisplayAuth();
  if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const { number, path } = await params;
  const rel = safeHlsPath(path);
  if (!/^\d{6}$/.test(number) || !rel) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const n = Number(number);

  let channelsUrl: string;
  try {
    const lineup = await fetchLineup();
    if (!lineup.channels.some((c) => c.number === n)) {
      return NextResponse.json({ error: 'No such channel' }, { status: 404 });
    }
    channelsUrl = lineup.channelsUrl;
  } catch {
    return NextResponse.json({ error: "Can't reach the TVNow server" }, { status: 503 });
  }

  const upstreamUrl = channelHlsBase(channelsUrl, n) + rel + request.nextUrl.search;
  try {
    // Channels can take a few seconds to tune and start converting a channel
    const upstream = await safeFetch(upstreamUrl, { signal: AbortSignal.timeout(45000) });
    if (!upstream.ok) {
      return NextResponse.json({ error: "Channels DVR couldn't play this channel" }, { status: 502 });
    }
    if (rel.endsWith('.m3u8')) {
      const body = withClosedCaptions(rewritePlaylist(await upstream.text(), channelsUrl, n));
      return new NextResponse(body, {
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' },
      });
    }
    return new NextResponse(upstream.body, {
      headers: { 'Content-Type': upstream.headers.get('content-type') || 'video/mp2t', 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    logError('tvnow hls', err);
    return NextResponse.json({ error: "Channels DVR didn't answer" }, { status: 502 });
  }
}
