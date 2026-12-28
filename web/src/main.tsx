import './store/old-names';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyMotion, applyTheme, useUi } from './store/ui';
import './index.css';

applyTheme(useUi.getState().theme)();
applyMotion(useUi.getState().motion);

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
