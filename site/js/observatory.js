// The observatory: the planet in full, with its layers, its calendar and every cell open to inspection.
// It shows recorded values. What is calculated here is named on the screen: sunlight, and the surface between cell centres.

import { $, el, svg, fmt } from './dom.js';
import { Planet, ribbons, supported, calm } from './planet.js';
import { LAYERS, MISSING, natural, painted, rims } from './layers.js';
import { direction, place, decode, around } from './grid.js';
import * as cells from './cells.js';

const root = document.body, SNOW = LAYERS.find(l => l.id === 'snow'), by = id => LAYERS.find(l => l.id === id);
const angle = (v, plus, minus) => `${Math.abs(v).toFixed(1)}° ${v < 0 ? minus : plus}`;
const where = (lat, lon) => `${angle(lat, 'N', 'S')}, ${angle(lon, 'E', 'W')}`;
const link = new URLSearchParams(location.hash.slice(1));
const state = { layer: by(link.get('layer')) ?? LAYERS[0], day: 1200, hour: 12, mean: false, playing: false, cell: -1, touched: new Set() };
let planet, index, geo, info, world;

// Layers and legend: these work without the planet, so that a computer without WebGL can still use them.

const STILLS = { terrain: 'terrain', rivers: 'water', geology: 'geology', plates: 'plates', density: 'density', saturation: 'saturation' };
const entries = new Map();
function list(shown) {
  for (const name of new Set(shown.map(l => l.group))) {
    const group = el('div', { class: 'group' }, el('h2', {}, name));
    for (const l of shown.filter(l => l.group === name)) {
      const body = el('div'), item = el('div', { class: 'layer' }, el('button', { onclick: () => choose(l) }, l.name), body);
      entries.set(l, { item, body });
      group.append(item);
    }
    $('layers').append(group);
  }
}
function describe() {
  for (const [l, { item, body }] of entries) {
    const on = l === state.layer;
    item.toggleAttribute('data-on', on);
    item.firstChild.setAttribute('aria-pressed', String(on));
    if (!on) { body.replaceChildren(); continue; }
    body.replaceChildren(el('p', {}, !planet && l.still ? l.still : typeof l.about === 'function' ? l.about(info.facts) : l.about), ...(l.legend?.(index.names) ?? []),
      ...l.mean ? [el('div', { class: 'pick' }, [[false, 'On the day'], [true, 'Mean of the year']].map(([v, name]) => el('button', { 'aria-pressed': String(state.mean === v), onclick: () => { state.mean = v; describe(); dress(); } }, name)))] : []);
  }
}

// What the planet wears

const ready = new Map();
/** Keeps the last few tables, so that moving back and forth through the year costs nothing. */
function number(spec, frame) {
  const key = `${spec.field} ${frame}`;
  let found = ready.get(key);
  if (found) ready.delete(key);
  else found = cells.layer({ ...spec, frame }).catch(e => { ready.delete(key); throw e; });
  ready.set(key, found);
  if (ready.size > 10) ready.delete(ready.keys().next().value);
  return found;
}

let turn = 0, sent = {};
const put = (slot, key, make) => { if (sent[slot] !== key) { sent[slot] = key; planet.send(slot, make()); } };
const spec = () => { const l = state.layer; return l.kind === 0 ? SNOW : l.mean && state.mean ? { ...l, ...l.mean, frames: false } : l; };

async function dress() {
  const mine = ++turn, l = state.layer, s = spec(), look = planet.look, n = index.cells;
  try {
    const at = (state.day - 1200) / index.step_days, frame = s.frames ? Math.min(index.frames - 2, Math.floor(at)) : 0;
    const packs = l.packs ? await Promise.all(l.packs.map(cells.pack)) : [];
    const numbers = l.kind < 2 ? await Promise.all([number(s, frame), s.frames ? number(s, frame + 1) : null]) : null;
    if (mine !== turn) return;
    if (l.kind === 0) put('paint', 'natural', () => [natural(geo, packs[0], n), 256]);
    if (l.kind === 2) put('paint', l.id, () => [painted(geo[l.field], l.colours, n), 256]);
    if (l.edges) put('rim', l.id, () => [rims(geo, l.edges, n), 256]);
    if (numbers) {
      put('first', `${s.field} ${frame}`, () => [numbers[0], 256]);
      put('second', `${s.field} ${s.frames ? frame + 1 : frame}`, () => [numbers[1] ?? numbers[0], 256]);
      if (l.kind === 1) put('scale', l.id, () => [l.colours(), 256]);
      if (s.frames && frame + 2 < index.frames) number(s, frame + 2);
    }
    state.blend = s.frames ? frame : null;
    Object.assign(look, { kind: l.kind, whole: l.whole ? 1 : 0, lakes: l.lakes ? 1 : 0, coast: l.coast ?? (l.kind ? .8 : 0), edges: l.edges ? 1.6 : 0, snow: l.snow ? 1 : 0, ink: l.ink ?? (l.kind ? [.30, .50, .66] : [.13, .34, .50]) });
    look.blend = s.frames ? Math.min(1, at - frame) : 0;
    root.classList.remove('loading', 'bare');
    note();
    planet.draw();
  } catch (e) {
    if (mine !== turn) return;
    console.error(e);
    say(`${l.name} could not be loaded.`, [['Try again', () => { root.classList.remove('failed'); dress(); }], ...l === LAYERS[0] ? [] : [['Back to the terrain', () => choose(LAYERS[0])]]]);
  }
}
function say(text, buttons = []) {
  root.classList.remove('loading');
  root.classList.add('failed');
  $('wait').replaceChildren(el('p', {}, text), ...buttons.map(([name, go]) => el('button', { class: 'button', onclick: go }, name)));
}

function choose(l) {
  state.layer = l;
  root.classList.remove('failed');
  describe();
  if (!planet) return picture();
  // A layer sets the view it needs, unless the visitor has already decided.
  const t = state.touched;
  if (!t.has('grid')) $('grid').value = (l.grid ?? 0) * 100;
  if (!t.has('contours')) $('contours').checked = Boolean(l.contour);
  if (!t.has('rivers')) $('rivers').checked = Boolean(l.rivers);
  if (!t.has('sunlit')) $('sunlit').checked = l.kind === 0 || state.playing && $('along').value !== 'year';
  settings();
  dress();
  time({}, false);
  marks();
  remember();
}

function settings() {
  const look = planet.look, l = state.layer, value = id => +$(id).value, on = id => $(id).checked;
  look.relief = value('relief');
  look.bed = on('bed') ? 1 : 0;
  look.contour = on('contours') ? (l.contour ?? 500) : 0;
  look.rivers = on('rivers') ? (l.rivers ?? 1) : 0;
  look.lit = on('sunlit') ? 1 : 0;
  look.grid = value('grid') / 100;
  look.wire = value('wire') / 100;
  if (look.exact !== (on('exact') ? 1 : 0)) { look.exact = on('exact') ? 1 : 0; planet.send('rivers', ribbons(world, geo, look.exact)); }
  for (const id of ['relief', 'grid', 'wire']) $(`${id}-now`).value = value(id) ? (id === 'relief' ? `${value(id)} times` : `${value(id)}%`) : 'off';
  $('relief-now').classList.toggle('loud', look.relief > 0);
  light();
  note();
  planet.draw();
}

/** What on the screen is not a recorded value. */
function note() {
  const look = planet.look, l = state.layer, out = [];
  if (look.relief && !planet.flat) out.push([`Heights raised ${look.relief} times`, true]);
  else out.push([`Level ground, slopes shaded as if ${look.shade} times steeper`]);
  if (look.exact || l.kind === 2) out.push(['One colour for each cell']);
  else out.push(['Smooth between cell centres, exact at them']);
  if (look.lit) out.push(['Sunlight is calculated from the orbit']);
  if (state.playing && $('along').value === 'both') out.push([`Sped up: one sunrise for every ${TURN} days`, true]);
  $('honest').replaceChildren(...out.map(([t, loud]) => el('li', { class: loud ? 'loud' : null }, t)));
}

// Calendar and sun

const two = v => String(v).padStart(2, '0');
function light() {
  const s = cells.sun(index, state.day, state.hour);
  planet.look.sun = s.to;
  return s;
}
function time(to, fetch = true) {
  Object.assign(state, to);
  const { year_days: year } = index, s = light(), l = spec(), day = Math.floor(state.day), season = cells.seasons(s.longitude), of = day - 1200;
  $('date').textContent = `Year 6, day ${Math.min(year, of + 1)} of ${year}`;
  if (state.season !== season.north) {
    state.season = season.north;
    $('season').replaceChildren('North ', el('b', {}, season.north), ' South ', el('b', {}, season.south));
    for (const part of $('marks-year').querySelectorAll('span')) part.classList.toggle('now', part.dataset.season === season.north);
  }
  const k = Math.min(index.frames - 2, Math.floor((state.day - 1200) / index.step_days)), a = 1200 + k * index.step_days, b = a + index.step_days;
  const name = l === SNOW && state.layer.kind === 0 ? 'Snow' : state.layer.name;
  $('record').textContent = l.frames ? day === a || day === b ? `${name} recorded on day ${fmt(day)}` : `${name} blended, day ${fmt(a)} to ${fmt(b)}`
    : 'This layer does not change during the year';
  $('day').value = day;
  $('day').setAttribute('aria-valuetext', `${$('date').textContent}, ${season.north.toLowerCase()} in the north, ${season.south.toLowerCase()} in the south`);
  const minutes = Math.round(state.hour * 60) % 1440;
  $('clock').value = `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
  $('hour').value = state.hour;
  if (l.frames) {
    if (state.blend !== k) { if (fetch) dress(); } else planet.look.blend = Math.min(1, (state.day - a) / index.step_days);
  }
  if (state.cell >= 0 && Math.floor(state.day) !== state.read) inspect(state.cell);
  planet.draw();
}

// Day and year together: 240 sunrises in one played year would only flicker, so the sun turns once in this many days.
const TURN = 10;
const player = Object.assign(() => {}, { step(dt) {
  if (!state.playing) return false;
  const pace = +$('speed').value, { year_days: year } = index;
  const along = $('along').value;
  if (along === 'day') {
    const hour = state.hour + dt * pace * 2.4, over = hour >= 24;
    time({ hour: hour % 24, day: over ? 1200 + (Math.floor(state.day) + 1 - 1200) % year : state.day });
  } else {
    const l = spec(), k = Math.floor((state.day - 1200) / index.step_days);
    if (l.frames && state.blend !== k) return true; // Waits for records that are still on their way.
    const days = dt * pace * (along === 'both' ? 2 : 8);
    // Seen from far away the planet turns under its sun. Close up, or with a chosen cell, the ground stays and night passes over it.
    if (along === 'both' && planet.zoom < 2 && !planet.flat && !planet.trip && !planet.held && state.cell < 0 && !calm()) planet.lon = (planet.lon - days / TURN * 360 + 540) % 360 - 180;
    time({ day: 1200 + (state.day + days - 1200) % year, ...along === 'both' && { hour: (state.hour + days / TURN * 24) % 24 } });
  }
  return true;
} });
function play(on) {
  state.playing = on;
  $('play').textContent = on ? 'Pause' : 'Play';
  if (on && $('along').value !== 'year' && !$('sunlit').checked) { $('sunlit').checked = true; settings(); }
  note();
  if (!on) remember();
  planet.draw();
}

// Cells

const row = (name, value, small) => value === null ? [el('dt', {}, name), el('dd', { class: 'none' }, 'not recorded')] : [el('dt', {}, name), el('dd', {}, value, small && el('small', {}, small))];
const loaded = {};
async function inspect(c) {
  state.cell = c;
  state.read = Math.floor(state.day);
  planet.look.selected = c;
  planet.draw();
  if (c < 0) return $('cell').replaceChildren();
  const [lat, lon] = place([0, 1, 2].map(k => world.grid.pos[3 * c + k])), wet = geo.water[c] !== 1, n = index.cells;
  const draw = () => {
    if (state.cell !== c) return;
    const { water, climate, mana, temperature, precipitation } = loaded, names = index.names, frame = Math.round((state.day - 1200) / index.step_days), on = fmt(1200 + frame * index.step_days);
    const read = (pack, field, at = c) => pack && decode(field, pack[field][at]), days = (pack, field) => pack && read(pack, field, frame * n + c);
    const site = info.sites.find(s => s.cells.includes(c)), lake = geo.water[c] === 2, level = lake ? geo.surface[c] - geo.elevation[c] : -geo.elevation[c];
    const fresh = water?.freshwater[c], hold = water?.gw_capacity[c];
    $('cell').replaceChildren(
      el('header', {}, el('b', {}, `Cell ${fmt(c)}`), el('button', { onclick: () => inspect(-1), 'aria-label': 'Close this cell' }, 'Close')),
      el('p', {}, where(lat, lon)),
      el('dl', {},
        row('Height', `${fmt(geo.elevation[c])} m`, wet ? `${lake ? 'lake' : 'sea'} ${fmt(level)} m deep` : null),
        row('Terrain', names.landform[geo.landform[c]]),
        wet ? [] : row('Climate region', names.regime[geo.regime[c]]),
        row('Geology', names.province[geo.province[c]]),
        row('Plate', `${geo.plate[c] + 1} of ${info.facts.plates}`, names.role[geo.role[c]].toLowerCase()),
        climate ? row('Temperature', `${read(climate, 'mean_temperature').toFixed(1)} °C`, temperature ? `${days(temperature, 'temperature').toFixed(1)} °C on day ${on}` : 'mean of the year') : [],
        climate ? row('Rain and snowfall', `${read(climate, 'mean_precipitation').toFixed(2)} mm a day`, precipitation ? `${days(precipitation, 'precipitation').toFixed(2)} mm before day ${on}` : 'mean of the year') : [],
        water && !wet ? [...row('Fresh water', fresh === 0 ? 'here' : fresh === 65535 ? null : `${fmt(fresh)} km away`), ...row('Soil moisture', water.soil_water[c] === 255 ? null : `${water.soil_water[c]}%`),
          ...row('Groundwater', hold === 65535 ? null : `${fmt(hold)} litres per m²`, hold === 65535 ? null : 'what the rock can hold')] : [],
        geo.river[c] && water ? row('River', `${fmt(read(water, 'discharge'), 1)} m³ a second`, 'mean flow') : [],
        mana ? [...row('Mana Density', `${fmt(read(mana, 'density'), read(mana, 'density') < 100 ? 1 : 0)} units`, 'per 1,000 m³'), ...row('Mana Saturation', `${mana.saturation[c]}%`)] : []),
      ...temperature && precipitation ? [course('Temperature through the year, °C', 'temperature', temperature, c, '#e07a45'), course('Rain and snowfall, mm a day', 'precipitation', precipitation, c, '#4aa3cc')] : [],
      el('div', { class: 'lived' }, site ? [el('p', {}, `${site.worlds} registered worlds of Phase 05-b were settled here, up to ${fmt(site.longest_days)} days long. ${site.with_dragons} of them had dragons, which took ${site.lairs} lairs, and ${site.with_people} had people.`)]
        : el('p', {}, 'No wildlife or inhabitants were simulated in this cell.')));
  };
  draw();
  if (innerWidth <= 1024) tab('cell');
  await Promise.all(['water', 'climate', 'mana', 'temperature', 'precipitation'].map(async name => { if (!loaded[name]) { loaded[name] = await cells.pack(name).catch(() => undefined); draw(); } }));
}

/** 25 records of one cell as a line, with the chosen day marked. */
function course(title, field, pack, c, colour) {
  const v = Array.from({ length: index.frames }, (_, k) => decode(field, pack[field][k * index.cells + c])), W = 264, H = 46, low = field === 'precipitation' ? 0 : Math.min(...v), high = Math.max(...v, low + .5);
  const x = k => k / (index.frames - 1) * (W - 34), y = t => H - 4 - (t - low) / (high - low) * (H - 10), now = (state.day - 1200) / index.step_days;
  return el('figure', {}, el('figcaption', {}, title), svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${title}: from ${low.toFixed(1)} to ${high.toFixed(1)}` },
    svg('line', { x1: x(now), x2: x(now), y1: 0, y2: H, stroke: '#efebe43d' }),
    svg('path', { d: v.map((t, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)} ${y(t).toFixed(1)}`).join(''), fill: 'none', stroke: colour, 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    svg('text', { x: W, y: y(high) + 4, 'text-anchor': 'end' }, high.toFixed(1)), high - low > .6 && svg('text', { x: W, y: y(low) + 2, 'text-anchor': 'end' }, low.toFixed(1))));
}

/** Short reading under the pointer. */
function under(hit, e) {
  const c = hit ? hit.cell : -1;
  if (planet.look.pointed !== c) { planet.look.pointed = c; planet.draw(); }
  if (!hit) return $('under').replaceChildren();
  const l = state.layer, s = spec(), n = index.names, at = (state.day - 1200) / index.step_days;
  let value = `${fmt(geo.elevation[c])} m high`;
  if (l.kind === 2) value = l.field === 'plate' ? `plate ${geo.plate[c] + 1}` : n[l.field][geo[l.field][c]];
  else if (l.kind === 1 && l.id !== 'elevation' && loaded[s.pack]) {
    const raw = loaded[s.pack][s.field][(s.frames ? Math.round(at) : 0) * index.cells + c], v = decode(s.field, raw);
    value = raw === s.none ? 'no value' : `${fmt(v, v < 10 ? 2 : v < 100 ? 1 : 0)} ${{ temperature: '°C', precipitation: 'mm a day', snow: 'mm', density: 'units', saturation: '%', soil: '%', groundwater: 'litres per m²' }[l.id]}`;
  } else if (l.kind === 1 && l.id !== 'elevation') { value = ''; cells.pack(s.pack).then(p => loaded[s.pack] = p, () => {}); }
  const box = $('under'), b = $('sky').getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
  box.textContent = `Cell ${fmt(c)}${value && `: ${value}`}`;
  box.style.transform = `translate(${Math.min(b.width - box.offsetWidth - 8, x + 16)}px, ${y + 18}px)`;
}

/** Cell numbers, once there is room for them. */
function numbers(p) {
  const c = $('numbers'), dots = Math.min(2, devicePixelRatio || 1), ctx = c.getContext('2d'), size = .01719 / p.step, show = p.look.grid > 0 && size > 52;
  if (!show) { if (c.drawn) { c.width = c.width; c.drawn = false; } return; }
  c.width = p.width * dots; c.height = p.height * dots; c.drawn = true;
  ctx.scale(dots, dots);
  ctx.font = `${Math.min(15, size / 5.2)}px "Geist Mono", Consolas, monospace`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#09090bcc'; ctx.lineWidth = 3; ctx.fillStyle = '#efebe4';
  const { pos, near, count } = world.grid, start = around(world.grid, ...direction(p.lat, p.lon), p.near ?? 0)[0], seen = new Set([start]);
  for (const id of seen) {
    const q = [pos[3 * id], pos[3 * id + 1], pos[3 * id + 2]], at = p.project(q, p.look.bed ? geo.elevation[id] : geo.surface[id]);
    if (!at.front) continue;
    if (at.depth < 3 * p.far / p.zoom + .01) { ctx.strokeText(id, at.x, at.y); ctx.fillText(id, at.x, at.y); }
    if (seen.size < 900) for (let k = 0; k < count[id]; k++) seen.add(near[6 * id + k]);
  }
}

// Pins

let pins = [], pinned = null;
function marks() {
  const wanted = [...state.layer.sites ? info.sites.map((s, i) => ({ lat: s.lat, lon: s.lon, name: `Site ${i + 1}: ${s.worlds} worlds`, go: s })) : [], ...pinned ? [pinned] : []];
  $('marks').replaceChildren();
  pins = wanted.map(w => ({ ...w, to: direction(w.lat, w.lon), node: $('marks').appendChild(el(w.go ? 'button' : 'div', { class: 'pin on', onclick: w.go && (() => inspect(w.go.cells[0])) }, el('b', {}, w.name))) }));
  planet.draw();
}
function placePins(p) {
  const taken = [];
  for (const pin of pins) {
    const at = p.project(pin.to, 0);
    pin.node.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translateY(-50%)`;
    pin.node.style.visibility = at.front ? 'visible' : 'hidden';
    // A label moves to the other side when it would cover one that is already there.
    pin.node.classList.toggle('left', at.x > p.width - 210 || taken.some(o => Math.abs(o.y - at.y) < 18 && Math.abs(o.x - at.x) < 170));
    if (at.front) taken.push(at);
  }
  $('north').firstChild.style.transform = `rotate(${(-p.heading).toFixed(1)}deg)`;
  $('tilt').textContent = p.tilt > 5 && p.steepest > 5 ? 'Flat' : 'Tilt';
}

// Finding a place

/** "12.5, -30", "12.5 N 30 W" or a cell number. */
function parse(text) {
  const t = text.trim().toUpperCase().replace(/°/g, ' ');
  const cell = t.match(/^(?:CELL|#)?\s*(\d{1,3}(?:,\d{3})|\d+)$/);
  if (cell) { const c = +cell[1].replace(',', ''); return c < index.cells ? { cell: c } : null; }
  const m = t.match(/^(-?\d+(?:\.\d+)?)\s*([NS])?[\s,;]+(-?\d+(?:\.\d+)?)\s*([EW])?$/);
  if (!m) return null;
  const lat = +m[1] * (m[2] === 'S' ? -1 : 1), lon = +m[3] * (m[4] === 'W' ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
function go(text) {
  const to = parse(text);
  $('search').classList.toggle('wrong', !to);
  if (!to) return;
  const c = to.cell ?? planet.cellAt(to.lat, to.lon), [lat, lon] = to.cell === undefined ? [to.lat, to.lon] : place([0, 1, 2].map(k => world.grid.pos[3 * c + k]));
  morning(lon);
  planet.fly({ lat, lon, zoom: Math.max(planet.zoom, 5) });
  inspect(c);
}

/** Nobody wants to be sent to a place in the dark: the clock moves to its morning. */
function morning(lon) {
  if (state.playing || state.touched.has('hour')) return;
  const here = (state.hour + lon / 15 + 48) % 24;
  if (here < 8 || here > 16) time({ hour: ((10.5 - lon / 15) % 24 + 24) % 24 });
}

/** The address keeps the view, so that it can be shared or reloaded. */
let later;
function remember() {
  clearTimeout(later);
  later = setTimeout(() => {
    const p = planet.trip?.goal ?? planet, q = new URLSearchParams({ layer: state.layer.id, at: `${p.lat.toFixed(2)},${p.lon.toFixed(2)},${p.zoom.toFixed(2)}` });
    if (state.cell >= 0) q.set('cell', state.cell);
    if (planet.look.relief) q.set('relief', `${planet.look.relief},${Math.round(planet.tilt)},${Math.round(planet.heading)}`);
    if (state.day !== 1200) q.set('day', Math.floor(state.day));
    history.replaceState(null, '', `#${q}`);
  }, 400);
}

const tab = name => { root.dataset.tab = name; for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-current', String(b.dataset.tab === name)); };

function controls() {
  for (const id of ['relief', 'bed', 'contours', 'rivers', 'sunlit', 'exact', 'grid', 'wire']) $(id).addEventListener('input', () => {
    state.touched.add(id);
    if (id === 'relief' && +$('relief').value && planet.tilt < 5 && planet.zoom > 1.3) planet.fly({ ...planet.pose(), tilt: 50 });
    settings();
    remember();
  });
  $('in').addEventListener('click', () => planet.fly({ ...planet.pose(), zoom: planet.zoom * 1.7 }, .5));
  $('out').addEventListener('click', () => planet.fly({ ...planet.pose(), zoom: planet.zoom / 1.7 }, .5));
  $('north').addEventListener('click', () => planet.fly({ ...planet.pose(), heading: 0, tilt: 0 }));
  $('tilt').addEventListener('click', () => planet.fly({ ...planet.pose(), tilt: planet.tilt > 5 && planet.steepest > 5 ? 0 : 58, zoom: Math.max(planet.zoom, 3.4) }));
  $('shape').addEventListener('click', e => {
    planet.flat = !planet.flat;
    e.currentTarget.setAttribute('aria-pressed', String(planet.flat));
    for (const id of ['tilt', 'north', 'relief']) $(id).disabled = planet.flat;
    planet.trip = null;
    planet.zoom = 1;
    planet.limit();
    note();
    planet.draw();
  });
  $('hide').addEventListener('click', e => { const on = root.classList.toggle('alone'); e.currentTarget.setAttribute('aria-pressed', String(on)); e.currentTarget.textContent = on ? 'Show controls' : 'Hide controls'; frame(); });
  $('search').addEventListener('submit', e => { e.preventDefault(); go($('query').value); });
  $('query').addEventListener('input', () => $('search').classList.remove('wrong'));
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && !document.fullscreenElement) inspect(-1);
    if (e.key === ' ' && e.target === $('planet')) { e.preventDefault(); play(!state.playing); }
  });
  $('planet').addEventListener('pointerup', remember);
  $('planet').addEventListener('wheel', remember, { passive: true });

  $('play').addEventListener('click', () => play(!state.playing));
  $('along').addEventListener('change', () => play(state.playing));
  $('day').addEventListener('input', e => time({ day: +e.target.value }));
  $('hour').addEventListener('input', e => { state.touched.add('hour'); if (!$('sunlit').checked) { $('sunlit').checked = true; state.touched.add('sunlit'); settings(); } time({ hour: +e.target.value % 24 }); });
  const jump = way => { const at = (state.day - 1200) / index.step_days, k = way > 0 ? Math.floor(at + 1e-6) + 1 : Math.ceil(at - 1e-6) - 1; play(false); time({ day: 1200 + (k + index.frames - 1) % (index.frames - 1) * index.step_days }); remember(); };
  $('back').addEventListener('click', () => jump(-1));
  $('forth').addEventListener('click', () => jump(1));
  const year = index.year_days;
  $('marks-year').append(...Array.from({ length: index.frames }, (_, k) => el('i', { style: `left:${k / (index.frames - 1) * 100}%` })),
    ...[0, 1, 2, 3].map(q => { // From one equinox or solstice to the next.
      const from = solstice(q), to = q < 3 ? solstice(q + 1) : year, { north, south } = cells.seasons(q * 90 + 45);
      return el('span', { 'data-season': north, style: `left:${from / year * 100}%;width:${(to - from) / year * 100}%` }, el('b', {}, `N ${north}`), `S ${south}`);
    }));

  $('places').append(...info.places.map(p => el('li', {}, el('button', { onclick: e => {
    for (const b of $('places').querySelectorAll('button')) b.removeAttribute('aria-current');
    e.currentTarget.setAttribute('aria-current', 'true');
    pinned = p;
    $('place-note').textContent = p.note;
    marks();
    morning(p.lon);
    planet.fly({ lat: p.lat, lon: p.lon, zoom: Math.max(planet.zoom, planet.flat ? 3 : 2.6) });
    remember();
  } }, p.name))));
}
/** Day on which the sun reaches a quarter of its yearly path. */
function solstice(quarter) {
  for (let d = 0; d < index.year_days; d += .5) if (cells.sun(index, d, 0).longitude >= quarter * 90 - .01 && (d > 1 || !quarter)) return d;
  return 0;
}

/** Keeps the planet in the part of the window that the panels leave free. */
function frame() {
  if (innerWidth > 1024 && ['time', 'cell'].includes(root.dataset.tab)) tab('layers');
  const wide = innerWidth > 1024 && !root.classList.contains('alone'), o = planet.options;
  o.at = wide ? [.5 + 60 / innerWidth, .47] : [.5, innerWidth > 1024 ? .5 : .54];
  o.fit = wide ? .8 : .86;
  planet.resize();
}

// Without WebGL: the maps as pictures

function picture() {
  let img = document.querySelector('.still');
  img ??= $('sky').appendChild(el('img', { class: 'still', alt: '' }));
  img.src = `export/atlas/${STILLS[state.layer.id]}.webp`;
  img.alt = `Map of the planet: ${state.layer.name}`;
}
async function plain(why) {
  if (why) console.warn(why);
  root.classList.add('plain-map');
  root.classList.remove('loading', 'failed', 'bare');
  planet = null;
  $('planet').hidden = true;
  [index, info] = await Promise.all([json('cells'), json('planet')]);
  $('layers').replaceChildren(el('p', { class: 'plain', style: 'margin-bottom:1.2rem' }, 'This browser cannot draw the planet in three dimensions, so the maps are shown as pictures.'));
  entries.clear();
  list(LAYERS.filter(l => STILLS[l.id]));
  if (!STILLS[state.layer.id]) state.layer = LAYERS[0];
  describe();
  picture();
}

const json = name => fetch(`export/data/${name}.json`).then(r => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); });

async function open() {
  tab('layers');
  for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => tab(b.dataset.tab));
  if (!document.fullscreenEnabled) $('full').remove();
  else {
    $('full').addEventListener('click', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}));
    document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; });
  }
  if (!supported() || link.has('plain')) return plain();
  try { [index, info, geo, world] = await Promise.all([cells.index(), json('planet'), cells.pack('geography'), cells.ground()]); } catch (e) {
    console.error(e);
    return say('The planet could not be loaded.', [['Try again', () => location.reload()], ['Show pictures instead', () => plain(e)]]);
  }
  const [lat, lon, zoom] = (link.get('at') ?? '').split(',').map(Number), known = Number.isFinite(lat + lon) && link.has('at');
  planet = new Planet($('planet'), { lat: known ? lat : 8, lon: known ? lon : 14, click: hit => { if (hit) inspect(hit.cell === state.cell ? -1 : hit.cell); else inspect(-1); remember(); }, hover: under });
  try { planet.start(world); } catch (e) { return plain(e); }
  planet.send('rivers', ribbons(world, geo, false));
  planet.listeners.push(placePins, numbers, player);
  list(LAYERS);
  $('missing').querySelector('dl').append(...MISSING.flatMap(([a, b]) => [el('dt', {}, a), el('dd', {}, b)]));
  controls();
  const [relief, tilt, heading] = (link.get('relief') ?? '0,0,0').split(',').map(Number);
  if (relief) { $('relief').value = relief; state.touched.add('relief'); }
  state.day = Math.max(1200, Math.min(1440, +link.get('day') || 1200));
  // A morning view: the sun stands a little west of the place in the middle.
  state.hour = ((12 - ((known ? lon : 14) - 38) / 15) % 24 + 24) % 24;
  addEventListener('resize', frame);
  frame();
  if (known) planet.fly({ lat, lon, zoom: zoom || 1, tilt: tilt || 0, heading: heading || 0 }, 0);
  choose(state.layer);
  time({});
  if (link.has('cell') && +link.get('cell') < index.cells) inspect(+link.get('cell'));
  Object.assign(globalThis, { observatory: { planet, state } }); // For checks from the console.
}
open();
