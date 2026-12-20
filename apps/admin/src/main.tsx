import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './admin.css';
import { useLocale } from './i18n';
// Applies a remembered light or dark choice as soon as the office starts.
import './theme';
import { App } from './App';

document.documentElement.lang = useLocale.getState().locale;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
