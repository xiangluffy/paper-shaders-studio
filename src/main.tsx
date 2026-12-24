import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

const searchParams = new URLSearchParams(location.search);

if (import.meta.env.DEV && searchParams.has('verify')) {
  void import('./verification/run');
} else if (import.meta.env.DEV && searchParams.has('capture-thumbnails')) {
  void import('./verification/thumbnails');
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
