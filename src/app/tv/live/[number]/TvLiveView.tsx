'use client';

/**
 * Fork: a TVNow channel's page. The video itself is the app-wide player
 * (src/components/tv/TvNowPlayer.tsx), which sits over this page's video area
 * and keeps playing as a mini player when you leave. Below it: what's on now
 * and next, and a strip of the section's channels.
 */

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Tv } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageWrapper } from '@/components/layout/PageWrapper';
import { SubpageHeader } from '@/components/layout/SubpageHeader';
import { useTimeFormat } from '@/components/providers';
import { formatDisplayTimeRange } from '@/lib/utils/timeFormat';
import { useTvPlayer } from '@/lib/tv/TvPlayerContext';
import { currentOf, nextOf, useTvNow } from '../../useTvNow';

export function TvLiveView({ number }: { number: number }) {
  const router = useRouter();
  const { timeFormat, displayTimezone } = useTimeFormat();
  const { channels, now } = useTvNow();
  const { watch, setAnchor } = useTvPlayer();
  const channel = channels.find((c) => c.number === number);

  React.useEffect(() => { watch(number); }, [watch, number]);

  // The player sits over this box while the page is open.
  const anchorRef = React.useCallback((el: HTMLDivElement | null) => setAnchor(el), [setAnchor]);

  const switchTo = (n: number) => {
    if (n !== number) router.replace(`/tv/live/${n}`);
  };

  const cur = channel ? currentOf(channel, now) : null;
  const next = channel ? nextOf(channel, now) : null;
  const strip = channel ? channels.filter((c) => c.section === channel.section) : [];

  return (
    <PageWrapper>
      <div className="flex h-page flex-col">
        <SubpageHeader
          icon={<Tv className="h-5 w-5" />}
          title={channel ? `${channel.number} · ${channel.name}` : 'Live TV'}
          actions={
            <Button variant="ghost" size="sm" asChild>
              <Link href="/tv"><ArrowLeft className="mr-1 h-4 w-4" />Live TV</Link>
            </Button>
          }
        />

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <div ref={anchorRef} className="min-h-0 flex-1 rounded-lg bg-black" data-tv-anchor />

          {cur && (
            <div className="shrink-0 px-1">
              <div className="truncate text-sm font-semibold">
                {cur.title}{cur.subtitle && <span className="font-normal text-muted-foreground"> · {cur.subtitle}</span>}
              </div>
              <div className="text-xs text-muted-foreground">
                {formatDisplayTimeRange(new Date(cur.start), new Date(cur.end), timeFormat, displayTimezone)}
                {next && <> · Next: {next.title}</>}
              </div>
            </div>
          )}

          {strip.length > 1 && (
            <div className="flex shrink-0 gap-2 overflow-x-auto pb-1" role="list" aria-label={`${channel?.section ?? ''} channels`}>
              {strip.map((c) => (
                <button
                  key={c.number}
                  type="button"
                  role="listitem"
                  onClick={() => switchTo(c.number)}
                  aria-current={c.number === number}
                  className={cn(
                    'flex w-20 shrink-0 flex-col items-center gap-1 rounded-lg p-2 text-center transition-colors',
                    c.number === number ? 'bg-primary/15 ring-1 ring-primary' : 'bg-muted/50 hover:bg-muted'
                  )}
                >
                  {c.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.logoUrl} alt="" loading="lazy" className="h-8 w-8 rounded object-contain" />
                  ) : (
                    <Tv className="h-8 w-8 text-muted-foreground" />
                  )}
                  <span className="w-full truncate text-3xs">{c.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </PageWrapper>
  );
}
