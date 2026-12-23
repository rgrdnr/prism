import { channelHlsBase, rewritePlaylist, safeHlsPath } from '../tvnow';

jest.mock('@/lib/db/client', () => ({ db: {} }));

const DVR = 'http://192.168.0.151:8089';

describe('tvnow HLS proxy helpers', () => {
  it('builds the Channels DVR HLS base for a channel', () => {
    expect(channelHlsBase(`${DVR}/`, 700003)).toBe(`${DVR}/devices/ANY/channels/700003/hls/`);
  });

  it('points master playlist variants at the Prism proxy', () => {
    const master = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=8000000,CODECS="avc1.64002a,mp4a.40.2",RESOLUTION=1920x1080',
      `${DVR}/devices/ANY/channels/700003/hls/stream.m3u8?vcodec=h264&acodec=aac`,
      '/devices/ANY/channels/700003/hls/other.m3u8',
    ].join('\n');
    const out = rewritePlaylist(master, DVR, 700003).split('\n');
    expect(out[2]).toBe('/api/tvnow/hls/700003/stream.m3u8?vcodec=h264&acodec=aac');
    expect(out[3]).toBe('/api/tvnow/hls/700003/other.m3u8');
    expect(out[1]).toContain('BANDWIDTH');
  });

  it('leaves relative segment names alone', () => {
    const variant = '#EXTM3U\n#EXTINF:2.4,\nstream.m3u8/stream1.ts?vcodec=h264';
    expect(rewritePlaylist(variant, DVR, 700003)).toBe(variant);
  });

  it('never rewrites another channel or host', () => {
    const line = `${DVR}/devices/ANY/channels/700004/hls/stream.m3u8`;
    expect(rewritePlaylist(line, DVR, 700003)).toBe(line);
  });

  it('accepts only plain path pieces', () => {
    expect(safeHlsPath(['master.m3u8'])).toBe('master.m3u8');
    expect(safeHlsPath(['stream.m3u8', 'stream12.ts'])).toBe('stream.m3u8/stream12.ts');
    expect(safeHlsPath(['..', 'etc'])).toBeNull();
    expect(safeHlsPath(['a/b'])).toBeNull();
    expect(safeHlsPath([])).toBeNull();
    expect(safeHlsPath(['a', 'b', 'c', 'd'])).toBeNull();
  });
});

describe('withClosedCaptions', () => {
  const { withClosedCaptions, feedMasterPlaylist } = jest.requireActual('../tvnow') as typeof import('../tvnow');

  it('declares the in-band captions on every variant of a master playlist', () => {
    const master = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=8000000,RESOLUTION=1920x1080\n/api/tvnow/hls/700101/stream.m3u8?x=1\n';
    const out = withClosedCaptions(master);
    expect(out).toContain('#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc"');
    expect(out).toContain('#EXT-X-VERSION:4');
    expect(out).toContain('BANDWIDTH=8000000,RESOLUTION=1920x1080,CLOSED-CAPTIONS="cc"');
    expect(out.indexOf('#EXT-X-MEDIA')).toBeLessThan(out.indexOf('#EXT-X-STREAM-INF'));
  });

  it('leaves media playlists and already-declared masters alone', () => {
    const media = '#EXTM3U\n#EXTINF:2.0,\nstream1.ts\n';
    expect(withClosedCaptions(media)).toBe(media);
    const declared = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CLOSED-CAPTIONS=NONE\na.m3u8\n';
    expect(withClosedCaptions(declared)).toBe(declared);
  });

  it('builds a feed master that points at the relay playlist', () => {
    const out = feedMasterPlaylist();
    expect(out).toContain('CLOSED-CAPTIONS="cc"');
    expect(out.trim().split('\n').pop()).toBe('index.m3u8');
  });
});
