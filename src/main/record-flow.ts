import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { screen } from 'electron';
import log from 'electron-log';
import {
  GITHUB_UPLOAD_LIMIT_BYTES,
  RECORDING_MAX_SECONDS,
  RECORDING_TARGET_BYTES,
} from '../shared/constants';
import {
  formatFileSize,
  IDLE_RECORDING_STATE,
  RECORDING_KIND_LABELS,
  type RecordingKind,
  type RecordingState,
} from '../shared/recording';
import {
  generateThumbnail,
  getFrontmostApp,
  getSnapsDir,
  getThumbsDir,
} from './capture';
import { copyFileToClipboard } from './clipboard';
import { getSnap, insertSnap, type SnapRecord } from './database';
import {
  type EncodeResult,
  encodeGif,
  encodeVideo,
  extractFrame,
  type FfmpegTools,
  findFfmpeg,
  probeMedia,
} from './encode';
import { type MediaInfo, posterTime } from './encode-plan';
import {
  cancelRegionSelection,
  closeRegionWindows,
  type RegionSelection,
  selectRegion,
} from './region-window';
import {
  type ActiveRecording,
  getRecordingTempDir,
  keepUnsavedRecording,
  startScreenRecording,
} from './screen-recorder';
import { getSettings } from './settings';
import { createSnapWindow, reopenSnapWindow } from './snap-window';
import { runVisionForSnap } from './vision';

export interface RecordFlowHooks {
  /** Refresh the tray + library after a snap is inserted or enriched. */
  notifyTrayUpdated: () => void;
  /** Every phase change: selecting → recording → processing → idle. */
  onStateChange: (state: RecordingState) => void;
  /** Once a second while recording, with whole seconds elapsed. */
  onElapsed: (seconds: number) => void;
  /** The overlay is about to cover the screen; the tray should hide. */
  onSelectionStart: () => void;
  /** A user-facing problem (no ffmpeg, encode failed, over GitHub's limit). */
  notify: (title: string, body: string) => void;
}

let hooks: RecordFlowHooks = {
  notifyTrayUpdated: () => {},
  onStateChange: () => {},
  onElapsed: () => {},
  onSelectionStart: () => {},
  notify: () => {},
};

let state: RecordingState = IDLE_RECORDING_STATE;
let active: ActiveRecording | null = null;
let aborted = false;
let elapsedTimer: NodeJS.Timeout | null = null;

export function configureRecordFlow(next: RecordFlowHooks): void {
  hooks = next;
}

export function getRecordingState(): RecordingState {
  return state;
}

function setState(next: RecordingState): void {
  state = next;
  hooks.onStateChange(state);
}

const FFMPEG_MISSING_BODY =
  'Recording needs ffmpeg to encode. Install it with: brew install ffmpeg';

/**
 * Shortcut and tray behavior: start a recording of `kind`, or stop the one
 * running (whatever its kind). Pressed while picking the area, it cancels.
 */
export function toggleRecording(kind: RecordingKind): Promise<void> {
  switch (state.phase) {
    case 'recording':
      stopRecording();
      return Promise.resolve();
    case 'selecting':
      cancelRegionSelection();
      return Promise.resolve();
    case 'processing':
      log.info('Still saving the last recording; ignoring request');
      return Promise.resolve();
    case 'idle':
      return runRecording(kind);
  }
}

/** Finish the running recording and save it. Returns false if none. */
export function stopRecording(): boolean {
  if (state.phase !== 'recording' || !active) return false;
  log.info('Stopping recording');
  active.stop();
  return true;
}

/** App quit: kill screencapture so it doesn't outlive Snap. */
export function abortRecording(): void {
  if (active) {
    aborted = true;
    active.abort();
  }
  cancelRegionSelection();
  closeRegionWindows();
}

function startElapsedTimer(startedAt: number): void {
  stopElapsedTimer();
  hooks.onElapsed(0);
  elapsedTimer = setInterval(() => {
    hooks.onElapsed(Math.floor((Date.now() - startedAt) / 1000));
  }, 1000);
}

function stopElapsedTimer(): void {
  if (elapsedTimer) clearInterval(elapsedTimer);
  elapsedTimer = null;
}

async function runRecording(kind: RecordingKind): Promise<void> {
  const tools = findFfmpeg();
  if (!tools) {
    hooks.notify('ffmpeg not found', FFMPEG_MISSING_BODY);
    return;
  }

  // Before the overlay appears, while the app being recorded is frontmost.
  const sourceApp = getFrontmostApp();

  setState({ phase: 'selecting', kind, startedAt: null });
  hooks.onSelectionStart();

  let selection: RegionSelection | null = null;
  try {
    selection = await selectRegion(kind);
  } catch (err) {
    log.error(`Region selection failed: ${err}`);
  }
  if (!selection) {
    closeRegionWindows();
    setState(IDLE_RECORDING_STATE);
    return;
  }

  const id = crypto.randomUUID();
  const rawPath = path.join(getRecordingTempDir(), `${id}.mov`);

  let recorded = false;
  try {
    active = startScreenRecording({
      outPath: rawPath,
      rect: selection.rect,
      displayNumber: selection.displayNumber,
      showClicks: getSettings().showClicksInRecordings,
      maxSeconds: RECORDING_MAX_SECONDS,
    });
    const startedAt = Date.now();
    setState({ phase: 'recording', kind, startedAt });
    startElapsedTimer(startedAt);
    recorded = await active.done;
  } catch (err) {
    log.error(`Recording failed: ${err}`);
  } finally {
    active = null;
    stopElapsedTimer();
    closeRegionWindows();
  }

  if (aborted) {
    aborted = false;
    setState(IDLE_RECORDING_STATE);
    return;
  }

  if (!recorded) {
    setState(IDLE_RECORDING_STATE);
    hooks.notify(
      'Nothing was recorded',
      'screencapture stopped before writing a movie. Check that Snap has Screen Recording permission.',
    );
    return;
  }

  setState({ phase: 'processing', kind, startedAt: null });
  try {
    await saveRecording({ id, kind, rawPath, selection, sourceApp, tools });
    fs.rmSync(rawPath, { force: true });
  } catch (err) {
    log.error(`Saving recording failed: ${err}`);
    const keptPath = keepUnsavedRecording(rawPath);
    hooks.notify(
      'Could not save the recording',
      `The original is at ${keptPath}`,
    );
  } finally {
    setState(IDLE_RECORDING_STATE);
  }
}

interface SaveJob {
  id: string;
  kind: RecordingKind;
  rawPath: string;
  selection: RegionSelection;
  sourceApp: string | null;
  tools: FfmpegTools;
}

async function encodeRecording(
  job: SaveJob,
  source: MediaInfo,
): Promise<{ kind: RecordingKind; filePath: string; result: EncodeResult }> {
  const { id, rawPath, selection, tools } = job;
  const snapsDir = getSnapsDir();

  if (job.kind === 'gif') {
    const filePath = path.join(snapsDir, `${id}.gif`);
    try {
      const result = await encodeGif(
        tools,
        rawPath,
        filePath,
        source,
        RECORDING_TARGET_BYTES,
        selection.rect.width,
      );
      return { kind: 'gif', filePath, result };
    } catch (err) {
      // Don't lose the take: fall back to a video, which can be turned
      // into a GIF later from its context menu.
      log.error(`GIF encode failed, saving as video: ${err}`);
      fs.rmSync(filePath, { force: true });
      hooks.notify(
        'Saved as a video instead',
        'The GIF could not be encoded. Right-click the video and choose Make GIF to try again.',
      );
    }
  }

  const filePath = path.join(snapsDir, `${id}.mp4`);
  const result = await encodeVideo(
    tools,
    rawPath,
    filePath,
    source,
    RECORDING_TARGET_BYTES,
  );
  return { kind: 'video', filePath, result };
}

async function saveRecording(job: SaveJob): Promise<void> {
  const { id, rawPath, selection, sourceApp, tools } = job;
  const source = await probeMedia(tools, rawPath);
  const { kind, filePath, result } = await encodeRecording(job, source);

  const posterPath = path.join(getRecordingTempDir(), `${id}-poster.png`);
  const thumbPath = path.join(getThumbsDir(), `${id}.png`);
  await extractFrame(tools, rawPath, posterPath, posterTime(source.duration));
  generateThumbnail(posterPath, thumbPath);

  const createdAt = new Date().toISOString();
  // width/height are the recorded area in pixels, like a screenshot of it,
  // so the floating window opens at the size the area had on screen.
  insertSnap({
    id,
    name: null,
    filePath,
    thumbPath,
    sourceApp,
    width: source.width,
    height: source.height,
    posX: null,
    posY: null,
    opacity: 1.0,
    hasShadow: 1,
    isOpen: 1,
    createdAt,
    annotations: null,
    thumbnailUpdatedAt: createdAt,
    ocrText: null,
    classificationLabels: null,
    visualEmbedding: null,
    lastOpenedAt: null,
    lastModifiedAt: null,
    kind,
    duration: source.duration,
    fileSize: result.bytes,
    captureScale: source.width / selection.rect.width,
  });

  // Open over the recorded area, the way a screenshot opens over its
  // selection (createSnapWindow aligns the window's bottom-right corner).
  const { display, rect } = selection;
  createSnapWindow({
    id,
    filePath,
    thumbPath,
    sourceApp,
    width: source.width,
    height: source.height,
    cursorX: display.bounds.x + rect.x + rect.width,
    cursorY: display.bounds.y + rect.y + rect.height,
    display,
    createdAt,
    kind,
    fileSize: result.bytes,
    duration: source.duration,
  });

  if (getSettings().copyOnCapture) copyFileToClipboard(filePath);
  hooks.notifyTrayUpdated();
  warnIfOverLimit(kind, result.bytes);

  // Search indexes a full-resolution frame; the poster goes once it's read.
  runVisionForSnap(id, posterPath)
    .then(() => hooks.notifyTrayUpdated())
    .catch((err) => log.warn(`Vision failed for ${id}: ${err}`))
    .finally(() => fs.rmSync(posterPath, { force: true }));
}

function warnIfOverLimit(kind: RecordingKind, bytes: number): void {
  if (bytes <= GITHUB_UPLOAD_LIMIT_BYTES) return;
  hooks.notify(
    `${RECORDING_KIND_LABELS[kind]} is ${formatFileSize(bytes)}`,
    "That's over GitHub's 10 MB limit even at the lowest quality. A shorter or smaller recording will fit.",
  );
}

/** Encode a GIF from a saved video snap and open it as a new snap. */
export async function makeGifFromVideo(snapId: string): Promise<void> {
  const snap = getSnap(snapId);
  if (!snap || snap.kind !== 'video') return;
  if (state.phase !== 'idle') {
    log.info('Recording in progress; ignoring Make GIF');
    return;
  }

  const tools = findFfmpeg();
  if (!tools) {
    hooks.notify('ffmpeg not found', FFMPEG_MISSING_BODY);
    return;
  }

  setState({ phase: 'processing', kind: 'gif', startedAt: null });
  try {
    await saveGifFromVideo(snap, tools);
  } catch (err) {
    log.error(`Make GIF failed for ${snapId}: ${err}`);
    hooks.notify('Could not make a GIF', String(err));
  } finally {
    setState(IDLE_RECORDING_STATE);
  }
}

async function saveGifFromVideo(
  snap: SnapRecord,
  tools: FfmpegTools,
): Promise<void> {
  const id = crypto.randomUUID();
  const filePath = path.join(getSnapsDir(), `${id}.gif`);
  const thumbPath = path.join(getThumbsDir(), `${id}.png`);

  // The video may already be downscaled; the stored width is the recorded
  // area in pixels, which the scale it was recorded at turns back into
  // points. The primary display's is a guess for a snap without one.
  const scale =
    snap.captureScale || screen.getPrimaryDisplay().scaleFactor || 1;
  const source = await probeMedia(tools, snap.filePath);
  const result = await encodeGif(
    tools,
    snap.filePath,
    filePath,
    source,
    RECORDING_TARGET_BYTES,
    snap.width / scale,
  );
  fs.copyFileSync(snap.thumbPath, thumbPath);

  const createdAt = new Date().toISOString();
  insertSnap({
    ...snap,
    id,
    filePath,
    thumbPath,
    posX: null,
    posY: null,
    opacity: 1.0,
    hasShadow: 1,
    isOpen: 1,
    createdAt,
    annotations: null,
    thumbnailUpdatedAt: createdAt,
    lastOpenedAt: null,
    lastModifiedAt: null,
    kind: 'gif',
    fileSize: result.bytes,
  });

  const created = getSnap(id);
  if (created) reopenSnapWindow(created);
  hooks.notifyTrayUpdated();
  warnIfOverLimit('gif', result.bytes);
}
