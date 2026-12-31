#!/usr/bin/env bash
# Runs both halves at once and fails if either does.
E2E_PART=journey npx playwright test & a=$!
E2E_PART=fees npx playwright test & b=$!
wait $a; x=$?; wait $b; y=$?
exit $((x || y))
