import { beforeEach, describe, expect, it, vi } from 'vitest';

const { primary, external } = vi.hoisted(() => ({
  primary: {
    id: 1,
    scaleFactor: 2,
    workArea: { x: 0, y: 0, width: 1512, height: 982 },
  },
  external: {
    id: 2,
    scaleFactor: 1,
    workArea: { x: 1512, y: 0, width: 1920, height: 1080 },
  },
}));

vi.mock('electron', () => ({
  // A regular function, since the code calls it with `new`.
  BrowserWindow: vi.fn(function BrowserWindow(this: object) {
    Object.assign(this, {
      id: Math.random(),
      setAspectRatio: vi.fn(),
      loadURL: vi.fn(),
      loadFile: vi.fn(),
      on: vi.fn(),
      isDestroyed: () => false,
    });
  }),
  screen: {
    getPrimaryDisplay: () => primary,
    getDisplayNearestPoint: ({ x }: { x: number }) =>
      x >= external.workArea.x ? external : primary,
  },
}));
vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('./database', () => ({ updateSnap: vi.fn() }));

import { BrowserWindow, type Display } from 'electron';
import type { CaptureResult } from './capture';
import type { SnapRecord } from './database';
import { createSnapWindow, reopenSnapWindow } from './snap-window';

const windowOptions = () => vi.mocked(BrowserWindow).mock.lastCall?.[0];

beforeEach(() => vi.clearAllMocks());

describe('createSnapWindow', () => {
  // 400×300pt on the 2× primary, ending at the edge it shares with the
  // external display, so its corner is a point on the external one.
  const capture = {
    id: 'edge',
    filePath: '/snaps/edge.mp4',
    width: 800,
    height: 600,
    cursorX: 1512,
    cursorY: 500,
  } as CaptureResult;

  it('opens on the display it is given', () => {
    createSnapWindow({ ...capture, display: primary as Display });
    expect(windowOptions()).toMatchObject({
      x: 1112,
      y: 200,
      width: 400,
      height: 300,
    });
  });

  it('falls back to the display under the cursor', () => {
    createSnapWindow(capture);
    expect(windowOptions()).toMatchObject({ x: 1512, width: 800 });
  });
});

describe('reopenSnapWindow', () => {
  const snap = {
    filePath: '/snaps/a.gif',
    width: 400,
    height: 300,
    posX: null,
    posY: null,
    opacity: 1,
    hasShadow: 1,
    kind: 'gif',
  } as SnapRecord;

  it('sizes a recording by the scale it was captured at', () => {
    reopenSnapWindow({ ...snap, id: 'one-x', captureScale: 1 });
    expect(windowOptions()).toMatchObject({ width: 400, height: 300 });
  });

  it('uses the primary display’s scale when there is none', () => {
    reopenSnapWindow({ ...snap, id: 'unknown', captureScale: null });
    expect(windowOptions()).toMatchObject({ width: 200, height: 150 });
  });
});
