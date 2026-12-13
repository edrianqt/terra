'use client';
import { useSyncExternalStore } from 'react';

const Q = '(max-width: 900px)';
const subscribe = (cb: () => void) => {
  const m = matchMedia(Q);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
/** True on tablet/phone layouts, where side panels become drawers. false during prerender. */
export const useNarrow = () => useSyncExternalStore(subscribe, () => matchMedia(Q).matches, () => false);
