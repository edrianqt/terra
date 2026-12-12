'use client';
import { useSyncExternalStore } from 'react';

const noop = () => () => {};
/** The page's query string, read without an effect (empty on the server / during prerender). */
export const useSearch = () => useSyncExternalStore(noop, () => location.search, () => '');

const tick = (cb: () => void) => {
  const t = setInterval(cb, 1000);
  return () => clearInterval(t);
};
/** Current time in whole seconds, ticking once a second; null on the server so prerendered HTML has no clock. */
export const useNowSeconds = () => useSyncExternalStore(tick, () => Math.floor(Date.now() / 1000), () => null);
