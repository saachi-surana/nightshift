# Progress
- [x] M1 physics
- [x] M2 evolution loop
- [ ] M3 long run: RUNNING as runs/main, log in runs/main.log. Resume with: npm run evolve -- --run main --hours 6.35 (scripts/night.sh main 6.35)
- [ ] M4 viewer
- [ ] M5 wrap up

## Notes
- Run restarted 02:42. Walk passed at gen 199, hunt passed at gen 299, hide rule met at gen 579 (by running, see DECISIONS), arms race since gen 580. Evolution ends about 09:05, then night.sh evaluates, exports and builds by itself.
- Viewer built and checked at 1280 px and 390 px. Left: recheck with final data, REPORT.md.
- 06:10: gen 8,650, healthy. A watchdog checks every 5 minutes. Evaluator dry-run on a copy works. Final export streams the lineage log.
