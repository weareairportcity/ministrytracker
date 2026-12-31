import "./env";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
await c.query("SELECT pg_advisory_lock(727274)");
await c.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())");
const done = new Set((await c.query("SELECT name FROM migrations")).rows.map((r) => r.name));
for (const f of (await readdir("db/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(f)) continue;
  await c.query("BEGIN");
  try {
    await c.query(await readFile(`db/migrations/${f}`, "utf8"));
    await c.query("INSERT INTO migrations (name) VALUES ($1)", [f]);
    await c.query("COMMIT");
    console.log("applied", f);
  } catch (e) { await c.query("ROLLBACK"); throw e; }
}
await c.end();
