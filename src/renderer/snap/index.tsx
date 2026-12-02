import { createRoot } from 'react-dom/client';
import { isRecordingKind } from '../../shared/recording';
import { RecordingViewer } from '../components/snap-viewer/RecordingViewer';
import { SnapViewer } from '../components/snap-viewer/SnapViewer';
import '../index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');
const kind = new URLSearchParams(window.location.search).get('kind');
createRoot(container).render(
  isRecordingKind(kind) ? <RecordingViewer /> : <SnapViewer />,
);
