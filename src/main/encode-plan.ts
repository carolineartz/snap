/**
 * Picks encoder settings that fit a recording under a byte budget.
 *
 * The first attempt aims for quality; when its file comes out too big,
 * the next attempt is derived from how far over it landed. Everything
 * here is pure so the ladder can be tested without running ffmpeg.
 */

export interface MediaInfo {
  /** Pixels. */
  width: number;
  height: number;
  /** Seconds. */
  duration: number;
  /**
   * Average frames per second. screencapture writes variable frame rate,
   * emitting frames only when the screen changes, so for a recording this
   * says how much moved, not how smooth the motion was. Output rates are
   * fixed rather than derived from it.
   */
  fps: number;
}

export interface GifParams {
  fps: number;
  /** Output width in pixels; height follows the source aspect ratio. */
  width: number;
}

export interface VideoParams {
  fps: number;
  width: number;
  /** Constant-quality pass. Set exactly one of `crf` and `bitrateKbps`. */
  crf?: number;
  /** Two-pass average bitrate for the whole stream. */
  bitrateKbps?: number;
}

// GIFs are drawn at point size (1×): a retina-resolution GIF is about four
// times the bytes for a sharpness GitHub's comment column mostly scales
// away. 15 fps keeps UI motion smooth.
export const GIF_START_FPS = 15;
export const GIF_MAX_LONG_SIDE = 1200;

// When a GIF is over budget, frame rate goes first, down to a still-smooth
// floor; then resolution, down to where small UI text stays legible; then
// both again to their last-resort floors.
const GIF_FPS_FLOOR = 10;
const GIF_LONG_SIDE_FLOOR = 640;
const GIF_FPS_LAST_RESORT = 6;
const GIF_LONG_SIDE_LAST_RESORT = 480;

// Measured on screen recordings: GIF bytes grow a little slower than
// frames × pixels (static regions and diff rectangles compress well). Using
// an exponent under 1 makes each step cut a bit deeper than a linear
// estimate would, so the ladder rarely needs an extra attempt.
const GIF_SIZE_EXPONENT = 0.85;
// Rounding fps and widths to whole/even numbers leaves a sliver of
// "remaining" reduction; this close to 1 counts as fitting.
const GIF_FIT_TOLERANCE = 0.97;

// Video keeps retina sharpness up to 1080p-class output. CRF 26 with x264's
// slow preset leaves screen text crisp at a fraction of the source size.
export const VIDEO_MAX_LONG_SIDE = 1920;
export const VIDEO_FPS = 30;
export const VIDEO_CRF = 26;

const VIDEO_LONG_SIDE_FLOOR = 640;
const VIDEO_FPS_FLOOR = 15;
// Bits per pixel per frame below which x264 output turns to mush; under it
// the resolution drops instead of the quality.
const VIDEO_MIN_BPP = 0.04;
const VIDEO_MIN_BITRATE_KBPS = 40;

// Leave room for container overhead and encoder overshoot.
const BUDGET_HEADROOM = 0.92;

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/** Output width that fits `maxLongSide` without upscaling. */
export function fitWidth(
  width: number,
  height: number,
  maxLongSide: number,
): number {
  const longSide = Math.max(width, height);
  const scale = Math.min(1, maxLongSide / longSide);
  return even(width * scale);
}

function longSideFor(width: number, source: MediaInfo): number {
  return Math.max(width, (width * source.height) / source.width);
}

function widthForLongSide(longSide: number, source: MediaInfo): number {
  return fitWidth(source.width, source.height, longSide);
}

/**
 * @param pointWidth the recorded area's width in points; the GIF is drawn
 *   at that size rather than the retina pixel size of the source.
 */
export function initialGifParams(
  source: MediaInfo,
  pointWidth: number,
): GifParams {
  const pointScale = Math.min(1, pointWidth / source.width);
  const width = fitWidth(
    source.width * pointScale,
    source.height * pointScale,
    GIF_MAX_LONG_SIDE,
  );
  return { fps: GIF_START_FPS, width };
}

/**
 * Settings for the next GIF attempt after one came out at `measuredBytes`,
 * or null when both frame rate and size are already at their floors.
 */
export function nextGifParams(
  current: GifParams,
  measuredBytes: number,
  targetBytes: number,
  source: MediaInfo,
): GifParams | null {
  // Fraction of frames × pixels to keep.
  let remaining =
    ((targetBytes * BUDGET_HEADROOM) / measuredBytes) **
    (1 / GIF_SIZE_EXPONENT);
  if (remaining >= GIF_FIT_TOLERANCE) return null;

  let { fps, width } = current;

  const lowerFps = (floor: number) => {
    if (remaining >= GIF_FIT_TOLERANCE || fps <= floor) return;
    const next = Math.max(floor, Math.floor(fps * remaining));
    remaining /= next / fps;
    fps = next;
  };

  const lowerLongSide = (floor: number) => {
    const longSide = longSideFor(width, source);
    if (remaining >= GIF_FIT_TOLERANCE || longSide <= floor) return;
    const nextLong = Math.max(floor, longSide * Math.sqrt(remaining));
    const next = Math.min(width, widthForLongSide(nextLong, source));
    remaining /= (next / width) ** 2;
    width = next;
  };

  lowerFps(GIF_FPS_FLOOR);
  lowerLongSide(GIF_LONG_SIDE_FLOOR);
  lowerFps(GIF_FPS_LAST_RESORT);
  lowerLongSide(GIF_LONG_SIDE_LAST_RESORT);

  if (fps === current.fps && width === current.width) return null;
  return { fps, width };
}

export function initialVideoParams(source: MediaInfo): VideoParams {
  return {
    fps: VIDEO_FPS,
    width: fitWidth(source.width, source.height, VIDEO_MAX_LONG_SIDE),
    crf: VIDEO_CRF,
  };
}

/**
 * Settings for the next video attempt: a two-pass encode at the bitrate the
 * budget allows, at a resolution that bitrate can carry. Null when even the
 * floor resolution would need a uselessly low bitrate.
 */
export function nextVideoParams(
  current: VideoParams,
  measuredBytes: number,
  targetBytes: number,
  source: MediaInfo,
): VideoParams | null {
  const bitrateKbps = current.bitrateKbps
    ? (current.bitrateKbps * targetBytes * BUDGET_HEADROOM) / measuredBytes
    : (targetBytes * 8 * BUDGET_HEADROOM) /
      Math.max(source.duration, 0.1) /
      1000;
  if (bitrateKbps < VIDEO_MIN_BITRATE_KBPS) return null;

  let { fps, width } = current;
  const aspect = source.height / source.width;
  const bpp = () => (bitrateKbps * 1000) / (width * width * aspect * fps);

  while (
    bpp() < VIDEO_MIN_BPP &&
    longSideFor(width, source) > VIDEO_LONG_SIDE_FLOOR
  ) {
    const nextLong = Math.max(
      VIDEO_LONG_SIDE_FLOOR,
      longSideFor(width, source) * 0.8,
    );
    // Just above the floor, rounding to an even width can land on the same
    // width again (214 of a 1000×3000 source is 642 tall); that is as small
    // as it gets.
    const nextWidth = widthForLongSide(nextLong, source);
    if (nextWidth >= width) break;
    width = nextWidth;
  }
  if (bpp() < VIDEO_MIN_BPP && fps > VIDEO_FPS_FLOOR) fps = VIDEO_FPS_FLOOR;

  return { fps, width, bitrateKbps: Math.floor(bitrateKbps) };
}

/** Height ffmpeg produces for `scale=<width>:-2`. */
export function scaledHeight(width: number, source: MediaInfo): number {
  return even((width * source.height) / source.width);
}

/** Where to grab the library thumbnail: early, but past any start-up frame. */
export function posterTime(duration: number): number {
  return Math.min(0.5, Math.max(0, duration * 0.1));
}
