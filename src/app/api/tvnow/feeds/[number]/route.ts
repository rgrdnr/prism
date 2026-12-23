import { NextRequest, NextResponse } from 'next/server';
import { getDisplayAuth } from '@/lib/auth';
import { fetchFeeds } from '@/lib/integrations/tvnow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Fork: a TVNow channel's provider feeds, for the player's feed picker.
 * Stream URLs stay on the server; the browser gets ids and names only.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  const auth = await getDisplayAuth();
  if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const { number } = await params;
  if (!/^\d{6}$/.test(number)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const feeds = await fetchFeeds(Number(number));
    return NextResponse.json(
      { feeds: feeds.map(({ id, source, name, group }) => ({ id, source, name, group })) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json({ error: "Can't reach the TVNow server" }, { status: 503 });
  }
}
