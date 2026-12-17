// Loads, unpacks and fits the planet's cells away from the page, so that the page never stalls.

import { unpack, geometry, ground, fit, decode } from './grid.js';

const ROOT = new URL('../export/', import.meta.url);
const packs = new Map();
let index, grid;

async function get(path) {
  const r = await fetch(new URL(path, ROOT));
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r;
}

function pack(name) {
  if (!packs.has(name)) packs.set(name, (async () => {
    index ??= get('data/cells.json').then(r => r.json());
    const { cells, packs: all } = await index, { fields, bytes } = all[name];
    const body = (await get(`cells/${name}.gz`)).body.pipeThrough(new DecompressionStream('gzip'));
    const data = new Uint8Array(await new Response(body).arrayBuffer());
    if (data.length !== bytes) throw new Error(`${name}: ${data.length} bytes instead of ${bytes}`);
    return unpack(data, fields, cells);
  })().catch(e => { packs.delete(name); throw e; })); // A failed download can be tried again.
  return packs.get(name);
}

const ready = () => grid ??= Promise.all([pack('geography'), index]).then(([geo, { cells }]) => geometry(geo, cells));

const jobs = {
  async index() { await pack('geography'); return index; },
  /** The grid, and the ground and shores fitted to it. */
  async ground() {
    const geo = await pack('geography'), g = await ready();
    const { axes, pos, near, count, reach, tris, tiles, n } = g;
    return { grid: { n, axes, pos, near, count, reach, tris, tiles }, data: ground(g, geo) };
  },
  pack,
  /** One scalar as position on its scale (0 to 1) with slope, and whether the cell has a value at all. */
  async layer({ pack: from, field, frame = 0, scale: [kind, low, high], none, sign }) {
    const g = await ready(), all = (await pack(from))[field], v = new Float32Array(g.n), out = new Float32Array(4 * 256 * 192);
    const bend = kind === 'log' ? Math.log : kind === 'root' ? Math.sqrt : x => x, [a, b] = [bend(low), bend(high)];
    for (let i = 0; i < g.n; i++) {
      const raw = all[frame * g.n + i];
      v[i] = raw === none ? NaN : Math.max(0, Math.min(1, (bend(decode(field, raw)) - a) / (b - a)));
    }
    fit(g, v, out, 4, 0, false);
    for (let i = 0; i < g.n; i++) {
      out[4 * i + 3] = v[i] === v[i] ? 1 : 0;
      if (v[i] !== v[i]) out[4 * i] = 0;
    }
    return out;
  },
};

self.onmessage = async ({ data: { id, job, of } }) => {
  try { self.postMessage({ id, result: await jobs[job](of) }); } catch (e) { self.postMessage({ id, error: String(e?.message ?? e) }); }
};
