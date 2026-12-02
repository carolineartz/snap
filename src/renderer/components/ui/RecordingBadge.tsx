import { formatDuration, type SnapKind } from '../../../shared/recording';
import { PlayIcon } from '../icons';

interface RecordingBadgeProps {
  kind: SnapKind;
  duration: number | null;
  className?: string;
}

/**
 * Corner label on a recording's thumbnail: "GIF", or a play glyph with
 * the length for a video. Renders nothing for screenshots.
 */
export function RecordingBadge({
  kind,
  duration,
  className = '',
}: RecordingBadgeProps) {
  if (kind === 'image') return null;
  return (
    <span
      className={`pointer-events-none flex items-center gap-1 rounded bg-black/65 px-1 py-px text-[9px] font-semibold leading-tight text-white tabular-nums backdrop-blur-sm ${className}`}
    >
      {kind === 'gif' ? (
        'GIF'
      ) : (
        <>
          <PlayIcon />
          {duration !== null ? formatDuration(duration) : 'Video'}
        </>
      )}
    </span>
  );
}
