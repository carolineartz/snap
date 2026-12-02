import {
  formatDuration,
  RECORDING_KIND_LABELS,
  type RecordingKind,
  type RecordingState,
} from '../../../shared/recording';
import { useElapsedSeconds } from '../../hooks/useRecordingState';
import { RecordIcon } from '../icons';
import { TrayMenu, TrayMenuItem } from './TrayMenu';

interface RecordMenuButtonProps {
  onStart: (kind: RecordingKind) => void;
  videoShortcutLabel?: string;
  gifShortcutLabel?: string;
}

/** Footer button with a menu to record a video or a GIF. */
export function RecordMenuButton({
  onStart,
  videoShortcutLabel,
  gifShortcutLabel,
}: RecordMenuButtonProps) {
  return (
    <TrayMenu
      title="Record"
      menuLabel="Screen recording"
      icon={<RecordIcon size={16} />}
    >
      {(close) => (
        <>
          <TrayMenuItem
            shortcut={videoShortcutLabel || undefined}
            onClick={() => {
              close();
              onStart('video');
            }}
          >
            Record video
          </TrayMenuItem>
          <TrayMenuItem
            shortcut={gifShortcutLabel || undefined}
            onClick={() => {
              close();
              onStart('gif');
            }}
          >
            Record GIF
          </TrayMenuItem>
        </>
      )}
    </TrayMenu>
  );
}

interface RecordingStatusProps {
  state: RecordingState;
  onStop: () => void;
}

/** Shown in the footer while a recording runs or is being saved. */
export function RecordingStatus({ state, onStop }: RecordingStatusProps) {
  const elapsed = useElapsedSeconds(
    state.phase === 'recording' ? state.startedAt : null,
  );
  const label = state.kind ? RECORDING_KIND_LABELS[state.kind] : 'Recording';

  if (state.phase === 'recording') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-1.5 pl-1 text-xs"
      >
        <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
        <span className="font-medium text-neutral-800 tabular-nums">
          {label} {formatDuration(elapsed)}
        </span>
        <button
          type="button"
          onClick={onStop}
          className="rounded-md px-2 py-1 text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800"
        >
          Stop
        </button>
      </div>
    );
  }

  if (state.phase === 'processing') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-1.5 pl-1 text-xs text-neutral-600"
      >
        <span className="h-3 w-3 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-600" />
        Saving {label === 'GIF' ? 'GIF' : 'video'}…
      </div>
    );
  }

  return null;
}
