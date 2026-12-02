import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  encodeGif,
  encodeVideo,
  extractFrame,
  type FfmpegTools,
  findFfmpeg,
  probeMedia,
} from './encode';

describe('findFfmpeg', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-ffmpeg-find-'));
  const stub = (name: string) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '#!/bin/sh\n');
    fs.chmodSync(file, 0o755);
  };

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('needs ffmpeg and ffprobe side by side', () => {
    stub('ffmpeg');
    expect(findFfmpeg(dir, [])).toBeNull();
    stub('ffprobe');
    expect(findFfmpeg(`/nonexistent:${dir}`, [])).toEqual({
      ffmpeg: path.join(dir, 'ffmpeg'),
      ffprobe: path.join(dir, 'ffprobe'),
    });
  });

  it('checks the known install directories before PATH', () => {
    expect(findFfmpeg('/somewhere/else', [dir])?.ffmpeg).toBe(
      path.join(dir, 'ffmpeg'),
    );
  });
});

// Runs the real encoder; skipped where ffmpeg isn't installed.
const tools = findFfmpeg();

describe.skipIf(!tools)('encoding with ffmpeg', () => {
  const ffmpeg = tools as FfmpegTools;
  let dir: string;
  let source: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-encode-test-'));
    source = path.join(dir, 'source.mov');
    // 2 s of moving test pattern at "retina" size for a 320×200pt region.
    execFileSync(ffmpeg.ffmpeg, [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x400:rate=60:duration=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      source,
    ]);
  });

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('probes size, duration and frame rate', async () => {
    const info = await probeMedia(ffmpeg, source);
    expect(info).toMatchObject({ width: 640, height: 400, fps: 60 });
    expect(info.duration).toBeCloseTo(2, 1);
  });

  it('encodes an MP4 at full resolution when it fits', async () => {
    const info = await probeMedia(ffmpeg, source);
    const out = path.join(dir, 'out.mp4');
    const result = await encodeVideo(ffmpeg, source, out, info, 9_500_000);

    expect(result).toMatchObject({
      width: 640,
      height: 400,
      attempts: 1,
      overTarget: false,
    });
    expect(fs.statSync(out).size).toBe(result.bytes);
    const out2 = await probeMedia(ffmpeg, out);
    expect(out2.fps).toBe(30);
  });

  it('retries a video with a bitrate when the first pass is too big', async () => {
    const info = await probeMedia(ffmpeg, source);
    const out = path.join(dir, 'small.mp4');
    const result = await encodeVideo(ffmpeg, source, out, info, 60_000);

    expect(result.attempts).toBeGreaterThan(1);
    expect(result.bytes).toBeLessThanOrEqual(60_000 * 1.1);
  });

  it('draws the GIF at point size', async () => {
    const info = await probeMedia(ffmpeg, source);
    const out = path.join(dir, 'out.gif');
    const result = await encodeGif(ffmpeg, source, out, info, 9_500_000, 320);

    expect(result).toMatchObject({ width: 320, height: 200, attempts: 1 });
    expect(fs.readFileSync(out).subarray(0, 6).toString()).toBe('GIF89a');
  });

  it('steps a GIF down until it fits, keeping the smallest if none does', async () => {
    const info = await probeMedia(ffmpeg, source);
    const out = path.join(dir, 'tiny.gif');
    const result = await encodeGif(ffmpeg, source, out, info, 20_000, 320);

    expect(result.attempts).toBeGreaterThan(1);
    expect(result.overTarget).toBe(result.bytes > 20_000);
    expect(fs.statSync(out).size).toBe(result.bytes);
  });

  it('extracts a still frame', async () => {
    const out = path.join(dir, 'poster.png');
    await extractFrame(ffmpeg, source, out, 0.5);
    expect(fs.existsSync(out)).toBe(true);
  });
});
