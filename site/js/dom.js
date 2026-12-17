// Small helpers for building elements, number formats, the shared tooltip and the Mana scales.

const SVG = 'http://www.w3.org/2000/svg';

export const $ = id => document.getElementById(id);
export const fmt = (n, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits });

function fill(node, attributes, children) {
  for (const [k, v] of Object.entries(attributes ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

export const el = (name, attributes, ...children) => fill(document.createElement(name), attributes, children);
export const svg = (name, attributes, ...children) => fill(document.createElementNS(SVG, name), attributes, children);

let box;
export const tip = {
  show(event, lines) {
    box ??= document.body.appendChild(el('div', { class: 'tip', role: 'status' }));
    box.replaceChildren(...lines.map(l => el('div', {}, l)));
    box.hidden = false;
    const { width, height } = box.getBoundingClientRect();
    const above = event.clientY - height - 14;
    box.style.left = `${Math.min(innerWidth - width - 8, Math.max(8, event.clientX + 14))}px`;
    box.style.top = `${above > 60 ? above : event.clientY + 18}px`;
  },
  hide() { if (box) box.hidden = true; },
};

// The simulation's own fixed scales for Mana, the same on every map it draws.
const COLOURS = [[120, 134, 170], [38, 70, 190], [24, 178, 206], [44, 160, 70], [240, 222, 60], [242, 140, 30], [208, 32, 36], [146, 22, 172]];
const DENSITY = [1, 10, 100, 1000, 3000, 10000, 30000, 300000];
const SATURATION = [0, 5, 15, 30, 50, 70, 85, 100];

export function manaColour(value) {
  const v = Math.max(1, Math.min(value, 300000));
  const i = Math.max(1, DENSITY.findIndex(s => v <= s));
  const t = Math.log(v / DENSITY[i - 1]) / Math.log(DENSITY[i] / DENSITY[i - 1]);
  return `rgb(${COLOURS[i - 1].map((a, k) => Math.round(a + (COLOURS[i][k] - a) * t)).join(' ')})`;
}

/** A colour bar with labels. `position` turns a value into a share of the width. */
export function ramp(stops, colours, position, labels) {
  const percent = v => `${(position(v) * 100).toFixed(1)}%`;
  const all = stops.map((s, i) => `rgb(${colours[i].join(' ')}) ${percent(s)}`).join(', ');
  return [el('div', { class: 'ramp', style: `background: linear-gradient(90deg, ${all})` }),
    el('div', { class: 'ramp-ends', 'aria-hidden': 'true' }, labels.map(l => el('span', { style: `left: ${percent(l)}` }, fmt(l))))];
}
export const densityRamp = labels => ramp(DENSITY, COLOURS, v => Math.log10(v) / Math.log10(300000), labels);
export const saturationRamp = labels => ramp(SATURATION, COLOURS, v => v / 100, labels);
