'use client';
import { create } from 'zustand';
import type { BaseImagery, LayerId, TimeWindow } from '@/lib/layers';
import type { RegionId } from '@/lib/regions';

export type Camera = { lon: number; lat: number; height: number };

type State = {
  active: LayerId[];
  focusLayer: LayerId;
  base: BaseImagery;
  window: TimeWindow;
  /** null = live (end of window = now); otherwise UTC ms of the playback cursor */
  cursor: number | null;
  playing: boolean;
  minMag: number;
  selectedId: string | null;
  hoveredId: string | null;
  camera: Camera | null;
  flyToken: number;
  sheet: 'peek' | 'half' | 'full';
  drawerOpen: boolean;
  wx: { wind: boolean; temp: boolean; precip: boolean };
  probe: { lon: number; lat: number } | null;
  /** Regional preset (filters events, outlines the area, shows local time). */
  region: RegionId | null;
  setRegion: (r: RegionId | null) => void;
  setWx: (k: keyof State['wx'], on: boolean) => void;
  setProbe: (p: State['probe']) => void;
  toggleLayer: (id: LayerId) => void;
  setFocus: (id: LayerId) => void;
  setBase: (b: BaseImagery) => void;
  setWindow: (w: TimeWindow) => void;
  setCursor: (t: number | null) => void;
  setPlaying: (p: boolean) => void;
  setMinMag: (m: number) => void;
  select: (id: string | null, fly?: boolean) => void;
  hover: (id: string | null) => void;
  setCamera: (c: Camera) => void;
  setSheet: (s: State['sheet']) => void;
  setDrawer: (o: boolean) => void;
  hydrate: (p: Partial<Pick<State, 'active' | 'base' | 'window' | 'minMag' | 'selectedId' | 'camera' | 'focusLayer' | 'wx' | 'region'>>) => void;
};

export const useTerra = create<State>((set) => ({
  active: ['earthquakes'],
  focusLayer: 'earthquakes',
  base: 'relief',
  window: '7d',
  cursor: null,
  playing: false,
  minMag: 0,
  selectedId: null,
  hoveredId: null,
  camera: null,
  flyToken: 0,
  sheet: 'peek',
  drawerOpen: false,
  wx: { wind: true, temp: false, precip: false },
  probe: null,
  region: null,
  setRegion: (region) => set({ region }),
  setWx: (k, on) => set((s) => ({ wx: { ...s.wx, [k]: on } })),
  setProbe: (probe) => set((s) => ({ probe, sheet: probe ? 'half' : s.sheet })),
  toggleLayer: (id) =>
    set((s) => {
      const on = s.active.includes(id);
      return { active: on ? s.active.filter((x) => x !== id) : [...s.active, id], focusLayer: id };
    }),
  setFocus: (id) => set({ focusLayer: id }),
  setBase: (base) => set({ base }),
  setWindow: (window) => set({ window, cursor: null, playing: false }),
  setCursor: (cursor) => set({ cursor }),
  setPlaying: (playing) => set({ playing }),
  setMinMag: (minMag) => set({ minMag }),
  select: (selectedId, fly = true) => set((s) => ({ selectedId, flyToken: fly && selectedId ? s.flyToken + 1 : s.flyToken, sheet: selectedId ? 'half' : s.sheet })),
  hover: (hoveredId) => set({ hoveredId }),
  setCamera: (camera) => set({ camera }),
  setSheet: (sheet) => set({ sheet }),
  setDrawer: (drawerOpen) => set({ drawerOpen }),
  hydrate: (p) => set(p),
}));
