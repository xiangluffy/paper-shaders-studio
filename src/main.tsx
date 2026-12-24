import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

if (import.meta.env.DEV && new URLSearchParams(location.search).has('verify')) {
  void import('./verification/run');
} else createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
