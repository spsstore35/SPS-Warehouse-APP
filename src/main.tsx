import {createRoot} from 'react-dom/client';
import './index.css';

const root = createRoot(document.getElementById('root')!);
if (window.location.pathname.replace(/\/+$/, '') === '/order') {
  // Public order page: no login, no access to the rest of the app.
  import('./components/PublicOrderPage').then(({ PublicOrderPage }) => root.render(<PublicOrderPage />));
} else {
  import('./App.tsx').then(({ default: App }) => root.render(<App />));
}

if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* app works without it */ }); });
}
