import { NextRequest, NextResponse } from 'next/server';
import { getDisplayAuth } from '@/lib/auth';
import { fetchLineup } from '@/lib/integrations/tvnow';
import { safeFetch } from '@/lib/utils/safeFetch';

/**
 * Fork: a TVNow channel logo. Logos live on the Dispatcharr box (plain http on
 * the LAN), so the browser gets them through Prism. Only a URL from the
 * lineup is ever fetched.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  const auth = await getDisplayAuth();
  if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const { number } = await params;
  if (!/^\d{6}$/.test(number)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  try {
    const lineup = await fetchLineup();
    const url = lineup.channels.find((c) => c.number === Number(number))?.logo;
    if (!url) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const upstream = await safeFetch(url, { signal: AbortSignal.timeout(10000) });
    const type = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !type.startsWith('image/')) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return new NextResponse(Buffer.from(await upstream.arrayBuffer()), {
      headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=14400' },
    });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}
