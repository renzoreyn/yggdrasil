// Replays one registered world from its records. Nothing is simulated here.
// Recorded to the day: departures, arrivals, lairs, kills. Recorded every 30 days: Mana, herbs, crystals, grazers, reserves.
// Drawn between records: the place of a dragon on its way, and the colour of a plot.

import { $, el, svg, fmt, manaColour, densityRamp, tip } from './dom.js';
import { calm } from './planet.js';

const WHY = { hunger: 'out of hunger', stalking: 'while stalking prey', concealment: 'near a rival', comfort: 'because the air felt too dense' };
const SCORES = ['Food nearby', 'Cover', 'Water', 'No rival', 'Mana'];
const ORANGE = '#ff5a1f', NIGHT = '#09090b', PEARL = '#efebe4', STEP = 30;

/** Where a dragon is on a given day: on a plot, or part of the way between two. */
function locate(dragon, day) {
  let at = dragon.from;
  for (const [left, arrived, from, to] of dragon.journeys) {
    if (day < left) break;
    if (arrived === null || day < arrived) return { from, to, part: Math.min(1, (day - left) / ((arrived ?? left + 1) - left)) };
    at = to;
  }
  return { from: at, to: at, part: 0, at };
}

export function replay(data) {
  const map = $('replay-map'), { plots, frames } = data, xs = plots.map(p => p.x), ys = plots.map(p => -p.y), edge = 1.1;
  const [x0, x1, y0, y1] = [Math.min(...xs) - edge, Math.max(...xs) + edge, Math.min(...ys) - edge, Math.max(...ys) + edge];
  const years = data.days / data.year_days;
  // Every stay in a lair, from its choice until it was given up or the record ended.
  const homes = data.dragons.map((_, i) => {
    const out = [];
    for (const s of data.story) {
      if (s.dragon !== i + 1) continue;
      if (s.kind === 'chose') out.push({ from: s.day, to: data.days, plot: s.plot, scores: s.scores });
      if (s.kind === 'left') out.at(-1).to = s.day;
    }
    return out;
  });
  let day = 0, speed = 6, playing = false, last, chosen = -1, plot = -1, picked = false;

  const frame = () => Math.min(frames.length - 2, Math.floor(day / STEP));
  const between = (field, i, log) => {
    const [a, b] = [frames[frame()], frames[frame() + 1]], t = (day - a.day) / (b.day - a.day);
    return log ? Math.exp(Math.log(Math.max(1, a[field][i])) * (1 - t) + Math.log(Math.max(1, b[field][i])) * t) : a[field][i] * (1 - t) + b[field][i] * t;
  };
  const nearest = () => frames[Math.round(day / STEP)];
  const home = i => homes[i].find(h => h.from <= day && (day < h.to || h.to === data.days)) ?? null;
  const tell = s => s.kind === 'chose' ? `Dragon ${s.dragon} takes plot ${s.plot} as its lair. It knows ${s.known} of ${plots.length} places.`
    : s.kind === 'left' ? `Dragon ${s.dragon} leaves its lair ${WHY[s.reason]}, after ${fmt(s.held)} days.`
      : `Dragon ${s.dragon} holds back its Mana ${WHY[s.motive]}.`;

  // Map

  map.setAttribute('viewBox', `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
  const key = (a, b) => Math.min(a, b) * 99 + Math.max(a, b);
  map.append(...data.routes.map(([a, b]) => svg('line', { x1: xs[a], y1: ys[a], x2: xs[b], y2: ys[b], stroke: '#efebe430', 'stroke-width': .04 })));
  const trail = map.appendChild(svg('g', { 'pointer-events': 'none' })), dashed = map.appendChild(svg('g', { 'pointer-events': 'none' }));
  const discs = plots.map((p, i) => {
    const disc = svg('circle', { cx: xs[i], cy: ys[i], r: .5 });
    const ring = svg('circle', { cx: xs[i], cy: ys[i], r: .68, fill: 'none', stroke: ORANGE, 'stroke-width': .07, visibility: 'hidden' });
    const focus = svg('circle', { cx: xs[i], cy: ys[i], r: .82, fill: 'none', stroke: PEARL, 'stroke-width': .035, 'stroke-dasharray': '.12 .1', visibility: 'hidden' });
    map.append(svg('text', { x: xs[i] + .66, y: ys[i] - .42, class: 'plot-label' }, String(i)));
    const choose = () => { plot = i; picked = true; draw(); };
    map.append(svg('g', { role: 'button', tabindex: 0, class: 'plot', 'aria-label': `Plot ${i}`, onclick: choose, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } },
      onpointermove: e => tip.show(e, [`Plot ${i}${p.rock ? ', bare rock' : ''}`, `Mana Density about ${fmt(Math.round(between('density', i, true)))}`, 'Select it to see its six years']), onpointerleave: tip.hide }, disc, ring, focus,
      p.rock && svg('path', { d: `M${xs[i] - .2} ${ys[i] + .15}l.2 -.33l.2 .33z`, fill: '#09090bb0' })));
    return { disc, ring, focus };
  });
  const marks = data.dragons.map((_, i) => {
    const body = svg('circle', { r: .33, 'stroke-width': .08 }), label = svg('text', { 'text-anchor': 'middle', y: .15, style: 'font: 700 .42px var(--sans)' }, String(i + 1));
    return { body, label, g: map.appendChild(svg('g', { 'pointer-events': 'none' }, body, label)) };
  });

  // Dragons and story

  const rows = data.dragons.map((_, i) => {
    const [title, detail, food] = [el('b'), el('span'), el('span')];
    const button = el('button', { 'aria-pressed': 'false', onclick: () => follow(chosen === i ? -1 : i) }, el('i', {}, String(i + 1)), title, detail, food);
    $('replay-dragons').append(el('li', {}, button));
    return { title, detail, food, button };
  });
  const story = data.story.map(s => ({ ...s, li: $('replay-story').appendChild(el('li', {}, el('button', { onclick: () => { if (s.plot !== undefined) { plot = s.plot; picked = true; } seek(s.day); } }, el('time', {}, fmt(s.day)), tell(s)),
    s.scores && el('div', { class: 'scores' }, el('p', {}, 'What it remembered of the place when it chose'), ...SCORES.map((name, k) => el('p', {}, el('span', {}, name), el('i', {}, el('b', { style: `width:${s.scores[k] / 100}%` })), el('span', {}, `${Math.round(s.scores[k] / 100)}%`)))))) }));
  function follow(i) {
    chosen = i;
    picked = false;
    for (const [k, r] of rows.entries()) r.button.setAttribute('aria-pressed', String(k === i));
    draw();
  }

  // Controls

  const scrub = $('replay-scrub');
  scrub.max = data.days;
  scrub.addEventListener('input', () => seek(+scrub.value));
  $('replay-ticks').append(...data.story.map(s => el('i', { style: `left:${s.day / data.days * 100}%` })));
  const icon = shape => svg('svg', { width: 18, height: 18, viewBox: '0 0 18 18', 'aria-hidden': 'true' }, shape);
  $('replay-legend').append(
    el('div', { class: 'scale' }, densityRamp([1, 100, 1000, 10000, 300000]), el('p', { class: 'unit' }, 'Mana Density, units per 1,000 m³, logarithmic')),
    el('span', { class: 'key' }, icon(svg('circle', { cx: 9, cy: 9, r: 7, fill: 'none', stroke: ORANGE, 'stroke-width': 2 })), 'Lair'),
    el('span', { class: 'key' }, icon(svg('path', { d: 'M2 15L9 3L16 15z', fill: '#efebe48f' })), 'Bare rock'),
    el('span', { class: 'key' }, icon([svg('path', { d: 'M1 17L17 1', stroke: PEARL, 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }), svg('circle', { cx: 9, cy: 9, r: 5, fill: NIGHT, stroke: ORANGE, 'stroke-width': 2 })]), 'On the way, place estimated'));
  const speeds = [[2, 'Slow'], [6, 'Normal'], [30, 'Fast']].map(([v, name]) => el('button', { 'aria-pressed': String(v === speed), onclick: e => {
    speed = v;
    for (const b of speeds) b.setAttribute('aria-pressed', String(b === e.currentTarget));
  } }, name));
  $('replay-speed').append(...speeds);
  /** The next recorded event of the chosen dragon, or of any. */
  const events = () => [0, ...new Set(data.story.filter(s => chosen < 0 || s.dragon === chosen + 1).map(s => s.day)), data.days];
  $('replay-back').addEventListener('click', () => { play(false); seek(events().filter(d => d < Math.floor(day)).at(-1) ?? 0); });
  $('replay-forth').addEventListener('click', () => { play(false); seek(events().find(d => d > Math.floor(day)) ?? data.days); });

  // Six years of one plot

  const small = [
    ['density', 'Mana Density', v => fmt(v), () => true], ['soil', 'Mana Saturation of the ground', v => `${fmt(v / 100, 1)}%`, () => true],
    ['herb', 'Strength of medicinal leaves', v => `${(v / 10000).toFixed(2)} times`, p => !plots[p].rock], ['grazers', 'Grazers', v => fmt(v), p => !plots[p].rock], ['crystal', 'Crystals in the rock', v => `${fmt(v)} g`, p => plots[p].rock],
  ];
  let drawn = -2, cursors = [], wide = 0;
  function charts() {
    const shown = small.filter(s => s[3](plot)), across = innerWidth < 700 ? 2 : 4, W = Math.floor(($('replay-plot').clientWidth - 24 * (across - 1)) / across), H = 74, x = d => d / data.days * (W - 2) + 1;
    const stays = homes.flatMap((h, i) => h.filter(s => s.plot === plot).map(s => ({ ...s, dragon: i + 1 })));
    cursors = [];
    $('replay-plot').replaceChildren(...shown.map(([field, name, print]) => {
      const v = frames.map(f => f[field][plot]), low = field === 'herb' ? 10000 : 0, high = Math.max(...v, low + (field === 'herb' ? 1000 : 10)), y = t => H - 3 - (t - low) / (high - low) * (H - 12);
      const line = svg('line', { y1: 0, y2: H, stroke: PEARL, 'stroke-width': 1 }), now = el('b');
      cursors.push(() => { line.setAttribute('x1', x(day)); line.setAttribute('x2', x(day)); now.textContent = print(nearest()[field][plot]); });
      return el('figure', { style: `width:${W}px` }, el('figcaption', {}, el('span', {}, name), now), svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${name} on plot ${plot}, from ${print(v[0])} to ${print(v.at(-1))}, at most ${print(Math.max(...v))}`,
        onclick: e => seek(Math.round((e.clientX - e.currentTarget.getBoundingClientRect().left) / W * data.days)) },
      stays.map(s => svg('rect', { x: x(s.from), y: 0, width: x(s.to) - x(s.from), height: H, fill: '#ff5a1f24' })),
      svg('line', { x1: 0, x2: W, y1: H - 3, y2: H - 3, stroke: '#efebe41f' }),
      svg('path', { d: v.map((t, k) => `${k ? 'L' : 'M'}${x(frames[k].day).toFixed(1)} ${y(t).toFixed(1)}`).join(''), fill: 'none', stroke: '#3987e5', 'stroke-width': 1.2, opacity: .7 }),
      v.map((t, k) => svg('circle', { cx: x(frames[k].day), cy: y(t), r: 1.7, fill: '#3987e5' })), line));
    }));
    const names = stays.map(s => `dragon ${s.dragon} from day ${fmt(s.from)} ${s.to === data.days ? 'to the end' : `to day ${fmt(s.to)}`}`);
    $('replay-plot-name').textContent = `Plot ${plot}${plots[plot].rock ? ', bare rock' : ''}`;
    $('replay-plot-home').textContent = names.length ? `Lair of ${names.join(', then of ')}. The tinted time marks it.` : 'Never a lair.';
  }

  // Playing

  function play(on) {
    playing = on;
    last = undefined;
    $('replay-play').textContent = on ? 'Pause' : day >= data.days ? 'Replay' : 'Play';
    if (on) requestAnimationFrame(tick);
  }
  function tick(now) {
    if (!playing) return;
    day = Math.min(data.days, day + (last ? Math.min(100, now - last) / 1000 * speed : 0));
    last = now;
    draw();
    if (day >= data.days) play(false); else requestAnimationFrame(tick);
  }
  function seek(to) {
    day = Math.max(0, Math.min(data.days, to));
    draw();
    if (!playing) play(false);
  }

  let path = '';
  function trace() {
    // Each road is as thick as the number of recorded journeys along it so far.
    const trips = new Map(), who = chosen < 0 ? data.dragons : [data.dragons[chosen]];
    let recent = [];
    for (const d of who) {
      const past = d.journeys.filter(j => j[1] !== null && j[1] <= day);
      for (const [, , a, b] of past) trips.set(key(a, b), [a, b, (trips.get(key(a, b))?.[2] ?? 0) + 1]);
      if (chosen >= 0) recent = past.slice(-1);
    }
    const now = JSON.stringify([chosen, ...trips.values(), recent[0]?.[0]]);
    if (now === path) return;
    path = now;
    trail.replaceChildren(...[...trips.values()].map(([a, b, n]) => svg('line', { x1: xs[a], y1: ys[a], x2: xs[b], y2: ys[b], stroke: ORANGE, 'stroke-width': (.03 + .035 * Math.sqrt(n)).toFixed(3), opacity: chosen < 0 ? .3 : .5, 'stroke-linecap': 'round' })),
      ...recent.map(([, , a, b]) => svg('line', { x1: xs[a], y1: ys[a], x2: xs[b], y2: ys[b], stroke: PEARL, 'stroke-width': .06, 'stroke-linecap': 'round' })));
  }

  function draw() {
    const whole = Math.floor(day), where = data.dragons.map(d => locate(d, day)), f = nearest();
    $('replay-day').textContent = `Day ${fmt(whole)}`;
    $('replay-year').textContent = `Year ${Math.min(years, Math.floor(whole / data.year_days) + 1)} of ${years}`;
    $('replay-grazers').textContent = `${fmt(f.grazers.reduce((a, b) => a + b))} grazers on all plots`;
    $('replay-record').textContent = whole % STEP ? `Colours blended between the records of day ${fmt(frames[frame()].day)} and ${fmt(frames[frame() + 1].day)}` : `Colours as recorded on day ${fmt(whole)}`;
    scrub.value = whole;
    scrub.setAttribute('aria-valuetext', `Day ${whole}`);
    const owned = new Set();
    dashed.replaceChildren();
    where.forEach((at, i) => {
      const lair = home(i), moving = at.at === undefined, shared = !moving && where.some((o, k) => k !== i && o.at === at.at), dim = chosen >= 0 && chosen !== i;
      const [dx, dy] = shared ? [[-.34, -.2], [.34, -.2], [0, .34]][i] : [0, 0];
      const along = v => v[at.from] + (v[at.to] - v[at.from]) * at.part, { g, body, label } = marks[i];
      if (lair && !dim) owned.add(lair.plot);
      if (moving && !dim) dashed.append(svg('line', { x1: xs[at.from], y1: ys[at.from], x2: xs[at.to], y2: ys[at.to], stroke: PEARL, 'stroke-width': .05, 'stroke-dasharray': '.16 .12' }));
      g.setAttribute('transform', `translate(${(along(xs) + dx).toFixed(3)} ${(along(ys) + dy).toFixed(3)})`);
      g.setAttribute('opacity', dim ? .3 : 1);
      body.setAttribute('fill', moving ? NIGHT : ORANGE); body.setAttribute('stroke', moving ? ORANGE : NIGHT);
      label.setAttribute('fill', moving ? PEARL : '#160600');
      rows[i].title.textContent = moving ? `On the way to plot ${at.to}` : lair?.plot === at.at ? `At home on plot ${at.at}` : `On plot ${at.at}`;
      const kills = data.dragons[i].hunts.filter(h => h[0] <= day).length, trips = data.dragons[i].journeys.filter(j => j[1] !== null && j[1] <= day).length;
      rows[i].detail.textContent = `${lair ? `Lair on plot ${lair.plot} since day ${fmt(lair.from)}` : 'No lair'}. ${fmt(trips)} journeys, ${kills === 1 ? '1 kill' : `${kills} kills`}.`;
      rows[i].food.textContent = f.hunger[i] === null ? '' : `${f.hunger[i]}% of its reserves used on day ${fmt(f.day)}`;
    });
    if (!picked) plot = chosen >= 0 ? home(chosen)?.plot ?? homes[chosen].find(h => h.from > day)?.plot ?? homes[chosen][0]?.plot ?? 0 : 2;
    if (drawn !== plot || wide !== $('replay-plot').clientWidth) { drawn = plot; wide = $('replay-plot').clientWidth; charts(); }
    for (const c of cursors) c();
    discs.forEach(({ disc, ring, focus }, i) => {
      disc.setAttribute('fill', manaColour(between('density', i, true)));
      ring.setAttribute('visibility', owned.has(i) ? 'visible' : 'hidden');
      focus.setAttribute('visibility', i === plot ? 'visible' : 'hidden');
    });
    trace();
    const mine = story.filter(s => chosen < 0 || s.dragon === chosen + 1), now = mine.filter(s => s.day <= day).at(-1);
    for (const s of story) {
      s.li.hidden = !mine.includes(s);
      s.li.classList.toggle('past', s.day <= day);
      s.li.classList.toggle('now', s === now);
    }
  }

  $('replay-play').addEventListener('click', () => { if (day >= data.days) day = 0; play(!playing); });
  draw();
  new ResizeObserver(() => { if ($('replay-plot').clientWidth !== wide) draw(); }).observe($('replay-plot'));
  let begun = calm();
  new IntersectionObserver(([e]) => {
    if (!e.isIntersecting && playing) play(false);
    else if (e.intersectionRatio >= .6 && !begun) { begun = true; play(true); }
  }, { threshold: [0, .6] }).observe(map);
}
