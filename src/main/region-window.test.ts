import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: vi.fn(),
  globalShortcut: { register: vi.fn(), unregister: vi.fn() },
  screen: {},
}));
vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { clampRect, displayNumberFor } from './region-window';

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

  it('keeps the area inside the display', () => {
    expect(
      clampRect({ x: -5, y: 900, width: 2000, height: 200 }, display),
    ).toEqual({ x: 0, y: 900, width: 1512, height: 82 });
  });
});
