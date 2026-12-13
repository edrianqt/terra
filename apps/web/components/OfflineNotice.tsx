'use client';
import { useSyncExternalStore } from 'react';

const subscribe = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};

/** TanStack Query pauses (rather than fails) requests while offline, so without this the page would keep
 *  looking live. Shown on every page; disappears when the connection returns and queries resume. */
export function OfflineNotice() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <p className="offline-notice" role="status">
      You&apos;re offline. TERRA is showing the last data it loaded and will update when the connection returns.
    </p>
  );
}
