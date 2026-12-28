import '@fontsource-variable/archivo/wdth.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { followOldLinks } from './router.tsx';

followOldLinks({ '/writer': '/writers' });
createRoot(document.getElementById('root')!).render(<App />);
