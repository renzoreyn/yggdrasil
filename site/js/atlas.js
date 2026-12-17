// The atlas: layers, legend, places and the readout under the pointer.

import { $, el, fmt, densityRamp, saturationRamp, ramp } from './dom.js';
import { Planet, calm } from './planet.js';

// Colours of the simulation's own maps, repeated here for the legends.
const PROVINCE = ['#466ea9', '#78b4e6', '#1f1e5c', '#e47941', '#f7c92b', '#aac8a9', '#ccc497', '#963d32', '#db655d', '#5ba151', '#ae8761', '#efaa21', '#9f788c'];
const BOUNDARY = [['#960000', 'Collision'], ['#e65a00', 'Subduction arc'], ['#78008c', 'Trench'], ['#00823c', 'Rift'], ['#0046c8', 'Ridge'], ['#ffdc00', 'Hotspot']];
const LAND = [[0, [74, 128, 78]], [400, [152, 177, 104]], [800, [204, 196, 128]], [1400, [196, 160, 104]], [2200, [160, 120, 84]], [3200, [132, 104, 88]],
  [4500, [196, 190, 186]], [6000, [252, 252, 252]]];
const keys = list => el('div', { class: 'keys' }, list.map(([colour, name]) => el('span', {}, el('i', { style: `background:${colour}` }), name)));

const LAYERS = [
  { id: 'terrain', name: 'Terrain', about: () => ['Heights, sea floor, lakes and rivers. Nobody drew the coastlines. They are where the sea happens to stand.',
    ramp(LAND.map(s => s[0]), LAND.map(s => s[1]), v => v / 6000, [0, 2000, 4000, 6000]), 'Metres above the sea'] },
  { id: 'water', name: 'Rivers and lakes', about: f => [`${f.rivers} rivers and ${f.lakes} lakes. Water follows the slope from cell to cell until it reaches the sea or fills a basin. Only rivers that drain at least 30,000 km² are drawn.`] },
  { id: 'geology', name: 'Geology', about: (f, names) => ['What shaped the ground most in each place. Geology decides where ore can lie and where Mana rises.', keys(names.map((n, i) => [PROVINCE[i], n]))] },
  { id: 'plates', name: 'Tectonic plates', about: f => [`${f.plates} plates that push, part and slide past each other. This is a sketch of plate motion, not a full simulation of it. Patches inside a plate are continental crust.`, keys(BOUNDARY)] },
  { id: 'density', name: 'Mana Density', legend: true, about: () => ['Mana in the air on day 1,440. It rises from restless ground, most of all above hotspots, then spreads and fades.',
    densityRamp([1, 10, 100, 1000, 10000, 300000]), 'Units per 1,000 m³, on a logarithmic scale that is the same on every map'] },
  { id: 'saturation', name: 'Mana Saturation', legend: true, about: () => ['Share of its capacity that the ground has filled by day 1,440. It is low almost everywhere, because ground fills over years.',
    saturationRamp([0, 25, 50, 75, 100]), 'Percent of capacity'] },
];

/** One record per degree, stored field by field. */
async function grid(url) {
  const body = (await fetch(url)).body.pipeThrough(new DecompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(body).arrayBuffer()), n = 360 * 180;
  return (lat, lon) => {
    const row = Math.min(179, Math.max(0, Math.floor(90 - lat))), i = row * 360 + (Math.floor(lon + 180) + 360) % 360;
    const at = field => bytes[field * n + i];
    return { height: (at(0) | at(1) << 8) << 16 >> 16, density: 10 ** ((at(2) | at(3) << 8) / 2000), province: at(4), water: at(6), saturation: at(7) };
  };
}

const angle = (v, plus, minus) => `${Math.abs(v).toFixed(1)}° ${v < 0 ? minus : plus}`;

export async function atlas({ facts, places, provinces }) {
  const canvas = $('atlas-view'), planet = new Planet(canvas, { wheel: true, lat: 8, lon: 18, shade: .8 });

  const choose = layer => {
    $('layer-about').replaceChildren(...layer.about(facts, provinces).flat().map((c, i) => typeof c === 'string' ? el('p', { class: i ? 'unit' : null }, c) : c));
    planet.options.shade = layer.legend ? .3 : .8; // Less shading where a colour has to match its legend.
    return planet.show(`export/atlas/${layer.id}.webp`);
  };
  $('layers').append(...LAYERS.map((l, i) => el('label', {}, el('input', { type: 'radio', name: 'layer', value: l.id, checked: !i, onchange: () => choose(l) }), l.name)));
  choose(LAYERS[0]);

  const views = [...document.querySelectorAll('[data-view]')];
  for (const b of views) b.addEventListener('click', () => {
    planet.flat = b.dataset.view === 'map';
    planet.zoom = 1;
    for (const o of views) o.setAttribute('aria-pressed', String(o === b));
    planet.limit();
    planet.draw();
  });
  if (planet.still) for (const b of document.querySelectorAll('.atlas .views, .atlas .zoom')) b.remove();
  for (const b of document.querySelectorAll('[data-zoom]')) b.addEventListener('click', () => planet.fly(planet.lat, planet.lon, planet.zoom * b.dataset.zoom));

  const pins = places.map((p, i) => ({ ...p, node: $('atlas-marks').appendChild(el('div', { class: i ? 'pin' : 'pin on' }, el('b', {}, p.name))) }));
  planet.listeners.push(() => pins.forEach(p => {
    const at = planet.project(p.lat, p.lon);
    p.node.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translateY(-50%)`;
    p.node.style.opacity = at.front ? 1 : 0;
    p.node.classList.toggle('left', at.x > planet.width - 210);
  }));

  const look = await grid('export/atlas/grid.gz').catch(() => null); // Older browsers lose the readout and keep the map.
  const read = (lat, lon, note) => {
    if (!look) return;
    const c = look(lat, lon), row = (k, v) => [el('span', {}, k), el('div', {}, v)];
    $('atlas-read').replaceChildren(...note ? [el('p', {}, note)] : [], ...row('Position', `${angle(lat, 'N', 'S')}, ${angle(lon, 'E', 'W')}`),
      ...row(['Sea floor', 'Elevation', 'Lake bed'][c.water], `${fmt(c.height)} m`), ...row('Geology', provinces[c.province]),
      ...row('Mana Density', `${fmt(c.density, c.density < 100 ? 1 : 0)} units`), ...row('Saturation', `${c.saturation}%`));
  };
  canvas.addEventListener('pointermove', e => {
    const b = canvas.getBoundingClientRect(), at = planet.pick(e.clientX - b.left, e.clientY - b.top);
    if (at) read(at.lat, at.lon); else $('atlas-read').replaceChildren();
  });

  $('places').append(...pins.map(p => el('li', {}, el('button', { onclick: e => {
    for (const o of pins) o.node.classList.toggle('on', o === p);
    for (const o of $('places').querySelectorAll('button')) o.removeAttribute('aria-current');
    e.currentTarget.setAttribute('aria-current', 'true');
    planet.fly(p.lat, p.lon, Math.max(planet.zoom, planet.flat ? 2.5 : 1.7));
    read(p.lat, p.lon, p.note);
    if (innerWidth < 992) canvas.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
  } }, p.name))));
}
