#!/usr/bin/env bash
# Puts one version of the app live: back up, switch, check, and go back to the old version if the check fails.
# GitHub runs it after each merge to main, with a key that can run nothing else. By hand: deploy/update.sh <commit id>
# What it prints is public on GitHub, so it never prints the app's logs. Read those on the droplet.
set -euo pipefail
trap '' HUP PIPE # a dropped connection must not stop it halfway
cd "$(dirname "$0")/.."
version="${SSH_ORIGINAL_COMMAND:-${1:-}}"
[[ "$version" =~ ^[0-9a-f]{40}$ ]] || { echo "Give a full commit id."; exit 2; }
if grep -q '^APP_VERSION=.' .env; then echo "APP_VERSION in .env holds the site at one version. Remove it first."; exit 2; fi
exec 9> .update.lock
flock -w 300 9 || { echo "Another update is still running."; exit 1; }

app=ghcr.io/weareairportcity/docket
domain="$(sed -n 's/^DOMAIN=//p' .env)"
healthy() { # through Caddy, as a visitor comes in
  for _ in $(seq "${TRIES:-30}"); do
    curl -fsS -m 5 --resolve "$domain:443:127.0.0.1" "https://$domain/api/v1/health" 2> /dev/null | grep -q '"ok":true' && return 0
    sleep "${WAIT:-2}"
  done
  return 1
}
start() { docker compose up -d --no-build > /dev/null 2>&1 && healthy; }

echo "Getting $version"
docker pull -q "$app:$version" > /dev/null
echo "Backing up the database"
deploy/backup.sh 2> /dev/null
before="$(docker image inspect -f '{{.Id}}' "$app:latest")"
older="$(docker image inspect -f '{{.Id}}' docket-previous 2> /dev/null || true)"
docker tag "$app:$version" "$app:latest"
echo "Starting it"
if start; then
  now="$(docker image inspect -f '{{.Id}}' "$app:latest")"
  docker rmi "$app:$version" > /dev/null 2>&1 || true # the same image stays as "latest"
  if [ "$now" != "$before" ]; then
    docker tag "$before" docket-previous
    if [ -n "$older" ] && [ "$older" != "$before" ] && [ "$older" != "$now" ]; then docker rmi "$older" > /dev/null 2>&1 || true; fi
  fi
  echo "Live and healthy"
else
  echo "It did not start properly. Going back to the version before."
  docker tag "$before" "$app:latest"
  if start; then echo "The old version is running again."; else echo "The old version did not start either. Sign in to the droplet now."; fi
  exit 1
fi
