// Imperative CesiumJS controller. One Viewer per mount; everything created here is destroyed in dispose().
// Rendering uses requestRenderMode: frames are only drawn when something changes (requestRender()).
import type * as CesiumNS from 'cesium';
import type { CanonicalEvent } from '@terra/contracts';
import { graticule } from '@terra/geo-utils';
import { BASES, CATEGORY_STYLE, DEPTH_STOPS, type BaseImagery } from '@/lib/layers';

type Cesium = typeof CesiumNS;

export type ControllerEvents = {
  onPick: (id: string | null) => void;
  onHover: (id: string | null, x: number, y: number) => void;
  onCamera: (c: { lon: number; lat: number; height: number }) => void;
  onImageryStatus: (s: { base: BaseImagery; ok: boolean; failedTiles: number; date: string | null }) => void;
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

export class GlobeController {
  private viewer: CesiumNS.Viewer;
  private handler: CesiumNS.ScreenSpaceEventHandler;
  private quakes: CesiumNS.PointPrimitiveCollection;
  private eonet: CesiumNS.BillboardCollection;
  private lines: CesiumNS.PolylineCollection;
  private overlay: CesiumNS.PointPrimitiveCollection;
  private grid: CesiumNS.PolylineCollection;
  private baseLayer: CesiumNS.ImageryLayer | null = null;
  private refLayer: CesiumNS.ImageryLayer | null = null;
  private byId = new Map<string, { ev: CanonicalEvent; prim: CesiumNS.PointPrimitive | CesiumNS.Billboard }>();
  private selectedId: string | null = null;
  private disposed = false;
  private removeListeners: Array<() => void> = [];

  constructor(
    private C: Cesium,
    container: HTMLElement,
    private cb: ControllerEvents,
    initial: { base: BaseImagery; camera: { lon: number; lat: number; height: number } | null },
  ) {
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
      selectionIndicator: false,
      requestRenderMode: true,
      maximumRenderTimeChange: Infinity,
      skyBox: false,
      msaaSamples: 4,
      contextOptions: { webgl: { alpha: false, preserveDrawingBuffer: false } },
    });
    this.viewer = viewer;
    const scene = viewer.scene;
    scene.backgroundColor = C.Color.fromCssColorString('#080E18');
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
      scene.skyAtmosphere.brightnessShift = -0.25;
      scene.skyAtmosphere.atmosphereLightIntensity = 14;
    }
    scene.screenSpaceCameraController.minimumZoomDistance = 50_000;
    scene.screenSpaceCameraController.maximumZoomDistance = 60_000_000;
    (viewer.cesiumWidget.creditContainer as HTMLElement).classList.add('terra-credits');

    this.grid = scene.primitives.add(new C.PolylineCollection());
    this.lines = scene.primitives.add(new C.PolylineCollection());
    this.quakes = scene.primitives.add(new C.PointPrimitiveCollection({ blendOption: C.BlendOption.TRANSLUCENT }));
    this.eonet = scene.primitives.add(new C.BillboardCollection({ scene }));
    this.overlay = scene.primitives.add(new C.PointPrimitiveCollection());
    this.drawGraticule();
    this.setBase(initial.base);

    const cam = initial.camera ?? this.home();
    viewer.camera.setView({ destination: C.Cartesian3.fromDegrees(cam.lon, cam.lat, cam.height) });

    // Picking
    this.handler = new C.ScreenSpaceEventHandler(scene.canvas);
    this.handler.setInputAction((e: { position: CesiumNS.Cartesian2 }) => {
      const id = this.pickId(e.position);
      cb.onPick(id);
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
    const onLost = (ev: Event) => {
      ev.preventDefault();
      cb.onContextLost();
    };
    scene.canvas.addEventListener('webglcontextlost', onLost);
    this.removeListeners.push(() => scene.canvas.removeEventListener('webglcontextlost', onLost));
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
    return typeof id === 'string' && this.byId.has(id) ? id : null;
  }

  private drawGraticule() {
    const C = this.C;
    const { meridians, parallels } = graticule(15, 2);
    const mat = C.Material.fromType('Color', { color: C.Color.fromCssColorString('#438EFF').withAlpha(0.24) });
    const eq = C.Material.fromType('Color', { color: C.Color.fromCssColorString('#4DE2BD').withAlpha(0.32) });
    for (const line of [...meridians, ...parallels]) {
      const isEq = line.every((p) => p[1] === 0);
      this.grid.add({
        positions: C.Cartesian3.fromDegreesArrayHeights(line.flatMap(([lon, lat]) => [lon, lat, 3000])),
        width: 1,
        material: isEq ? eq : mat,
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
    this.grid.show = base !== 'truecolor';
    this.viewer.scene.requestRender();
  }

  /** Replace drawn events. Earthquakes → point primitives (size = magnitude, colour = depth). EONET → glyph billboards. */
  setEvents(events: CanonicalEvent[]) {
    const C = this.C;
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
          image: glyph(style.glyph, style.color, size),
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

  setSelected(id: string | null) {
    this.selectedId = id;
    this.renderSelection();
  }

  private renderSelection() {
    const C = this.C;
    this.overlay.removeAll();
    const hit = this.selectedId ? this.byId.get(this.selectedId) : null;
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
    const hit = this.byId.get(id);
    if (!hit) return false;
    const carto = C.Cartographic.fromCartesian(hit.prim.position);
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

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const r of this.removeListeners) r();
    this.handler.destroy();
    this.viewer.destroy();
  }
}
