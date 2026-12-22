import { ffmpegArgs, planFor, SEGMENT_RE } from '../hlsSessions';

describe('TV relay (fork)', () => {
  it('copies H.264 video and re-encodes anything else', () => {
    expect(planFor('h264')).toBe('copy');
    expect(planFor('mpeg2video')).toBe('transcode');
    expect(planFor('hevc')).toBe('transcode');
    expect(planFor(null)).toBe('transcode');
  });

  it('passes H.264 through untouched but always makes AAC audio', () => {
    const args = ffmpegArgs('http://src', '/tmp/x', 'copy');
    expect(args.join(' ')).toContain('-c:v copy');
    expect(args.join(' ')).toContain('-c:a aac');
    expect(args).not.toContain('libx264');
  });

  it('deinterlaces and encodes 720p H.264 with 2-second keyframes for other video', () => {
    const args = ffmpegArgs('http://src', '/tmp/x', 'transcode').join(' ');
    expect(args).toContain('yadif');
    expect(args).toContain('scale=-2:720');
    expect(args).toContain('-c:v libx264');
    expect(args).toContain('-g 60');
  });

  it('serves only its own segment names', () => {
    expect(SEGMENT_RE.test('seg00042.ts')).toBe(true);
    expect(SEGMENT_RE.test('../etc/passwd')).toBe(false);
    expect(SEGMENT_RE.test('index.m3u8')).toBe(false);
  });
});
