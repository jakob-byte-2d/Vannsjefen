import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';
import './ui/sandbox/sandbox.css';

const root = document.getElementById('root');
if (!root) throw new Error('Fant ikke #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
