import { type BrowserWindow, ipcMain } from 'electron';
import log from 'electron-log';
import { EVENTS } from '../../shared/events';
import { isRecordingKind } from '../../shared/recording';
import {
  getRecordingState,
  makeGifFromVideo,
  stopRecording,
  toggleRecording,
} from '../record-flow';
import { completeRegionSelection } from '../region-window';

export function registerRecordingHandlers(win: BrowserWindow): void {
  ipcMain.on(EVENTS.RECORD_START, (_event, kind: unknown) => {
    if (!isRecordingKind(kind)) return;
    // The request came from the tray popup; get it out of the way of the
    // area picker.
    if (!win.isDestroyed()) win.hide();
    toggleRecording(kind).catch((err) => log.error(`Recording failed: ${err}`));
  });

  ipcMain.on(EVENTS.RECORD_STOP, () => {
    stopRecording();
  });

  ipcMain.handle(EVENTS.RECORD_GET_STATE, () => getRecordingState());

  ipcMain.handle(EVENTS.RECORD_MAKE_GIF, (_event, snapId: unknown) => {
    if (typeof snapId !== 'string') return;
    return makeGifFromVideo(snapId);
  });

  ipcMain.on(EVENTS.REGION_SELECT, (event, rect: unknown) => {
    completeRegionSelection(event.sender, rect);
  });
}
