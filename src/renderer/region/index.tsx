import { createRoot } from 'react-dom/client';
import '../index.css';
import { RegionSelector } from '../components/region/RegionSelector';

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root not found');
createRoot(container).render(<RegionSelector />);
