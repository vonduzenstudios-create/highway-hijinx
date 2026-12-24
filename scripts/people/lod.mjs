import { MeshoptSimplifier as S } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
await S.ready;
const meta = JSON.parse(readFileSync('meta.json'));
const T = { '<f4': Float32Array, '|u1': Uint8Array, '<u4': Uint32Array };
// triangles per part: skin, cloth, hair, eye, shoe, mouth
const BUDGET = [[9000, 5200, 6500, 700, 1900, 2600], [2300, 1500, 1500, 160, 360, 260], [520, 460, 380, 0, 90, 0]];
for (const p of meta.people) {
  const raw = readFileSync(p.id + '.raw'), n = raw.readUInt32LE(0), h = JSON.parse(raw.subarray(4, 4 + n)); let o = 4 + n; const a = {};
  for (const [k, [shape, t]] of Object.entries(h)) { const len = shape.reduce((x, y) => x * y, 1), C = T[t], b = raw.subarray(o, o + len * C.BYTES_PER_ELEMENT); a[k] = new C(new Uint8Array(b).buffer); o += b.length; }
  const nv = a.K.length, nm = meta.morphs.length;
  const attr = new Float32Array(nv * 5);
  for (let i = 0; i < nv; i++) { attr.set(a.N.subarray(i * 3, i * 3 + 3), i * 5); attr[i * 5 + 3] = a.U[i * 2]; attr[i * 5 + 4] = a.U[i * 2 + 1]; }
  const byPart = [[], [], [], [], [], []];
  for (let t = 0; t < a.I.length; t += 3) byPart[a.K[a.I[t]]].push(a.I[t], a.I[t + 1], a.I[t + 2]);
  const lods = BUDGET.map((b) => {
    const out = [];
    byPart.forEach((ix, k) => {
      if (!b[k] || !ix.length) return;
      let idx = new Uint32Array(ix);
      const goal = Math.min(b[k] * 3, idx.length);
      if (goal < idx.length) {
        const r = S.simplifyWithAttributes(idx, a.P, 3, attr, 5, [0.25, 0.25, 0.25, 0.6, 0.6], null, goal, 0.05, []);
        idx = r[0];
        if (idx.length > goal * 1.5) idx = S.simplifySloppy(new Uint32Array(ix), a.P, 3, null, goal, 1)[0];
      }
      for (const i of idx) out.push(i);
    });
    return out;
  });
  const used = new Int32Array(nv).fill(-1); let c = 0;
  for (const l of lods) for (const i of l) if (used[i] < 0) used[i] = c++;
  const pos = new Int16Array(c * 4), nrm = new Int8Array(c * 4), uv = new Uint16Array(c * 2), ji = new Uint8Array(c * 4), jw = new Uint8Array(c * 4), info = new Uint16Array(c * 2);
  const src = []; for (let i = 0; i < nv; i++) if (used[i] >= 0) src[used[i]] = i;
  const SC = 2.2, moved = [];
  src.forEach((i, j) => {
    for (let k = 0; k < 3; k++) { pos[j * 4 + k] = Math.round(a.P[i * 3 + k] / SC * 32767); nrm[j * 4 + k] = Math.round(a.N[i * 3 + k] * 127); }
    for (let k = 0; k < 2; k++) uv[j * 2 + k] = Math.round(a.U[i * 2 + k] * 65535);
    let sum = 0; for (let k = 0; k < 4; k++) { ji[j * 4 + k] = a.JI[i * 4 + k]; jw[j * 4 + k] = Math.round(a.JW[i * 4 + k] * 255); sum += jw[j * 4 + k]; } jw[j * 4] += 255 - sum;
    let mv = 0; for (let k = 0; k < nm * 3; k++) mv = Math.max(mv, Math.abs(a.M[i * nm * 3 + k]));
    if (mv > 0.0003) moved.push(j);
    info[j * 2] = a.K[i]; info[j * 2 + 1] = mv > 0.0003 ? moved.length : 0;
  });
  const morph = new Int16Array(moved.length * nm * 3); // metres / 8192... 0.1 mm steps
  moved.forEach((j, m) => { for (let k = 0; k < nm; k++) for (let x = 0; x < 3; x++) morph[(k * moved.length + m) * 3 + x] = Math.max(-32767, Math.min(32767, Math.round(a.M[(src[j] * nm + k) * 3 + x] * 1e5))); });
  const idx = new Uint16Array(lods.flat().map((i) => used[i]));
  const bufs = { pos, nrm, uv, ji, jw, info, morph, idx };
  let off = 0; const views = {}, chunks = [];
  for (const [k, v] of Object.entries(bufs)) { const b = Buffer.from(v.buffer, v.byteOffset, v.byteLength); views[k] = [off, v.length]; const pad = (4 - (b.length % 4)) % 4; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; }
  const head = Buffer.from(JSON.stringify({ id: p.id, sex: p.sex, age: p.age, scale: SC, verts: c, moved: moved.length, lods: lods.map((l) => l.length), joints: [...a.J].map((x) => +x.toFixed(4)), rig: meta.rig, morphs: meta.morphs, views }));
  const hp = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 32)]), len = Buffer.alloc(4); len.writeUInt32LE(hp.length);
  const z = gzipSync(Buffer.concat([len, hp, ...chunks]), { level: 9 });
  writeFileSync('out/' + p.id + '.bin', z);
  console.log(p.id, 'verts', c, 'moved', moved.length, 'tris', lods.map((l) => l.length / 3).join('/'), 'KB', z.length >> 10);
}
