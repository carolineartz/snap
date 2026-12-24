import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import log from 'electron-log';
import {
  type GifParams,
  initialGifParams,
  initialVideoParams,
  type MediaInfo,
  nextGifParams,
  nextVideoParams,
  type VideoParams,
} from './encode-plan';

const execFileAsync = promisify(execFile);

const ENCODE_TIMEOUT_MS = 10 * 60_000;
const MAX_ATTEMPTS = 4;

export interface FfmpegTools {
  ffmpeg: string;
  ffprobe: string;
}

export interface EncodeResult {
  bytes: number;
  width: number;
  height: number;
  attempts: number;
  /** True when even the smallest attempt is over the target. */
  overTarget: boolean;
}

// Apps launched from Finder get a minimal PATH without Homebrew, so look in
// the usual install locations before falling back to PATH.
const SEARCH_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin'];

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** ffmpeg and ffprobe from the same directory, or null if not installed. */
export function findFfmpeg(
  searchPath: string | undefined = process.env.PATH,
  knownDirs: readonly string[] = SEARCH_DIRS,
): FfmpegTools | null {
  const dirs = [...knownDirs, ...(searchPath?.split(':') ?? [])];
  for (const dir of dirs) {
    if (!dir) continue;
    const ffmpeg = path.join(dir, 'ffmpeg');
    const ffprobe = path.join(dir, 'ffprobe');
    if (isExecutable(ffmpeg) && isExecutable(ffprobe)) {
      return { ffmpeg, ffprobe };
    }
  }
  return null;
}

async function runFfmpeg(tools: FfmpegTools, args: string[]): Promise<void> {
  await execFileAsync(
    tools.ffmpeg,
    ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args],
    { timeout: ENCODE_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
  );
}

function parseRate(rate: string | undefined): number {
  if (!rate) return 0;
  const [num, den] = rate.split('/').map(Number);
  if (!den) return num || 0;
  return num / den;
}

export async function probeMedia(
  tools: FfmpegTools,
  file: string,
): Promise<MediaInfo> {
  const { stdout } = await execFileAsync(
    tools.ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,avg_frame_rate:format=duration',
      '-of',
      'json',
      file,
    ],
    { timeout: 30_000 },
  );
  const parsed = JSON.parse(stdout) as {
    streams?: { width?: number; height?: number; avg_frame_rate?: string }[];
    format?: { duration?: string };
  };
  const stream = parsed.streams?.[0];
  if (!stream?.width || !stream.height) {
    throw new Error(`No video stream in ${file}`);
  }
  return {
    width: stream.width,
    height: stream.height,
    duration: Number(parsed.format?.duration) || 0,
    fps: parseRate(stream.avg_frame_rate),
  };
}

export async function extractFrame(
  tools: FfmpegTools,
  input: string,
  output: string,
  atSeconds: number,
): Promise<void> {
  await runFfmpeg(tools, [
    '-ss',
    atSeconds.toFixed(3),
    '-i',
    input,
    '-frames:v',
    '1',
    output,
  ]);
}

async function encodeGifAttempt(
  tools: FfmpegTools,
  input: string,
  output: string,
  { fps, width }: GifParams,
  workDir: string,
): Promise<void> {
  // Two passes over the input. In a single split graph, every scaled frame
  // waits in memory until palettegen has seen the last one, which is tens
  // of GB for a long recording.
  const palette = path.join(workDir, 'palette.png');
  const frames = `fps=${fps},scale=${width}:-2:flags=lanczos`;

  // stats_mode=diff builds the palette from what moves, so animated UI
  // keeps its colors; ordered (bayer) dithering is stable from frame to
  // frame, which keeps the diff rectangles small.
  await runFfmpeg(tools, [
    '-i',
    input,
    '-an',
    '-vf',
    `${frames},palettegen=stats_mode=diff`,
    '-frames:v',
    '1',
    '-update',
    '1',
    palette,
  ]);
  await runFfmpeg(tools, [
    '-i',
    input,
    '-i',
    palette,
    '-an',
    '-lavfi',
    `[0:v]${frames}[v];[v][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
    '-loop',
    '0',
    output,
  ]);
}

function videoArgs(params: VideoParams): string[] {
  return [
    '-an',
    '-vf',
    `fps=${params.fps},scale=${params.width}:-2:flags=lanczos`,
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-pix_fmt',
    'yuv420p',
  ];
}

async function encodeVideoAttempt(
  tools: FfmpegTools,
  input: string,
  output: string,
  params: VideoParams,
  workDir: string,
): Promise<void> {
  if (params.crf !== undefined) {
    await runFfmpeg(tools, [
      '-i',
      input,
      ...videoArgs(params),
      '-crf',
      String(params.crf),
      '-movflags',
      '+faststart',
      output,
    ]);
    return;
  }

  // Two passes: the first measures the whole clip so the second can spend
  // the bitrate budget where the motion is and land on the target size.
  const passLog = path.join(workDir, 'x264-pass');
  const bitrate = `${params.bitrateKbps}k`;
  await runFfmpeg(tools, [
    '-i',
    input,
    ...videoArgs(params),
    '-b:v',
    bitrate,
    '-pass',
    '1',
    '-passlogfile',
    passLog,
    '-f',
    'mp4',
    os.devNull,
  ]);
  await runFfmpeg(tools, [
    '-i',
    input,
    ...videoArgs(params),
    '-b:v',
    bitrate,
    '-pass',
    '2',
    '-passlogfile',
    passLog,
    '-movflags',
    '+faststart',
    output,
  ]);
}

/**
 * Encode attempts until one fits `targetBytes`, then move it to `output`.
 * When none fits, the smallest attempt is kept and flagged.
 */
async function encodeToFit<P>(
  output: string,
  targetBytes: number,
  first: P,
  next: (current: P, measuredBytes: number) => P | null,
  attempt: (file: string, params: P, workDir: string) => Promise<void>,
  describe: (params: P) => string,
): Promise<Omit<EncodeResult, 'width' | 'height'>> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'snap-encode-'));
  const ext = path.extname(output);
  let best: { file: string; bytes: number } | null = null;
  let params: P | null = first;
  let attempts = 0;

  try {
    while (params && attempts < MAX_ATTEMPTS) {
      attempts += 1;
      const file = path.join(workDir, `attempt-${attempts}${ext}`);
      const started = Date.now();
      await attempt(file, params, workDir);
      const bytes = fs.statSync(file).size;
      log.info(
        `Encode attempt ${attempts} (${describe(params)}): ${bytes} bytes in ${Date.now() - started}ms`,
      );
      if (!best || bytes < best.bytes) best = { file, bytes };
      if (bytes <= targetBytes) break;
      params = next(params, bytes);
    }
    if (!best) throw new Error('Encoder produced no output');

    fs.copyFileSync(best.file, output);
    return {
      bytes: best.bytes,
      attempts,
      overTarget: best.bytes > targetBytes,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

async function withOutputSize(
  tools: FfmpegTools,
  output: string,
  result: Omit<EncodeResult, 'width' | 'height'>,
): Promise<EncodeResult> {
  const info = await probeMedia(tools, output);
  return { ...result, width: info.width, height: info.height };
}

/** H.264 MP4 that plays inline on GitHub, Slack and in browsers. */
export async function encodeVideo(
  tools: FfmpegTools,
  input: string,
  output: string,
  source: MediaInfo,
  targetBytes: number,
): Promise<EncodeResult> {
  const result = await encodeToFit<VideoParams>(
    output,
    targetBytes,
    initialVideoParams(source),
    (current, bytes) => nextVideoParams(current, bytes, targetBytes, source),
    (file, params, workDir) =>
      encodeVideoAttempt(tools, input, file, params, workDir),
    (p) =>
      `${p.width}px ${p.fps}fps ${p.crf !== undefined ? `crf ${p.crf}` : `${p.bitrateKbps}kbps`}`,
  );
  return withOutputSize(tools, output, result);
}

/**
 * Looping GIF drawn at point size.
 * @param pointWidth width of the recorded area in points
 */
export async function encodeGif(
  tools: FfmpegTools,
  input: string,
  output: string,
  source: MediaInfo,
  targetBytes: number,
  pointWidth: number,
): Promise<EncodeResult> {
  const result = await encodeToFit<GifParams>(
    output,
    targetBytes,
    initialGifParams(source, pointWidth),
    (current, bytes) => nextGifParams(current, bytes, targetBytes, source),
    (file, params, workDir) =>
      encodeGifAttempt(tools, input, file, params, workDir),
    (p) => `${p.width}px ${p.fps}fps`,
  );
  return withOutputSize(tools, output, result);
}
