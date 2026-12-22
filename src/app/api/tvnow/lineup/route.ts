import { NextResponse } from 'next/server';
import { getDisplayAuth } from '@/lib/auth';
import { fetchLineup, TvNowUnconfiguredError } from '@/lib/integrations/tvnow';
import { logError } from '@/lib/utils/logError';

export const dynamic = 'force-dynamic';

/** Fork: the TVNow lineup and guide, with logos pointed at Prism's proxy. */
export async function GET() {
  const auth = await getDisplayAuth();
  if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  try {
    const lineup = await fetchLineup();
    return NextResponse.json(
      {
        generated: lineup.generated,
        sections: lineup.sections,
        channels: lineup.channels.map(({ logo, ...c }) => ({
          ...c,
          logoUrl: logo ? `/api/tvnow/logo/${c.number}` : null,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    if (err instanceof TvNowUnconfiguredError) {
      return NextResponse.json({ error: 'TVNow is not set up', unconfigured: true }, { status: 503 });
    }
    logError('tvnow lineup', err);
    return NextResponse.json({ error: "Can't reach the TVNow server" }, { status: 503 });
  }
}
