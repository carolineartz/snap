import '@testing-library/jest-dom';
import { beforeEach } from 'vitest';
import { IDLE_RECORDING_STATE } from '../../shared/recording';
import { DEFAULT_SETTINGS } from '../../shared/settings';

beforeEach(() => {
  Object.defineProperty(window, 'snap', {
    value: {
      app: {
        quit: vi.fn(),
        version: vi.fn().mockResolvedValue('0.1.0'),
        hideWindow: vi.fn(),
      },
      capture: {
        start: vi.fn(),
        cancel: vi.fn(),
        onCountdown: vi.fn(),
      },
      recording: {
        start: vi.fn(),
        stop: vi.fn(),
        getState: vi.fn().mockResolvedValue(IDLE_RECORDING_STATE),
        onState: vi.fn().mockReturnValue(() => {}),
        makeGif: vi.fn().mockResolvedValue(undefined),
      },
      region: {
        select: vi.fn(),
      },
      viewer: {
        close: vi.fn(),
        move: vi.fn(),
        setOpacity: vi.fn(),
        copy: vi.fn(),
        copyComposite: vi.fn(),
        toggleShadow: vi.fn(),
        readImage: vi.fn().mockResolvedValue('data:image/png;base64,fake'),
        readMedia: vi.fn().mockResolvedValue(new Uint8Array([71, 73, 70])),
        saveAnnotations: vi.fn().mockResolvedValue(undefined),
        getAnnotations: vi.fn().mockResolvedValue(null),
        duplicate: vi.fn().mockResolvedValue(undefined),
        saveComposite: vi.fn().mockResolvedValue(undefined),
        openMenu: vi.fn(),
        onMenuAction: vi.fn(),
      },
      menu: {
        dismiss: vi.fn(),
        action: vi.fn(),
      },
      settings: {
        get: vi.fn().mockResolvedValue(DEFAULT_SETTINGS),
        update: vi
          .fn()
          .mockResolvedValue({ settings: DEFAULT_SETTINGS, errors: {} }),
        onUpdated: vi.fn().mockReturnValue(() => {}),
        openWindow: vi.fn(),
        suspendShortcuts: vi.fn(),
      },
      library: {
        getSnaps: vi.fn().mockResolvedValue([]),
        openSnap: vi.fn().mockResolvedValue(undefined),
        deleteSnap: vi.fn().mockResolvedValue(undefined),
        renameSnap: vi.fn().mockResolvedValue(undefined),
        reassignApp: vi.fn().mockResolvedValue(undefined),
        addTag: vi.fn().mockResolvedValue(undefined),
        removeTag: vi.fn().mockResolvedValue(undefined),
        getTagsForSnap: vi.fn().mockResolvedValue([]),
        getAllTags: vi.fn().mockResolvedValue([]),
        readThumbnail: vi.fn().mockResolvedValue('data:image/png;base64,thumb'),
        onSnapsUpdated: vi.fn(),
        openBrowserWindow: vi.fn(),
        startDrag: vi.fn(),
        getAppIcon: vi.fn().mockResolvedValue(null),
      },
    },
    writable: true,
    configurable: true,
  });
});
