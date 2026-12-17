// The arithmetic of the planet's own grid. It runs in a worker, and a few functions also run in the page.
//
// Every cell holds one recorded value. Between the centres of cells a smooth surface is drawn: each cell
// carries a small curved patch fitted to its neighbours, and patches are blended where they overlap. The
// surface passes exactly through every recorded value, and a patch may leave the range of the recorded
// values around it by no more than a quarter of that range. No detail is added.

/** Reverses the packing of `derive.py`: low bytes before high bytes, and differences instead of values. */
export function unpack(bytes, fields, n) {
  const out = {};
  let at = 0;
  for (const { name, type, code, count } of fields) {
    const wide = type !== 'u8';
    let v = new (wide ? Uint16Array : Uint8Array)(count);
    if (wide) {
      for (let i = 0; i < count; i++) v[i] = bytes[at + i] | bytes[at + count + i] << 8;
      at += 2 * count;
    } else {
      v.set(bytes.subarray(at, at + count));
      at += count;
    }
    if (code === 'triangles') {
      const m = count / 3, t = new Uint16Array(count);
      for (let i = 0, a = 0; i < m; i++) {
        a = a + v[i] & 65535;
        const b = a + v[m + i] & 65535;
        t.set([a, b, b + v[2 * m + i]], 3 * i);
      }
      v = t;
    } else if (code === 'time') {
      for (let i = n; i < count; i++) v[i] += v[i - n];
    } else {
      for (let k = +code; k > 0; k--) for (let i = 1; i < count; i++) v[i] += v[i - 1];
    }
    out[name] = type === 'i16' ? new Int16Array(v.buffer) : v;
  }
  return out;
}

/** From stored steps to units. The page uses the same table to print values. */
export function decode(field, raw) {
  switch (field) {
    case 'temperature': return raw / 2 - 70;
    case 'mean_temperature': return raw / 10;
    case 'temperature_range': return raw / 2;
    case 'precipitation': return (raw / 255) ** 2 * 40;
    case 'mean_precipitation': return raw / 100;
    case 'snow': return (raw / 255) ** 2 * 4000;
    case 'density': return 10 ** (raw / 2000);
    case 'discharge': return .001 * 10 ** (raw / 2000);
    case 'gw_permeability': return raw / 4;
    default: return raw;
  }
}

/** Two directions along the ground at a point. The shader builds the same two. */
export function basis(x, y, z) {
  const [ax, az] = Math.abs(z) < .9 ? [0, 1] : [1, 0];
  let e = [-az * y, az * x - ax * z, ax * y];
  const l = Math.hypot(...e);
  e = [e[0] / l, e[1] / l, e[2] / l];
  return [...e, y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]];
}

/** Positions, links between cells, and triangles sorted into tiles that can be skipped when out of sight. */
export function geometry({ x, y, z, triangles }, n) {
  const pos = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(x[i], y[i], z[i]);
    pos[3 * i] = x[i] / l; pos[3 * i + 1] = y[i] / l; pos[3 * i + 2] = z[i] / l;
  }
  const near = new Uint16Array(6 * n).fill(65535), count = new Uint8Array(n), reach = new Float32Array(n).fill(9);
  const link = (a, b) => { for (let k = 0; k < count[a]; k++) if (near[6 * a + k] === b) return; near[6 * a + count[a]++] = b; };
  const m = triangles.length / 3, tile = new Uint16Array(m), S = 8;
  for (let t = 0; t < m; t++) {
    const ids = [triangles[3 * t], triangles[3 * t + 1], triangles[3 * t + 2]], c = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const a = ids[k], b = ids[(k + 1) % 3], d = ids[(k + 2) % 3];
      link(a, b); link(b, a);
      for (let j = 0; j < 3; j++) c[j] += pos[3 * a + j];
      // Distance from a cell to the far side of the triangle: its patch must have faded out by then.
      const e = [0, 1, 2].map(j => pos[3 * d + j] - pos[3 * b + j]), f = [0, 1, 2].map(j => pos[3 * a + j] - pos[3 * b + j]);
      const s = (e[0] * f[0] + e[1] * f[1] + e[2] * f[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2);
      reach[a] = Math.min(reach[a], .985 * Math.hypot(f[0] - s * e[0], f[1] - s * e[1], f[2] - s * e[2]));
    }
    const big = c.map(Math.abs), axis = big.indexOf(Math.max(...big)), [u, v] = [c[(axis + 1) % 3] / big[axis], c[(axis + 2) % 3] / big[axis]];
    const cut = w => Math.min(S - 1, Math.floor((Math.atan(w) / Math.PI * 2 + .5) * S));
    tile[t] = (axis * 2 + (c[axis] > 0)) * S * S + cut(v) * S + cut(u);
  }
  const order = Uint32Array.from({ length: m }, (_, i) => i).sort((a, b) => tile[a] - tile[b] || a - b);
  const tris = new Uint16Array(4 * m), tiles = [];
  for (let i = 0; i < m;) {
    const first = i, id = tile[order[i]], c = [0, 0, 0];
    for (; i < m && tile[order[i]] === id; i++) for (let k = 0; k < 3; k++) {
      const a = tris[4 * i + k] = triangles[3 * order[i] + k];
      for (let j = 0; j < 3; j++) c[j] += pos[3 * a + j];
    }
    const l = Math.hypot(...c);
    let least = 1;
    for (let t = first; t < i; t++) for (let k = 0; k < 3; k++) {
      const a = tris[4 * t + k];
      least = Math.min(least, (pos[3 * a] * c[0] + pos[3 * a + 1] * c[1] + pos[3 * a + 2] * c[2]) / l);
    }
    tiles.push(c[0] / l, c[1] / l, c[2] / l, Math.acos(least), first, i - first);
  }
  const axes = new Float32Array(6 * n);
  for (let i = 0; i < n; i++) axes.set(basis(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]), 6 * i);
  return { n, pos, near, count, reach, tris, tiles: new Float32Array(tiles), axes };
}

const TURN = Array.from({ length: 12 }, (_, k) => [Math.cos(k * Math.PI / 6), Math.sin(k * Math.PI / 6)]);

/**
 * Fits a patch to each cell: value, slope (2) and, if `curved`, curvature (3). Cells whose value is NaN are
 * left out, also as neighbours. `size` numbers are written for each cell, the patch starting at `at`.
 */
export function fit(g, values, out, size, at, curved, loose = 0) {
  const { n, pos, near, count, reach, axes } = g, dx = new Float64Array(6), dy = new Float64Array(6), df = new Float64Array(6);
  for (let i = 0; i < n; i++) {
    const f = values[i], o = size * i + at;
    out[o] = f;
    if (f !== f) continue;
    const X = pos[3 * i], Y = pos[3 * i + 1], Z = pos[3 * i + 2], R = reach[i];
    let m = 0, lo = f, hi = f, xx = 0, xy = 0, yy = 0, xf = 0, yf = 0;
    for (let k = 0; k < count[i]; k++) {
      const j = near[6 * i + k], v = values[j];
      if (v !== v) continue;
      const px = pos[3 * j] - X, py = pos[3 * j + 1] - Y, pz = pos[3 * j + 2] - Z;
      const x = px * axes[6 * i] + py * axes[6 * i + 1] + pz * axes[6 * i + 2], y = px * axes[6 * i + 3] + py * axes[6 * i + 4] + pz * axes[6 * i + 5], d = v - f;
      dx[m] = x; dy[m] = y; df[m++] = d;
      xx += x * x; xy += x * y; yy += y * y; xf += x * d; yf += y * d;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const slack = loose * (hi - lo), det = xx * yy - xy * xy;
    lo -= slack; hi += slack;
    if (m < 3 || hi === lo || det < 1e-16) continue;
    let gx = (xf * yy - yf * xy) / det, gy = (yf * xx - xf * xy) / det;
    const steep = Math.hypot(gx, gy) * R, room = Math.min(hi - f, f - lo);
    if (steep > room) { gx *= room / steep; gy *= room / steep; }
    out[o + 1] = gx; out[o + 2] = gy;
    if (!curved || m < 5) continue;
    // Curvature from what the slope leaves over: three unknowns, solved by Cramer's rule.
    let a = 0, b = 0, c = 0, d = 0, e = 0, p = 0, q = 0, r = 0;
    for (let k = 0; k < m; k++) {
      const x = dx[k], y = dy[k], s = x * x, t = x * y, u = y * y, v = df[k] - gx * x - gy * y;
      a += s * s; b += s * t; c += s * u; d += t * u; e += u * u; p += s * v; q += t * v; r += u * v;
    }
    const D = a * (c * e - d * d) - b * (b * e - d * c) + c * (b * d - c * c);
    if (Math.abs(D) < 1e-30) continue;
    const h1 = (p * (c * e - d * d) - b * (q * e - d * r) + c * (q * d - c * r)) / D, h2 = (a * (q * e - d * r) - p * (b * e - d * c) + c * (b * r - q * c)) / D;
    const h3 = (a * (c * r - q * d) - b * (b * r - q * c) + p * (b * d - c * c)) / D;
    let keep = 1;
    for (const [x, y] of TURN) for (const s of [.5 * R, R]) {
      const flat = f + s * (gx * x + gy * y), bend = s * s * (h1 * x * x + h2 * x * y + h3 * y * y);
      if (flat + bend > hi) keep = Math.min(keep, Math.max(0, hi - flat) / bend);
      else if (flat + bend < lo) keep = Math.min(keep, Math.min(0, lo - flat) / bend);
    }
    out[o + 3] = h1 * keep; out[o + 4] = h2 * keep; out[o + 5] = h3 * keep;
  }
}

/**
 * Positive at wet cells and negative at dry ones. The shore is drawn where the fitted field is zero, so it runs
 * between the centres of wet and dry cells, closer to the side that is nearer to the water level. Neighbours
 * round off its corners, but a wet cell always stays wet and a dry one dry.
 */
function shores({ elevation, surface, water }, { n, near, count }) {
  const out = new Float32Array(n), first = new Float32Array(n);
  for (let i = 0; i < n; i++) first[i] = water[i] === 1 ? -100 - Math.min(260, Math.max(0, elevation[i])) : 100 + Math.min(260, (water[i] ? surface[i] : 0) - elevation[i]);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < count[i]; k++) sum += first[near[6 * i + k]];
    const v = .62 * first[i] + .38 * sum / count[i];
    out[i] = water[i] === 1 ? Math.min(v, -130) : Math.max(v, 130);
  }
  return out;
}

/** 20 numbers for each cell: position, reach, height patch, shore patch, water level. This is what the shader reads. */
export const SIZE = 20;
export function ground(g, geo) {
  const out = new Float32Array(SIZE * 256 * 192);
  for (let i = 0; i < g.n; i++) {
    out.set([g.pos[3 * i], g.pos[3 * i + 1], g.pos[3 * i + 2], g.reach[i]], SIZE * i);
    out.set([geo.water[i] === 2 ? geo.surface[i] : 0, geo.water[i] === 1 ? 0 : 1], SIZE * i + 16);
  }
  fit(g, Float32Array.from(geo.elevation), out, SIZE, 4, true, .25);
  fit(g, shores(geo, g), out, SIZE, 10, true);
  return out;
}

/** The three cells around a point, the nearest first. `from` is any cell, ideally a close one. */
export function around(g, x, y, z, from = 0) {
  const { pos, near, count } = g, dot = i => pos[3 * i] * x + pos[3 * i + 1] * y + pos[3 * i + 2] * z;
  let a = from, best = dot(a);
  for (let moved = true; moved;) {
    moved = false;
    for (let k = 0, c = a; k < count[c]; k++) {
      const j = near[6 * c + k], d = dot(j);
      if (d > best) { best = d; a = j; moved = true; }
    }
  }
  const ring = Array.from(near.subarray(6 * a, 6 * a + count[a])).sort((p, q) => dot(q) - dot(p));
  return [a, ring[0], ring[1]];
}

/** Ground height and height of the surface (ground or water) between cells, the same arithmetic as in the shader. */
export function heightAt(g, data, x, y, z, from) {
  const ids = around(g, x, y, z, from);
  let W = 0, h = 0, d = 0, level = 0, wet = 0;
  for (const i of ids) {
    const o = SIZE * i, px = x - data[o], py = y - data[o + 1], pz = z - data[o + 2], q = 1 - (px * px + py * py + pz * pz) / data[o + 3] ** 2;
    if (q <= 0) continue;
    const e = 6 * i, A = g.axes, u = px * A[e] + py * A[e + 1] + pz * A[e + 2], v = px * A[e + 3] + py * A[e + 4] + pz * A[e + 5], w = q * q;
    const patch = k => data[o + k] + u * data[o + k + 1] + v * data[o + k + 2] + u * u * data[o + k + 3] + u * v * data[o + k + 4] + v * v * data[o + k + 5];
    W += w; h += w * patch(4); d += w * patch(10); level += w * data[o + 16]; wet += w * data[o + 17];
  }
  h /= W; level = wet ? level / wet : -1e9;
  return { cell: ids[0], height: h, shore: d, surface: d > 0 ? level : Math.max(h, level) };
}

export const direction = (lat, lon) => {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180;
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
};
export const place = ([x, y, z]) => [Math.asin(Math.max(-1, Math.min(1, z))) * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI];
