import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Crash } from './Crash';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './app.css';
import { followTheme } from './theme';

followTheme();

createRoot(document.getElementById('root')!).render(<Crash where="app"><App /></Crash>);
