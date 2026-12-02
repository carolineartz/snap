import { useEffect, useState } from 'react';

const MIME_TYPES: Record<string, string> = {
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

export function mimeTypeFor(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

/**
 * A Blob URL for a recording's file, or null while it loads (or if main
 * refused it). The URL is revoked when the path changes or on unmount.
 */
export function useMediaUrl(filePath: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!filePath) return;
    let cancelled = false;
    let created: string | null = null;
    window.snap.viewer.readMedia(filePath).then((bytes) => {
      if (cancelled || !bytes) return;
      // Copy into a fresh ArrayBuffer-backed view so Blob accepts it.
      created = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: mimeTypeFor(filePath) }),
      );
      setUrl(created);
    });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
      setUrl(null);
    };
  }, [filePath]);

  return url;
}
