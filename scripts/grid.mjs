// Checks that the drawn surface agrees with the recorded cells. Run: node scripts/grid.mjs
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { unpack, geometry, ground, heightAt, around } from '../site/js/grid.js';
import { sun, seasons } from '../site/js/cells.js';

const folder = new URL('../site/export/', import.meta.url), index = JSON.parse(readFileSync(new URL('data/cells.json', folder)));
const { bytes, fields } = index.packs.geography, body = gunzipSync(readFileSync(new URL('cells/geography.gz', folder)));
const test = (what, ok) => { console.log(`${ok ? 'passed' : 'FAILED'}  ${what}`); if (!ok) process.exitCode = 1; };
test('the packed cells have the announced length', body.length === bytes);

const geo = unpack(body, fields, index.cells), g = geometry(geo, index.cells), data = ground(g, geo), n = g.n;
const five = g.count.filter(c => c === 5).length, six = g.count.filter(c => c === 6).length;
test(`${n} cells, twelve with five neighbours and all others with six`, five === 12 && five + six === n);
test('every link between two cells exists in both directions', Array.from({ length: 6 * n }, (_, k) => k).every(k => { const j = g.near[k], i = Math.floor(k / 6); return j === 65535 || g.near.subarray(6 * j, 6 * j + 6).includes(i); }));

let worst = 0, shore = 0, found = 0, tight = 0;
for (let i = 0; i < n; i++) {
  const [x, y, z] = g.pos.subarray(3 * i, 3 * i + 3), h = heightAt(g, data, x, y, z, g.near[6 * i]);
  worst = Math.max(worst, Math.abs(h.height - geo.elevation[i]));
  if (h.shore > 0 === (geo.water[i] === 1)) shore++;
  if (h.cell !== i) found++;
}
test(`the surface passes through every recorded height (largest difference ${worst.toFixed(4)} m)`, worst < .01);
test('every wet cell is drawn wet and every dry one dry', shore === 0);
test('each centre lies in its own cell', found === 0);

// Anywhere between the centres: the same cell as a search through all of them, and no invented peaks or holes.
let wrong = 0, seed = 7;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let k = 0; k < 4000; k++) {
  const z = random() * 2 - 1, a = random() * 2 * Math.PI, r = Math.sqrt(1 - z * z), p = [r * Math.cos(a), r * Math.sin(a), z];
  let best = -2, cell = -1;
  for (let i = 0; i < n; i++) { const d = g.pos[3 * i] * p[0] + g.pos[3 * i + 1] * p[1] + g.pos[3 * i + 2] * p[2]; if (d > best) { best = d; cell = i; } }
  const ids = around(g, ...p, 0), { height } = heightAt(g, data, ...p, 0);
  if (ids[0] !== cell) wrong++;
  const near = new Set(ids.flatMap(i => [i, ...g.near.subarray(6 * i, 6 * i + g.count[i])])), all = [...near].map(i => geo.elevation[i]), low = Math.min(...all), high = Math.max(...all);
  tight = Math.max(tight, (low - height) / (high - low || 1), (height - high) / (high - low || 1));
}
test('a random point belongs to the nearest of all centres', wrong === 0);
test(`the surface leaves the range of the cells around it by at most a quarter (found ${(Math.max(0, tight) * 100).toFixed(1)}%)`, tight <= .25);

const highest = Math.max(...Array.from({ length: 2401 }, (_, d) => sun(index, d / 10, 12).lat)), noon = sun(index, 0, 12);
test(`the sun reaches ${index.tilt_deg}° and stands over the equator at longitude 0 at noon on day 0`, Math.abs(highest - index.tilt_deg) < .001 && Math.abs(noon.lat) < 1e-9 && Math.abs(noon.lon) < 1e-9);
test('the seasons of the two halves are opposite', seasons(100).north === 'Summer' && seasons(100).south === 'Winter');
