import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isRecordingKind,
  RECORDING_KIND_LABELS,
  type RegionRect,
} from '../../../shared/recording';

interface Point {
  x: number;
  y: number;
}

/** Drags shorter than this on either side count as a click. */
export const MIN_DRAG = 8;

/**
 * Gap between the recorded area and the frame drawn around it. The frame
 * sits entirely outside the area so it never shows up in the recording.
 */
const FRAME_GAP = 3;

export function normalizeRect(a: Point, b: Point): RegionRect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** The pointer's spot, held to the display: a captured drag can leave it. */
function pointOf(e: React.PointerEvent): Point {
  return {
    x: Math.max(0, Math.min(e.clientX, window.innerWidth)),
    y: Math.max(0, Math.min(e.clientY, window.innerHeight)),
  };
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * Full-display overlay for picking the area to record. Drag out a
 * rectangle, or click to take the whole display; Escape cancels. Once
 * chosen, the dimming is replaced by a thin frame around the area that
 * stays up (click-through) while it records.
 */
export function RegionSelector() {
  const kindParam = new URLSearchParams(window.location.search).get('kind');
  const kind = isRecordingKind(kindParam) ? kindParam : 'video';

  const [start, setStart] = useState<Point | null>(null);
  const [current, setCurrent] = useState<Point | null>(null);
  const [frame, setFrame] = useState<RegionRect | null>(null);
  const sent = useRef(false);

  const send = useCallback((rect: RegionRect | null) => {
    if (sent.current) return;
    sent.current = true;
    window.snap.region.select(rect);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') send(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [send]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if (frame || e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const point = pointOf(e);
    setStart(point);
    setCurrent(point);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (start) setCurrent(pointOf(e));
  };

  const handlePointerUp = async (e: React.PointerEvent) => {
    if (!start) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const dragged = normalizeRect(start, pointOf(e));
    const chosen =
      dragged.width < MIN_DRAG || dragged.height < MIN_DRAG
        ? { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }
        : dragged;
    setStart(null);
    setCurrent(null);
    setFrame(chosen);
    // Let the dimming clear from the screen before recording starts, or
    // its first frames would be darkened.
    await nextFrame();
    await nextFrame();
    send(chosen);
  };

  if (frame) {
    return (
      <div className="pointer-events-none fixed inset-0">
        <div
          data-testid="recording-frame"
          className="absolute rounded-[3px] border-2 border-red-500/90 shadow-[0_0_0_1px_rgba(255,255,255,0.55)]"
          style={{
            left: frame.x - FRAME_GAP,
            top: frame.y - FRAME_GAP,
            width: frame.width + FRAME_GAP * 2,
            height: frame.height + FRAME_GAP * 2,
          }}
        />
      </div>
    );
  }

  const rect = start && current ? normalizeRect(start, current) : null;
  const labelBelow = rect
    ? rect.y + rect.height + 30 < window.innerHeight
    : true;

  return (
    <div
      data-testid="region-surface"
      className="fixed inset-0 cursor-crosshair select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      {rect ? (
        <>
          <div
            className="absolute border border-white/90"
            style={{
              left: rect.x,
              top: rect.y,
              width: rect.width,
              height: rect.height,
              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.35)',
            }}
          />
          <div
            className="absolute rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums"
            style={{
              left: rect.x,
              top: labelBelow ? rect.y + rect.height + 6 : rect.y - 24,
            }}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </div>
        </>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-black/25">
          <p
            role="status"
            className="rounded-xl bg-black/75 px-4 py-2.5 text-center text-[13px] leading-relaxed text-white shadow-lg"
          >
            <span className="font-semibold">
              Drag to record a {kind === 'gif' ? 'GIF' : 'video'}
            </span>
            <br />
            <span className="text-white/70">
              Click to record the whole screen · Esc to cancel
            </span>
          </p>
        </div>
      )}
      <span className="sr-only">
        Recording area for a {RECORDING_KIND_LABELS[kind]}
      </span>
    </div>
  );
}
