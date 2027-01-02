#!/usr/bin/env bash
# Runs all five parts at once and fails if any does.
E2E_PART=journey npx playwright test & a=$!
E2E_PART=fees npx playwright test & b=$!
E2E_PART=alerts npx playwright test & c=$!
E2E_PART=home npx playwright test & d=$!
E2E_PART=weeks npx playwright test & e=$!
wait $a; w=$?; wait $b; x=$?; wait $c; y=$?; wait $d; z=$?; wait $e; v=$?
exit $((v || w || x || y || z))
