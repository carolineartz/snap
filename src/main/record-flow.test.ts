import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  screen: { getPrimaryDisplay: () => ({ scaleFactor: 2 }) },
}));
vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('node:fs', () => ({
  default: { rmSync: vi.fn(), copyFileSync: vi.fn() },
}));
vi.mock('./capture', () => ({
  generateThumbnail: vi.fn(),
  getFrontmostApp: vi.fn(() => 'Safari'),
  getSnapsDir: vi.fn(() => '/snaps'),
  getThumbsDir: vi.fn(() => '/snaps/thumbs'),
}));
vi.mock('./clipboard', () => ({ copyFileToClipboard: vi.fn() }));
vi.mock('./database', () => ({ getSnap: vi.fn(), insertSnap: vi.fn() }));
vi.mock('./encode', () => ({
  encodeGif: vi.fn(),
  encodeVideo: vi.fn(),
  extractFrame: vi.fn(),
  findFfmpeg: vi.fn(),
  probeMedia: vi.fn(),
}));
vi.mock('./region-window', () => ({
  cancelRegionSelection: vi.fn(),
  closeRegionWindows: vi.fn(),
  selectRegion: vi.fn(),
}));
vi.mock('./screen-recorder', () => ({
  getRecordingTempDir: vi.fn(() => '/tmp/rec'),
  keepUnsavedRecording: vi.fn(() => '/kept/rec.mov'),
  startScreenRecording: vi.fn(),
}));
vi.mock('./settings', () => ({ getSettings: vi.fn() }));
vi.mock('./snap-window', () => ({
  createSnapWindow: vi.fn(),
  reopenSnapWindow: vi.fn(),
}));
vi.mock('./vision', () => ({ runVisionForSnap: vi.fn() }));

import { IDLE_RECORDING_STATE } from '../shared/recording';
import { DEFAULT_SETTINGS } from '../shared/settings';
import { copyFileToClipboard } from './clipboard';
import { getSnap, insertSnap, type SnapRecord } from './database';
import { encodeGif, encodeVideo, findFfmpeg, probeMedia } from './encode';
import {
  abortRecording,
  configureRecordFlow,
  getRecordingState,
  makeGifFromVideo,
  stopRecording,
  toggleRecording,
} from './record-flow';
import {
  cancelRegionSelection,
  closeRegionWindows,
  type RegionSelection,
  selectRegion,
} from './region-window';
import { keepUnsavedRecording, startScreenRecording } from './screen-recorder';
import { getSettings } from './settings';
import { createSnapWindow, reopenSnapWindow } from './snap-window';
import { runVisionForSnap } from './vision';

const tools = { ffmpeg: '/bin/ffmpeg', ffprobe: '/bin/ffprobe' };

const selection = {
  display: { bounds: { x: 0, y: 0, width: 1512, height: 982 } },
  rect: { x: 100, y: 50, width: 400, height: 300 },
  displayNumber: 1,
} as unknown as RegionSelection;

const source = { width: 800, height: 600, duration: 4.2, fps: 52 };

const hooks = {
  notifyTrayUpdated: vi.fn(),
  onStateChange: vi.fn(),
  onElapsed: vi.fn(),
  onSelectionStart: vi.fn(),
  notify: vi.fn(),
};

/** A fake screencapture: resolves `done` when stopped. */
function fakeRecorder(producesFile = true) {
  let finish: (ok: boolean) => void = () => {};
  const done = new Promise<boolean>((resolve) => {
    finish = resolve;
  });
  const recorder = {
    stop: vi.fn(() => finish(producesFile)),
    abort: vi.fn(() => finish(false)),
    done,
  };
  vi.mocked(startScreenRecording).mockReturnValue(recorder);
  return recorder;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.clearAllMocks();
  configureRecordFlow(hooks);
  vi.mocked(findFfmpeg).mockReturnValue(tools);
  vi.mocked(getSettings).mockReturnValue(DEFAULT_SETTINGS);
  vi.mocked(selectRegion).mockResolvedValue(selection);
  vi.mocked(probeMedia).mockResolvedValue(source);
  vi.mocked(encodeVideo).mockResolvedValue({
    bytes: 2_000_000,
    width: 800,
    height: 600,
    attempts: 1,
    overTarget: false,
  });
  vi.mocked(encodeGif).mockResolvedValue({
    bytes: 3_000_000,
    width: 400,
    height: 300,
    attempts: 2,
    overTarget: false,
  });
  vi.mocked(runVisionForSnap).mockResolvedValue(undefined);
});

afterEach(async () => {
  stopRecording();
  await flush();
});

describe('toggleRecording', () => {
  it('picks an area, records it, and saves an MP4 snap over that area', async () => {
    const recorder = fakeRecorder();
    const run = toggleRecording('video');
    await flush();

    expect(hooks.onSelectionStart).toHaveBeenCalled();
    expect(selectRegion).toHaveBeenCalledWith('video');
    expect(startScreenRecording).toHaveBeenCalledWith(
      expect.objectContaining({
        rect: selection.rect,
        displayNumber: 1,
        showClicks: true,
        maxSeconds: 600,
      }),
    );
    expect(getRecordingState()).toMatchObject({
      phase: 'recording',
      kind: 'video',
    });

    await toggleRecording('video');
    expect(recorder.stop).toHaveBeenCalled();
    await run;

    expect(encodeVideo).toHaveBeenCalledWith(
      tools,
      expect.stringMatching(/^\/tmp\/rec\/.+\.mov$/),
      expect.stringMatching(/^\/snaps\/.+\.mp4$/),
      source,
      9_500_000,
    );
    expect(insertSnap).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'video',
        sourceApp: 'Safari',
        width: 800,
        height: 600,
        duration: 4.2,
        fileSize: 2_000_000,
        captureScale: 2,
      }),
    );
    // bottom-right of the recorded area
    expect(createSnapWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'video',
        cursorX: 500,
        cursorY: 350,
        display: selection.display,
      }),
    );
    expect(closeRegionWindows).toHaveBeenCalled();
    expect(fs.rmSync).toHaveBeenCalledWith(expect.stringMatching(/\.mov$/), {
      force: true,
    });
    expect(hooks.notifyTrayUpdated).toHaveBeenCalled();
    expect(hooks.notify).not.toHaveBeenCalled();
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
    expect(hooks.onStateChange.mock.calls.map(([s]) => s.phase)).toEqual([
      'selecting',
      'recording',
      'processing',
      'idle',
    ]);
  });

  it('encodes a GIF at the selected point width', async () => {
    const recorder = fakeRecorder();
    const run = toggleRecording('gif');
    await flush();
    recorder.stop();
    await run;

    expect(encodeGif).toHaveBeenCalledWith(
      tools,
      expect.any(String),
      expect.stringMatching(/\.gif$/),
      source,
      9_500_000,
      400,
    );
    expect(insertSnap).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'gif', fileSize: 3_000_000 }),
    );
  });

  it('saves a video instead when the GIF encode fails', async () => {
    vi.mocked(encodeGif).mockRejectedValue(new Error('palettegen died'));
    const recorder = fakeRecorder();
    const run = toggleRecording('gif');
    await flush();
    recorder.stop();
    await run;

    expect(encodeVideo).toHaveBeenCalled();
    expect(insertSnap).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'video' }),
    );
    expect(hooks.notify).toHaveBeenCalledWith(
      'Saved as a video instead',
      expect.any(String),
    );
  });

  it('stops whichever recording is running from either shortcut', async () => {
    const recorder = fakeRecorder();
    const run = toggleRecording('video');
    await flush();
    await toggleRecording('gif');
    await run;

    expect(recorder.stop).toHaveBeenCalled();
    expect(encodeGif).not.toHaveBeenCalled();
    expect(encodeVideo).toHaveBeenCalled();
  });

  it('cancels the area picker when pressed again while selecting', async () => {
    let resolveSelection: (value: RegionSelection | null) => void = () => {};
    vi.mocked(selectRegion).mockReturnValue(
      new Promise((resolve) => {
        resolveSelection = resolve;
      }),
    );
    vi.mocked(cancelRegionSelection).mockImplementation(() =>
      resolveSelection(null),
    );

    const run = toggleRecording('video');
    await flush();
    expect(getRecordingState().phase).toBe('selecting');

    await toggleRecording('video');
    await run;
    expect(cancelRegionSelection).toHaveBeenCalled();
    expect(startScreenRecording).not.toHaveBeenCalled();
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
  });

  it('returns to idle when the area picker is escaped', async () => {
    vi.mocked(selectRegion).mockResolvedValue(null);
    await toggleRecording('gif');

    expect(startScreenRecording).not.toHaveBeenCalled();
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
  });

  it('explains how to install ffmpeg instead of recording without it', async () => {
    vi.mocked(findFfmpeg).mockReturnValue(null);
    await toggleRecording('video');

    expect(selectRegion).not.toHaveBeenCalled();
    expect(hooks.notify).toHaveBeenCalledWith(
      'ffmpeg not found',
      expect.stringContaining('brew install ffmpeg'),
    );
  });

  it('reports when screencapture left no movie', async () => {
    const recorder = fakeRecorder(false);
    const run = toggleRecording('video');
    await flush();
    recorder.stop();
    await run;

    expect(encodeVideo).not.toHaveBeenCalled();
    expect(insertSnap).not.toHaveBeenCalled();
    expect(hooks.notify).toHaveBeenCalledWith(
      'Nothing was recorded',
      expect.any(String),
    );
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
  });

  it('keeps the original movie when it can’t be saved', async () => {
    vi.mocked(encodeVideo).mockRejectedValue(new Error('timed out'));
    const recorder = fakeRecorder();
    const run = toggleRecording('video');
    await flush();
    recorder.stop();
    await run;

    expect(insertSnap).not.toHaveBeenCalled();
    expect(fs.rmSync).not.toHaveBeenCalled();
    expect(keepUnsavedRecording).toHaveBeenCalledWith(
      expect.stringMatching(/^\/tmp\/rec\/.+\.mov$/),
    );
    expect(hooks.notify).toHaveBeenCalledWith(
      'Could not save the recording',
      expect.stringContaining('/kept/rec.mov'),
    );
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
  });

  it('warns when the smallest encode is still over GitHub’s limit', async () => {
    vi.mocked(encodeVideo).mockResolvedValue({
      bytes: 12_300_000,
      width: 640,
      height: 480,
      attempts: 4,
      overTarget: true,
    });
    const recorder = fakeRecorder();
    const run = toggleRecording('video');
    await flush();
    recorder.stop();
    await run;

    expect(hooks.notify).toHaveBeenCalledWith(
      'Video is 12.3 MB',
      expect.stringContaining('10 MB'),
    );
  });

  it('copies the file when copy-on-capture is on', async () => {
    vi.mocked(getSettings).mockReturnValue({
      ...DEFAULT_SETTINGS,
      copyOnCapture: true,
      showClicksInRecordings: false,
    });
    const recorder = fakeRecorder();
    const run = toggleRecording('gif');
    await flush();
    expect(startScreenRecording).toHaveBeenCalledWith(
      expect.objectContaining({ showClicks: false }),
    );
    recorder.stop();
    await run;

    expect(copyFileToClipboard).toHaveBeenCalledWith(
      expect.stringMatching(/\.gif$/),
    );
  });

  it('ignores new requests while the last recording is saving', async () => {
    let finishEncode: () => void = () => {};
    vi.mocked(encodeVideo).mockReturnValue(
      new Promise((resolve) => {
        finishEncode = () =>
          resolve({
            bytes: 1,
            width: 1,
            height: 1,
            attempts: 1,
            overTarget: false,
          });
      }),
    );
    const recorder = fakeRecorder();
    const run = toggleRecording('video');
    await flush();
    recorder.stop();
    await flush();
    expect(getRecordingState().phase).toBe('processing');

    await toggleRecording('gif');
    expect(selectRegion).toHaveBeenCalledTimes(1);

    finishEncode();
    await run;
  });
});

describe('abortRecording', () => {
  it('kills screencapture and closes the overlay on quit', async () => {
    const recorder = fakeRecorder();
    const run = toggleRecording('video');
    await flush();

    abortRecording();
    await run;
    expect(recorder.abort).toHaveBeenCalled();
    expect(insertSnap).not.toHaveBeenCalled();
    expect(hooks.notify).not.toHaveBeenCalled();
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
  });
});

describe('makeGifFromVideo', () => {
  const video = {
    id: 'vid-1',
    name: 'Demo',
    filePath: '/snaps/vid-1.mp4',
    thumbPath: '/snaps/thumbs/vid-1.png',
    sourceApp: 'Safari',
    width: 1600,
    height: 1000,
    kind: 'video',
    duration: 6,
    fileSize: 4_000_000,
    ocrText: 'hello',
  } as SnapRecord;

  it('encodes the video as a GIF at point size and opens it as a new snap', async () => {
    vi.mocked(getSnap).mockImplementation((id) =>
      id === 'vid-1' ? video : ({ ...video, id, kind: 'gif' } as SnapRecord),
    );
    await makeGifFromVideo('vid-1');

    expect(encodeGif).toHaveBeenCalledWith(
      tools,
      '/snaps/vid-1.mp4',
      expect.stringMatching(/\.gif$/),
      source,
      9_500_000,
      800,
    );
    expect(insertSnap).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'gif',
        name: 'Demo',
        ocrText: 'hello',
        fileSize: 3_000_000,
      }),
    );
    expect(reopenSnapWindow).toHaveBeenCalled();
    expect(getRecordingState()).toEqual(IDLE_RECORDING_STATE);
  });

  it('uses the scale of the display the video was recorded on', async () => {
    // 1× external display; the primary (mocked above) is 2×.
    vi.mocked(getSnap).mockReturnValue({ ...video, captureScale: 1 });
    await makeGifFromVideo('vid-1');
    expect(vi.mocked(encodeGif).mock.calls[0][5]).toBe(1600);
  });

  it('does nothing for a snap that is not a video', async () => {
    vi.mocked(getSnap).mockReturnValue({ ...video, kind: 'gif' });
    await makeGifFromVideo('vid-1');
    expect(encodeGif).not.toHaveBeenCalled();
  });
});
