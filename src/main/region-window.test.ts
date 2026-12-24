import { describe, expect, it, vi } from 'vitest';

const { display, win } = vi.hoisted(() => {
  const bounds = { x: 0, y: 0, width: 1512, height: 982 };
  return {
    display: { id: 1, bounds },
    win: {
      webContents: {},
      isDestroyed: () => false,
      setAlwaysOnTop: vi.fn(),
      setVisibleOnAllWorkspaces: vi.fn(),
      setBounds: vi.fn(),
      loadURL: vi.fn(),
      loadFile: vi.fn(),
      once: vi.fn(),
      on: vi.fn(),
      close: vi.fn(),
      setIgnoreMouseEvents: vi.fn(),
      setFocusable: vi.fn(),
      blur: vi.fn(),
    },
  };
});

vi.mock('electron', () => ({
  // A regular function, since the code calls it with `new`.
  BrowserWindow: vi.fn(function BrowserWindow() {
    return win;
  }),
  globalShortcut: { register: vi.fn(() => true), unregister: vi.fn() },
  screen: {
    getAllDisplays: () => [display],
    getPrimaryDisplay: () => display,
  },
}));
vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import type { WebContents } from 'electron';
import {
  clampRect,
  completeRegionSelection,
  displayNumberFor,
  selectRegion,
} from './region-window';

describe('displayNumberFor', () => {
  const displays = [{ id: 7 }, { id: 3 }, { id: 9 }];

  it('numbers the main display 1 and the others from 2 in system order', () => {
    expect(displayNumberFor({ id: 3 }, displays, 3)).toBe(1);
    expect(displayNumberFor({ id: 7 }, displays, 3)).toBe(2);
    expect(displayNumberFor({ id: 9 }, displays, 3)).toBe(3);
  });

  it('falls back to the main display for an unknown one', () => {
    expect(displayNumberFor({ id: 42 }, displays, 3)).toBe(1);
  });
});

describe('clampRect', () => {
  const display = { width: 1512, height: 982 };

  it('rounds to whole points with even sides', () => {
    expect(
      clampRect({ x: 10.4, y: 20.6, width: 301.2, height: 199.7 }, display),
    ).toEqual({ x: 10, y: 21, width: 300, height: 200 });
  });

  it('drops the part of a drag that ran off the left or top edge', () => {
    expect(
      clampRect({ x: -100, y: -40, width: 200, height: 140 }, display),
    ).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it('keeps the area inside the display', () => {
    expect(
      clampRect({ x: -5, y: 900, width: 2000, height: 200 }, display),
    ).toEqual({ x: 0, y: 900, width: 1512, height: 82 });
  });
});

describe('completeRegionSelection', () => {
  it('leaves the frame up without keyboard focus while recording', async () => {
    const selection = selectRegion('video');
    completeRegionSelection(win.webContents as WebContents, {
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });

    expect((await selection)?.rect).toEqual({
      x: 10,
      y: 20,
      width: 300,
      height: 200,
    });
    expect(win.setIgnoreMouseEvents).toHaveBeenCalledWith(true);
    expect(win.setFocusable).toHaveBeenCalledWith(false);
    expect(win.blur).toHaveBeenCalled();
    expect(win.close).not.toHaveBeenCalled();
  });
});
