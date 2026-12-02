import { useEffect, useState } from 'react';
import {
  IDLE_RECORDING_STATE,
  type RecordingState,
} from '../../shared/recording';

/** Main's recording phase, kept in sync over IPC. */
export function useRecordingState(): RecordingState {
  const [state, setState] = useState<RecordingState>(IDLE_RECORDING_STATE);

  useEffect(() => {
    let cancelled = false;
    window.snap.recording.getState().then((loaded) => {
      if (!cancelled) setState(loaded);
    });
    const unsubscribe = window.snap.recording.onState(setState);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return state;
}

/** Whole seconds since `startedAt`, ticking once a second; 0 when null. */
export function useElapsedSeconds(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  if (startedAt === null) return 0;
  return Math.max(0, Math.floor((now - startedAt) / 1000));
}
