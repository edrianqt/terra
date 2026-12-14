// Imperative CesiumJS controller. One Viewer per mount; everything created here is destroyed in dispose().
// Rendering uses requestRenderMode: frames are only drawn when something changes (requestRender()).
import type * as CesiumNS from 'cesium';
import type { CanonicalEvent } from '@terra/contracts';
import { graticule } from '@terra/geo-utils';
import { BASES, CATEGORY_STYLE, DEPTH_STOPS, TEMP_STOPS, type BaseImagery } from '@/lib/layers';
import { WindOverlay, sampleUV } from './wind';
import { orbitPath, stateAt, toSatrec } from '@/lib/orbits';
import type { TrackedSat } from '@/lib/server/satellites';
import type { Storm } from '@/lib/server/cyclones';
import { splitAntimeridian } from '@terra/geo-utils';
import type { SatRec } from 'satellite.js';

type Cesium = typeof CesiumNS;

export type ControllerEvents = {
  onPick: (id: string | null, at: { lon: number; lat: number } | null) => void;
  onHover: (id: string | null, x: number, y: number) => void;
  onCamera: (c: { lon: number; lat: number; height: number }) => void;
  onImageryStatus: (s: { base: BaseImagery; ok: boolean; failedTiles: number; date: string | null }) => void;
  onComparisonFailure?: (side: 'left' | 'right', failed: boolean) => void;
  onContextLost: () => void;
};

export const HOME = { lon: 128, lat: 14, height: 13_500_000 };

/** Continuous depth ramp across DEPTH_STOPS (km). */
export function depthColor(C: Cesium, km: number | null): CesiumNS.Color {
  if (km == null) return C.Color.fromCssColorString('#8294A8');
  const s = DEPTH_STOPS;
  if (km <= s[0].km) return C.Color.fromCssColorString(s[0].color);
  for (let i = 1; i < s.length; i++) {
    if (km <= s[i].km) {
      const t = (km - s[i - 1].km) / (s[i].km - s[i - 1].km);
      return C.Color.lerp(C.Color.fromCssColorString(s[i - 1].color), C.Color.fromCssColorString(s[i].color), t, new C.Color());
    }
  }
  return C.Color.fromCssColorString(s[s.length - 1].color);
}

/** Earthquake marker diameter (px) — grows with magnitude; legend uses the same function. */
export const quakePx = (mag: number | null) => 2.5 + 1.15 * Math.pow(Math.max(0, mag ?? 0), 1.3);

const glyphCache = new Map<string, HTMLCanvasElement>();
/** Shape-coded glyphs so category is never conveyed by colour alone. */
export function glyph(kind: (typeof CATEGORY_STYLE)[string]['glyph'], color: string, size = 16): HTMLCanvasElement {
  const key = `${kind}${color}${size}`;
  const hit = glyphCache.get(key);
  if (hit) return hit;
  const dpr = 2;
  const c = document.createElement('canvas');
  c.width = c.height = size * dpr;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  const m = size / 2;
  const r = size / 2 - 2;
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(8,14,24,0.95)';
  g.fillStyle = color;
  g.beginPath();
  if (kind === 'triangle') {
    g.moveTo(m, m - r);
    g.lineTo(m + r, m + r * 0.8);
    g.lineTo(m - r, m + r * 0.8);
    g.closePath();
  } else if (kind === 'diamond') {
    g.moveTo(m, m - r);
    g.lineTo(m + r * 0.75, m);
    g.lineTo(m, m + r);
    g.lineTo(m - r * 0.75, m);
    g.closePath();
  } else if (kind === 'square') {
    g.rect(m - r * 0.7, m - r * 0.7, r * 1.4, r * 1.4);
  } else if (kind === 'spiral') {
    g.arc(m, m, r * 0.45, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.lineWidth = 2;
    g.strokeStyle = color;
    g.arc(m, m, r * 0.85, -0.3, Math.PI * 0.55);
    g.moveTo(m - r * 0.85 * Math.cos(0.3), m + r * 0.85 * Math.sin(-0.3) * -1);
    g.arc(m, m, r * 0.85, Math.PI - 0.3, Math.PI * 1.55);
    g.stroke();
    glyphCache.set(key, c);
    return c;
  } else {
    g.arc(m, m, r, 0, Math.PI * 2);
  }
  g.fill();
  g.stroke();
  glyphCache.set(key, c);
  return c;
}

const glyphUrls = new Map<string, string>();
/**
 * Data-URL form of a glyph. Cesium keys billboard images by URL, so every billboard with the same
 * glyph shares ONE texture-atlas entry. (Passing a canvas creates a new atlas entry per billboard:
 * with 7,000+ wildfire icons that cost tens of seconds of atlas packing — QA C1.)
 */
export function glyphUrl(kind: (typeof CATEGORY_STYLE)[string]['glyph'], color: string, size = 16): string {
  const key = `${kind}${color}${size}`;
  let u = glyphUrls.get(key);
  if (!u) {
    u = glyph(kind, color, size).toDataURL('image/png');
    glyphUrls.set(key, u);
  }
  return u;
}

export class GlobeController {
  private viewer: CesiumNS.Viewer;
  private handler: CesiumNS.ScreenSpaceEventHandler;
  private quakes: CesiumNS.PointPrimitiveCollection;
  private eonet: CesiumNS.BillboardCollection;
  private lines: CesiumNS.PolylineCollection;
  private overlay: CesiumNS.PointPrimitiveCollection;
  private grid: CesiumNS.PolylineCollection;
  private regionLine!: CesiumNS.PolylineCollection;
  private baseLayer: CesiumNS.ImageryLayer | null = null;
  private tempLayer: CesiumNS.ImageryLayer | null = null;
  private precipLayer: CesiumNS.ImageryLayer | null = null;
  private fires: CesiumNS.PointPrimitiveCollection;
  private probeMark: CesiumNS.PointPrimitiveCollection;
  private wind: WindOverlay | null = null;
  private sats: CesiumNS.PointPrimitiveCollection;
  private orbit: CesiumNS.PolylineCollection;
  private satById = new Map<string, { sat: TrackedSat; rec: SatRec; prim: CesiumNS.PointPrimitive }>();
  private tracks: CesiumNS.PolylineCollection;
  private trackPts: CesiumNS.PointPrimitiveCollection;
  private stormById = new Map<string, { storm: Storm; prim: CesiumNS.PointPrimitive }>();
  private host: HTMLElement;
  private refLayer: CesiumNS.ImageryLayer | null = null;
  private byId = new Map<string, { ev: CanonicalEvent; prim: CesiumNS.PointPrimitive | CesiumNS.Billboard }>();
  private selectedId: string | null = null;
  private disposed = false;
  private mode: 'monitor' | 'landing' = 'monitor';
  private spinRaf = 0;
  private spinIdleUntil = 0;
  private removeListeners: Array<() => void> = [];

  constructor(
    private C: Cesium,
    container: HTMLElement,
    private cb: ControllerEvents,
    initial: { base: BaseImagery; camera: { lon: number; lat: number; height: number } | null; mode?: 'monitor' | 'landing' },
  ) {
    this.mode = initial.mode ?? 'monitor';
    const landing = this.mode === 'landing';
    const viewer = new C.Viewer(container, {
      baseLayer: false,
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      // TERRA shows its own context-lost / error UI; Cesium's full-screen error panel would cover the controls.
      showRenderLoopErrors: false,
      selectionIndicator: false,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      skyBox: false,
      msaaSamples: 4,
      contextOptions: { webgl: { alpha: landing, preserveDrawingBuffer: false } },
    });
    this.viewer = viewer;
    this.host = container;
    const scene = viewer.scene;
    scene.backgroundColor = landing ? C.Color.TRANSPARENT : C.Color.fromCssColorString('#080E18');
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    scene.fog.enabled = false;
    scene.globe.baseColor = C.Color.fromCssColorString('#0E1E33');
    scene.globe.showGroundAtmosphere = false;
    scene.globe.enableLighting = false;
    scene.globe.maximumScreenSpaceError = 1.5;
    scene.globe.tileCacheSize = 200;
    if (scene.skyAtmosphere) {
      // Thin blue rim like the reference: shift toward data-blue and keep it dim.
      scene.skyAtmosphere.show = true;
      scene.skyAtmosphere.hueShift = 0.05;
      scene.skyAtmosphere.saturationShift = 0.1;
      scene.skyAtmosphere.brightnessShift = landing ? 0.15 : -0.25;
      scene.skyAtmosphere.atmosphereLightIntensity = 14;
    }
    if (landing) {
      scene.screenSpaceCameraController.enableZoom = false;
      scene.screenSpaceCameraController.enableTilt = false;
      scene.screenSpaceCameraController.enableLook = false;
      scene.globe.showGroundAtmosphere = true;
      const pause = () => (this.spinIdleUntil = performance.now() + 5000);
      for (const ev of ['pointerdown', 'wheel', 'touchstart'] as const) {
        scene.canvas.addEventListener(ev, pause, { passive: true });
        this.removeListeners.push(() => scene.canvas.removeEventListener(ev, pause));
      }
    }
    scene.screenSpaceCameraController.minimumZoomDistance = 50_000;
    scene.screenSpaceCameraController.maximumZoomDistance = 60_000_000;
    (viewer.cesiumWidget.creditContainer as HTMLElement).classList.add('terra-credits');
    // Cesium's logo credit is an image link without alt text; give it an accessible name.
    for (const a of (viewer.cesiumWidget.creditContainer as HTMLElement).querySelectorAll('a')) if (!a.textContent?.trim() && !a.getAttribute('aria-label')) a.setAttribute('aria-label', 'CesiumJS (opens cesium.com)');

    this.grid = scene.primitives.add(new C.PolylineCollection());
    this.lines = scene.primitives.add(new C.PolylineCollection());
    this.regionLine = scene.primitives.add(new C.PolylineCollection());
    this.quakes = scene.primitives.add(new C.PointPrimitiveCollection({ blendOption: C.BlendOption.TRANSLUCENT }));
    this.eonet = scene.primitives.add(new C.BillboardCollection({ scene }));
    this.fires = scene.primitives.add(new C.PointPrimitiveCollection());
    this.tracks = scene.primitives.add(new C.PolylineCollection());
    this.trackPts = scene.primitives.add(new C.PointPrimitiveCollection());
    this.orbit = scene.primitives.add(new C.PolylineCollection());
    this.sats = scene.primitives.add(new C.PointPrimitiveCollection());
    this.overlay = scene.primitives.add(new C.PointPrimitiveCollection());
    this.probeMark = scene.primitives.add(new C.PointPrimitiveCollection());
    this.drawGraticule();
    this.setBase(initial.base);

    const cam = initial.camera ?? this.home();
    viewer.camera.setView({ destination: C.Cartesian3.fromDegrees(cam.lon, cam.lat, cam.height) });

    // Picking
    this.handler = new C.ScreenSpaceEventHandler(scene.canvas);
    this.handler.setInputAction((e: { position: CesiumNS.Cartesian2 }) => {
      const id = this.pickId(e.position);
      let at: { lon: number; lat: number } | null = null;
      if (!id) {
        const c = viewer.camera.pickEllipsoid(e.position, scene.globe.ellipsoid);
        if (c) {
          const g = C.Cartographic.fromCartesian(c);
          at = { lon: C.Math.toDegrees(g.longitude), lat: C.Math.toDegrees(g.latitude) };
        }
      }
      cb.onPick(id, at);
    }, C.ScreenSpaceEventType.LEFT_CLICK);
    let raf = 0;
    this.handler.setInputAction((e: { endPosition: CesiumNS.Cartesian2 }) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (this.disposed) return;
        const id = this.pickId(e.endPosition);
        scene.canvas.style.cursor = id ? 'pointer' : '';
        cb.onHover(id, e.endPosition.x, e.endPosition.y);
      });
    }, C.ScreenSpaceEventType.MOUSE_MOVE);

    const onMoveEnd = () => {
      const c = viewer.camera.positionCartographic;
      cb.onCamera({ lon: C.Math.toDegrees(c.longitude), lat: C.Math.toDegrees(c.latitude), height: c.height });
    };
    this.removeListeners.push(viewer.camera.moveEnd.addEventListener(onMoveEnd));
    viewer.camera.percentageChanged = 0.02;
    this.removeListeners.push(viewer.camera.changed.addEventListener(() => this.wind?.refreshStatic()));
    const onLost = (ev: Event) => {
      ev.preventDefault();
      this.stopRenderLoop(); // nothing can render until reload
      cb.onContextLost();
    };
    // Any other render failure (driver crash, out of memory) also stops the loop and shows TERRA's message.
    this.removeListeners.push(scene.renderError.addEventListener(() => {
      this.stopRenderLoop();
      cb.onContextLost();
    }));
    scene.canvas.addEventListener('webglcontextlost', onLost);
    this.removeListeners.push(() => scene.canvas.removeEventListener('webglcontextlost', onLost));
  }

  private stopRenderLoop() {
    try {
      this.viewer.useDefaultRenderLoop = false;
    } catch {
      // viewer already torn down
    }
  }

  /** Home view, backed off on portrait screens so the whole disc fits the narrow axis. */
  private home() {
    const c = this.viewer.scene.canvas;
    const aspect = c.clientWidth / Math.max(1, c.clientHeight);
    return { ...HOME, height: aspect < 1 ? HOME.height * Math.min(2.2, 0.9 / aspect) : HOME.height };
  }

  private pickId(pos: CesiumNS.Cartesian2): string | null {
    const picked = this.viewer.scene.pick(pos, 6, 6);
    const id = picked?.id;
    return typeof id === 'string' && (this.byId.has(id) || this.satById.has(id) || this.stormById.has(id)) ? id : null;
  }

  private drawGraticule() {
    const C = this.C;
    const { meridians, parallels } = graticule(15, 2);
    // One material per line: a shared Material gets destroyed once per polyline on teardown (QA m8).
    const blue = C.Color.fromCssColorString('#438EFF').withAlpha(0.24);
    const teal = C.Color.fromCssColorString('#4DE2BD').withAlpha(0.32);
    for (const line of [...meridians, ...parallels]) {
      const isEq = line.every((p) => p[1] === 0);
      this.grid.add({
        positions: C.Cartesian3.fromDegreesArrayHeights(line.flatMap(([lon, lat]) => [lon, lat, 3000])),
        width: 1,
        material: C.Material.fromType('Color', { color: isEq ? teal : blue }),
      });
    }
  }

  setBase(base: BaseImagery) {
    const C = this.C;
    const def = BASES[base];
    const layers = this.viewer.imageryLayers;
    if (this.baseLayer) layers.remove(this.baseLayer, true);
    if (this.refLayer) layers.remove(this.refLayer, true);
    // Daily true colour: yesterday's UTC date is the latest *complete* global mosaic.
    const date = base === 'truecolor' ? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) : base === 'night' ? '2016-01-01' : null;
    const dateSeg = date ? `${date}/` : '';
    const provider = new C.UrlTemplateImageryProvider({
      url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${def.layer}/default/${dateSeg}${def.matrix}/{z}/{y}/{x}.${def.ext}`,
      maximumLevel: Number(def.matrix.match(/Level(\d+)/)![1]),
      credit: new C.Credit('Imagery: NASA GIBS / EOSDIS', false),
    });
    let failed = 0;
    let loaded = 0;
    provider.errorEvent.addEventListener((err: CesiumNS.TileProviderError) => {
      failed++;
      err.retry = false;
      if (failed === 1 || failed % 10 === 0) this.cb.onImageryStatus({ base, ok: loaded > failed, failedTiles: failed, date });
    });
    const layer = new C.ImageryLayer(provider, {});
    // Darken toward the reference look; the true-colour base is kept closer to the source.
    const dark = base === 'relief';
    layer.brightness = dark ? 0.62 : base === 'night' ? 1.1 : 0.92;
    layer.contrast = dark ? 1.12 : 1.05;
    layer.saturation = dark ? 0.55 : 1.0;
    layer.gamma = dark ? 1.15 : 1.0;
    if (base === 'bluemarble') {
      layer.brightness = 1.1;
      layer.contrast = 1.2;
      layer.saturation = 1.45;
    }
    layers.add(layer, 0);
    this.baseLayer = layer;
    const ready = this.viewer.scene.globe.tileLoadProgressEvent.addEventListener((n: number) => {
      if (n === 0) {
        loaded++;
        this.cb.onImageryStatus({ base, ok: failed === 0 || loaded > failed, failedTiles: failed, date });
        ready();
      }
    });
    // Coastline reference overlay (static).
    const ref = new C.ImageryLayer(
      new C.UrlTemplateImageryProvider({
        url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Coastlines_15m/default/GoogleMapsCompatible_Level13/{z}/{y}/{x}.png',
        maximumLevel: 9,
      }),
      {},
    );
    ref.alpha = base === 'relief' ? 0.28 : 0.18;
    layers.add(ref);
    this.refLayer = ref;
    this.grid.show = this.mode === 'monitor' && base !== 'truecolor' && base !== 'bluemarble';
    this.viewer.scene.requestRender();
  }

  /** Replace drawn events. Earthquakes → point primitives (size = magnitude, colour = depth). EONET → glyph billboards. */
  private eventsSig = '';
  setEvents(events: CanonicalEvent[]) {
    const C = this.C;
    // Polls return new objects with identical content most of the time: rebuild only on real changes.
    const sig = `${events.length}|${events.map((e) => `${e.id}@${e.updatedAt ?? e.observedAt}`).join(',')}`;
    if (sig === this.eventsSig) return;
    this.eventsSig = sig;
    this.quakes.removeAll();
    this.eonet.removeAll();
    this.lines.removeAll();
    this.byId.clear();
    const sorted = [...events].sort((a, b) => (a.magnitude ?? -9) - (b.magnitude ?? -9));
    for (const ev of sorted) {
      const g = ev.geometry;
      if (ev.category === 'earthquakes' && g.type === 'Point') {
        const [lon, lat] = g.coordinates;
        const color = depthColor(C, ev.depthKm);
        const prim = this.quakes.add({
          id: ev.id,
          position: C.Cartesian3.fromDegrees(lon, lat, 8000),
          pixelSize: quakePx(ev.magnitude),
          color: color.withAlpha(0.85),
          outlineColor: C.Color.fromCssColorString('#080E18').withAlpha(0.9),
          outlineWidth: 1,
          scaleByDistance: new C.NearFarScalar(1.5e6, 1.5, 2.0e7, 0.9),
        });
        this.byId.set(ev.id, { ev, prim });
      } else {
        const style = CATEGORY_STYLE[ev.category] ?? { color: '#8294A8', glyph: 'circle' as const };
        let anchor: number[];
        if (g.type === 'Point') anchor = g.coordinates;
        else if (g.type === 'LineString') {
          anchor = g.coordinates[g.coordinates.length - 1];
          this.lines.add({
            positions: C.Cartesian3.fromDegreesArrayHeights(g.coordinates.flatMap(([lo, la]) => [lo, la, 6000])),
            width: 2,
            material: C.Material.fromType('Color', { color: C.Color.fromCssColorString(style.color).withAlpha(0.8) }),
          });
        } else anchor = g.coordinates[0][0];
        const size = ev.category === 'wildfires' ? 11 : 16;
        const prim = this.eonet.add({
          id: ev.id,
          position: C.Cartesian3.fromDegrees(anchor[0], anchor[1], 8000),
          image: glyphUrl(style.glyph, style.color, size),
          width: size,
          height: size,
          scaleByDistance: new C.NearFarScalar(1.5e6, 1.5, 2.5e7, 0.8),
        });
        this.byId.set(ev.id, { ev, prim });
      }
    }
    this.renderSelection();
    this.viewer.scene.requestRender();
  }

  /** Outline a regional preset (e.g. the Philippine Area of Responsibility); null clears it.
   *  Edges are densified so long sides follow the ellipsoid instead of cutting through it. */
  setRegion(ring: Array<[number, number] | number[]> | null) {
    const C = this.C;
    if (this.disposed) return;
    this.regionLine.removeAll();
    if (ring && ring.length > 2) {
      const pts: number[] = [];
      for (let i = 0; i < ring.length - 1; i++) {
        const [a0, a1] = ring[i];
        const [b0, b1] = ring[i + 1];
        const n = Math.max(2, Math.ceil(Math.hypot(b0 - a0, b1 - a1)));
        for (let k = 0; k < n; k++) pts.push(a0 + ((b0 - a0) * k) / n, a1 + ((b1 - a1) * k) / n, 9000);
      }
      pts.push(ring[ring.length - 1][0], ring[ring.length - 1][1], 9000);
      this.regionLine.add({ positions: C.Cartesian3.fromDegreesArrayHeights(pts), width: 1.6, material: C.Material.fromType('PolylineDash', { color: C.Color.fromCssColorString('#F2C14E').withAlpha(0.85), dashLength: 14 }) });
    }
    this.viewer.scene.requestRender();
  }

  setSelected(id: string | null) {
    this.selectedId = id;
    this.renderSelection();
  }

  private renderSelection() {
    const C = this.C;
    this.overlay.removeAll();
    this.orbit.removeAll();
    const sel = this.selectedId;
    const sat = sel ? this.satById.get(sel) : null;
    if (sat) {
      // One orbit ahead, Earth-fixed frame (ground-relative path), from SGP4.
      const path = orbitPath(sat.rec, sat.sat, new Date(), 60);
      if (path.length > 1)
        this.orbit.add({
          positions: path.map(([x, y, z]) => new C.Cartesian3(x * 1000, y * 1000, z * 1000)),
          width: 1.5,
          material: C.Material.fromType('Color', { color: C.Color.fromCssColorString('#4DE2BD').withAlpha(0.75) }),
        });
      this.overlay.add({ position: sat.prim.position, pixelSize: 22, color: C.Color.TRANSPARENT, outlineColor: C.Color.fromCssColorString('#4DE2BD'), outlineWidth: 2 });
    }
    const storm = sel ? this.stormById.get(sel) : null;
    if (storm) this.overlay.add({ position: storm.prim.position, pixelSize: storm.prim.pixelSize + 14, color: C.Color.TRANSPARENT, outlineColor: C.Color.fromCssColorString('#4DE2BD'), outlineWidth: 2 });
    const hit = sel ? this.byId.get(sel) : null;
    if (hit) {
      const pos = hit.prim.position;
      const base = hit.ev.category === 'earthquakes' ? quakePx(hit.ev.magnitude) : 16;
      this.overlay.add({ position: pos, pixelSize: base + 14, color: C.Color.TRANSPARENT, outlineColor: C.Color.fromCssColorString('#4DE2BD'), outlineWidth: 2, disableDepthTestDistance: 0 });
      this.overlay.add({ position: pos, pixelSize: base + 26, color: C.Color.TRANSPARENT, outlineColor: C.Color.fromCssColorString('#4DE2BD').withAlpha(0.35), outlineWidth: 1 });
    }
    this.viewer.scene.requestRender();
  }

  flyTo(id: string) {
    const C = this.C;
    const hit = this.byId.get(id) ?? this.satById.get(id) ?? this.stormById.get(id);
    if (!hit) return false;
    const carto = C.Cartographic.fromCartesian(hit.prim.position);
    if (this.satById.has(id)) carto.height = 0; // look down at the sub-satellite point
    const height = Math.min(Math.max(this.viewer.camera.positionCartographic.height * 0.6, 2_500_000), 9_000_000);
    this.viewer.camera.flyTo({
      destination: C.Cartesian3.fromRadians(carto.longitude, carto.latitude, height),
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1.6,
    });
    return true;
  }

  flyHome() {
    const C = this.C;
    const h = this.home();
    this.viewer.camera.flyTo({ destination: C.Cartesian3.fromDegrees(h.lon, h.lat, h.height), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1.4 });
  }

  zoom(factor: number) {
    const cam = this.viewer.camera;
    const h = cam.positionCartographic.height;
    if (factor > 1) cam.zoomOut(h * (factor - 1));
    else cam.zoomIn(h * (1 - factor));
    this.viewer.scene.requestRender();
  }

  /** Single-pointer alternative to dragging (WCAG 2.5.7): rotate the view by a step that scales with altitude.
   *  dx > 0 moves the view east, dy > 0 north. */
  pan(dx: number, dy: number) {
    const cam = this.viewer.camera;
    const a = Math.min(0.35, Math.max(0.0005, (cam.positionCartographic.height / 6_371_000) * 0.25));
    if (dx > 0) cam.rotateRight(a);
    if (dx < 0) cam.rotateLeft(a);
    if (dy > 0) cam.rotateDown(a);
    if (dy < 0) cam.rotateUp(a);
    this.viewer.scene.requestRender();
  }

  /** Screen position of an event (for tooltips), or null if on the far side. */
  screenOf(id: string): { x: number; y: number } | null {
    const hit = this.byId.get(id);
    if (!hit) return null;
    const p = this.viewer.scene.cartesianToCanvasCoordinates(hit.prim.position);
    return p ? { x: p.x, y: p.y } : null;
  }

  has(id: string) {
    return this.byId.has(id);
  }

  // ---------------- Phase 4: satellites & cyclone tracks ----------------

  /** Replace the tracked satellite set (OMM elements). Positions are set by tickSatellites(). */
  setSatellites(list: TrackedSat[]) {
    const C = this.C;
    this.sats.removeAll();
    this.satById.clear();
    const color: Record<string, string> = { stations: '#F0F5FA', weather: '#438EFF', resource: '#4DE2BD' };
    for (const sat of list) {
      let rec: SatRec;
      try {
        rec = toSatrec(sat);
      } catch {
        continue;
      }
      const id = `sat:${sat.NORAD_CAT_ID}`;
      const prim = this.sats.add({ id, position: C.Cartesian3.ZERO, pixelSize: sat.GROUP === 'stations' ? 7 : 5, color: C.Color.fromCssColorString(color[sat.GROUP] ?? '#8294A8'), outlineColor: C.Color.fromCssColorString('#080E18'), outlineWidth: 1, show: false });
      this.satById.set(id, { sat, rec, prim });
    }
    this.tickSatellites(new Date());
  }

  /** Propagate every tracked satellite to `date` (SGP4) and move its point. */
  tickSatellites(date: Date) {
    const C = this.C;
    for (const { rec, prim } of this.satById.values()) {
      const st = stateAt(rec, date);
      if (!st) {
        prim.show = false; // propagation error (e.g. decayed)
        continue;
      }
      prim.position = new C.Cartesian3(st.ecfKm[0] * 1000, st.ecfKm[1] * 1000, st.ecfKm[2] * 1000);
      prim.show = true;
    }
    if (this.selectedId && this.satById.has(this.selectedId)) {
      const sel = this.satById.get(this.selectedId)!;
      for (let i = 0; i < this.overlay.length; i++) this.overlay.get(i).position = sel.prim.position;
    }
    this.viewer.scene.requestRender();
  }

  /** Cyclone best tracks: lines split at the antimeridian, fixes sized by wind. */
  setStorms(storms: Storm[]) {
    const C = this.C;
    this.tracks.removeAll();
    this.trackPts.removeAll();
    this.stormById.clear();
    const col = C.Color.fromCssColorString('#438EFF');
    for (const st of storms) {
      for (const part of splitAntimeridian(st.points.map((p) => [p.lon, p.lat] as [number, number])))
        this.tracks.add({ positions: C.Cartesian3.fromDegreesArrayHeights(part.flatMap(([lo, la]) => [lo, la, 7000])), width: 2, material: C.Material.fromType('Color', { color: col.withAlpha(0.8) }) });
      st.points.forEach((p, i) => {
        const last = i === st.points.length - 1;
        const prim = this.trackPts.add({
          id: last ? `trk:${st.sid}` : undefined,
          position: C.Cartesian3.fromDegrees(p.lon, p.lat, 7500),
          pixelSize: last ? 8 + Math.min(14, (p.windKt ?? 20) / 8) : 3 + Math.min(6, (p.windKt ?? 20) / 20),
          color: last ? C.Color.fromCssColorString('#F0F5FA') : col,
          outlineColor: C.Color.fromCssColorString('#080E18'),
          outlineWidth: 1,
        });
        if (last) this.stormById.set(`trk:${st.sid}`, { storm: st, prim });
      });
    }
    this.renderSelection();
  }

  // ---------------- Phase 5: imagery comparison ----------------
  private compare: { left: CesiumNS.ImageryLayer | null; right: CesiumNS.ImageryLayer | null; keys: [string, string] } = { left: null, right: null, keys: ['', ''] };

  /**
   * Before/after comparison: one GIBS layer per side, clipped by Cesium's split position, so both sides
   * share one camera. A side with `null` (unavailable date) shows only the base globe. Replacing a layer
   * removes the old one, which also drops its queued tile requests (superseded dates are not fetched).
   */
  setCompare(left: { url: string; maxLevel: number; credit: string } | null, right: { url: string; maxLevel: number; credit: string } | null) {
    const C = this.C;
    const layers = this.viewer.imageryLayers;
    const make = (side: 'left' | 'right', spec: typeof left) => {
      const key = spec?.url ?? '';
      const idx = side === 'left' ? 0 : 1;
      if (this.compare.keys[idx] === key) return;
      const old = this.compare[side];
      if (old) layers.remove(old, true);
      this.compare[side] = null;
      this.compare.keys[idx] = key;
      this.cb.onComparisonFailure?.(side, false);
      if (!spec) return;
      const layer = new C.ImageryLayer(new C.UrlTemplateImageryProvider({ url: spec.url, maximumLevel: spec.maxLevel, credit: new C.Credit(spec.credit, false) }), {});
      let reported = false;
      layer.imageryProvider.errorEvent.addEventListener(() => {
        if (reported || this.compare[side] !== layer) return;
        reported = true;
        this.cb.onComparisonFailure?.(side, true);
      });
      layer.splitDirection = side === 'left' ? C.SplitDirection.LEFT : C.SplitDirection.RIGHT;
      layers.add(layer, 1);
      this.compare[side] = layer;
    };
    make('left', left);
    make('right', right);
    if (this.refLayer) layers.raiseToTop(this.refLayer);
    this.grid.show = false;
    this.viewer.scene.requestRender();
  }

  /** Divider position, 0 (left edge) … 1 (right edge). */
  setSplit(pos: number) {
    this.viewer.scene.splitPosition = Math.min(1, Math.max(0, pos));
    this.viewer.scene.requestRender();
  }

  flyToView(v: { lon: number; lat: number; height: number }) {
    const C = this.C;
    this.viewer.camera.flyTo({ destination: C.Cartesian3.fromDegrees(v.lon, v.lat, v.height), duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1.8 });
  }

  /** Rough lon/lat bbox of the current view (for "open in NASA Worldview"). */
  viewBBox(): [number, number, number, number] | null {
    const C = this.C;
    const r = this.viewer.camera.computeViewRectangle(this.viewer.scene.globe.ellipsoid);
    if (!r) return null;
    return [C.Math.toDegrees(r.west), C.Math.toDegrees(r.south), C.Math.toDegrees(r.east), C.Math.toDegrees(r.north)];
  }

  // ---------------- Phase 3: atmosphere ----------------

  /** Wind particles from GFS u/v (null = off). */
  setWind(field: { u: Float32Array; v: Float32Array } | null) {
    if (!field) {
      this.wind?.stop();
      return;
    }
    if (!this.wind) {
      const mobile = matchMedia('(max-width: 900px), (pointer: coarse)').matches;
      this.wind = new WindOverlay(this.C, this.viewer, this.host, field.u, field.v, {
        particles: mobile ? 1400 : 4000,
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
    } else this.wind.setField(field.u, field.v);
    this.wind.start();
  }

  /** 2 m temperature raster from GFS (°C), resampled bilinearly to 0.5° for display (null = off). */
  async setTemperature(t: Float32Array | null, alpha = 0.62) {
    const C = this.C;
    const layers = this.viewer.imageryLayers;
    if (this.tempLayer) layers.remove(this.tempLayer, true);
    this.tempLayer = null;
    if (!t) return this.viewer.scene.requestRender();
    const W = 720, Hh = 360;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hh;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(W, Hh);
    const stops = TEMP_STOPS.map((s) => ({ v: s.v, c: [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16)) }));
    for (let py = 0; py < Hh; py++) {
      const lat = 90 - (py + 0.5) * 0.5;
      for (let px = 0; px < W; px++) {
        const lon = -180 + (px + 0.5) * 0.5;
        const [val] = sampleUV(t, t, lon, lat);
        let k = 0;
        while (k < stops.length - 2 && val > stops[k + 1].v) k++;
        const f = Math.min(1, Math.max(0, (val - stops[k].v) / (stops[k + 1].v - stops[k].v)));
        const o = (py * W + px) * 4;
        for (let ch = 0; ch < 3; ch++) img.data[o + ch] = stops[k].c[ch] + (stops[k + 1].c[ch] - stops[k].c[ch]) * f;
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const provider = await C.SingleTileImageryProvider.fromUrl(cv.toDataURL('image/png'), {
      rectangle: C.Rectangle.fromDegrees(-180, -90, 180, 90),
      credit: new C.Credit('Temperature: NOAA GFS', false),
    });
    if (this.disposed) return;
    const layer = new C.ImageryLayer(provider, {});
    layer.alpha = alpha;
    layers.add(layer, 1);
    this.tempLayer = layer;
    this.viewer.scene.requestRender();
  }

  /** NASA GPM IMERG precipitation rate tiles for a GIBS date (null = off). */
  setPrecip(date: string | null) {
    const C = this.C;
    const layers = this.viewer.imageryLayers;
    if (this.precipLayer) layers.remove(this.precipLayer, true);
    this.precipLayer = null;
    if (date) {
      const layer = new C.ImageryLayer(
        new C.UrlTemplateImageryProvider({
          url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/${date}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png`,
          maximumLevel: 6,
          credit: new C.Credit('Precipitation: NASA GPM IMERG via GIBS', false),
        }),
        {},
      );
      layer.alpha = 0.85;
      layers.add(layer, this.tempLayer ? 2 : 1);
      this.precipLayer = layer;
    }
    this.viewer.scene.requestRender();
  }

  /** FIRMS hotspots: small points, size by fire radiative power. */
  setFires(points: Array<{ lon: number; lat: number; frpMW: number | null }>) {
    const C = this.C;
    this.fires.removeAll();
    const col = C.Color.fromCssColorString('#FF7A45');
    for (const p of points)
      this.fires.add({ position: C.Cartesian3.fromDegrees(p.lon, p.lat, 6000), pixelSize: 2 + Math.min(6, Math.sqrt(p.frpMW ?? 1)), color: col.withAlpha(0.8) });
    this.viewer.scene.requestRender();
  }

  setProbe(p: { lon: number; lat: number } | null) {
    const C = this.C;
    this.probeMark.removeAll();
    if (p) {
      const pos = C.Cartesian3.fromDegrees(p.lon, p.lat, 8000);
      this.probeMark.add({ position: pos, pixelSize: 9, color: C.Color.fromCssColorString('#4DE2BD'), outlineColor: C.Color.fromCssColorString('#080E18'), outlineWidth: 2 });
      this.probeMark.add({ position: pos, pixelSize: 22, color: C.Color.TRANSPARENT, outlineColor: C.Color.fromCssColorString('#4DE2BD').withAlpha(0.5), outlineWidth: 1 });
    }
    this.viewer.scene.requestRender();
  }

  // ---------------- Landing ----------------

  /** Slow eastward auto-rotation; pauses for 5 s after any pointer/touch interaction. */
  setAutoRotate(on: boolean) {
    cancelAnimationFrame(this.spinRaf);
    if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let last = performance.now();
    const tick = (t: number) => {
      if (this.disposed) return;
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      if (t > this.spinIdleUntil && !document.hidden) {
        this.viewer.camera.rotate(this.C.Cartesian3.UNIT_Z, -0.06 * dt);
        this.viewer.scene.requestRender();
      }
      this.spinRaf = requestAnimationFrame(tick);
    };
    this.spinRaf = requestAnimationFrame(tick);
  }

  /** Canvas position of a surface point, or null when it is on the far side of the globe. */
  project(lon: number, lat: number, height = 0): { x: number; y: number } | null {
    if (this.disposed) return null;
    const C = this.C;
    const p = C.Cartesian3.fromDegrees(lon, lat, height);
    const cam = this.viewer.camera.positionWC;
    const toCam = C.Cartesian3.subtract(cam, p, new C.Cartesian3());
    if (C.Cartesian3.dot(C.Cartesian3.normalize(p, new C.Cartesian3()), toCam) <= 0) return null;
    const s = this.viewer.scene.cartesianToCanvasCoordinates(p);
    return s ? { x: s.x, y: s.y } : null;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.spinRaf);
    const safe = (f: () => void) => {
      try {
        f();
      } catch (e) {
        console.warn('[TERRA] globe teardown step failed', e);
      }
    };
    // Stop ticking first so no frame runs against half-destroyed objects (e.g. during an in-flight camera flight).
    safe(() => {
      this.viewer.camera.cancelFlight();
      this.viewer.useDefaultRenderLoop = false;
    });
    safe(() => this.wind?.dispose());
    for (const r of this.removeListeners) safe(r);
    safe(() => this.handler.destroy());
    // Remove our own primitive collections explicitly, then the viewer.
    const prims = this.viewer.scene.primitives;
    for (const c of [this.probeMark, this.overlay, this.sats, this.orbit, this.trackPts, this.tracks, this.fires, this.eonet, this.quakes, this.lines, this.regionLine, this.grid]) {
      safe(() => {
        if (c && prims.contains(c)) prims.remove(c);
      });
    }
    safe(() => this.viewer.destroy());
  }

}
