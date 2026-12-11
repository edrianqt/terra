// Minimal GRIB2 decoder for NOAA GFS fields (regular lat/lon grid, template 3.0).
// Supports data representation templates 5.0 (simple packing) and 5.3 (complex packing
// with spatial differencing, order 1 or 2) without a bitmap — exactly what NOMADS
// filter_gfs_1p00.pl returns. Anything else throws rather than guessing.
// Verified against ECMWF eccodes on dated fixtures (tests/unit/grib2.test.ts).

export type GribMessage = {
  discipline: number;
  category: number;
  number: number;
  surfaceType: number;
  surfaceValue: number;
  /** Reference (analysis) time, UTC ISO. */
  refTime: string;
  forecastHours: number;
  /** refTime + forecastHours, UTC ISO. */
  validTime: string;
  ni: number;
  nj: number;
  lat1: number;
  lon1: number;
  lat2: number;
  lon2: number;
  di: number;
  dj: number;
  scanMode: number;
  template: number;
  values: Float64Array;
};

class Bits {
  private pos = 0; // bit offset
  constructor(
    private b: Uint8Array,
    start: number,
  ) {
    this.pos = start * 8;
  }
  read(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.b[(this.pos + i) >> 3];
      v = v * 2 + ((byte >> (7 - ((this.pos + i) & 7))) & 1);
    }
    this.pos += n;
    return v;
  }
  align() {
    this.pos = Math.ceil(this.pos / 8) * 8;
  }
}

const u8 = (b: Uint8Array, o: number) => b[o];
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
/** GRIB2 signed integers are sign-magnitude, not two's complement. */
const s16 = (b: Uint8Array, o: number) => (b[o] & 0x80 ? -(((b[o] & 0x7f) << 8) | b[o + 1]) : u16(b, o));
const s32 = (b: Uint8Array, o: number) => (b[o] & 0x80 ? -((b[o] & 0x7f) * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3])) : u32(b, o));
const f32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, false);

const HOURS: Record<number, number> = { 0: 1 / 60, 1: 1, 2: 24, 10: 3, 11: 6, 12: 12 };

export function decodeGrib2(buf: ArrayBuffer | Uint8Array): GribMessage[] {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const out: GribMessage[] = [];
  let off = 0;
  while (off + 16 <= b.length) {
    if (String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3]) !== 'GRIB') {
      off++;
      continue;
    }
    if (b[off + 7] !== 2) throw new Error(`unsupported GRIB edition ${b[off + 7]}`);
    const discipline = b[off + 6];
    // Octets 9–16: total message length (8 bytes). The high word is 0 for any message we handle.
    if (u32(b, off + 8) !== 0) throw new Error('GRIB message larger than 4 GiB');
    const end = off + u32(b, off + 12);
    let p = off + 16;
    let refTime = '';
    let grid: Pick<GribMessage, 'ni' | 'nj' | 'lat1' | 'lon1' | 'lat2' | 'lon2' | 'di' | 'dj' | 'scanMode'> | null = null;
    let prod: { category: number; number: number; surfaceType: number; surfaceValue: number; forecastHours: number } | null = null;
    let drs: { n: number; template: number; body: number } | null = null;
    while (p < end - 4) {
      if (String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]) === '7777') break;
      const len = u32(b, p);
      const sec = b[p + 4];
      if (sec === 1) {
        const y = u16(b, p + 12);
        refTime = new Date(Date.UTC(y, b[p + 14] - 1, b[p + 15], b[p + 16], b[p + 17], b[p + 18])).toISOString().replace(/\.\d{3}Z$/, 'Z');
      } else if (sec === 3) {
        const tpl = u16(b, p + 12);
        if (tpl !== 0) throw new Error(`unsupported grid template 3.${tpl}`);
        grid = {
          ni: u32(b, p + 30),
          nj: u32(b, p + 34),
          lat1: s32(b, p + 46) / 1e6,
          lon1: s32(b, p + 50) / 1e6,
          lat2: s32(b, p + 55) / 1e6,
          lon2: s32(b, p + 59) / 1e6,
          di: u32(b, p + 63) / 1e6,
          dj: u32(b, p + 67) / 1e6,
          scanMode: b[p + 71],
        };
      } else if (sec === 4) {
        const tpl = u16(b, p + 7);
        if (tpl !== 0) throw new Error(`unsupported product template 4.${tpl}`);
        const unit = b[p + 17];
        const ft = s32(b, p + 18);
        const sc = b[p + 23];
        const scale = sc & 0x80 ? -(sc & 0x7f) : sc; // 1-byte sign-magnitude
        prod = {
          category: b[p + 9],
          number: b[p + 10],
          surfaceType: b[p + 22],
          surfaceValue: s32(b, p + 24) / 10 ** scale,
          forecastHours: ft * (HOURS[unit] ?? NaN),
        };
      } else if (sec === 5) {
        drs = { n: u32(b, p + 5), template: u16(b, p + 9), body: p };
      } else if (sec === 6) {
        if (b[p + 5] !== 255) throw new Error('bitmaps are not supported');
      } else if (sec === 7) {
        if (!grid || !prod || !drs || !refTime) throw new Error('incomplete GRIB2 message');
        const values = unpack(b, drs, p + 5);
        if (values.length !== grid.ni * grid.nj) throw new Error(`value count ${values.length} ≠ grid ${grid.ni}×${grid.nj}`);
        out.push({
          discipline,
          ...prod,
          refTime,
          validTime: new Date(Date.parse(refTime) + prod.forecastHours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
          ...grid,
          template: drs.template,
          values,
        });
      }
      p += len;
    }
    off = end;
  }
  return out;
}

function unpack(b: Uint8Array, drs: { n: number; template: number; body: number }, data: number): Float64Array {
  const s = drs.body;
  const R = f32(b, s + 11);
  const E = s16(b, s + 15);
  const D = s16(b, s + 17);
  const nbits = u8(b, s + 19);
  const n = drs.n;
  const twoE = 2 ** E;
  const tenD = 10 ** -D;
  const out = new Float64Array(n);
  if (drs.template === 0) {
    const bits = new Bits(b, data);
    for (let i = 0; i < n; i++) out[i] = (R + (nbits ? bits.read(nbits) : 0) * twoE) * tenD;
    return out;
  }
  if (drs.template !== 2 && drs.template !== 3) throw new Error(`unsupported data template 5.${drs.template}`);
  if (u8(b, s + 22) !== 0) throw new Error('missing-value management is not supported');
  const ng = u32(b, s + 31);
  const refWidth = u8(b, s + 35);
  const bitsWidth = u8(b, s + 36);
  const refLen = u32(b, s + 37);
  const incLen = u8(b, s + 41);
  const lastLen = u32(b, s + 42);
  const bitsLen = u8(b, s + 46);
  const order = drs.template === 3 ? u8(b, s + 47) : 0;
  const nOct = drs.template === 3 ? u8(b, s + 48) : 0;

  const bits = new Bits(b, data);
  let first1 = 0;
  let first2 = 0;
  let minsd = 0;
  if (order > 0) {
    first1 = bits.read(nOct * 8);
    if (order === 2) first2 = bits.read(nOct * 8);
    const sign = bits.read(1);
    minsd = bits.read(nOct * 8 - 1);
    if (sign) minsd = -minsd;
  }
  const gref = new Array<number>(ng);
  for (let i = 0; i < ng; i++) gref[i] = bits.read(nbits);
  bits.align();
  const gwidth = new Array<number>(ng);
  for (let i = 0; i < ng; i++) gwidth[i] = refWidth + bits.read(bitsWidth);
  bits.align();
  const glen = new Array<number>(ng);
  for (let i = 0; i < ng; i++) glen[i] = refLen + incLen * bits.read(bitsLen);
  glen[ng - 1] = lastLen;
  bits.align();

  const ifld = new Float64Array(n);
  let k = 0;
  for (let g = 0; g < ng; g++) {
    const w = gwidth[g];
    const r = gref[g];
    for (let j = 0; j < glen[g]; j++) ifld[k++] = r + (w ? bits.read(w) : 0);
  }
  if (k !== n) throw new Error(`unpacked ${k} values, expected ${n}`);

  if (order === 1) {
    ifld[0] = first1;
    for (let j = 1; j < n; j++) ifld[j] = ifld[j] + minsd + ifld[j - 1];
  } else if (order === 2) {
    ifld[0] = first1;
    ifld[1] = first2;
    for (let j = 2; j < n; j++) ifld[j] = ifld[j] + minsd + 2 * ifld[j - 1] - ifld[j - 2];
  }
  for (let i = 0; i < n; i++) out[i] = (R + ifld[i] * twoE) * tenD;
  return out;
}
