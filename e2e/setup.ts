import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import pg from "pg";

export default async function setup() {
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const { rows } = await c.query("SELECT current_database() db");
  if (!/e2e/.test(rows[0].db)) throw new Error("Refusing to wipe a database that isn't the e2e one");
  await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await c.end();
  const run = (cmd: string) => execSync(cmd, { env: process.env, encoding: "utf8" });
  run("npx tsx scripts/migrate.ts");
  run("npx tsx scripts/import-structure.ts");
  const pw = (o: string) => o.match(/password (\S+)/)![1];
  mkdirSync("test-results", { recursive: true });
  if ((process.env.E2E_PART ?? "journey") !== "journey") return;
  writeFileSync("test-results/logins.json", JSON.stringify({ admin: pw(run('npx tsx scripts/create-user.ts "Ada Mensah" 0240000001 Admin')), pastor: pw(run('npx tsx scripts/create-user.ts "Pastor John" 0240000002 Pastor')) }));
}
