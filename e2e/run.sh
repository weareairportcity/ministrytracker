#!/usr/bin/env bash
# Runs all three parts at once and fails if any does.
E2E_PART=journey npx playwright test & a=$!
E2E_PART=fees npx playwright test & b=$!
E2E_PART=alerts npx playwright test & c=$!
wait $a; x=$?; wait $b; y=$?; wait $c; z=$?
exit $((x || y || z))
