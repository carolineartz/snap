import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' } }));
vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { recorderArgs } from './screen-recorder';

describe('recorderArgs', () => {
  const base = {
    outPath: '/tmp/rec.mov',
    rect: { x: 10.2, y: 20, width: 400, height: 300 },
    displayNumber: 1,
    showClicks: false,
    maxSeconds: 600,
  };

  it('records the area silently, without -V (it blocks stopping early)', () => {
    expect(recorderArgs(base)).toEqual([
      '-v',
      '-x',
      '-R10,20,400,300',
      '/tmp/rec.mov',
    ]);
  });

  it('picks another display and shows clicks when asked', () => {
    expect(
      recorderArgs({ ...base, displayNumber: 2, showClicks: true }),
    ).toEqual(['-v', '-x', '-R10,20,400,300', '-D2', '-k', '/tmp/rec.mov']);
  });
});
