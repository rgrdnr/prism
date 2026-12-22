'use client';

/**
 * Fork: TVNow, Prism's live-TV page. Home shows what's on across the curated
 * lineup (recently watched first, then by section); Guide is a scrolling time
 * grid. Tapping a channel plays it in Prism (/tv/live/<number>), so it works
 * on an iPad in Guided Access.
 */

import * as React from 'react';
import Link from 'next/link';
import { CalendarClock, LayoutGrid, RefreshCw, Tv } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageWrapper } from '@/components/layout/PageWrapper';
import { SubpageHeader } from '@/components/layout/SubpageHeader';
import { useTimeFormat } from '@/components/providers';
import { formatDisplayTime } from '@/lib/utils/timeFormat';
import {
  currentOf,
  nextOf,
  progressOf,
  useRecent,
  useTvNow,
  type TvNowChannel,
} from './useTvNow';

type View = 'home' | 'guide';

function ChannelLogo({ channel, className }: { channel: TvNowChannel; className?: string }) {
  if (!channel.logoUrl) {
    return (
      <div className={cn('flex items-center justify-center rounded bg-muted text-3xs text-muted-foreground', className)}>
        <Tv className="h-4 w-4" />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={channel.logoUrl} alt="" loading="lazy" className={cn('rounded object-contain', className)} />;
}

function ChannelTile({ channel, now }: { channel: TvNowChannel; now: number }) {
  const { timeFormat, displayTimezone } = useTimeFormat();
  const cur = currentOf(channel, now);
  const next = nextOf(channel, now);
  return (
    <Link
      href={`/tv/live/${channel.number}`}
      className="flex gap-3 rounded-lg border border-border bg-card/85 p-3 transition-colors hover:bg-muted/60"
    >
      <div className="flex w-14 shrink-0 flex-col items-center gap-1 text-center">
        <ChannelLogo channel={channel} className="h-11 w-11" />
        <span className="text-3xs tabular-nums text-muted-foreground">{channel.number}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium text-muted-foreground">{channel.name}</div>
        {cur ? (
          <>
            <div className="truncate text-sm font-semibold">
              {cur.title}
              {cur.live && <span className="ml-1.5 rounded bg-red-600 px-1 text-3xs font-bold uppercase text-white">Live</span>}
            </div>
            {cur.subtitle && <div className="truncate text-xs text-muted-foreground">{cur.subtitle}</div>}
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${progressOf(cur, now) * 100}%` }} />
            </div>
          </>
        ) : (
          <div className="text-sm text-muted-foreground">No guide listing</div>
        )}
        {next && (
          <div className="mt-1.5 truncate text-xs">
            <span className="text-muted-foreground">
              {formatDisplayTime(new Date(next.start), timeFormat, {}, displayTimezone)}
            </span>{' '}
            <span className="font-medium">{next.title}</span>
          </div>
        )}
      </div>
    </Link>
  );
}

function SectionChips({
  sections,
  value,
  onChange,
}: {
  sections: string[];
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const chip = (label: string, active: boolean, onClick: () => void) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'shrink-0 rounded-full border px-3 py-1 text-xs transition-colors',
        active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'
      )}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-2 overflow-x-auto pb-1" role="toolbar" aria-label="Sections">
      {chip('All', value === null, () => onChange(null))}
      {sections.map((s) => chip(s, value === s, () => onChange(s)))}
    </div>
  );
}

function HomeView({ channels, sections, section, now }: {
  channels: TvNowChannel[];
  sections: string[];
  section: string | null;
  now: number;
}) {
  const recent = useRecent();
  const byNumber = React.useMemo(() => new Map(channels.map((c) => [c.number, c])), [channels]);
  const recentChannels = recent.map((n) => byNumber.get(n)).filter((c): c is TvNowChannel => Boolean(c));
  const shown = section ? [section] : sections;

  return (
    <div className="space-y-5">
      {!section && recentChannels.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Recently watched</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {recentChannels.slice(0, 6).map((c) => <ChannelTile key={c.number} channel={c} now={now} />)}
          </div>
        </section>
      )}
      {shown.map((title) => {
        const list = channels.filter((c) => c.section === title);
        if (list.length === 0) return null;
        return (
          <section key={title}>
            <h2 className="mb-2 text-sm font-semibold">
              {title} <span className="font-normal text-muted-foreground">· {list.length}</span>
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
              {list.map((c) => <ChannelTile key={c.number} channel={c} now={now} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Guide grid scale: 4px a minute, 4 hours wide, rows 56px. */
const PX_PER_MIN = 4;
const GUIDE_HOURS = 4;
const ROW_PX = 56;
const NAME_COL_PX = 148;

function GuideView({ channels, now }: { channels: TvNowChannel[]; now: number }) {
  const { timeFormat, displayTimezone } = useTimeFormat();
  const half = 30 * 60 * 1000;
  const windowStart = Math.floor(now / half) * half;
  const windowEnd = windowStart + GUIDE_HOURS * 60 * 60 * 1000;
  const width = GUIDE_HOURS * 60 * PX_PER_MIN;
  const x = (t: number) => ((Math.min(Math.max(t, windowStart), windowEnd) - windowStart) / 60000) * PX_PER_MIN;
  const ticks = Array.from({ length: GUIDE_HOURS * 2 }, (_, i) => windowStart + i * half);

  return (
    <div className="relative h-full overflow-auto rounded-lg border border-border bg-card/85">
      <div style={{ width: width + NAME_COL_PX }}>
        <div className="sticky top-0 z-20 flex border-b border-border bg-card">
          <div className="sticky left-0 z-30 shrink-0 border-r border-border bg-card" style={{ width: NAME_COL_PX }} />
          <div className="relative h-8" style={{ width }}>
            {ticks.map((t) => (
              <span key={t} className="absolute top-1.5 text-xs text-muted-foreground" style={{ left: x(t) + 6 }}>
                {formatDisplayTime(new Date(t), timeFormat, {}, displayTimezone)}
              </span>
            ))}
          </div>
        </div>
        <div className="relative">
          <div
            className="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-primary"
            style={{ left: NAME_COL_PX + x(now) }}
            aria-hidden
          />
          {channels.map((c) => (
            <div key={c.number} className="flex border-b border-border" style={{ height: ROW_PX }}>
              <Link
                href={`/tv/live/${c.number}`}
                className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-border bg-card px-2 hover:bg-muted"
                style={{ width: NAME_COL_PX }}
              >
                <ChannelLogo channel={c} className="h-8 w-8 shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium">{c.name}</span>
                  <span className="block text-3xs tabular-nums text-muted-foreground">{c.number}</span>
                </span>
              </Link>
              <div className="relative" style={{ width }}>
                {c.listings
                  .filter((l) => Date.parse(l.end) > windowStart && Date.parse(l.start) < windowEnd)
                  .map((l) => {
                    const left = x(Date.parse(l.start));
                    const w = x(Date.parse(l.end)) - left;
                    const on = Date.parse(l.start) <= now && now < Date.parse(l.end);
                    return (
                      <Link
                        key={l.start}
                        href={`/tv/live/${c.number}`}
                        className={cn(
                          'absolute bottom-1 top-1 overflow-hidden rounded border px-2 py-1 text-left transition-colors',
                          on ? 'border-primary/40 bg-primary/10 hover:bg-primary/20' : 'border-border bg-muted/40 hover:bg-muted'
                        )}
                        style={{ left: left + 1, width: Math.max(w - 2, 0) }}
                        title={`${l.title}${l.subtitle ? ` · ${l.subtitle}` : ''}`}
                      >
                        <span className="block truncate text-xs font-medium">{l.title}</span>
                        <span className="block truncate text-3xs text-muted-foreground">
                          {formatDisplayTime(new Date(l.start), timeFormat, {}, displayTimezone)}
                          {l.subtitle ? ` · ${l.subtitle}` : ''}
                        </span>
                      </Link>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TvNowView() {
  const { channels, sections, loading, error, now, refresh } = useTvNow();
  const [view, setView] = React.useState<View>('home');
  const [section, setSection] = React.useState<string | null>(null);
  const sectionTitles = sections.map((s) => s.title);
  const filtered = section ? channels.filter((c) => c.section === section) : channels;

  return (
    <PageWrapper>
      <div className="flex h-page flex-col">
        <SubpageHeader
          icon={<Tv className="h-5 w-5" />}
          title="Live TV"
          actions={
            <div className="flex items-center gap-1">
              <Button
                variant={view === 'home' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setView('home')}
                aria-pressed={view === 'home'}
              >
                <LayoutGrid className="mr-1 h-4 w-4" />Home
              </Button>
              <Button
                variant={view === 'guide' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setView('guide')}
                aria-pressed={view === 'guide'}
              >
                <CalendarClock className="mr-1 h-4 w-4" />Guide
              </Button>
              <Button variant="ghost" size="icon" onClick={() => refresh()} aria-label="Refresh">
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          }
        />

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          {sectionTitles.length > 0 && (
            <SectionChips sections={sectionTitles} value={section} onChange={setSection} />
          )}
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading…</div>
          ) : channels.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
              <Tv className="h-8 w-8" />
              <p className="text-sm">{error ?? 'No channels yet'}</p>
            </div>
          ) : (
            <>
              {error && <p className="text-center text-xs text-muted-foreground">{error}</p>}
              {view === 'home' ? (
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <HomeView channels={channels} sections={sectionTitles} section={section} now={now} />
                </div>
              ) : (
                <div className="min-h-0 flex-1">
                  <GuideView channels={filtered} now={now} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </PageWrapper>
  );
}
