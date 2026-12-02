import { pathToFileURL } from 'node:url';
import { clipboard, nativeImage } from 'electron';
import log from 'electron-log';

/** Put an image file on the clipboard. Returns false if it could not be read. */
export function copyImageFileToClipboard(filePath: string): boolean {
  const image = nativeImage.createFromPath(filePath);
  if (image.isEmpty()) {
    log.warn(`Could not read image for clipboard: ${filePath}`);
    return false;
  }
  clipboard.writeImage(image);
  log.info(`Snap copied to clipboard: ${filePath}`);
  return true;
}

/**
 * Put a file reference on the clipboard, the way Finder's Copy does.
 * Pasting it into a browser upload field, Slack or Finder hands over the
 * file itself, so a GIF keeps its animation and an MP4 stays a video.
 */
export function copyFileToClipboard(filePath: string): void {
  clipboard.writeBuffer(
    'public.file-url',
    Buffer.from(pathToFileURL(filePath).href, 'utf-8'),
  );
  log.info(`File copied to clipboard: ${filePath}`);
}

const STILL_IMAGE = /\.(png|jpe?g|tiff?|heic)$/i;

/** Stills go on the clipboard as image data; recordings as files. */
export function copySnapFileToClipboard(filePath: string): void {
  if (STILL_IMAGE.test(filePath)) copyImageFileToClipboard(filePath);
  else copyFileToClipboard(filePath);
}
