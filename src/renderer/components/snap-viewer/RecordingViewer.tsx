import { useCallback, useEffect, useRef, useState } from 'react';
import type { MenuActionPayload } from '../../../preload';
import {
  exceedsGitHubLimit,
  formatDuration,
  formatFileSize,
  isRecordingKind,
  RECORDING_KIND_LABELS,
} from '../../../shared/recording';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import { PlayIcon } from '../icons';

function numberParam(params: URLSearchParams, key: string): number | null {
  const value = params.get(key);
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Floating window for a video or GIF snap. Plays on a loop, moves and
 * fades like a screenshot snap, and has a hover pill showing the format
 * and size that drags the file out into other apps.
 */
export function RecordingViewer() {
  const params = useRef(new URLSearchParams(window.location.search)).current;
  const filePath = params.get('filePath');
  const snapId = params.get('snapId');
  const kindParam = params.get('kind');
  const kind = isRecordingKind(kindParam) ? kindParam : 'video';
  const fileSize = numberParam(params, 'fileSize');
  const duration = numberParam(params, 'duration');

  const src = useMediaUrl(filePath);
  // A reopened recording starts with the shadow and opacity it was closed with.
  const [hasShadow, setHasShadow] = useState(params.get('hasShadow') !== '0');
  const [paused, setPaused] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const isDragging = useRef(false);
  const isClosing = useRef(false);
  const dragStart = useRef({ x: 0, y: 0 });
  const opacity = useRef(numberParam(params, 'opacity') ?? 1);

  const copy = useCallback(() => {
    if (filePath) window.snap.viewer.copy(filePath);
  }, [filePath]);

  const toggleShadow = useCallback(() => {
    window.snap.viewer.toggleShadow();
    setHasShadow((prev) => !prev);
  }, []);

  const close = useCallback(() => {
    isClosing.current = true;
    isDragging.current = false;
    window.snap.viewer.close();
  }, []);

  const togglePlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play();
      setPaused(false);
    } else {
      video.pause();
      setPaused(true);
    }
  }, []);

  // The menu window's IPC listener is registered once and dispatches
  // through this ref, which every render points at current handlers.
  const handleMenuAction = useRef<(payload: MenuActionPayload) => void>(
    () => {},
  );
  useEffect(() => {
    handleMenuAction.current = (payload) => {
      switch (payload.type) {
        case 'copy':
          copy();
          break;
        case 'toggleShadow':
          toggleShadow();
          break;
        case 'close':
          close();
          break;
        case 'delete':
          window.snap.viewer.close();
          if (snapId) window.snap.library.deleteSnap(snapId);
          break;
        case 'duplicate':
          if (snapId) window.snap.viewer.duplicate(snapId);
          break;
        case 'makeGif':
          if (snapId) window.snap.recording.makeGif(snapId);
          break;
      }
    };
  });
  useEffect(() => {
    window.snap.viewer.onMenuAction((payload) =>
      handleMenuAction.current(payload),
    );
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === 'c') {
        e.preventDefault();
        copy();
      } else if (e.metaKey && e.key === 'p') {
        e.preventDefault();
        toggleShadow();
      } else if (e.key === ' ' && kind === 'video') {
        e.preventDefault();
        togglePlayback();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [copy, toggleShadow, togglePlayback, kind]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || isClosing.current) return;
    isDragging.current = true;
    dragStart.current = { x: e.screenX, y: e.screenY };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging.current) return;
    const dx = e.screenX - dragStart.current.x;
    const dy = e.screenY - dragStart.current.y;
    dragStart.current = { x: e.screenX, y: e.screenY };
    window.snap.viewer.move(dx, dy);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    isDragging.current = false;
    (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  const handleWheel = (e: React.WheelEvent) => {
    const delta = e.deltaY > 0 ? -0.05 : 0.05;
    opacity.current = Math.max(0.05, Math.min(1, opacity.current + delta));
    window.snap.viewer.setOpacity(opacity.current);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    window.snap.viewer.openMenu({
      screenX: e.screenX,
      screenY: e.screenY,
      activeTool: 'pointer',
      activeColor: '#ef4444',
      activeStrokeWidth: 2,
      hasShadow,
      hasAnnotations: false,
      kind,
    });
  };

  const handleShareDragStart = (e: React.DragEvent) => {
    e.preventDefault();
    if (snapId) window.snap.library.startDrag([snapId]);
  };

  const overLimit = exceedsGitHubLimit(fileSize);
  const details = [
    RECORDING_KIND_LABELS[kind],
    kind === 'video' && duration !== null ? formatDuration(duration) : null,
    fileSize !== null ? formatFileSize(fileSize) : null,
  ].filter(Boolean);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: snap window with manual drag
    <div
      className={`group relative h-screen w-screen select-none overflow-hidden bg-black/5 ${
        hasShadow ? 'ring-1 ring-black/15' : ''
      }`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={close}
      onContextMenu={handleContextMenu}
      onWheel={handleWheel}
    >
      {src &&
        (kind === 'gif' ? (
          <img
            src={src}
            alt="Recording"
            className="pointer-events-none block h-full w-full object-contain"
            draggable={false}
          />
        ) : (
          <video
            ref={videoRef}
            src={src}
            autoPlay
            loop
            muted
            playsInline
            className="pointer-events-none block h-full w-full object-contain"
          />
        ))}

      {paused && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 pl-0.5 text-white">
            <PlayIcon size={16} />
          </span>
        </div>
      )}

      {/* biome-ignore lint/a11y/noStaticElementInteractions: drag handle for native file drag */}
      <div
        draggable
        onDragStart={handleShareDragStart}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        title="Drag into GitHub, Slack or Finder"
        className={`absolute right-1.5 bottom-1.5 cursor-grab rounded-md px-2 py-1 text-[11px] font-medium text-white tabular-nums opacity-0 shadow-sm backdrop-blur-md transition-opacity group-hover:opacity-100 ${
          overLimit ? 'bg-amber-600/90' : 'bg-black/65'
        }`}
      >
        {details.join(' · ')}
        {overLimit && ' · over 10 MB'}
      </div>
    </div>
  );
}
