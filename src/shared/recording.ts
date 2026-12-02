/**
 * Screen recordings (MP4 video and GIF), shared by main and renderer.
 * A finished recording is stored as a snap whose `kind` is not 'image'.
 */

import { GITHUB_UPLOAD_LIMIT_BYTES } from './constants';

export type SnapKind = 'image' | 'video' | 'gif';

export type RecordingKind = Exclude<SnapKind, 'image'>;

export type RecordingPhase = 'idle' | 'selecting' | 'recording' | 'processing';

export interface RecordingState {
  phase: RecordingPhase;
  /** What the recording becomes; null while idle. */
  kind: RecordingKind | null;
  /** Epoch ms when screencapture started; set only while recording. */
  startedAt: number | null;
}

export const IDLE_RECORDING_STATE: RecordingState = {
  phase: 'idle',
  kind: null,
  startedAt: null,
};

/** A rectangle in a display's own coordinates, in points. */
export interface RegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const RECORDING_KIND_LABELS: Record<RecordingKind, string> = {
  video: 'Video',
  gif: 'GIF',
};

export function isRecordingKind(kind: unknown): kind is RecordingKind {
  return kind === 'video' || kind === 'gif';
}

/** `m:ss`, or `h:mm:ss` from an hour up. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

/** Decimal units, the way Finder and GitHub's upload limits count them. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function exceedsGitHubLimit(bytes: number | null): boolean {
  return bytes !== null && bytes > GITHUB_UPLOAD_LIMIT_BYTES;
}
