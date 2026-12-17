<img src="docs/images/globe.webp" alt="The simulated planet, seen from space" width="100%">

# Yggdrasil

**A simulated planet with its own geology, weather, wildlife, people and Mana.** We set the laws, start the clock, and write down what happens.

Yggdrasil is a research project by Krews Studio. Nobody writes the events of this world. Plates build mountains, sunlight and the tilt of the axis make the weather, and water finds its way to the sea. Grazers follow the plants, hunters follow the grazers, and people remember, teach and make mistakes. The same seed always gives the same history.

This repository holds the public showcase: an interactive planet, a replay of three dragons, charts and results. It is not the simulation engine, which is private.

## The planet

| Mana Density | Geology |
|---|---|
| ![Map of Mana in the air](site/export/atlas/density.webp) | ![Map of geological provinces](site/export/atlas/geology.webp) |
| Mana in the air on day 1,440. Warmer colours mean more, on a logarithmic scale. It is strongest over volcanic hotspots. | What shaped the ground most in each place. Geology decides where ore can lie and where Mana rises. |

The planet has a radius of 3,185.5 km, 49,002 cells, 12 tectonic plates and 306 rivers. The maps are drawn from the simulation, not painted.

### The observatory

`site/observatory.html` shows the planet on the simulation's own mesh of 49,002 cells, with 16 layers: terrain, elevation, mesh, plates, geology, landforms, rivers and lakes, groundwater capacity, soil moisture, climate regions, temperature, rain and snowfall, snow and ice, Mana Density, Mana Saturation, and the six sites where wildlife and dragons were studied. You can turn, tilt and zoom it, raise the heights, play one recorded year, and read every cell.

What is recorded and what is only drawn:

- **Recorded:** every value at the centre of a cell. Weather is recorded every 10 days for one year.
- **Interpolated:** colours and heights between cell centres, and days between two records. A switch shows one value for each cell instead. Kinds, such as plates and rock, are never mixed.
- **Calculated for the view:** sunlight and night, from the orbit and the tilt of the axis.
- **Not available:** wind and clouds, the water table, and wildlife outside the six sites. The page says so instead of inventing them.

## What has been found

**Dragons choose homes nobody gave them.** With enough game, all 24 dragons settled on a lair after 7 to 67 days and came back to it. No lair, route or destination was ever set. Where game was scarce, 92% gave a lair up because of hunger.

**Mana follows the dragon.** In 29 moves between two long-held homes, Mana Density rose at all 29 new homes and fell at 28 of the old ones.

**People and dragons met by themselves.** It happened in all 8 free worlds, with nobody sent to anybody. Some people blamed the wrong place for their illness, and some later changed their mind.

**Knowledge outlived its discoverer.** In 8 of 8 worlds a technique was taught, used after the person who found it had died of old age, and taught on with the credit intact.

**Grazers and wolves can share a century.** Under revised rules all 19 main runs of 24,000 days kept both alive. Older rules lost every predator.

## What has not

- Every number is provisional. How strong a dragon is, how Mana harms and how fast bodies adapt are research choices.
- Adaptation to Mana is proven in trials. It has not been shown to save lives in settlements.
- The longest worlds with dragons ran for six years. A dragon can live 250.
- In 7 of 8 worlds crowded with dragons, no grazer was left.
- Dragons and people do little about each other yet. There is no attack, trade or conversation between them.
- All work, including verification, was done on one Windows machine.

The site lists the failed studies too. They are kept, not repaired.

## The people

An Anima is one inhabitant of the world, with a body, a family, a temperament and a private memory. Animae act on explicit beliefs with sources, and on bounded deterministic inference. They are not neural networks, they are not conscious, and nothing here is presented as human intelligence.

Project ANIMA, *Adaptive Neural Intelligence & Memory Architecture*, is a reserved name for possible future research at Krews Studio. Nothing of it is implemented, scheduled or authorized, and Yggdrasil does not depend on it.

## How a result is earned

1. **Write the law.** Units, formulas and sources are fixed on paper.
2. **Freeze the question.** Cases, seeds, pass marks and the judging code are locked before any counted run.
3. **Run it once.** New seeds decide. Nothing is tuned against them.
4. **Report all of it.** Failed studies stay failed. What the experimenter set up is never called emergent.
5. **Rebuild and repeat.** The release must give the same histories byte for byte.

The latest release, Phase 05-b, passed 47 of 47 registered tests and carries the decision CONDITIONAL GO. The condition is a review of its provisional numbers, above all how strong an ordinary dragon should be.

## Open the site locally

```sh
python -m http.server 8000 --directory site
```

Then visit `http://localhost:8000`. There is no build step and nothing to install.

Files in `site/export` come from verified releases. Each is listed with its checksum in [the manifest](site/export/manifest.json), and `python scripts/check.py` compares them. `node scripts/grid.mjs` checks that the drawn surface agrees with every recorded cell.

## Rights

© Krews Studio. All rights reserved. No licence is granted for the text, maps, data or code in this repository.
