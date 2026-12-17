// Replays one registered world from its recorded journeys. Nothing is simulated here.

import { $, el, svg, fmt, manaColour, densityRamp, tip } from './dom.js';
import { calm } from './planet.js';

const WHY = { hunger: 'out of hunger', stalking: 'while stalking prey', concealment: 'near a rival', comfort: 'because the air felt too dense' };
const ORANGE = '#ff5a1f', NIGHT = '#09090b', STEP = 30;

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
  const map = $('replay-map'), plots = data.plots, xs = plots.map(p => p.x), ys = plots.map(p => -p.y), edge = 1.1;
  const [x0, x1, y0, y1] = [Math.min(...xs) - edge, Math.max(...xs) + edge, Math.min(...ys) - edge, Math.max(...ys) + edge];
  const homes = data.dragons.map((_, i) => data.story.filter(s => s.dragon === i + 1 && s.kind !== 'held back'));
  const years = data.days / data.year_days;
  let day = 0, speed = 6, playing = false, last;

  const density = i => {
    const k = Math.min(data.frames.length - 2, Math.floor(day / STEP)), [a, b] = [data.frames[k], data.frames[k + 1]], t = (day - a.day) / (b.day - a.day);
    return Math.exp(Math.log(Math.max(1, a.density[i])) * (1 - t) + Math.log(Math.max(1, b.density[i])) * t);
  };
  const grazers = () => data.frames[Math.round(day / STEP)].grazers;
  const home = i => { const past = homes[i].filter(s => s.day <= day).at(-1); return past?.kind === 'chose' ? past : null; };
  const describe = i => {
    const owner = data.dragons.findIndex((_, d) => home(d)?.plot === i);
    return [`Plot ${i}${plots[i].rock ? ', bare rock' : ''}`, owner >= 0 && `Lair of dragon ${owner + 1}`, `Mana Density about ${fmt(Math.round(density(i)))}`,
      !plots[i].rock && `${fmt(grazers()[i])} grazers`].filter(Boolean);
  };
  const tell = s => s.kind === 'chose' ? `Dragon ${s.dragon} takes plot ${s.plot} as its lair. It knows ${s.known} of ${plots.length} places.`
    : s.kind === 'left' ? `Dragon ${s.dragon} leaves its lair ${WHY[s.reason]}, after ${fmt(s.held)} days.`
      : `Dragon ${s.dragon} holds back its Mana ${WHY[s.motive]}.`;

  map.setAttribute('viewBox', `${x0} ${y0} ${x1 - x0} ${y1 - y0}`);
  map.append(...data.routes.map(([a, b]) => svg('line', { x1: xs[a], y1: ys[a], x2: xs[b], y2: ys[b], stroke: '#efebe43d', 'stroke-width': .04 })));
  const discs = plots.map((p, i) => {
    const disc = svg('circle', { cx: xs[i], cy: ys[i], r: .5 });
    const ring = svg('circle', { cx: xs[i], cy: ys[i], r: .68, fill: 'none', stroke: ORANGE, 'stroke-width': .07, visibility: 'hidden' });
    map.append(svg('text', { x: xs[i] + .66, y: ys[i] - .42, class: 'plot-label' }, String(i)));
    map.append(svg('g', { onpointermove: e => tip.show(e, describe(i)), onpointerleave: tip.hide }, disc, ring,
      p.rock && svg('path', { d: `M${xs[i] - .2} ${ys[i] + .15}l.2 -.33l.2 .33z`, fill: '#09090bb0' })));
    return { disc, ring };
  });
  const marks = data.dragons.map((_, i) => map.appendChild(svg('g', { 'pointer-events': 'none' }, svg('circle', { r: .33, fill: ORANGE, stroke: NIGHT, 'stroke-width': .08 }),
    svg('text', { 'text-anchor': 'middle', y: .15, style: 'font: 700 .42px var(--sans)', fill: '#160600' }, String(i + 1)))));

  const rows = data.dragons.map((_, i) => {
    const [title, detail] = [el('b'), el('span')];
    $('replay-dragons').append(el('li', {}, el('i', {}, String(i + 1)), title, detail));
    return { title, detail };
  });
  const story = data.story.map(s => ({ day: s.day, li: $('replay-story').appendChild(el('li', {}, el('button', { onclick: () => seek(s.day) }, el('time', {}, fmt(s.day)), tell(s)))) }));
  const scrub = $('replay-scrub');
  scrub.max = data.days;
  scrub.addEventListener('input', () => seek(+scrub.value));
  $('replay-ticks').append(...data.story.map(s => el('i', { style: `left:${s.day / data.days * 100}%` })));
  const icon = shape => svg('svg', { width: 18, height: 18, viewBox: '0 0 18 18', 'aria-hidden': 'true' }, shape);
  $('replay-legend').append(
    el('div', { class: 'scale' }, densityRamp([1, 100, 1000, 10000, 300000]), el('p', { class: 'unit' }, 'Mana Density, units per 1,000 m³, logarithmic')),
    el('span', { class: 'key' }, icon(svg('circle', { cx: 9, cy: 9, r: 7, fill: 'none', stroke: ORANGE, 'stroke-width': 2 })), 'Lair'),
    el('span', { class: 'key' }, icon(svg('path', { d: 'M2 15L9 3L16 15z', fill: '#efebe48f' })), 'Bare rock'));
  const speeds = [[2, 'Slow'], [6, 'Normal'], [30, 'Fast']].map(([v, name]) => el('button', { 'aria-pressed': String(v === speed), onclick: e => {
    speed = v;
    for (const b of speeds) b.setAttribute('aria-pressed', String(b === e.currentTarget));
  } }, name));
  $('replay-speed').append(...speeds);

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
    day = to;
    draw();
    if (!playing) play(false);
  }
  function draw() {
    const whole = Math.floor(day), where = data.dragons.map(d => locate(d, day));
    $('replay-day').textContent = `Day ${fmt(whole)}`;
    $('replay-year').textContent = `Year ${Math.min(years, Math.floor(whole / data.year_days) + 1)} of ${years}`;
    $('replay-grazers').textContent = `${fmt(grazers().reduce((a, b) => a + b))} grazers on all plots`;
    scrub.value = whole;
    scrub.setAttribute('aria-valuetext', `Day ${whole}`);
    const owned = new Set();
    where.forEach((at, i) => {
      const lair = home(i), shared = at.at !== undefined && where.some((o, k) => k !== i && o.at === at.at);
      const [dx, dy] = shared ? [[-.34, -.2], [.34, -.2], [0, .34]][i] : [0, 0];
      const along = v => v[at.from] + (v[at.to] - v[at.from]) * at.part;
      if (lair) owned.add(lair.plot);
      marks[i].setAttribute('transform', `translate(${(along(xs) + dx).toFixed(3)} ${(along(ys) + dy).toFixed(3)})`);
      rows[i].title.textContent = at.at === undefined ? `On the way to plot ${at.to}` : lair?.plot === at.at ? `At home on plot ${at.at}` : `On plot ${at.at}`;
      const kills = data.dragons[i].hunts.filter(h => h[0] <= day).length;
      rows[i].detail.textContent = `${lair ? `Lair on plot ${lair.plot} since day ${fmt(lair.day)}` : 'No lair'}. ${kills === 1 ? '1 kill' : `${kills} kills`} so far.`;
    });
    discs.forEach(({ disc, ring }, i) => { disc.setAttribute('fill', manaColour(density(i))); ring.setAttribute('visibility', owned.has(i) ? 'visible' : 'hidden'); });
    const now = story.filter(s => s.day <= day).at(-1);
    for (const s of story) {
      s.li.classList.toggle('past', s.day <= day);
      s.li.classList.toggle('now', s === now);
    }
  }

  $('replay-play').addEventListener('click', () => { if (day >= data.days) day = 0; play(!playing); });
  draw();
  let begun = calm();
  new IntersectionObserver(([e]) => {
    if (!e.isIntersecting && playing) play(false);
    else if (e.intersectionRatio >= .6 && !begun) { begun = true; play(true); }
  }, { threshold: [0, .6] }).observe(map);
}
