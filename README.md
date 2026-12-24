# Nightshift

Small 2D creatures, each driven by a tiny neural network, evolve overnight to walk, hunt and hide from a predator. There is no training data, and nobody wrote their movements. A local web page replays the recorded night.

![The viewer: a creature lies behind a boulder while the predator stands nearby, with its live brain activity, the fitness chart and the family tree below](docs/viewer.jpg)

*The featured creature hides behind a boulder in one of the 60 of 200 test worlds it survived. In the other 140 it was caught.*

## An AI agent built and ran this

An AI agent (Claude Opus 5.6 in Claude Code) wrote the code, the tests and the viewer from a written spec, [SPEC.md](SPEC.md). It then ran the evolution overnight, unattended. It also wrote the report and this README. Later changes, such as choosing the featured creature, were made by the agent on request.

The agent logged its choices in [DECISIONS.md](DECISIONS.md) and its results in [REPORT.md](REPORT.md). Its results have not been independently reviewed.

## Run it

You need [Node.js](https://nodejs.org). It was built and tested on version 25.9.

```bash
npm install
npm run dev
```

This opens the viewer in your browser. The recordings are included, so you don't need to run the evolution.

| Command | What it does |
|---|---|
| `npm test` | Runs the 18 tests |
| `npm run build` | Checks types and builds the page into `dist/` |
| `npm run evolve -- --run trial --hours 0.1` | Starts a short run of your own in `runs/trial`; run it again to resume if it is interrupted |
| `npm run evaluate -- --run trial` | Tests that run's champions on the held-out worlds |

Without options, `npm run evolve` runs for 6.5 hours on all CPU cores but one. The original run data (about 450 MB) is not in this repo, so `npm run pick` and `npm run export` won't work on a fresh copy. `npm run export` also replaces the included recordings in `public/data`.

## Results

The run covered **16,179 generations** of 128 creatures in 6.35 hours.

### The featured creature

It is the champion of generation 8,999, the best of 33 saved champions on 200 test worlds. It was then scored on 200 different worlds, with predators at 5.27 m/s and trials of 20 seconds:

| | Mean survival | 95% confidence interval | Caught |
|---|---|---|---|
| **Featured creature** | **9.21 s** | 8.08 to 10.35 s | 140 of 200 |
| Same creature, sense of cover switched off | 5.70 s | 4.83 to 6.56 s | 177 of 200 |
| Walk champion | 2.83 s | 2.37 to 3.28 s | 195 of 200 |
| Hunt champion | 2.19 s | 1.92 to 2.46 s | 198 of 200 |

Sensing cover is worth 3.5 s (95% confidence interval 2.3 to 4.7 s). The mean hides a split: when it is caught, its median survival is only 2.82 s.

### The three stages

Each stage's champion was tested on 20 held-out worlds against the champion before it. Confidence intervals were not computed for these.

| Stage | Champion | Baseline | Goal |
|---|---|---|---|
| Walk | 30.58 m (median) | 3.72 m, best of generation 0 | 5x, met |
| Hunt | 6.20 fireflies (mean) | 0.40, walk champion | 3x, met |
| Hide | 13.28 s alive (mean) | 4.54 s, hunt champion | 2x, met, but by running |

## Known limits

- **The hide goal was met by running, not hiding.** That champion outran the slower predator (2.55 m/s) used in the stage. The walk champion, which never saw a predator, lasts 11.34 s in the same test. Hiding appeared later, against faster predators.
- **The featured creature is usually caught**, in 140 of 200 worlds.
- **It may not be the best of the 33.** It scored 8.20 s when chosen, against 8.13 s and 8.02 s for the next two.
- **The night ended worse than its middle.** Random newcomers, added whenever progress stalled, replaced the leading family five times. The final champion scored 5.74 s in the same selection.
- **Neither creature descends from generation 0.** The featured creature's family began with a newcomer in generation 2,240, and the final champion's in generation 15,590.
- **Skills were lost.** The final champion walks 2.1 m and eats 0.3 fireflies in the earlier tests.
- **The predators are faster than the spec asked for.** It said "a little above" the prey's speed. The agent kept them faster because hiding appeared.
- **It is one run.** Nothing here shows how often another run would find the same behavior.

## Where things are

- `src/sim`: physics, creatures, senses and the predator
- `src/evolve`: evolution, checkpoints, evaluation and export
- `src/eval`: scoring and held-out worlds, locked before the long run
- `src/viewer`: the web page
- `public/data`: the recordings it plays

## License

[MIT](LICENSE), copyright 2026 Saachi Surana.
