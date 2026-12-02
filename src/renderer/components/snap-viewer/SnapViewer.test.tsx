import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { forwardRef, useImperativeHandle } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MenuActionPayload } from '../../../preload';
import { SnapViewer } from './SnapViewer';

vi.mock('./AnnotationLayer', () => ({
  AnnotationLayer: forwardRef((_props, ref) => {
    useImperativeHandle(ref, () => ({
      batchDraw: () => {},
      toCanvas: () => document.createElement('canvas'),
    }));
    return null;
  }),
}));

const TEST_FILE_PATH = '/test/image.png';
const COMPOSITE_DATA_URL = 'data:image/png;base64,composite';

function setFilePath(path: string | null, snapId?: string) {
  const query = new URLSearchParams();
  if (path) query.set('filePath', path);
  if (snapId) query.set('snapId', snapId);
  const search = query.size ? `?${query}` : '';
  Object.defineProperty(window, 'location', {
    value: { ...window.location, search },
    writable: true,
    configurable: true,
  });
}

/** Give the viewer a sized container, a decoded image and a 2D canvas so it can flatten annotations. */
function stubCompositing() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe() {
        this.cb(
          [
            { contentRect: { width: 200, height: 100 } },
          ] as unknown as ResizeObserverEntry[],
          this as unknown as ResizeObserver,
        );
      }
      disconnect() {}
    },
  );
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(
    400,
  );
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(
    200,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    COMPOSITE_DATA_URL,
  );
}

describe('SnapViewer', () => {
  beforeEach(() => {
    setFilePath(TEST_FILE_PATH);
  });

  afterEach(() => {
    setFilePath(null);
  });

  it('loads and displays the image from filePath query param', async () => {
    render(<SnapViewer />);

    const img = await screen.findByAltText('Screenshot');
    expect(img).toHaveAttribute('src', 'data:image/png;base64,fake');
    expect(window.snap.viewer.readImage).toHaveBeenCalledWith(TEST_FILE_PATH);
  });

  it('does not load image when filePath is missing', () => {
    setFilePath(null);
    render(<SnapViewer />);

    expect(window.snap.viewer.readImage).not.toHaveBeenCalled();
    expect(screen.queryByAltText('Screenshot')).not.toBeInTheDocument();
  });

  it('copies image on Cmd+C', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');

    fireEvent.keyDown(window, { key: 'c', metaKey: true });

    expect(window.snap.viewer.copy).toHaveBeenCalledWith(TEST_FILE_PATH);
  });

  describe('with saved annotations', () => {
    beforeEach(() => {
      setFilePath(TEST_FILE_PATH, 'snap-1');
      stubCompositing();
      vi.mocked(window.snap.viewer.getAnnotations).mockResolvedValue(
        JSON.stringify([
          {
            id: 'a1',
            tool: 'rect',
            color: '#ff0000',
            strokeWidth: 2,
            x: 10,
            y: 10,
            width: 50,
            height: 30,
          },
        ]),
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    async function renderWithAnnotationsLoaded() {
      render(<SnapViewer />);
      const img = await screen.findByAltText('Screenshot');
      fireEvent.load(img);
      await waitFor(() =>
        expect(window.snap.viewer.saveComposite).toHaveBeenCalledWith(
          'snap-1',
          COMPOSITE_DATA_URL,
        ),
      );
    }

    it('copies the annotated image from the context menu', async () => {
      await renderWithAnnotationsLoaded();
      const onMenuAction = vi.mocked(window.snap.viewer.onMenuAction).mock
        .calls[0][0];

      act(() => onMenuAction({ type: 'copy' } satisfies MenuActionPayload));

      expect(window.snap.viewer.copyComposite).toHaveBeenCalledWith(
        COMPOSITE_DATA_URL,
      );
      expect(window.snap.viewer.copy).not.toHaveBeenCalled();
    });

    it('copies the annotated image on Cmd+C', async () => {
      await renderWithAnnotationsLoaded();

      fireEvent.keyDown(window, { key: 'c', metaKey: true });

      expect(window.snap.viewer.copyComposite).toHaveBeenCalledWith(
        COMPOSITE_DATA_URL,
      );
      expect(window.snap.viewer.copy).not.toHaveBeenCalled();
    });
  });

  it('does not copy without meta key', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');

    fireEvent.keyDown(window, { key: 'c' });

    expect(window.snap.viewer.copy).not.toHaveBeenCalled();
  });

  it('toggles shadow on Cmd+P', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');

    fireEvent.keyDown(window, { key: 'p', metaKey: true });

    expect(window.snap.viewer.toggleShadow).toHaveBeenCalled();
  });

  it('closes on double click', async () => {
    const user = userEvent.setup();
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');

    const container = screen.getByAltText('Screenshot').parentElement!;
    await user.dblClick(container);

    expect(window.snap.viewer.close).toHaveBeenCalled();
  });

  it('opens context menu popup on right click', async () => {
    const user = userEvent.setup();
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');

    const container = screen.getByAltText('Screenshot').parentElement!;
    await user.pointer({ keys: '[MouseRight]', target: container });

    expect(window.snap.viewer.openMenu).toHaveBeenCalled();
  });

  it('adjusts opacity on wheel scroll down (more transparent)', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');
    const container = screen.getByAltText('Screenshot').parentElement!;

    await act(() => {
      fireEvent.wheel(container, { deltaY: 100 });
    });

    expect(window.snap.viewer.setOpacity).toHaveBeenCalledWith(0.95);
  });

  it('adjusts opacity on wheel scroll up (more opaque)', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');
    const container = screen.getByAltText('Screenshot').parentElement!;

    await act(() => {
      fireEvent.wheel(container, { deltaY: 100 });
      fireEvent.wheel(container, { deltaY: -100 });
    });

    expect(window.snap.viewer.setOpacity).toHaveBeenLastCalledWith(1);
  });

  it('clamps opacity to minimum 0.05', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');
    const container = screen.getByAltText('Screenshot').parentElement!;

    await act(() => {
      for (let i = 0; i < 25; i++) {
        fireEvent.wheel(container, { deltaY: 100 });
      }
    });

    const calls = vi.mocked(window.snap.viewer.setOpacity).mock.calls;
    const lastOpacity = calls[calls.length - 1][0];
    expect(lastOpacity).toBeCloseTo(0.05);
  });

  it('moves window on pointer drag', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');
    const container = screen.getByAltText('Screenshot').parentElement!;

    fireEvent.pointerDown(container, { button: 0, screenX: 100, screenY: 200 });
    fireEvent.pointerMove(container, { screenX: 110, screenY: 215 });
    fireEvent.pointerUp(container);

    expect(window.snap.viewer.move).toHaveBeenCalledWith(10, 15);
  });

  it('does not move on right-button drag', async () => {
    render(<SnapViewer />);
    await screen.findByAltText('Screenshot');
    const container = screen.getByAltText('Screenshot').parentElement!;

    fireEvent.pointerDown(container, { button: 2, screenX: 100, screenY: 200 });
    fireEvent.pointerMove(container, { screenX: 110, screenY: 215 });
    fireEvent.pointerUp(container);

    expect(window.snap.viewer.move).not.toHaveBeenCalled();
  });
});
