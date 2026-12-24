import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MenuActionPayload } from '../../../preload';
import { RecordingViewer } from './RecordingViewer';

function open(params: Record<string, string>) {
  const search = new URLSearchParams({
    filePath: '/snaps/rec.gif',
    snapId: 'rec-1',
    kind: 'gif',
    ...params,
  });
  window.history.replaceState({}, '', `/snap/index.html?${search}`);
  return render(<RecordingViewer />);
}

beforeEach(() => {
  if (!URL.createObjectURL) {
    Object.assign(URL, {
      createObjectURL: () => '',
      revokeObjectURL: () => {},
    });
  }
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:recording');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  window.history.replaceState({}, '', '/');
});

describe('RecordingViewer', () => {
  it('shows a GIF from its file bytes with its size', async () => {
    open({ fileSize: '2400000' });

    const img = await screen.findByRole('img', { name: 'Recording' });
    expect(img).toHaveAttribute('src', 'blob:recording');
    expect(window.snap.viewer.readMedia).toHaveBeenCalledWith('/snaps/rec.gif');
    expect(
      screen.getByTitle('Drag into GitHub, Slack or Finder'),
    ).toHaveTextContent('GIF · 2.4 MB');
  });

  it('loops a video silently and shows its length', async () => {
    const { container } = open({
      filePath: '/snaps/rec.mp4',
      kind: 'video',
      duration: '72.4',
      fileSize: '5100000',
    });

    await waitFor(() =>
      expect(container.querySelector('video')).not.toBeNull(),
    );
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).toHaveAttribute('src', 'blob:recording');
    expect(video.loop).toBe(true);
    expect(video.muted).toBe(true);
    expect(
      screen.getByTitle('Drag into GitHub, Slack or Finder'),
    ).toHaveTextContent('Video · 1:12 · 5.1 MB');
  });

  it('flags a file over GitHub’s 10 MB limit', () => {
    open({ fileSize: '12000000' });
    expect(
      screen.getByTitle('Drag into GitHub, Slack or Finder'),
    ).toHaveTextContent('over 10 MB');
  });

  it('drags the file out from the size pill', () => {
    open({});
    fireEvent.dragStart(screen.getByTitle('Drag into GitHub, Slack or Finder'));
    expect(window.snap.library.startDrag).toHaveBeenCalledWith(['rec-1']);
  });

  it('copies the file with ⌘C', () => {
    open({});
    fireEvent.keyDown(window, { key: 'c', metaKey: true });
    expect(window.snap.viewer.copy).toHaveBeenCalledWith('/snaps/rec.gif');
  });

  it('starts from the shadow and opacity it was reopened with', () => {
    open({ hasShadow: '0', opacity: '0.25' });
    const pill = screen.getByTitle('Drag into GitHub, Slack or Finder');
    fireEvent.contextMenu(pill);
    expect(window.snap.viewer.openMenu).toHaveBeenCalledWith(
      expect.objectContaining({ hasShadow: false }),
    );
    fireEvent.wheel(pill, { deltaY: 1 });
    expect(
      vi.mocked(window.snap.viewer.setOpacity).mock.lastCall?.[0],
    ).toBeCloseTo(0.2);
  });

  it('opens the recording menu and runs its actions', () => {
    open({ kind: 'video', filePath: '/snaps/rec.mp4' });
    fireEvent.contextMenu(
      screen.getByTitle('Drag into GitHub, Slack or Finder'),
    );
    expect(window.snap.viewer.openMenu).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'video', hasAnnotations: false }),
    );

    const dispatch = vi.mocked(window.snap.viewer.onMenuAction).mock
      .calls[0][0] as (payload: MenuActionPayload) => void;
    dispatch({ type: 'makeGif' });
    expect(window.snap.recording.makeGif).toHaveBeenCalledWith('rec-1');
    dispatch({ type: 'delete' });
    expect(window.snap.viewer.close).toHaveBeenCalled();
    expect(window.snap.library.deleteSnap).toHaveBeenCalledWith('rec-1');
  });
});
