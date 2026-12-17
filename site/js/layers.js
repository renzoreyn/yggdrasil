// What the observatory can show: where each layer comes from, its colours and its legend.

import { el, fmt, ramp, DENSITY, SATURATION, MANA } from './dom.js';

const hex = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const step = (v, low, high) => { const t = Math.max(0, Math.min(1, (v - low) / (high - low))); return t * t * (3 - 2 * t); };
const dots = list => el('div', { class: 'keys' }, list.map(([colour, name]) => el('span', {}, el('i', { style: `background:${colour}` }), name)));

const PROVINCE = ['#466ea9', '#78b4e6', '#3b3a86', '#e47941', '#f7c92b', '#aac8a9', '#ccc497', '#b04a3c', '#db655d', '#5ba151', '#ae8761', '#efaa21', '#9f788c'];
const REGIME = ['#22384f', '#d6e9f1', '#8c8eb8', '#dcbd75', '#0e7056', '#3e9d70', '#bec457', '#43805c', '#56784a', '#a7ad6d'];
const LANDFORM = ['#22384f', '#5b9fd0', '#8a7a9e', '#86ab74', '#bdb873', '#c99a5e', '#a9745f', '#d8d2ca'];
const ROLE = ['#22252b', '#d4452f', '#f08a2c', '#a35bd0', '#3fa66b', '#4a86e0', '#8d939c'];
const PLATE = ['#5f7fa3', '#a08a5c', '#6f9a7c', '#a3707a', '#7b75a8', '#b19a86', '#5d9aa0', '#92a05f', '#8f6f93', '#7f8d99', '#b0826a', '#6b8f63'];

// Heights: sea floor and land meet at zero. Conventional map colours, darkened for a black page.
const HEIGHT = [[-10000, [8, 14, 38]], [-6500, [16, 34, 78]], [-5000, [27, 58, 112]], [-3500, [42, 88, 146]], [-1500, [78, 130, 180]], [-200, [124, 172, 204]], [-1, [152, 194, 216]],
  [0, [72, 116, 74]], [400, [132, 156, 92]], [900, [190, 178, 116]], [1600, [184, 146, 96]], [2600, [150, 112, 82]], [3800, [136, 116, 108]], [5000, [196, 190, 186]], [6500, [250, 250, 250]]];
const HEAT = [[-40, [44, 62, 158]], [-25, [58, 104, 196]], [-10, [112, 160, 218]], [0, [222, 222, 218]], [10, [236, 190, 140]], [20, [228, 128, 74]], [30, [192, 62, 42]], [36, [140, 24, 34]]];
const RAIN = [[0, [48, 42, 36]], [.25, [84, 86, 82]], [1, [72, 124, 134]], [3, [52, 148, 176]], [8, [72, 182, 222]], [18, [150, 214, 244]], [34, [232, 246, 255]]];
const SNOW = [[0, [34, 38, 46]], [5, [86, 102, 124]], [60, [144, 168, 192]], [500, [206, 222, 234]], [4000, [255, 255, 255]]];
const MOIST = [[0, [92, 72, 50]], [25, [128, 116, 78]], [50, [104, 148, 112]], [75, [58, 150, 150]], [100, [50, 120, 190]]];
const STORE = [[0, [58, 48, 42]], [200, [84, 92, 100]], [500, [70, 130, 176]], [900, [126, 200, 244]]];
const SPAN = [[0, [40, 44, 58]], [10, [80, 76, 116]], [20, [146, 92, 140]], [35, [222, 128, 118]], [50, [250, 206, 140]]];

/** 256 colours along a scale. `at` turns a value into a share of the scale. */
function table(stops, at) {
  const out = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) {
    const t = i / 255, k = Math.max(1, stops.findIndex(s => at(s[0]) >= t - 1e-9)), [a, b] = [stops[k - 1], stops[k]];
    const c = mix(a[1], b[1], Math.max(0, Math.min(1, (t - at(a[0])) / (at(b[0]) - at(a[0]) || 1))));
    out.set([...c.map(Math.round), 255], 4 * i);
  }
  return out;
}
const share = ([kind, low, high]) => {
  const f = kind === 'log' ? Math.log : kind === 'root' ? Math.sqrt : x => x;
  return v => Math.max(0, Math.min(1, (f(v) - f(low)) / (f(high) - f(low))));
};

function numbers({ stops, scale, labels, unit, ...rest }) {
  const at = share(scale);
  return { kind: 1, scale, colours: () => table(stops, at), legend: () => [...ramp(stops.map(s => s[0]), stops.map(s => s[1]), at, labels), el('p', { class: 'unit' }, unit)], ...rest };
}
const categories = (field, colours, names, rest) => ({ kind: 2, field, colours, legend: n => [dots(n[names].map((name, i) => [colours[i], name]).filter((_, i) => !(rest.skip ?? []).includes(i)))], ...rest });

export const LAYERS = [
  { id: 'terrain', group: 'Surface', name: 'Physical terrain', kind: 0, packs: ['climate'], rivers: 1, air: 1, snow: true, still: 'Heights, sea floor, lakes and rivers.',
    about: 'The planet as it might look from orbit. Land colour follows the height, yearly rain and mean temperature of each cell. Snow and ice are the recorded cover of the chosen day.' },
  numbers({ id: 'elevation', group: 'Surface', name: 'Elevation', field: 'elevation', pack: 'geography', scale: ['', -10000, 6500], stops: HEIGHT, contour: 500, whole: true, coast: .9, lakes: true, rivers: .7,
    labels: [-10000, -5000, 0, 6500], unit: 'Metres above or below the sea. Lakes are tinted blue and show the height of their bed. Thin lines every 500 m, strong lines every 2,500 m.', about: 'Height of the ground in each cell, from the deepest trench to the highest peak. Tilt the view and raise the relief to see it as a landscape.' }),
  { id: 'mesh', group: 'Surface', name: 'Native mesh', kind: 3, grid: .75, coast: .9, about: f => `The grid that the simulation computes on: ${fmt(f.cells)} cells, about 55 km apart. Twelve of them have five sides, all others six. Choose a cell to read its number.`, legend: () => [] },

  categories('plate', PLATE, 'plate', { id: 'plates', group: 'Ground', name: 'Tectonic plates', edges: ROLE, coast: .8, whole: true,
    about: f => `${f.plates} plates that push, part and slide past each other. Lines show what happens where two plates meet. This is a sketch of plate motion, not a full simulation of it.`,
    legend: n => [dots(n.role.slice(1).map((name, i) => [ROLE[i + 1], name]))] }),
  categories('province', PROVINCE, 'province', { id: 'geology', group: 'Ground', name: 'Geology', coast: .8, whole: true, about: 'What shaped the ground most in each cell. Geology decides where ore can lie and where Mana rises.' }),
  categories('landform', LANDFORM, 'landform', { id: 'landforms', group: 'Ground', name: 'Landforms', skip: [0], about: 'Each land cell sorted by its height, slope and relief.' }),

  { id: 'rivers', group: 'Water', name: 'Rivers and lakes', kind: 3, rivers: 1.6, ink: [.36, .70, .96], packs: ['water'], legend: () => [],
    about: f => `${f.rivers} rivers and ${f.lakes} lakes. Water follows the slope from cell to cell until it reaches the sea or fills a basin. Only rivers that drain at least 30,000 km² are drawn, and wider lines mean more tributaries.` },
  numbers({ id: 'groundwater', group: 'Water', name: 'Groundwater', field: 'gw_capacity', pack: 'water', none: 65535, land: true, scale: ['', 0, 900], stops: STORE, labels: [0, 300, 600, 900],
    unit: 'Litres that the rock under one square metre can hold', about: 'How much groundwater the rock can hold, from its geology. This is capacity, not a water table: stored groundwater is only simulated around settlements.' }),
  numbers({ id: 'soil', group: 'Water', name: 'Soil moisture', field: 'soil_water', pack: 'water', none: 255, land: true, scale: ['', 0, 100], stops: MOIST, labels: [0, 25, 50, 75, 100],
    unit: 'Percent of what the soil can hold, mean of year 6', about: 'Water that plants can reach, averaged over the recorded year.' }),

  categories('regime', REGIME, 'regime', { id: 'climate', group: 'Climate', name: 'Climate regions', skip: [0], about: 'Regions sorted by the temperature, rain, snow and soil water of the recorded year. They say what could grow there, not what does.' }),
  numbers({ id: 'temperature', group: 'Climate', name: 'Temperature', field: 'temperature', pack: 'temperature', frames: true, mean: { field: 'mean_temperature', pack: 'climate' }, coast: .8, whole: true,
    scale: ['', -40, 36], stops: HEAT, labels: [-40, -20, 0, 20, 36], unit: 'Degrees Celsius, mean of the day', about: 'Air temperature near the ground, as the climate model left it on each recorded day.' }),
  numbers({ id: 'precipitation', group: 'Climate', name: 'Rain and snowfall', field: 'precipitation', pack: 'precipitation', frames: true, mean: { field: 'mean_precipitation', pack: 'climate' }, coast: .8, whole: true,
    scale: ['root', 0, 34], stops: RAIN, labels: [0, 1, 4, 12, 34], unit: 'Millimetres of water per day, mean of the 10 days before', about: 'Rain and snow that fell, averaged over ten days at a time. Single storms are not stored.' }),
  numbers({ id: 'snow', group: 'Climate', name: 'Snow and ice', field: 'snow', pack: 'snow', frames: true, coast: .8, whole: true,
    scale: ['root', 0, 4000], stops: SNOW, labels: [0, 100, 1000, 4000], unit: 'Millimetres of water held as snow and ice', about: 'Snow and ice lying on the ground on each recorded day.' }),

  numbers({ id: 'density', group: 'Mana', name: 'Mana Density', field: 'density', pack: 'mana', coast: .8, whole: true, scale: ['log', 1, 300000], stops: DENSITY.map((v, i) => [v, MANA[i]]), labels: [1, 10, 100, 1000, 10000, 300000],
    unit: 'Units per 1,000 m³, on a logarithmic scale that is the same on every map', about: 'Mana in the air on day 1,440. It rises from restless ground, most of all above hotspots, then spreads and fades.' }),
  numbers({ id: 'saturation', group: 'Mana', name: 'Mana Saturation', field: 'saturation', pack: 'mana', coast: .8, whole: true, scale: ['', 0, 100], stops: SATURATION.map((v, i) => [v, MANA[i]]), labels: [0, 25, 50, 75, 100],
    unit: 'Percent of capacity', about: 'Share of its capacity that the ground has filled by day 1,440. It is low almost everywhere, because ground fills over years.' }),

  { id: 'life', group: 'Life', name: 'Wildlife and dragons', kind: 0, packs: ['climate'], rivers: 1, air: 1, snow: true, sites: true, legend: () => [],
    about: 'The six places where Phase 05-b settled its worlds, with grazers, spiders, dragons and, in some, people. Each world covers a few kilometres, smaller than one cell. Nothing is recorded about wildlife anywhere else.' },
];

export const MISSING = [
  ['Wind and clouds', 'The climate model works with daily means and has no clouds. None are drawn.'],
  ['Water table', 'Stored groundwater is only simulated around settlements.'],
  ['Wildlife of the whole planet', 'Animals were only simulated at the six places under Wildlife and dragons.'],
];

/** Colours of the bare planet, from recorded numbers only. Nothing is placed by hand. */
export function natural(geo, { mean_temperature: heat, mean_precipitation: rain }, n) {
  const out = new Uint8Array(4 * 256 * 192);
  const DESERT = [196, 158, 108], STEPPE = [156, 140, 86], GRASS = [100, 116, 58], FOREST = [46, 78, 42], JUNGLE = [32, 72, 38], COLD = [118, 112, 96], ICE = [226, 234, 240];
  for (let i = 0; i < n; i++) {
    const t = heat[i] / 10, p = rain[i] / 100, wet = p / (.75 + .085 * Math.max(0, t)); // Rain against a rough thirst of the air.
    let c = mix(DESERT, STEPPE, step(wet, .10, .34));
    c = mix(c, GRASS, step(wet, .30, .62));
    c = mix(c, mix(FOREST, JUNGLE, step(t, 16, 24)), step(wet, .58, 1.15));
    c = mix(c, COLD, step(-t, -5, 3));
    if (geo.regime[i] === 1) c = ICE;
    out.set(c.map(Math.round), 4 * i);
  }
  return out;
}

/** One flat colour for each cell. The fourth byte marks cells that keep their colour under water. */
export function painted(values, colours, n) {
  const out = new Uint8Array(4 * 256 * 192), rgb = colours.map(hex);
  for (let i = 0; i < n; i++) out.set(rgb[values[i]], 4 * i);
  return out;
}
/** Colour of the line where two plates meet, and the number of the plate. */
export function rims({ plate, role }, colours, n) {
  const out = new Uint8Array(4 * 256 * 192), rgb = colours.map(hex);
  for (let i = 0; i < n; i++) out.set([...role[i] ? rgb[role[i]] : [150, 156, 165], plate[i] + 1], 4 * i);
  return out;
}
