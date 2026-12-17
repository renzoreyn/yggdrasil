// Fills the page from the approved export in export/data.

import { $, el, fmt } from './dom.js';
import { Planet } from './planet.js';
import { atlas } from './atlas.js';
import { replay } from './replay.js';
import * as charts from './charts.js';

async function load(name) {
  const r = await fetch(`export/data/${name}.json`);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.json();
}

/** A section that fails must not take the others with it. */
const part = (name, build) => Promise.resolve().then(build).catch(e => console.error(name, e));

const MIND = [
  ['Phase 01', 'Remember and forget', 'Episodes fade unless they mattered or came back. What is remembered begins to steer a choice.'],
  ['Phase 04-d', 'Ask, test, revise', 'Form an explanation, pay for a trial in material, and change the idea when the trial disagrees.'],
  ['Phase 04-e', 'Trade what you know', 'Offer an observation in return for another one, and keep the agreement.'],
  ['Phase 04-f', 'Teach', 'Lessons cross from one generation to the next, and the pupils build the thing themselves.'],
  ['Pre-05', 'Outlive the discoverer', 'In 8 of 8 worlds a technique was used and taught on after the person who found it had died of old age.'],
  ['Phase 05', 'Blame a place', 'Feel ill, suspect where it came from, warn others, and sometimes be wrong about it.'],
];
$('mind-steps').append(...MIND.map(([phase, title, text]) => el('li', {}, el('h3', {}, title), el('small', {}, phase), el('p', {}, text))));

part('hero', () => {
  const canvas = $('hero-globe'), planet = new Planet(canvas, { lat: 14, lon: 4, spin: 2.2, most: 1, mute: .42 });
  const place = () => {
    const small = innerWidth < 640, options = planet.options;
    options.fit = small ? .92 : 1.12;
    options.at = small ? [.5, (innerWidth * .47 + 8) / planet.height] : [innerWidth < 1100 ? .8 : .71, .48];
    planet.resize();
  };
  new ResizeObserver(place).observe(canvas);
  return planet.show('export/atlas/terrain.webp');
});

part('planet', async () => {
  const planet = await load('planet'), f = planet.facts;
  const facts = [[`${fmt(f.radius_km, 1)} km`, 'radius'], [fmt(f.cells), 'cells'], [f.plates, 'plates'], [f.rivers, 'rivers'],
    [`${fmt(f.highest_m)} m`, 'highest peak'], [f.year_days, 'days in a year']];
  $('hero-facts').append(...facts.map(([v, k]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v)))));
  await atlas(planet);
});

part('replay', async () => replay(await load('replay')));

part('tables', async () => {
  const t = await load('tables');
  charts.poisoning($('chart-poison'), t.poisoning);
  charts.encounters($('chart-meet'), t.encounters);
  charts.attempts($('chart-attempts'), t.attempts);
});

part('century', async () => {
  const c = await load('century');
  charts.century($('chart-grazers'), c, 'grazers', 'Grazers', 'Living animals in one small region. Every run is drawn.');
  charts.century($('chart-predators'), c, 'predators', 'Predators', 'The same runs. Almost all of them are wolves, because the spiders die out.');
});

part('findings', async () => {
  const f = await load('findings');
  $('found').append(...f.findings.map(x => el('article', {}, el('span', {}, x.area), el('h3', {}, x.title), el('div', {}, el('p', {}, x.text), el('small', {}, x.kind)))));
  $('limits').append(...f.limits.map(x => el('article', {}, el('h4', {}, x.title), el('p', {}, x.text))));
  $('failures').append(...f.failures.map(x => el('article', {}, el('h4', {}, x.phase), el('p', {}, x.text))));
});

part('summary', async () => {
  const { release: r, benchmark } = await load('summary');
  const passed = r.world_tests[0] + r.trial_tests[0], all = r.world_tests[1] + r.trial_tests[1];
  $('totals').append(...[[`${passed} of ${all}`, `registered tests passed in ${r.name}`], [r.without_pass_mark, 'more measurements that had no pass mark'], ['0', 'units lost or invented in the Mana ledger']]
    .map(([v, k]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v)))));
  $('totals').after(el('p', { class: 'decision' }, `Decision on the release: ${r.decision}. The condition is a review of its provisional numbers, above all how strong an ordinary dragon should be.`));
  charts.cost($('chart-cost'), benchmark);
});

part('timeline', async () => {
  const { phases } = await load('timeline');
  const entry = p => el('details', { class: 'phase', open: p === phases.at(-1) }, el('summary', {}, el('span', {}, p.name), el('b', {}, p.title)),
    el('dl', {}, [['Built', p.did], ['Found', p.learned], ['Left open', p.open]].flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])));
  for (const era of new Set(phases.map(p => p.era)))
    $('phases').append(el('div', { class: 'era' }, el('h3', {}, era), el('div', {}, phases.filter(p => p.era === era).map(entry))));
});

part('future', async () => {
  const { roadmap, anima } = await load('future');
  $('roadmap').append(...roadmap.map(x => el('article', {}, el('h3', {}, x.title), el('p', {}, x.text))));
  $('anima-name').textContent = anima.expansion;
  $('anima-text').append(...[anima.status, ...anima.text, anima.isnot].map(t => el('p', {}, t)));
  $('anima-questions').append(...anima.questions.map(q => el('li', {}, q)));
});
