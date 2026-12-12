'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

export type Bar = { key: string; label: string; value: number | null; note?: string };

type Props = {
  data: Bar[];
  /** Accessible name; the chart is also summarised by the readout and the table that callers render. */
  label: string;
  format: (v: number) => string;
  /** Diverging bars around `base` (anomalies); otherwise single-hue magnitude bars from zero. */
  diverging?: { base?: number; pos: string; neg: string; posName: string; negName: string };
  color?: string;
  height?: number;
  /** Counts: whole-number ticks only. */
  integer?: boolean;
  /** Show an x label every N bars (auto when omitted). */
  every?: number;
};

const PAD = { l: 44, r: 8, t: 10, b: 24 };

function niceTicks(lo: number, hi: number, n = 4, integer = false) {
  const span = hi - lo || 1;
  const step0 = integer ? Math.max(1, span / n) : span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = (integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((m) => m * mag).find((s) => s >= step0) ?? step0;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

/** Thin SVG bar chart: rounded data ends anchored to the baseline, 2 px gaps, recessive grid, hover and
 *  keyboard readout (arrow keys / Home / End). Values are always also available in a caller-rendered table. */
export function Bars({ data, label, format, diverging, color = 'var(--data)', height = 180, every, integer }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320); // measured on mount; a small default never widens a narrow page
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const base = diverging?.base ?? 0;
  const { y, ticks } = useMemo(() => {
    const vals = data.map((d) => d.value).filter((v): v is number => v != null);
    let lo = Math.min(base, ...vals);
    let hi = Math.max(base, ...vals);
    if (diverging) {
      const m = Math.max(Math.abs(hi - base), Math.abs(lo - base)) || 1;
      lo = base - m;
      hi = base + m;
    }
    const t = niceTicks(lo, hi, 4, integer);
    const lo2 = Math.min(lo, t[0]);
    const hi2 = Math.max(hi, t[t.length - 1]);
    const ih = height - PAD.t - PAD.b;
    return { y: (v: number) => PAD.t + ih - ((v - lo2) / (hi2 - lo2 || 1)) * ih, ticks: t };
  }, [data, base, diverging, height, integer]);

  const iw = w - PAD.l - PAD.r;
  const step = iw / Math.max(1, data.length);
  const gap = step > 6 ? 2 : step > 3 ? 1 : 0;
  const bw = Math.max(1, step - gap);
  const r = Math.min(4, bw / 2);
  const nth = every ?? Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(iw / 56))));
  const y0 = y(base);

  const bar = (d: Bar, i: number) => {
    if (d.value == null) return <rect key={d.key} x={PAD.l + i * step + gap / 2} y={y0 - 1} width={bw} height={2} fill="var(--line-2)" />;
    const top = Math.min(y(d.value), y0);
    const h = Math.max(1, Math.abs(y(d.value) - y0));
    const up = d.value >= base;
    const fill = diverging ? (up ? diverging.pos : diverging.neg) : color;
    const x = PAD.l + i * step + gap / 2;
    const rr = Math.min(r, h);
    // Rounded only at the data end; flat on the baseline.
    const path = up
      ? `M${x},${top + h}V${top + rr}Q${x},${top} ${x + rr},${top}H${x + bw - rr}Q${x + bw},${top} ${x + bw},${top + rr}V${top + h}Z`
      : `M${x},${top}V${top + h - rr}Q${x},${top + h} ${x + rr},${top + h}H${x + bw - rr}Q${x + bw},${top + h} ${x + bw},${top + h - rr}V${top}Z`;
    return <path key={d.key} d={path} fill={fill} opacity={active == null || active === i ? 1 : 0.55} />;
  };

  const a = active != null ? data[active] : null;
  const readout = a ? `${a.label}: ${a.value == null ? 'no data' : format(a.value)}${a.note ? ` · ${a.note}` : ''}` : null;
  const tipX = active != null ? Math.min(Math.max(PAD.l + active * step + step / 2, 70), w - 70) : 0;

  return (
    <div className="bars" ref={wrap}>
      <svg
        width={w}
        height={height}
        role="img"
        aria-label={label}
        aria-describedby={`${id}-ro`}
        tabIndex={0}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const i = Math.floor((e.clientX - box.left - PAD.l) / step);
          setActive(i >= 0 && i < data.length ? i : null);
        }}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          const last = data.length - 1;
          const cur = active ?? last;
          const next = e.key === 'ArrowLeft' ? Math.max(0, cur - 1) : e.key === 'ArrowRight' ? Math.min(last, cur + 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
          if (next != null) {
            e.preventDefault();
            setActive(next);
          }
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={w - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth={t === base ? 1 : 0.5} strokeDasharray={t === base ? undefined : '2 3'} />
            <text x={PAD.l - 6} y={y(t) + 3.5} textAnchor="end" className="bars-tick">{format(t)}</text>
          </g>
        ))}
        {data.map(bar)}
        <line x1={PAD.l} x2={w - PAD.r} y1={y0} y2={y0} stroke="var(--muted)" strokeWidth={1} />
        {data.map((d, i) => (i % nth === 0 || i === data.length - 1) && (i === data.length - 1 || data.length - 1 - i >= nth / 2) ? (
          <text key={d.key} x={PAD.l + i * step + step / 2} y={height - 6} textAnchor="middle" className="bars-tick">{d.label.length > 8 ? d.label.slice(0, 8) : d.label}</text>
        ) : null)}
        {active != null && <rect x={PAD.l + active * step} y={PAD.t} width={step} height={height - PAD.t - PAD.b} fill="none" stroke="var(--text)" strokeOpacity={0.35} />}
      </svg>
      {readout && (
        <div className="bars-tip num" style={{ left: tipX }} aria-hidden>
          {readout}
        </div>
      )}
      <p className="bars-ro fine num" id={`${id}-ro`} aria-live="polite">
        {readout ?? 'Hover, or focus the chart and use the arrow keys, to read values.'}
      </p>
      {diverging && (
        <p className="bars-legend fine">
          <span><i style={{ background: diverging.pos }} aria-hidden /> {diverging.posName}</span>
          <span><i style={{ background: diverging.neg }} aria-hidden /> {diverging.negName}</span>
          <span className="muted">Bars above the line: {diverging.posName.toLowerCase()}; below: {diverging.negName.toLowerCase()}.</span>
        </p>
      )}
    </div>
  );
}
