/**
 * Fork: in-app TV playback.
 *
 * Dispatcharr serves channels as raw MPEG-TS, which no browser plays
 * directly. To watch a channel inside Prism (an iPad in Guided Access can't
 * jump to VLC or Channels), the server runs one ffmpeg per channel that writes
 * a short rolling HLS playlist that Safari plays natively and other browsers
 * play through hls.js. Audio (usually AC-3) is always converted to stereo AAC.
 * Video is probed first: H.264 (most cable channels) is copied untouched;
 * anything else, such as the MPEG-2 1080i of over-the-air locals, is
 * deinterlaced and re-encoded to 720p H.264 (x264 superfast runs at about
 * 1.3x real time on the Mac mini).
 *
 * Sessions are keyed by favorite id, shared by every viewer of that channel,
 * and stopped when nobody has asked for the playlist or a segment for
 * IDLE_MS. MAX_SESSIONS caps the CPU and the provider connections in use;
 * starting one more stops the least recently used.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const IDLE_MS = 45_000;
const REAP_EVERY_MS = 15_000;
const MAX_SESSIONS = 2;
const PLAYLIST_WAIT_MS = 30_000;

export const PLAYLIST_NAME = 'index.m3u8';
export const SEGMENT_RE = /^seg\d{5}\.ts$/;

type Session = {
  id: string;
  sourceUrl: string;
  dir: string;
  proc: ChildProcess;
  lastAccess: number;
  exited: boolean;
  stderrTail: string;
};

const ROOT = path.join(os.tmpdir(), 'prism-tv');

// Survive Next.js dev-mode module reloads: keep the registry on globalThis.
const g = globalThis as unknown as { __prismTvSessions?: Map<string, Session>; __prismTvReaper?: NodeJS.Timeout };
const sessions: Map<string, Session> = g.__prismTvSessions ?? (g.__prismTvSessions = new Map());
const starting = new Map<string, Promise<Session>>();

type VideoPlan = 'copy' | 'transcode';

// A channel's video codec doesn't change; remember it so a restart skips the probe.
const planCache: Map<string, VideoPlan> =
  (globalThis as unknown as { __prismTvPlans?: Map<string, VideoPlan> }).__prismTvPlans ??
  ((globalThis as unknown as { __prismTvPlans?: Map<string, VideoPlan> }).__prismTvPlans = new Map());

/** 'copy' when the source video is H.264 (browsers play it as is), else 'transcode'. */
export function planFor(codecName: string | null | undefined): VideoPlan {
  return codecName === 'h264' ? 'copy' : 'transcode';
}

function probeVideoCodec(sourceUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const proc = spawn(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', '-probesize', '2000000', '-analyzeduration', '2000000',
      '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0',
      sourceUrl,
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), 10_000);
    proc.stdout?.on('data', (c: Buffer) => { out += c.toString(); });
    proc.on('error', () => { clearTimeout(timer); resolve(null); });
    proc.on('exit', () => { clearTimeout(timer); resolve(out.trim().split('\n')[0] || null); });
  });
}

export function ffmpegArgs(sourceUrl: string, dir: string, plan: VideoPlan): string[] {
  const video = plan === 'copy'
    ? ['-c:v', 'copy']
    : [
        '-vf', 'yadif=0:-1:1,scale=-2:720:flags=fast_bilinear',
        '-c:v', 'libx264', '-preset', 'superfast', '-profile:v', 'high', '-level', '4.0',
        // A keyframe every 2 s so each segment starts cleanly.
        '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
        '-b:v', '3500k', '-maxrate', '4500k', '-bufsize', '7000k',
      ];
  return [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-fflags', '+genpts+discardcorrupt',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
    '-i', sourceUrl,
    '-map', '0:v:0', '-map', '0:a:0?',
    ...video,
    '-c:a', 'aac', '-ac', '2', '-b:a', '160k',
    '-f', 'hls',
    '-hls_time', '2',
    '-hls_list_size', '8',
    '-hls_flags', 'delete_segments+independent_segments+omit_endlist',
    '-hls_segment_filename', path.join(dir, 'seg%05d.ts'),
    path.join(dir, PLAYLIST_NAME),
  ];
}

function stop(id: string): void {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  if (!s.exited) {
    s.proc.kill('SIGTERM');
    // ffmpeg normally exits within a few seconds; make sure it does.
    const force = setTimeout(() => { if (!s.exited) s.proc.kill('SIGKILL'); }, 5_000);
    force.unref?.();
  }
  void fs.rm(s.dir, { recursive: true, force: true }).catch(() => {});
}

function ensureReaper(): void {
  if (g.__prismTvReaper) return;
  g.__prismTvReaper = setInterval(() => {
    const now = Date.now();
    for (const s of sessions.values()) {
      if (s.exited || now - s.lastAccess > IDLE_MS) stop(s.id);
    }
  }, REAP_EVERY_MS);
  g.__prismTvReaper.unref?.();
}

async function start(id: string, sourceUrl: string): Promise<Session> {
  // Make room: drop the least recently watched channel.
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = [...sessions.values()].sort((a, b) => a.lastAccess - b.lastAccess)[0];
    if (!oldest) break;
    stop(oldest.id);
  }

  // A fresh folder per session, so a stopped session's cleanup can't delete a new one's files.
  await fs.mkdir(ROOT, { recursive: true });
  const dir = await fs.mkdtemp(path.join(ROOT, `${id.replace(/[^\w-]/g, '')}-`));

  let plan = planCache.get(id);
  if (!plan) {
    plan = planFor(await probeVideoCodec(sourceUrl));
    planCache.set(id, plan);
  }

  const proc = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ffmpegArgs(sourceUrl, dir, plan), {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const session: Session = { id, sourceUrl, dir, proc, lastAccess: Date.now(), exited: false, stderrTail: '' };
  proc.stderr?.on('data', (chunk: Buffer) => {
    session.stderrTail = (session.stderrTail + chunk.toString()).slice(-2000);
  });
  proc.on('exit', () => { session.exited = true; });
  proc.on('error', (err) => {
    session.exited = true;
    session.stderrTail += `\n${err.message}`;
  });

  sessions.set(id, session);
  ensureReaper();
  return session;
}

export class TvStreamError extends Error {}

/**
 * Returns the current playlist for a channel, starting ffmpeg if needed and
 * waiting for its first segments.
 */
export async function getPlaylist(id: string, sourceUrl: string): Promise<string> {
  let s = sessions.get(id);
  if (s && (s.exited || s.sourceUrl !== sourceUrl)) {
    stop(id);
    s = undefined;
  }
  if (!s) {
    // Two viewers opening the same channel together share one start.
    let pending = starting.get(id);
    if (!pending) {
      pending = start(id, sourceUrl).finally(() => starting.delete(id));
      starting.set(id, pending);
    }
    s = await pending;
  }
  s.lastAccess = Date.now();

  const file = path.join(s.dir, PLAYLIST_NAME);
  const deadline = Date.now() + PLAYLIST_WAIT_MS;
  while (Date.now() < deadline) {
    try {
      const text = await fs.readFile(file, 'utf8');
      if (text.includes('#EXTINF')) return text;
    } catch {
      // not written yet
    }
    if (s.exited) {
      const reason = s.stderrTail.trim().split('\n').pop() || 'the stream ended';
      stop(id);
      throw new TvStreamError(`Couldn't start the channel: ${reason}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new TvStreamError('The channel took too long to start');
}

/** Path of a segment of a running session, or null if there is none. */
export function segmentPath(id: string, name: string): string | null {
  if (!SEGMENT_RE.test(name)) return null;
  const s = sessions.get(id);
  if (!s) return null;
  s.lastAccess = Date.now();
  return path.join(s.dir, name);
}

/** Stops a channel now (the viewer left the page). */
export function stopSession(id: string): void {
  stop(id);
}

/** For tests. */
export function _sessionsForTest(): Map<string, Session> {
  return sessions;
}
