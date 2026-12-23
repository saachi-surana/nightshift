# Progress
- [x] M1 physics
- [x] M2 evolution loop
- [x] M3 long run: runs/main, 16,179 generations, finished 09:04
- [x] M4 viewer
- [x] M5 wrap up

## Definition of done (SPEC section 2)
- [x] `npm run evolve` runs headless, saves checkpoints, and resumes after being killed (kill -9 tested)
- [x] `npm test` passes (18 tests)
- [x] `npm run evaluate` compares the champions against generation 0 on held-out worlds
- [x] `npm run dev` opens the viewer, and `npm run build` succeeds
- [x] The viewer replays real recorded data from the overnight run (444 recordings, plus the featured creature filmed afterwards)
- [x] `REPORT.md` is written

## Known problems
- The final champion is weaker than mid-run ones, so the viewer features the generation 8,999 champion (`npm run pick`). See REPORT.md.
- `runs/` (451 MB) is not in git.
