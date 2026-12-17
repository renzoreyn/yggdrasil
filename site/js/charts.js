// Charts drawn from the exported results. Each has a tooltip and a table with the same numbers.

import { el, svg, fmt, tip } from './dom.js';

const ORANGE = '#ff5a1f', BLUE = '#3987e5', LINE = '#efebe41f', TEXT = '#efebe4';
const range = ([a, b]) => a === b ? fmt(a) : `${fmt(a)} to ${fmt(b)}`;

function frame(target, { title, unit, keys, columns, rows, note }, drawing) {
  const cell = v => el('td', {}, v === null ? 'not given' : String(v));
  const table = el('table', {}, el('thead', {}, el('tr', {}, columns.map(c => el('th', { scope: 'col' }, c)))), el('tbody', {}, rows.map(r => el('tr', {}, r.map(cell)))));
  target.replaceChildren(...[
    el('figcaption', {}, el('h3', {}, title), el('p', {}, unit)),
    drawing,
    keys && el('div', { class: 'chart-keys' }, keys.map(([colour, name]) => el('span', {}, el('i', { style: `background:${colour}` }), name))),
    note && el('p', { class: 'unit' }, note),
    el('details', {}, el('summary', {}, 'Show the numbers'), el('div', { class: 'scroll' }, table)),
  ].filter(Boolean));
}

/** Redraws when the width changes, so that text keeps its size. */
function fitted(draw) {
  const holder = el('div');
  let last = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w && w !== last) {
      last = w;
      holder.replaceChildren(draw(w));
    }
  }).observe(holder);
  return holder;
}

const sheet = (w, h, label) => svg('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': label });
const hover = (lines, ...children) => svg('g', { onpointermove: e => tip.show(e, lines), onpointerleave: tip.hide }, children);
const catcher = (w, y, h) => svg('rect', { x: 0, y, width: w, height: h, fill: 'transparent' });

/** Deaths under two laws. The solid part is the lowest of three seeds, the light part reaches to the highest. */
export function poisoning(target, table) {
  const laws = table.columns.slice(1), colours = [BLUE, ORANGE];
  frame(target, {
    title: table.title, unit: 'By Mana Density. The light end of a bar is the spread between three seeds.', note: table.note,
    keys: laws.map((l, i) => [colours[i], l]),
    columns: ['Mana Density', ...laws], rows: table.rows.map(([d, a, b]) => [fmt(d), range(a), range(b)]),
  }, fitted(w => {
    const left = 58, step = 46, h = table.rows.length * step + 24, x = v => left + v / 400 * (w - left - 12);
    const out = sheet(w, h, table.title);
    for (const v of [0, 100, 200, 300, 400]) out.append(
      svg('line', { x1: x(v), x2: x(v), y1: 0, y2: h - 22, stroke: LINE }),
      svg('text', { x: x(v), y: h - 5, 'text-anchor': 'middle' }, String(v)));
    table.rows.forEach(([density, ...both], row) => {
      const y = row * step + 6;
      out.append(hover([`Mana Density ${fmt(density)}`, ...both.map((b, i) => `${laws[i]}: ${range(b)} of 400 died`)],
        catcher(w, y - 6, step), svg('text', { x: left - 10, y: y + 20, 'text-anchor': 'end', class: 'strong' }, fmt(density)),
        both.flatMap(([low, high], i) => {
          const at = { x: x(0), y: y + i * 17, height: 15, rx: 3, fill: colours[i] };
          return high ? [svg('rect', { ...at, width: x(high) - x(0), opacity: .45 }), svg('rect', { ...at, width: x(low) - x(0) })]
            : [svg('rect', { ...at, width: 3 })];
        })));
    });
    return out;
  }));
}

export function encounters(target, table) {
  target.replaceChildren(
    el('figcaption', {}, el('h3', {}, 'Why nobody had met a dragon before'),
      el('p', {}, 'Worlds in which people met the dragon. In Phase 05-a people stayed home and the dragon never moved.')),
    el('div', { class: 'matrix' }, el('span'), table.columns.slice(1).map(c => el('span', { class: 'top' }, c)),
      table.rows.flatMap(([name, ...values]) => [el('span', { class: 'name' }, name), ...values.map(v => el('div', { class: 'cell' },
        el('b', {}, String(v), el('small', {}, ' of 8')),
        el('div', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: 8 }, (_, i) => el('i', { class: i < v ? 'met' : null })))))])));
}

/** What a design had to carry, what its maker expected, and what it carried. */
export function attempts(target, table) {
  const [, guess, need, got] = table.columns;
  frame(target, { title: table.title, unit: 'The load each float carried, beside the load it needed to carry and the load its maker predicted.', note: table.note,
    columns: table.columns, rows: table.rows,
  }, fitted(w => {
    const left = 92, step = 74, h = table.rows.length * step + 20, x = v => left + v / 90 * (w - left - 12);
    const out = sheet(w, h, table.title);
    for (const v of [0, 30, 60, 90]) out.append(
      svg('line', { x1: x(v), x2: x(v), y1: 0, y2: h - 22, stroke: LINE }), svg('text', { x: x(v), y: h - 4, 'text-anchor': 'middle' }, String(v)));
    table.rows.forEach(([name, predicted, needed, measured], i) => {
      const y = i * step + 34, held = measured >= needed;
      out.append(hover([name, `${guess}: ${predicted ?? 'not given'}`, `${need}: ${needed}`, `${got}: ${measured}`, held ? 'It held' : 'It failed'],
        catcher(w, y - 32, step), svg('text', { x: 0, y: y - 1, class: 'strong' }, name), svg('text', { x: 0, y: y + 15 }, held ? 'It held' : 'It failed'),
        svg('rect', { x: x(0), y: y - 8, width: x(measured) - x(0), height: 16, rx: 3, fill: ORANGE, opacity: held ? 1 : .55 }),
        svg('line', { x1: x(needed), x2: x(needed), y1: y - 14, y2: y + 14, stroke: TEXT, 'stroke-width': 2 }),
        svg('text', { x: x(needed), y: y - 19, 'text-anchor': 'middle' }, `needed ${needed}`),
        predicted && svg('circle', { cx: x(predicted), cy: y, r: 5, fill: '#09090b', stroke: TEXT, 'stroke-width': 2 }),
        predicted && svg('text', { x: x(predicted), y: y + 26, 'text-anchor': 'middle' }, `predicted ${predicted}`)));
    });
    return out;
  }));
}

/** Every run is drawn. Nothing is averaged. */
export function century(target, data, field, title, unit) {
  const sets = [['Older rules', data.old, BLUE], ['Revised rules', data.new, ORANGE]];
  const most = Math.max(...sets.flatMap(([, runs]) => runs.flatMap(r => r[field])));
  const tick = [100, 200, 500, 1000].find(t => most / t < 5), top = Math.ceil(most / tick) * tick;
  frame(target, { title, unit, keys: sets.map(([n, runs, c]) => [c, `${n}, ${runs.length} runs`]),
    columns: ['Year', ...data.new.map((_, i) => `Revised ${i + 1}`)],
    rows: data.new[0].years.map((y, i) => [y, ...data.new.map(r => fmt(r[field][i]))]),
  }, fitted(w => {
    const left = 44, right = 26, h = 270, base = h - 24, x = v => left + v / 100 * (w - left - right), y = v => base - v / top * (base - 10);
    const out = sheet(w, h, `${title}. ${unit}`);
    for (let v = 0; v <= top; v += tick) out.append(
      svg('line', { x1: left, x2: w - right, y1: y(v), y2: y(v), stroke: LINE }), svg('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, fmt(v)));
    for (const v of [0, 25, 50, 75, 100]) out.append(svg('text', { x: x(v), y: h - 5, 'text-anchor': 'middle' }, v === 100 ? 'Year 100' : String(v)));
    for (const [, runs, colour] of sets) for (const r of runs) out.append(svg('path', {
      d: r.years.map((t, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${y(r[field][i]).toFixed(1)}`).join(''),
      fill: 'none', stroke: colour, 'stroke-width': 1.75, 'stroke-linejoin': 'round', opacity: .85 }));
    const hair = svg('line', { y1: 10, y2: base, stroke: '#efebe466', visibility: 'hidden' });
    const nearest = (r, t) => r[field][r.years.reduce((b, v, i) => Math.abs(v - t) < Math.abs(r.years[b] - t) ? i : b, 0)];
    const line = (t, [name, runs]) => {
      const values = runs.filter(r => r.years.at(-1) >= t - 1).map(r => nearest(r, t));
      return values.length ? `${name}: ${range([Math.min(...values), Math.max(...values)])}` : `${name}: runs ended in year ${Math.round(runs[0].years.at(-1))}`;
    };
    out.append(hair, svg('rect', { x: left, y: 0, width: w - left, height: base, fill: 'transparent',
      onpointermove: e => {
        const t = Math.max(0, Math.min(100, (e.clientX - out.getBoundingClientRect().left - left) / (w - left - right) * 100));
        for (const end of ['x1', 'x2']) hair.setAttribute(end, x(t));
        hair.setAttribute('visibility', 'visible');
        tip.show(e, [`Year ${Math.round(t)}`, ...sets.map(s => line(t, s))]);
      },
      onpointerleave: () => { hair.setAttribute('visibility', 'hidden'); tip.hide(); } }));
    return out;
  }));
}

export function cost(target, benchmark) {
  const rows = benchmark.cases;
  frame(target, { title: 'Time to simulate one day', unit: 'Milliseconds, with the weather of the whole planet included', keys: [[BLUE, 'Without Mana'], [ORANGE, 'With Mana']],
    note: `${benchmark.host} The largest case ran for 30 days and repeats one landscape ten times, so it measures speed only. Nothing is extrapolated to larger worlds.`,
    columns: ['World', 'Days', 'Without Mana', 'With Mana', 'Memory'],
    rows: rows.map(c => [`${c.name}, ${c.where}`, c.days, `${c.plain_ms} ms`, `${c.mana_ms} ms`, `${c.memory_mib} MiB`]),
  }, fitted(w => {
    const step = 66, h = rows.length * step, most = Math.max(...rows.map(c => c.mana_ms)), x = v => v / most * (w - 64);
    const out = sheet(w, h, 'Time to simulate one day, in milliseconds');
    rows.forEach((c, i) => {
      const y = i * step;
      out.append(hover([`${c.name}, ${c.where}`, `${c.days} days measured`, `Without Mana: ${c.plain_ms} ms`, `With Mana: ${c.mana_ms} ms`, `Peak memory: ${c.memory_mib} MiB`],
        catcher(w, y, step),
        svg('text', { x: 0, y: y + 14, class: 'strong' }, c.name, svg('tspan', { dx: 6, style: 'fill: var(--faint); font-weight: 400' }, c.where)),
        [[c.plain_ms, BLUE], [c.mana_ms, ORANGE]].flatMap(([v, colour], k) => [
          svg('rect', { x: 0, y: y + 22 + k * 16, width: Math.max(2, x(v)), height: 14, rx: 3, fill: colour }),
          svg('text', { x: x(v) + 7, y: y + 33 + k * 16 }, fmt(v))])));
    });
    return out;
  }));
}
