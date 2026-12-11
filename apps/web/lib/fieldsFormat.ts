// Binary field container shared by server (encode) and client (decode).
// Layout: "TRF1" | uint32 headerBytes | header JSON (UTF-8) | pad to 2 | Int16 arrays (little-endian), one per variable.
export type FieldVar = { name: string; units: string; scale: number; offset: number; note?: string };
export type FieldHeader = {
  model: string;
  source: string;
  sourceUrl: string;
  refTime: string;
  validTime: string;
  forecastHours: number;
  fetchedAt: string;
  grid: { ni: number; nj: number; lat1: number; lon1: number; di: number; dj: number };
  vars: FieldVar[];
};

export function encodeFields(h: FieldHeader, arrays: Float64Array[]): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(h));
  const headLen = 8 + json.length;
  const pad = headLen % 2;
  const n = h.grid.ni * h.grid.nj;
  const out = new Uint8Array(headLen + pad + arrays.length * n * 2);
  out.set([0x54, 0x52, 0x46, 0x31]);
  new DataView(out.buffer).setUint32(4, json.length, true);
  out.set(json, 8);
  const dv = new DataView(out.buffer, headLen + pad);
  arrays.forEach((a, k) => {
    const { scale, offset } = h.vars[k];
    for (let i = 0; i < n; i++) dv.setInt16((k * n + i) * 2, Math.max(-32767, Math.min(32767, Math.round((a[i] - offset) * scale))), true);
  });
  return out;
}

export function decodeFields(buf: ArrayBuffer): { header: FieldHeader; data: Record<string, Float32Array> } {
  const b = new Uint8Array(buf);
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'TRF1') throw new Error('not a TERRA field file');
  const len = new DataView(buf).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(b.subarray(8, 8 + len))) as FieldHeader;
  const start = 8 + len + ((8 + len) % 2);
  const n = header.grid.ni * header.grid.nj;
  const dv = new DataView(buf, start);
  const data: Record<string, Float32Array> = {};
  header.vars.forEach((v, k) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = dv.getInt16((k * n + i) * 2, true) / v.scale + v.offset;
    data[v.name] = a;
  });
  return { header, data };
}
