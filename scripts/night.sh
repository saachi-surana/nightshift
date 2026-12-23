#!/bin/sh
# Runs evolution to completion, resuming from the last checkpoint if Node itself crashes,
# then evaluates, exports and builds. Exit code 3 means it was asked to stop.
run=$1; hours=$2; log=runs/$run.log; tries=0
mkdir -p runs
while :; do
  node src/evolve/cli.ts --run "$run" --hours "$hours" >> "$log" 2>&1
  code=$?
  [ $code -eq 0 ] && break
  if [ $code -eq 3 ]; then echo "stopped on request" >> "$log"; exit 3; fi
  tries=$((tries + 1))
  echo "!! crash, exit $code, restart $tries at $(date)" >> "$log"
  [ $tries -ge 200 ] && exit 1
  sleep 2
done
npm run evaluate -- --run "$run" >> "$log" 2>&1 && npm run export -- --run "$run" >> "$log" 2>&1 && npm run build >> "$log" 2>&1
echo "chain finished, exit $? at $(date)" >> "$log"
