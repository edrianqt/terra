// Wind particle advection on a 2D canvas overlaid on the Cesium globe.
// Field: NOAA GFS 10 m u/v on a 1° grid (lat 90→-90, lon 0→359). Bilinear interpolation.
// Particles are projected with the camera's view-projection matrix each frame and drawn
// only on the hemisphere facing the camera. Visual speed is scaled; colour = wind speed.
import type * as CesiumNS from 'cesium';
import { WIND_STOPS } from '@/lib/layers';

const A = 6378137.0;
const E2 = 6.69437999014e-3;
const D2R = Math.PI / 180;

export function sampleUV(u: Float32Array, v: Float32Array, lon: number, lat: number): [number, number] {
  const x = (((lon % 360) + 360) % 360);
  const y = 90 - lat;
  const i0 = Math.floor(x);
  const j0 = Math.min(179, Math.max(0, Math.floor(y)));
  const fx = x - i0;
  const fy = Math.min(1, Math.max(0, y - j0));
  const i1 = (i0 + 1) % 360;
  const i0w = i0 % 360;
  const k = (j: number, i: number) => j * 360 + i;
  const bl = (a: Float32Array) =>
    a[k(j0, i0w)] * (1 - fx) * (1 - fy) + a[k(j0, i1)] * fx * (1 - fy) + a[k(j0 + 1, i0w)] * (1 - fx) * fy + a[k(j0 + 1, i1)] * fx * fy;
  return [bl(u), bl(v)];
}

function speedColor(s: number): number {
  for (let i = WIND_STOPS.length - 1; i >= 0; i--) if (s >= WIND_STOPS[i].v) return i;
  return 0;
}

export class WindOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private n: number;
  private lon: Float32Array;
  private lat: Float32Array;
  private age: Uint16Array;
  private raf = 0;
  private lastView = '';
  private running = false;
  private vp = new Float64Array(16);
  private cam = [0, 0, 0];
  private ro: ResizeObserver;
  private onVis = () => (document.hidden ? this.pause() : this.running && this.loop());
  private removePostRender: (() => void) | null = null;

  constructor(
    private C: typeof CesiumNS,
    private viewer: CesiumNS.Viewer,
    host: HTMLElement,
    private u: Float32Array,
    private v: Float32Array,
    private opts: { particles: number; reducedMotion: boolean },
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'wind-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d')!;
    this.n = opts.particles;
    this.lon = new Float32Array(this.n);
    this.lat = new Float32Array(this.n);
    this.age = new Uint16Array(this.n);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    // Reduced motion: redraw the static ticks whenever Cesium actually renders (camera moved, tiles loaded).
    if (opts.reducedMotion) this.removePostRender = viewer.scene.postRender.addEventListener(() => this.running && this.frame());
    for (let i = 0; i < this.n; i++) this.spawn(i, true);
    document.addEventListener('visibilitychange', this.onVis);
  }

  setField(u: Float32Array, v: Float32Array) {
    this.u = u;
    this.v = v;
    this.lastView = '';
  }

  start() {
    this.running = true;
    this.canvas.style.display = '';
    this.loop();
    if (this.opts.reducedMotion) this.viewer.scene.requestRender();
  }

  stop() {
    this.running = false;
    this.pause();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.canvas.style.display = 'none';
  }

  dispose() {
    this.removePostRender?.();
    this.stop();
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.onVis);
    this.canvas.remove();
  }

  private pause() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = this.canvas.parentElement!.clientWidth;
    const h = this.canvas.parentElement!.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.lastView = '';
  }

  private spawn(i: number, randomAge = false) {
    // Prefer points on the visible hemisphere (5 tries), uniform on the sphere.
    for (let t = 0; t < 5; t++) {
      const lon = Math.random() * 360 - 180;
      const lat = Math.asin(2 * Math.random() - 1) / D2R;
      this.lon[i] = lon;
      this.lat[i] = lat;
      if (this.project(lon, lat)) break;
    }
    this.age[i] = randomAge ? Math.floor(Math.random() * 90) : 0;
  }

  private updateCamera(): boolean {
    const camera = this.viewer.camera;
    const C = this.C;
    const m = C.Matrix4.multiply(camera.frustum.projectionMatrix, camera.viewMatrix, new C.Matrix4());
    C.Matrix4.toArray(m, this.vp as unknown as number[]);
    const p = camera.positionWC;
    this.cam = [p.x, p.y, p.z];
    const key = Array.from(this.vp, (x) => x.toPrecision(7)).join(',');
    const moved = key !== this.lastView;
    this.lastView = key;
    return moved;
  }

  /** Screen position (CSS px) of a surface point, or null if on the far side / off-screen. */
  private project(lon: number, lat: number): [number, number] | null {
    const cl = Math.cos(lat * D2R), sl = Math.sin(lat * D2R);
    const N = A / Math.sqrt(1 - E2 * sl * sl);
    const x = N * cl * Math.cos(lon * D2R), y = N * cl * Math.sin(lon * D2R), z = N * (1 - E2) * sl;
    // Back-face test against the camera (surface normal ≈ position for visibility purposes).
    if (x * (this.cam[0] - x) + y * (this.cam[1] - y) + z * (this.cam[2] - z) <= 0) return null;
    const m = this.vp; // column-major
    const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (cw <= 0) return null;
    const w = this.canvas.width / Math.min(2, devicePixelRatio || 1);
    const h = this.canvas.height / Math.min(2, devicePixelRatio || 1);
    const sx = ((cx / cw + 1) / 2) * w;
    const sy = ((1 - cy / cw) / 2) * h;
    if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) return null;
    return [sx, sy];
  }

  private loop = () => {
    if (!this.running || document.hidden) return;
    this.frame();
    if (!this.opts.reducedMotion) this.raf = requestAnimationFrame(this.loop);
  };

  private frame() {
    const moved = this.updateCamera();
    const ctx = this.ctx;
    const w = this.canvas.width, h = this.canvas.height;
    if (this.opts.reducedMotion) {
      this.drawStatic();
      return;
    }
    if (moved) ctx.clearRect(0, 0, w, h);
    else {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = 'rgba(0,0,0,0.95)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    const height = this.viewer.camera.positionCartographic.height;
    const k = 0.0035 * Math.min(1, Math.max(0.03, height / 1.6e7)); // degrees per (m/s) per frame
    const buckets: number[][] = WIND_STOPS.map(() => []);
    for (let i = 0; i < this.n; i++) {
      const lon = this.lon[i], lat = this.lat[i];
      const [uu, vv] = sampleUV(this.u, this.v, lon, lat);
      const cosl = Math.max(0.05, Math.cos(lat * D2R));
      let nlon = lon + (uu * k) / cosl;
      const nlat = lat + vv * k;
      if (nlon > 180) nlon -= 360;
      if (nlon < -180) nlon += 360;
      const a = this.project(lon, lat);
      const b = Math.abs(nlat) < 89 ? this.project(nlon, nlat) : null;
      if (++this.age[i] > 100 || !a || !b) {
        this.spawn(i);
        continue;
      }
      this.lon[i] = nlon;
      this.lat[i] = nlat;
      buckets[speedColor(Math.hypot(uu, vv))].push(a[0], a[1], b[0], b[1]);
    }
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    buckets.forEach((seg, ci) => {
      if (!seg.length) return;
      ctx.strokeStyle = WIND_STOPS[ci].color;
      ctx.beginPath();
      for (let j = 0; j < seg.length; j += 4) {
        ctx.moveTo(seg[j], seg[j + 1]);
        ctx.lineTo(seg[j + 2], seg[j + 3]);
      }
      ctx.stroke();
    });
  }

  /** Reduced motion: static direction ticks every 6°, redrawn only when the camera moves. */
  private drawStatic() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.lineWidth = 1.4;
    for (let lat = -84; lat <= 84; lat += 6)
      for (let lon = -180; lon < 180; lon += 6) {
        const a = this.project(lon, lat);
        if (!a) continue;
        const [uu, vv] = sampleUV(this.u, this.v, lon, lat);
        const s = Math.hypot(uu, vv);
        if (s < 0.5) continue;
        const L = 4 + Math.min(10, s * 0.6);
        const dx = (uu / s) * L, dy = -(vv / s) * L;
        ctx.strokeStyle = WIND_STOPS[speedColor(s)].color;
        ctx.beginPath();
        ctx.moveTo(a[0] - dx / 2, a[1] - dy / 2);
        ctx.lineTo(a[0] + dx / 2, a[1] + dy / 2);
        ctx.arc(a[0] + dx / 2, a[1] + dy / 2, 1.2, 0, Math.PI * 2);
        ctx.stroke();
      }
  }

  /** Redraw static mode after camera moves. */
  refreshStatic() {
    if (this.running && this.opts.reducedMotion) this.frame();
  }
}
