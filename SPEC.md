# Overnight Evolution Sim: Build Spec

You are building this alone, overnight, with nobody available to answer questions.

## 0. Rules for the run

1. Never ask a question or wait for approval. Pick the simplest reasonable option, write it in `DECISIONS.md`, and continue.
2. Work only inside this folder. Do not read or create `.env` files, use API keys, push to a remote, deploy, or call any paid service. Internet is for installing packages and reading docs only.
3. On start, write the current time to `START_TIME`. The run ends 8 hours later. Check the clock at the start of each milestone.
4. Keep `PROGRESS.md` current: what is done, what is running, what is next, known problems. Reread this spec and `PROGRESS.md` at every milestone and after any context reset.
5. Commit locally after every step that passes tests. Never commit broken code. If a change makes things worse, revert it.
6. If stuck on one problem for 30 minutes, take the fallback in section 8 or cut the feature. Log it and move on.
7. Never fake a result. No hand-animated creatures, invented numbers, or scripted behavior. If evolution fails at something, the final report says so.
8. Stop only processes you started.

## 1. Goal

Small 2D creatures controlled by tiny neural networks evolve, with no training data, through three stages: walk, hunt, hide. By morning there is a local web page that plays a time-lapse from generation 0 to the final generation, with a family tree of the winning lineage.

## 2. Definition of done

- [ ] `npm run evolve` runs headless, saves checkpoints, and resumes after being killed
- [ ] `npm test` passes
- [ ] `npm run evaluate` compares the champions against generation 0 on held-out worlds
- [ ] `npm run dev` opens the viewer, and `npm run build` succeeds
- [ ] The viewer replays real recorded data from the overnight run
- [ ] `REPORT.md` is written (section 9)

Target: 5,000 total generations. This is a target, not a requirement. Report the real number.

## 3. Stack

- TypeScript in strict mode, Node, Vite
- Physics: Rapier 2D (the `-compat` WASM package)
- Parallelism: Node `worker_threads`, using CPU cores minus one, no GPU
- Viewer: Canvas 2D or PixiJS, no backend
- Tests: Vitest
- Hand-write the neural net and the evolution code. No ML libraries.

Layout:

```
src/sim/       physics world, creatures, sensors (no DOM, no file access)
src/evolve/    genome, mutation, selection, workers, checkpoints
src/eval/      scoring and held-out worlds (LOCKED after milestone 2)
src/viewer/    web page
runs/<id>/     checkpoints, metrics.jsonl, lineage.jsonl, replays/
```

## 4. Simulation

**World:** side view, gravity, fixed timestep of 1/60 s, seeded terrain. All randomness goes through one seeded generator. Never use `Math.random()` in `src/sim`, `src/evolve`, or `src/eval`.

**Body genome:** 3 to 8 box segments joined by motorized hinges with angle limits. Genes cover segment size, attachment point, joint limits, and motor strength. Total mass is capped, and motor strength is limited by segment size.

**Brain genome:** a feed-forward net with one hidden layer (start with 12 units, tanh).

- Inputs: joint angles and speeds, ground contact per segment, body tilt and velocity, two clock signals (sine and cosine with an evolved frequency), distance and direction to nearest food, distance and direction to nearest visible predator, distance and direction to nearest cover
- Outputs: one target speed per joint
- Inputs unused in a stage are set to 0, so a brain carries over between stages

**Evolution:** population 128, tournament selection, top 4 kept unchanged, Gaussian weight mutation, occasional body mutation (add, remove, or resize a segment), crossover only between parents with the same body layout. Keep diversity by grouping similar body layouts into species that share fitness.

## 5. Stages

Move to the next stage when the pass rule is met, or when the stage's time budget runs out. Log which one happened.

| Stage | World | Fitness | Pass rule (held-out worlds) | Budget |
|---|---|---|---|---|
| Walk | Gentle random terrain, 10 s | Forward distance, minus a small energy cost | Median distance at least 5x the gen 0 best | 30% |
| Hunt | Food scattered both directions, 20 s | Food eaten, plus a small reward for getting closer | Champion eats at least 3x the walk champion's average | 30% |
| Hide | Food, boulders, and a predator, 20 s | Survival time plus food eaten | Survives at least 2x as long as the hunt champion | 40% |

Budgets are shares of the evolution time, not of the whole night.

**Predator:** starts as a simple scripted chaser. It sees prey by raycast, and boulders block its view. After losing sight for 2 seconds it goes back to patrolling. Its speed sits a little above the hunt champion's, so running alone is not enough. If the hide stage passes early, evolve the predators too, alternating 25 generations each.

Hiding must emerge from survival. Do not directly reward standing near boulders.

## 6. Scoring integrity

- Score each creature on 3 terrain seeds and use the average. Change the seeds every 10 generations.
- Keep 20 held-out seeds in `src/eval/`. Never use them for selection.
- After milestone 2, commit `src/eval/` and record its hash in `DECISIONS.md`. Do not edit it afterward, except to fix a proven bug. If that happens, log the reason and rescore every earlier champion.
- Disqualify a creature if any value is NaN, any segment exceeds a sane speed limit, a joint separates, or it leaves the world.
- Evolution will find physics bugs. When fitness jumps more than 3x in one generation, replay the champion and check it. If it is an exploit, fix the physics, add a regression test, and restart from the last clean checkpoint.

## 7. Milestones

**M1: Physics (about 45 min).** One hand-built creature stands, falls, and moves its joints. Tests: the same seed gives the same result twice, NaN is caught, joints hold.

**M2: Evolution loop (about 60 min).** Workers, checkpoints, resume, metrics, lineage log. Tests: resume matches an uninterrupted run, elites are unchanged, mutation respects limits. Then run a 50-generation smoke test. Best walking distance must clearly beat gen 0 before continuing. Lock `src/eval/`.

**M3: Start the long run.** Measure seconds per generation and record the estimate. If 5,000 generations will not fit, lower the population to no less than 64, or shorten the trials. Launch it as a background process that logs to a file. Verify that it is alive and that fitness is moving after 10 minutes, then check every 20 to 30 minutes.

**M4: Viewer (while evolution runs).** Give evolution most of the CPU. Build with whatever replays exist so far.

**M5: Wrap up (last 45 min).** Stop the run cleanly, evaluate champions, export replays, run the full check, write the report.

**Saved replays:** record the actual position and angle of every segment at 30 fps. The viewer plays these back and does not rerun the physics. Save the champion at generations 0, 1, 2, 5, 10, 25, 50, then every 50, plus each new record and each stage change. Keep total replay data under 100 MB.

## 8. Fallbacks

- Rapier causes trouble: use `planck`
- Creatures only flop: use fixed two-legged and four-legged bodies, and evolve only the brain
- Fitness is flat for 150 generations: raise mutation for 20 generations, then add 25% fresh random genomes
- Hide does not work: ship walk and hunt, and report hide honestly as unsolved
- Running late: cut predator evolution first, then body mutation display, then visual polish

## 9. Viewer and report

**Viewer, one page:**

- Large stage with the replay, camera following the creature
- Timeline scrubber across generations with stage changes marked, and a "play the whole night" button that runs the time-lapse in about 90 seconds
- Ghost mode: the gen 0 creature runs beside the current one
- Fitness chart over generations, synced to the scrubber
- Family tree of the final champion's ancestors. Clicking one loads the nearest saved replay, and the page says which generation is actually showing
- Live view of the brain's activity during a replay, if time allows

Look: a dim nature documentary at night. Deep blue-green background, creatures softly glowing, each species its own hue, one readable typeface. No purple gradients and no dashboard cards. It must work at 390 px wide and respect reduced-motion settings.

Check it in a real browser with screenshots at desktop and phone width. Fix anything overlapping, blank, or throwing console errors.

**REPORT.md, under one page:** real generation count and runtime, held-out results for each stage against its baseline, the most surprising behavior, exploits found and fixed, what did not work, and the exact command to open the viewer.
