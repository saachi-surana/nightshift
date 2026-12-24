# Decisions

Choices made alone overnight, newest section last.

## Run
- **Usage credits:** the owner asked that no paid credits be spent. The account has credits switched on once the plan limit is hit, so Claude checks plan usage at each milestone and stops working before the limit. The long run therefore stops, picks champions, evaluates and exports by itself.
- Node runs the TypeScript directly (type stripping), so there is no build step for the simulation.

## M1: physics
- **Terrain** is a row of solid convex blocks 2 m wide, not a thin line, so fast limbs cannot tunnel through. 2 m blocks were twice as fast as 1 m ones.
- **Self-collision is off** between a creature's own segments. It avoids jammed joints.
- **Motors** are velocity motors with a force cap of `motor gene x segment mass x length`, so small limbs are weak.
- **The brain thinks at 30 Hz**, physics runs at 60 Hz. Replay frames are recorded at the same 30 Hz.
- **Food is one firefly at a time.** When eaten, the next lights up 2.5 to 6 m to the left or right of the creature, at random. A creature that only walks right averages about one, so the 3x pass rule measures turning, not luck.
- **Boulders sit in front of the scene.** Creatures walk behind them and are not blocked physically; the boulder only blocks sight. The predator cannot see or catch prey while a boulder is on the line between them.
- **Predator** is a gliding point on the ground, not a physics body. It starts 6 to 8 m away. View range 14 m, reach 0.8 m, any visible segment gives the prey away.
- Non-finite motor commands are disqualified explicitly: Rapier silently clamps NaN, which the test caught.

## M2: evolution
- **Fitness:** walk = metres minus 0.001 x joint work per kg. Hunt = food + 0.5 x progress toward the next one. Hide = seconds alive + food. Nothing rewards being near a boulder.
- **Three seed families that cannot overlap:** training, validation (picks one champion among the last elites) and held-out (measures only). Held-out results decide when a stage ends, as the spec says, but never who breeds.
- **A pass must hold for 10 checks in a row (100 generations).** In a trial run hunt "passed" after 18 generations on one lucky check with a poor hunter. This is stricter than the spec, never looser.
- **Baseline floors:** gen 0 distance counts as at least 0.5 m and walk-champion food as at least 0.2, so a zero baseline cannot make a rule trivial.
- **Species** get children in proportion to their average fitness, at most half the population each.
- **Predator speed** = 1.25 x the hunt champion's cruising speed (minimum 1.2 m/s).
- **If hide passes:** predators and prey alternate 25 generations each. Predators evolve behaviour only, never speed. One of each prey's three trials keeps the scripted predator. Predator generations are counted separately from the generation total.
- **Exploit check before the lock:** 400 random bodies with motors held still drifted at most 1.6 m (settling), none were disqualified even when shaken; early champions keep ground contact 94%+ of the time.
- **src/eval/ LOCKED.** SHA-256 over file names and contents: `82f8884f773b12c3e85acbe6ec6e6a055ff05d1a44cda49e069a63f7aed4d36a` (checked by `test/lock.test.ts`).
- Smoke test, 50 generations: held-out median distance 16.5 m against 3.7 m for the best of generation 0.

## M3: long run
- About 2 s per walking generation and 2 to 3.5 s for the 20 s stages, so 5,000 generations fit in 6.5 hours at the full population of 128 and full trial length. No reduction needed.
- **Node crash:** the first launch died within seconds with exit 132 (illegal instruction inside Node/V8, no error from this code). Three identical reruns were fine, so it is intermittent. `scripts/night.sh` restarts from the last checkpoint after any crash; resuming is exact, so results are unaffected.
- **Bug found 5 minutes into the run:** comparing with an initial best of `-Infinity` produced NaN, so improvements and records were never registered and the "flat fitness" fallback fired at generation 170 while fitness was rising. Fixed, regression test added, run restarted from generation 0.

## M4: viewer
- Canvas 2D. The fitness chart, scrubber and family tree share one time axis. Stage widths grow slowly with length (power 0.3) so short stages stay readable. The arms race is its own section because faster predators make its scores not comparable with the hide stage.
- Replays are all filmed in one fixed world per stage (its own seeds, used for nothing else), so any two generations can be compared and the generation 0 ghost runs on the same ground.

## Hide stage: it passed by running, not hiding
- The hide rule was met at generation 579 (13.3 s against 4.5 s on held-out worlds), but the champion covers 38 m per trial and spends less time out of sight than the hunt champion. The predator's speed was fixed from the slower hunt champion, and the prey simply evolved to outrun it.
- The official result stays exactly as measured, with that predator. Nothing was rescored.
- **Change from here on:** during co-evolution, whenever the prey's cruising speed catches up, predators are reset to 1.25 x that speed (cap 7 m/s). This follows the spec's intent that "running alone is not enough". The run was stopped cleanly at a checkpoint and resumed with this rule, not restarted.
- `npm run evaluate` now also tests champions against the faster predators, and with their cover sense switched off, to show whether cover is really being used.
- **Checked at generation 1,500:** predators reached 5.27 m/s (from sprinting prey) and were kept there although current prey cruise at about 2 m/s, so this is more than "a little above". Reason: it works. On 20 validation worlds at that speed the generation 1,491 champion survives 8.1 s moving about 4 m, and 1.9 s with its cover sense switched off. The hide champion from generation 579 survives 2.7 s and gains nothing from its cover sense.
- **Fitness jumps at 706 and 1,491** were replayed on 20 worlds: no disqualifications, normal heights (about 2 m) and speeds. Not exploits. Both were large relative jumps from a low score in a hard terrain block.
- **Jump audit.** Every champion saved because of a sudden fitness jump up to gen 4,730 (26 of them) was rerun on 20 validation worlds: highest point 2.01 m, fastest body part 10.8 m/s, none disqualified. No physics exploit found; the jumps follow the change of training terrain every 10 generations.
- **Evaluator dry run (06:08).** Ran on a copy with a stand-in final champion, so the real one's held-out score was not seen early. It reproduced the logged walk, hunt and hide numbers exactly. It also showed the walk champion surviving 11.34 s in the hide test against the hide champion's 13.28 s: the hide pass is mostly locomotion, and the report must say so.

## M5: wrap up
- **Jump audit, complete:** all 50 jump champions rerun on 20 validation worlds: highest point 2.75 m, fastest part 13.1 m/s, none disqualified.
- **Is it really hiding?** Final champion on 200 fresh worlds (0x90000000+, never used for selection or official scores), predators at 5.27 m/s, survival in seconds: intact 5.61, cover sense off 2.63, cover direction flipped 2.39, predator sense off 5.97, food off 6.42, clock off 6.39, tilt off 2.96, velocity off 5.16, contact off 5.78, motors still 2.07. Standard error is 0.2 to 0.55.
- **Extinct families.** The fresh-genome fallback fired 90 times and newcomers took over the leading line repeatedly: 0-1601, 1560-2100, 2070-2552, 2240-15448, 15250-15584, then the final family from 15590 (founder's generation to the last best score held). The family tree now shows these families too, with the champion's own in yellow, and the page says so.
- **The official final champion stays the final one**, although elites from generation 8,000 do better on the 200 worlds (8.8 to 9.2 s against 5.6 s). Swapping it after looking would be choosing the result.
- `public/data` (6.6 MB) is now committed, so the viewer works from a fresh checkout.

## Choosing the featured creature (rule written and committed before any scoring)
- **Request:** choose among saved champions without evolving anything new, so the final champion's late collapse does not decide what is shown.
- **Candidates (33):** the best creature in each saved checkpoint from 1000 to 16000 in steps of 500 (a checkpoint at N holds the best of generation N - 1), the generation 10,050 champion and the final champion.
- **Generation 10,050** was saved only as a recording. Its genome was recovered by replaying the recorded generations 10,000 to 10,050 from the saved checkpoint in a scratch folder. All 51 rows of metrics and the recording came out identical to the overnight ones. No new generation was made and `runs/main` was not touched.
- **Selection:** highest mean survival on 200 seeds, 0xa0000000 + 7919 i. A tie goes to the earlier entry.
- **Score:** only the winner, the winner with its cover sense off, the walk champion and the hunt champion, on 200 other seeds, 0xb0000000 + 7919 i. Neither set was used before.
- **Predator:** the scripted chaser at the arms race's 5.27 m/s, as in the earlier race table. A disqualified trial counts as 0 s. Intervals are 95% Student t; differences are paired by world.
- `src/eval` is unchanged. Command: `npm run pick`.
- **Result:** checkpoint 9000 (champion of generations 8,996 to 8,999, id 1,115,541) won with 8.20 s. The next two had 8.13 s and 8.02 s, well inside each other's intervals. On the scoring seeds: 9.21 s [8.08, 10.35]; cover sense off 5.70 s [4.83, 6.56], including one disqualified trial counted as 0 s; walk 2.83 s [2.37, 3.28]; hunt 2.19 s [1.92, 2.46]. A second run gave an identical file.
- **Featured clip:** this creature had no overnight recording. In the usual filming world it is caught after 1.1 s, far from its average, so its clip uses the scoring world where its survival is closest to its own mean (9.6 s). The page says both. The rule was chosen after seeing the 1.1 s clip.
- **Family tree** now starts from the featured creature. Its founder is computed through both parents: one newcomer, id 277,874, generation 2,240. Other leading families and later relatives are drawn dim.
- The final champion stays the final champion in the run data and the stage results. Only the featured creature changed.
- **Two clips replace the single featured clip** (this supersedes "Featured clip" above, on request). Both come from the 200 scoring worlds. "caught (140 of 200)": the caught run whose survival is closest to the median of the caught runs, 2.82 s. Runs of 2.80 s and 2.83 s are equally close, so the earlier seed is used: world 2, 2.80 s. "survived (60 of 200)": the first world in seed order survived to the end, world 9. The export stops if a clip does not match its scored run. All earlier numbers came out identical.
