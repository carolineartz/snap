import { beforeEach, describe, expect, it, vi } from 'vitest';

const { clipboard, image } = vi.hoisted(() => ({
  clipboard: { writeImage: vi.fn(), writeBuffer: vi.fn() },
  image: { isEmpty: () => false },
}));

vi.mock('electron', () => ({
  clipboard,
  nativeImage: { createFromPath: vi.fn(() => image) },
}));
vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { copySnapFileToClipboard } from './clipboard';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('copySnapFileToClipboard', () => {
  it('copies a screenshot as image data', () => {
    copySnapFileToClipboard('/snaps/a.png');
    expect(clipboard.writeImage).toHaveBeenCalledWith(image);
    expect(clipboard.writeBuffer).not.toHaveBeenCalled();
  });

  it('copies a recording as a file reference so it pastes as the file', () => {
    copySnapFileToClipboard('/snaps/My Demo.gif');
    expect(clipboard.writeImage).not.toHaveBeenCalled();
    const [type, buffer] = clipboard.writeBuffer.mock.calls[0];
    expect(type).toBe('public.file-url');
    expect((buffer as Buffer).toString()).toBe('file:///snaps/My%20Demo.gif');
  });
});
