// The page's side of the worker, plus the planet's calendar and sun.

let worker, next = 0;
const open = new Map();

function ask(job, of) {
  worker ??= start();
  return new Promise((done, fail) => {
    open.set(++next, { done, fail });
    worker.postMessage({ id: next, job, of });
  });
}

function start() {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  w.onmessage = ({ data: { id, result, error } }) => {
    const { done, fail } = open.get(id);
    open.delete(id);
    if (error) fail(new Error(error)); else done(result);
  };
  w.onerror = e => { for (const { fail } of open.values()) fail(new Error(e.message || 'the worker did not start')); open.clear(); };
  return w;
}

const kept = new Map();
const once = (key, make) => {
  if (!kept.has(key)) kept.set(key, make().catch(e => { kept.delete(key); throw e; }));
  return kept.get(key);
};
export const index = () => once('index', () => ask('index'));
export const ground = () => once('ground', () => ask('ground'));
export const pack = name => once(`pack ${name}`, () => ask('pack', name));
export const layer = ({ pack: from, field, frame = 0, scale, none }) => ask('layer', { pack: from, field, frame, scale, none });

/** The orbit that the climate model uses: the same equation, for drawing only. */
export function sun({ tilt_deg: tilt, eccentricity: e, year_days: year }, day, hour) {
  const mean = 2 * Math.PI * ((day / year % 1 + 1) % 1);
  let E = mean;
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
  const longitude = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e);
  const lat = Math.asin(Math.sin(tilt * Math.PI / 180) * Math.sin(longitude)), lon = (12 - hour) * Math.PI / 12; // Noon at longitude 0 is 12 o'clock.
  return { lat: lat * 180 / Math.PI, lon: ((lon * 180 / Math.PI + 540) % 360) - 180, longitude: (longitude * 180 / Math.PI + 360) % 360,
    to: [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)] };
}

/** Astronomical seasons: from equinox to solstice to equinox. */
export function seasons(longitude) {
  const north = ['Spring', 'Summer', 'Autumn', 'Winter'], i = Math.floor(longitude / 90) % 4;
  return { north: north[i], south: north[(i + 2) % 4] };
}
