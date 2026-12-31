import { useCallback, useEffect, useState } from 'react';

const CHECK_INTERVAL_MS = 2 * 60 * 1000; // Check every 2 minutes while open

export function useAppUpdate() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [checking, setChecking] = useState(false);

  const checkForUpdate = useCallback(async () => {
    if (typeof window === 'undefined' || import.meta.env.DEV) return;
    setChecking(true);
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { version?: string };
      if (data.version && data.version !== __APP_VERSION__) {
        setUpdateAvailable(true);
      }
    } catch {
      // Offline or transient network error — ignore silently
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    checkForUpdate();
    const interval = window.setInterval(checkForUpdate, CHECK_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [checkForUpdate]);

  const reloadApp = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(Date.now()));
    window.location.replace(url.toString());
  }, []);

  return {
    updateAvailable,
    checking,
    checkForUpdate,
    reloadApp,
  };
}
