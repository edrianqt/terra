'use client';
import { useEffect, useRef } from 'react';
import { LAYERS, BASES, WINDOWS, type BaseImagery, type LayerId, type TimeWindow } from './layers';
import { useTerra } from '@/stores/terra';
import { REGIONS, isRegionId } from './regions';

const ids = new Set(LAYERS.map((l) => l.id));

/** Read view state from the URL once, then mirror it back (replaceState, debounced) so any view is shareable. */
export function useUrlState(defaultLayers?: LayerId[]) {
  const hydrated = useRef(false);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const patch: Parameters<ReturnType<typeof useTerra.getState>['hydrate']>[0] = {};
    const layers = p.get('layers')?.split(',').filter((x): x is LayerId => ids.has(x as LayerId));
    if (p.get('layers') === '') {
      patch.active = [];
    } else if (layers?.length) {
      patch.active = layers;
      patch.focusLayer = layers[0];
    } else if (defaultLayers?.length) {
      patch.active = defaultLayers;
      patch.focusLayer = defaultLayers[0];
    }
    const b = p.get('base');
    if (b && Object.hasOwn(BASES, b)) patch.base = b as BaseImagery;
    const w = p.get('w');
    if (w && Object.hasOwn(WINDOWS, w)) patch.window = w as TimeWindow;
    const m = Number(p.get('minmag'));
    if (Number.isFinite(m) && m > 0 && m <= 9) patch.minMag = m;
    const sel = p.get('sel');
    if (sel && sel.length < 80) patch.selectedId = sel;
    const cam = p.get('cam')?.split(',').map(Number);
    if (cam?.length === 3 && cam.every(Number.isFinite) && Math.abs(cam[0]) <= 180 && Math.abs(cam[1]) <= 90) patch.camera = { lon: cam[0], lat: cam[1], height: Math.max(1000, cam[2]) };
    const region = p.get('region');
    if (isRegionId(region)) {
      patch.region = region;
      if (!patch.camera) patch.camera = REGIONS[region].camera;
    }
    const wx = p.get('wx');
    if (wx !== null) {
      const set = new Set(wx.split(','));
      patch.wx = { wind: set.has('wind'), temp: set.has('temp'), precip: set.has('precip') };
    }
    useTerra.getState().hydrate(patch);
    hydrated.current = true;

    let t: ReturnType<typeof setTimeout> | undefined;
    const unsub = useTerra.subscribe((s) => {
      clearTimeout(t);
      t = setTimeout(() => {
        const q = new URLSearchParams();
        if (s.region) q.set('region', s.region);
        q.set('layers', s.active.join(','));
        if (s.base !== 'relief') q.set('base', s.base);
        q.set('w', s.window);
        if (s.minMag > 0) q.set('minmag', String(s.minMag));
        if (s.selectedId) q.set('sel', s.selectedId);
        if (s.active.includes('weather')) q.set('wx', (Object.keys(s.wx) as Array<keyof typeof s.wx>).filter((k) => s.wx[k]).join(','));
        if (s.camera) q.set('cam', `${s.camera.lon.toFixed(3)},${s.camera.lat.toFixed(3)},${Math.round(s.camera.height)}`);
        const next = `${location.pathname}?${q.toString().replaceAll('%2C', ',').replaceAll('%3A', ':')}`;
        if (next !== location.pathname + location.search) history.replaceState(history.state, '', next);
      }, 400);
    });
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
