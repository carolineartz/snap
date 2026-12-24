import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import log from 'electron-log';
import type { RegionRect } from '../shared/recording';

export interface RecorderOptions {
  outPath: string;
  /** Area to record, in the display's own points. */
  rect: RegionRect;
  /** screencapture's `-D` number: 1 is the main display. */
  displayNumber: number;
  showClicks: boolean;
  maxSeconds: number;
}

export interface ActiveRecording {
  /** Finish the recording and keep what was captured. */
  stop: () => void;
  /** Kill screencapture and discard the recording (app quit). */
  abort: () => void;
  /** Resolves when screencapture exits: true if it left a file behind. */
  done: Promise<boolean>;
}

// screencapture finalizes the movie on SIGINT (its Ctrl-C) but discards it
// on SIGTERM. If it hasn't exited this long after SIGINT, it's stuck.
const STOP_GRACE_MS = 10_000;

/** Raw screencapture movies wait here until they're encoded, then go. */
export function getRecordingTempDir(): string {
  const dir = path.join(app.getPath('temp'), 'snap-recordings');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Move a take that couldn't be saved as a snap out of the temp folder,
 * which macOS clears, and return where it is now.
 */
export function keepUnsavedRecording(rawPath: string): string {
  try {
    const dir = path.join(app.getPath('userData'), 'unsaved-recordings');
    fs.mkdirSync(dir, { recursive: true });
    const kept = path.join(dir, path.basename(rawPath));
    fs.renameSync(rawPath, kept);
    return kept;
  } catch (err) {
    log.warn(`Could not move ${rawPath}; leaving it there: ${err}`);
    return rawPath;
  }
}

export function recorderArgs(options: RecorderOptions): string[] {
  const { x, y, width, height } = options.rect;
  // No `-V` length cap: with it, screencapture ignores SIGINT and can't be
  // stopped early. startScreenRecording enforces maxSeconds itself.
  const args = [
    '-v',
    '-x',
    `-R${Math.round(x)},${Math.round(y)},${Math.round(width)},${Math.round(height)}`,
  ];
  if (options.displayNumber > 1) args.push(`-D${options.displayNumber}`);
  if (options.showClicks) args.push('-k');
  args.push(options.outPath);
  return args;
}

/**
 * Record a screen area with `screencapture -v` (hardware H.264 at the
 * display's native resolution). It runs until `stop()` or `maxSeconds`.
 */
export function startScreenRecording(
  options: RecorderOptions,
): ActiveRecording {
  const args = recorderArgs(options);
  log.info(`Recording: screencapture ${args.join(' ')}`);
  // screencapture watches for SIGINT through a dispatch source, which only
  // sees the signal when its default action (terminate) is switched off.
  // Shells switch it off for background jobs; Node resets it for children,
  // so a plain spawn dies on SIGINT without writing the movie. The shell's
  // `trap '' INT` survives `exec`, so the pid below is screencapture's.
  const child = spawn(
    '/bin/sh',
    ['-c', `trap '' INT; exec screencapture "$@"`, 'screencapture', ...args],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  let killTimer: NodeJS.Timeout | undefined;
  const stop = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGINT');
    killTimer = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
  };
  const limitTimer = setTimeout(() => {
    log.info(`Recording reached ${options.maxSeconds}s; stopping`);
    stop();
  }, options.maxSeconds * 1000);

  const done = new Promise<boolean>((resolve) => {
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(limitTimer);
      if (killTimer) clearTimeout(killTimer);
      let size = 0;
      try {
        size = fs.statSync(options.outPath).size;
      } catch {
        // No file: cancelled, refused, or failed before recording.
      }
      log.info(
        `screencapture exited (${signal ?? code})${stderr.trim() ? `: ${stderr.trim()}` : ''}; ${size} bytes`,
      );
      resolve(size > 0);
    };
    child.once('exit', finish);
    child.once('error', (err) => {
      clearTimeout(limitTimer);
      log.error(`screencapture failed to start: ${err}`);
      resolve(false);
    });
  });

  return {
    stop,
    abort: () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
    },
    done,
  };
}
