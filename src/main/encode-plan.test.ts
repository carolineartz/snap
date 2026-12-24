import { describe, expect, it } from 'vitest';
import {
  fitWidth,
  GIF_MAX_LONG_SIDE,
  initialGifParams,
  initialVideoParams,
  type MediaInfo,
  nextGifParams,
  nextVideoParams,
  posterTime,
  scaledHeight,
  VIDEO_CRF,
  VIDEO_MAX_LONG_SIDE,
} from './encode-plan';

// A full-screen recording on a 1512×982pt retina display.
const retinaFullScreen: MediaInfo = {
  width: 3024,
  height: 1964,
  duration: 10,
  fps: 52.6,
};

const MB = 1_000_000;

describe('fitWidth', () => {
  it('scales the long side down to the cap and keeps widths even', () => {
    expect(fitWidth(3024, 1964, 1920)).toBe(1920);
    expect(fitWidth(1000, 3000, 1500)).toBe(500);
    expect(fitWidth(1001, 601, 4000)).toBe(1002);
  });

  it('never upscales', () => {
    expect(fitWidth(640, 400, 1920)).toBe(640);
  });
});

describe('initialGifParams', () => {
  it('draws the GIF at point size, capped on the long side', () => {
    expect(initialGifParams(retinaFullScreen, 1512)).toEqual({
      fps: 15,
      width: GIF_MAX_LONG_SIDE,
    });
    expect(
      initialGifParams(
        { width: 1600, height: 1000, duration: 5, fps: 60 },
        800,
      ),
    ).toEqual({ fps: 15, width: 800 });
  });

  it('caps tall regions by height', () => {
    const tall: MediaInfo = { width: 800, height: 3200, duration: 5, fps: 30 };
    expect(initialGifParams(tall, 200)).toEqual({ fps: 15, width: 200 });
    // 800×3200 → long side capped at 1200
    expect(initialGifParams(tall, 800)).toEqual({ fps: 15, width: 300 });
  });

  it('ignores a low average rate from a mostly still recording', () => {
    const still: MediaInfo = { width: 1000, height: 600, duration: 4, fps: 3 };
    expect(initialGifParams(still, 500).fps).toBe(15);
    expect(initialVideoParams(still).fps).toBe(30);
  });
});

describe('nextGifParams', () => {
  it('drops the frame rate first, then the size', () => {
    const next = nextGifParams(
      { fps: 15, width: 1200 },
      28.6 * MB,
      9.5 * MB,
      retinaFullScreen,
    );
    expect(next?.fps).toBe(10);
    expect(next?.width).toBeLessThan(1200);
    expect(next?.width).toBeGreaterThanOrEqual(640);
  });

  it('only lowers the frame rate when that alone fits the budget', () => {
    expect(
      nextGifParams(
        { fps: 15, width: 1200 },
        10.5 * MB,
        9.5 * MB,
        retinaFullScreen,
      ),
    ).toEqual({ fps: 12, width: 1200 });
  });

  it('goes past the first floors for a recording far over budget', () => {
    const next = nextGifParams(
      { fps: 10, width: 640 },
      40 * MB,
      9.5 * MB,
      retinaFullScreen,
    );
    expect(next?.fps).toBe(6);
    expect(next?.width).toBe(480);
  });

  it('gives up once frame rate and size are at their last-resort floors', () => {
    expect(
      nextGifParams(
        { fps: 6, width: 480 },
        20 * MB,
        9.5 * MB,
        retinaFullScreen,
      ),
    ).toBeNull();
  });

  it('returns null when the attempt already fits', () => {
    expect(
      nextGifParams(
        { fps: 15, width: 800 },
        3 * MB,
        9.5 * MB,
        retinaFullScreen,
      ),
    ).toBeNull();
  });
});

describe('initialVideoParams', () => {
  it('keeps retina pixels up to the cap at 30 fps with constant quality', () => {
    expect(initialVideoParams(retinaFullScreen)).toEqual({
      fps: 30,
      width: VIDEO_MAX_LONG_SIDE,
      crf: VIDEO_CRF,
    });
    expect(
      initialVideoParams({ width: 1200, height: 800, duration: 3, fps: 24 }),
    ).toEqual({ fps: 30, width: 1200, crf: VIDEO_CRF });
  });
});

describe('nextVideoParams', () => {
  it('switches to a bitrate that fits the budget over the duration', () => {
    const source = { ...retinaFullScreen, duration: 60 };
    const next = nextVideoParams(
      { fps: 30, width: 1920, crf: 26 },
      14 * MB,
      9.5 * MB,
      source,
    );
    // 9.5 MB × 8 bits × 0.92 headroom / 60 s ≈ 1165 kbps
    expect(next?.bitrateKbps).toBe(1165);
    expect(next?.crf).toBeUndefined();
  });

  it('lowers the resolution when the bitrate is too thin for it', () => {
    const source = { ...retinaFullScreen, duration: 600 };
    const next = nextVideoParams(
      { fps: 30, width: 1920, crf: 26 },
      60 * MB,
      9.5 * MB,
      source,
    );
    expect(next?.width).toBeLessThan(1920);
    expect(next?.width).toBeGreaterThanOrEqual(640);
  });

  it('stops shrinking when rounding keeps a tall area just over the floor', () => {
    const source = { width: 1000, height: 3000, duration: 600, fps: 30 };
    const next = nextVideoParams(
      { fps: 30, width: 640, crf: 26 },
      60 * MB,
      9.5 * MB,
      source,
    );
    // 214 × 3 = 642, over the 640 floor, but 640 / 3 rounds back to 214.
    expect(next).toEqual({ fps: 15, width: 214, bitrateKbps: 116 });
  });

  it('scales a previous bitrate by how far over it landed', () => {
    const next = nextVideoParams(
      { fps: 30, width: 1280, bitrateKbps: 1000 },
      10.5 * MB,
      9.5 * MB,
      { width: 1280, height: 800, duration: 70, fps: 30 },
    );
    expect(next?.bitrateKbps).toBe(832);
  });

  it('returns null when the budget allows almost no bitrate', () => {
    expect(
      nextVideoParams({ fps: 30, width: 1920, crf: 26 }, 50 * MB, 100_000, {
        ...retinaFullScreen,
        duration: 600,
      }),
    ).toBeNull();
  });
});

describe('scaledHeight', () => {
  it('matches ffmpeg scale=<w>:-2', () => {
    // 1920 × 1964 / 3024 = 1246.98 → nearest even
    expect(scaledHeight(1920, retinaFullScreen)).toBe(1246);
  });
});

describe('posterTime', () => {
  it('grabs an early frame without running past a short clip', () => {
    expect(posterTime(30)).toBe(0.5);
    expect(posterTime(2)).toBeCloseTo(0.2);
    expect(posterTime(0)).toBe(0);
  });
});
