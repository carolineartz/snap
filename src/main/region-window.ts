import path from 'node:path';
import {
  BrowserWindow,
  type Display,
  globalShortcut,
  screen,
  type WebContents,
} from 'electron';
import log from 'electron-log';
import type { RecordingKind, RegionRect } from '../shared/recording';

const isDev = !!process.env.ELECTRON_RENDERER_URL;

export interface RegionSelection {
  display: Display;
  /** In the display's own points. */
  rect: RegionRect;
  /** screencapture's `-D` number for `display`. */
  displayNumber: number;
}

interface Overlay {
  win: BrowserWindow;
  display: Display;
}

let overlays: Overlay[] = [];
let resolveSelection: ((selection: RegionSelection | null) => void) | null =
  null;

/**
 * screencapture numbers displays from 1 for the main (menu bar) display,
 * then the rest in the order the system lists them.
 */
export function displayNumberFor(
  display: Pick<Display, 'id'>,
  all: readonly Pick<Display, 'id'>[],
  primaryId: number,
): number {
  if (display.id === primaryId) return 1;
  const others = all.filter((d) => d.id !== primaryId);
  const index = others.findIndex((d) => d.id === display.id);
  return index < 0 ? 1 : index + 2;
}

/**
 * Whole points inside the display, with even sides: H.264 needs even pixel
 * dimensions, which a 1× display maps to directly.
 */
export function clampRect(
  rect: RegionRect,
  size: { width: number; height: number },
): RegionRect {
  const x = Math.max(0, Math.min(Math.round(rect.x), size.width - 2));
  const y = Math.max(0, Math.min(Math.round(rect.y), size.height - 2));
  // A drag can run past any edge of the display; keep only the part on it.
  const right = Math.min(rect.x + rect.width, size.width);
  const bottom = Math.min(rect.y + rect.height, size.height);
  const width = right - Math.max(0, rect.x);
  const height = bottom - Math.max(0, rect.y);
  const evenDown = (value: number) => Math.max(2, Math.floor(value / 2) * 2);
  return {
    x,
    y,
    width: evenDown(Math.min(Math.round(width), size.width - x)),
    height: evenDown(Math.min(Math.round(height), size.height - y)),
  };
}

function isRect(value: unknown): value is RegionRect {
  if (!value || typeof value !== 'object') return false;
  const rect = value as Record<string, unknown>;
  return ['x', 'y', 'width', 'height'].every(
    (key) => typeof rect[key] === 'number' && Number.isFinite(rect[key]),
  );
}

function createOverlay(display: Display, kind: RecordingKind): BrowserWindow {
  // A non-activating panel: it takes clicks and key presses without making
  // Snap the active app, so whatever the user was working in stays
  // frontmost and keeps keyboard focus once the recording starts.
  const win = new BrowserWindow({
    ...display.bounds,
    type: 'panel',
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    acceptFirstMouse: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // Above floating snaps and the menu bar.
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setBounds(display.bounds);

  const params = new URLSearchParams({ kind });
  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(
      `${process.env.ELECTRON_RENDERER_URL}/region/index.html?${params}`,
    );
  } else {
    win.loadFile(path.join(__dirname, 'region', 'index.html'), {
      search: params.toString(),
    });
  }

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.showInactive();
    const cursor = screen.getCursorScreenPoint();
    const bounds = display.bounds;
    const underCursor =
      cursor.x >= bounds.x &&
      cursor.x < bounds.x + bounds.width &&
      cursor.y >= bounds.y &&
      cursor.y < bounds.y + bounds.height;
    if (underCursor) win.focus();
  });

  win.on('closed', () => {
    overlays = overlays.filter((overlay) => overlay.win !== win);
  });

  return win;
}

function finishSelection(selection: RegionSelection | null): void {
  globalShortcut.unregister('Escape');
  const resolve = resolveSelection;
  resolveSelection = null;
  resolve?.(selection);
}

/**
 * Cover every display with a crosshair overlay and resolve with the area
 * the user drags out, or null on Escape. The chosen display's overlay
 * stays up, click-through, to frame the area while it records; close it
 * with `closeRegionWindows()`.
 */
export function selectRegion(
  kind: RecordingKind,
): Promise<RegionSelection | null> {
  cancelRegionSelection();
  closeRegionWindows();

  return new Promise((resolve) => {
    resolveSelection = resolve;
    overlays = screen.getAllDisplays().map((display) => ({
      display,
      win: createOverlay(display, kind),
    }));

    // The overlay may not have keyboard focus (the cursor can sit on
    // another display), so Escape is caught globally while selecting.
    const registered = globalShortcut.register('Escape', () => {
      cancelRegionSelection();
    });
    if (!registered) log.warn('Could not register Escape for region select');
  });
}

export function isSelectingRegion(): boolean {
  return resolveSelection !== null;
}

export function cancelRegionSelection(): void {
  if (!resolveSelection) return;
  closeRegionWindows();
  finishSelection(null);
}

/** The overlay reported a drag (or null for cancel). */
export function completeRegionSelection(
  sender: WebContents,
  rect: unknown,
): void {
  const overlay = overlays.find((entry) => entry.win.webContents === sender);
  if (!overlay || !resolveSelection) return;

  if (!isRect(rect)) {
    cancelRegionSelection();
    return;
  }

  for (const other of overlays) {
    if (other !== overlay && !other.win.isDestroyed()) other.win.close();
  }
  overlay.win.setIgnoreMouseEvents(true);
  // The picker held keyboard focus for the drag. Hand it back so typing
  // goes to the app being recorded: on macOS setFocusable(false) only
  // keeps the frame from taking focus again, and blur() gives it up.
  overlay.win.setFocusable(false);
  overlay.win.blur();

  const { display } = overlay;
  const selection: RegionSelection = {
    display,
    rect: clampRect(rect, display.bounds),
    displayNumber: displayNumberFor(
      display,
      screen.getAllDisplays(),
      screen.getPrimaryDisplay().id,
    ),
  };
  log.info(
    `Region selected on display ${selection.displayNumber}: ${JSON.stringify(selection.rect)}`,
  );
  finishSelection(selection);
}

export function closeRegionWindows(): void {
  for (const { win } of overlays) {
    if (!win.isDestroyed()) win.close();
  }
  overlays = [];
}

export function isRegionWindow(win: BrowserWindow | null): boolean {
  return !!win && overlays.some((overlay) => overlay.win.id === win.id);
}
