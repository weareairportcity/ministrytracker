# Docket

Attendance, meeting reports, offerings and fees for The Airport City Church. The rules are in [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md).

## Run it on your computer

Needs Node 22 and PostgreSQL 16.

```bash
npm install
cp .env.example .env            # set DATABASE_URL
npm run db:migrate
npm run db:structure            # PFCCs, groups and fellowships from TACC web
npm run user:create -- "Your Name" 0241234567 Admin
npm run passkey:remove -- 0241234567   # only if somebody lost every device with their passkey
npm run dev                     # http://localhost:3000
npm run worker                  # second terminal: reminders, deadlines, fees
```

Without a Moolre SMS key, texts (including sign-in codes) are written to `data/sms.log`.

## Tests

```bash
npm run typecheck
npm test            # rules, against TEST_DATABASE_URL (its name must contain "test")
npm run build && npm run test:e2e   # a whole week in a browser, against E2E_DATABASE_URL (name must contain "e2e"), plus a second one ending in _fees
```

Both wipe their database first.

## Put it on the droplet

1. Install Docker, point the domain at the droplet, and allow only ports 22, 80 and 443.
2. Copy this project to `/opt/docket` and create `.env` from `.env.example`. Run `chmod 600 .env`. Set `DOMAIN`, a long random `POSTGRES_PASSWORD` (letters and numbers only), `MOOLRE_SMS_VASKEY` and `MOOLRE_SENDER_ID` (or, until Moolre approves the sender ID, `SMS_PROVIDER=mnotify` with the two mNotify values). For alerts on phones, run `npx web-push generate-vapid-keys` once and set the two `VAPID_` values. Spaces is optional: without it, photos stay on the droplet. Keep the Spaces bucket private.
3. `docker compose pull && docker compose up -d --no-build`. After that, **every merge to `main` goes live by itself**: GitHub builds the app, then `deploy/update.sh` on the droplet backs up the database, switches, checks the site, and goes back to the old version if the check fails. The site is away for a few seconds, so don't merge during a service or near a deadline. To go back to an older version, run "Build and go live" under Actions with its commit id. Changes to `compose.yml`, `.env` or the files in `deploy/` still have to be copied to the droplet by hand.
4. `docker compose exec web npx tsx scripts/check-sms.ts 0241234567` shows the SMS credit and sends a test text.
5. `docker compose exec web npx tsx scripts/import-structure.ts`
6. `docker compose exec web npx tsx scripts/create-user.ts "Name" 0241234567 Admin`, then the same for `Pastor`. The first Pastor has to be made here: only someone who can waive fees can give that power in the app.
7. Leaders, and their cells, can come from a CSV: see the top of `scripts/import-leaders.ts`.
8. Add `deploy/backup.sh` to cron, run it once, then run `deploy/restore-test.sh`.

### Bring back a backup

This replaces the live database with the newest backup. Run it in `/opt/docket`.

```bash
docker compose stop web worker
docker compose exec -T db dropdb -U docket docket
docker compose exec -T db createdb -U docket docket
docker compose exec -T db pg_restore -U docket -d docket --no-owner < "$(ls -t backups/docket-*.dump | head -1)"
docker compose up -d
```

## How it fits together

- `src/client`: the app on the phone. One static page; screens live after `#` so it opens with no signal. `store.ts` keeps drafts and unsent reports in IndexedDB.
- `src/server/api.ts`: every endpoint, under `/api/v1`. `reports.ts` holds the rules for deadlines, fees and reviews.
- `scripts/worker.ts`: runs every 20 seconds. Each step can safely run twice.
- `db/migrations`: add a new numbered file; never edit one that has run on the droplet.
