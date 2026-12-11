import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './app/global.css';
import { DEFAULT_ZOOM, applyZoom } from './app/zoomStore';

// The base size before the first paint (100% = the former 80% on a computer screen); the level saved, when read.
applyZoom(DEFAULT_ZOOM);

const container = document.getElementById('root');
if (!container) throw new Error('Elemento #root não encontrado.');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
