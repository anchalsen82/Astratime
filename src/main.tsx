import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import {
  markSwRefreshDetected,
  registerUpdateSWCallback,
  stripUpdateQueryParam,
} from './lib/webAppUpdate.ts';
import './index.css';

// Clean temporary cache-bust query param right after reloading to a new build
stripUpdateQueryParam();

if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller);
  let dispatchedRefresh = false;

  const notifyUpdateAvailable = () => {
    if (dispatchedRefresh) return;
    dispatchedRefresh = true;
    markSwRefreshDetected();
    window.dispatchEvent(new CustomEvent('pwa-need-refresh'));
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) {
      notifyUpdateAvailable();
    } else {
      hadController = true;
    }
  });

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      notifyUpdateAvailable();
    },
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('pwa-offline-ready'));
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        if (registration.active) {
          window.dispatchEvent(new CustomEvent('pwa-offline-ready'));
        }
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          // Only treat this worker as an app UPDATE if a controller already existed
          // BEFORE this worker started installing (never on first-ever SW install!).
          const wasControlledBeforeInstall = hadController;
          installing.addEventListener('statechange', () => {
            if (
              (installing.state === 'installed' || installing.state === 'activated') &&
              wasControlledBeforeInstall
            ) {
              notifyUpdateAvailable();
            }
          });
        });
        if (registration.waiting && hadController) {
          notifyUpdateAvailable();
        }
        if (navigator.onLine !== false) {
          registration.update().catch(() => {});
        }
      }
    },
    onRegisterError(error) {
      console.warn('Service worker registration error:', error);
    },
  });
  registerUpdateSWCallback(updateSW);
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
