import "./env";
// Adds leaders, and the cells they lead, from a CSV: docker compose exec -T web npx tsx scripts/import-leaders.ts < leaders.csv > logins.csv
// Columns: Kind, Unit, Under, Leader, Phone. A missing unit is added; one that already has this leader is left alone,
// so it can run again. All or nothing. Add --try to see what it would do. Nobody is texted. The logins it prints are
// the only copy: keep them private, and never put these files in the repo.
import { text as read } from "node:stream/consumers";
import { issueLogin, setLeader } from "../src/server/leaders";
import { audit, pool, tx } from "../src/server/db";
import { syncObligations } from "../src/server/reports";
import { ghanaPhone } from "../src/shared/rules";

const cells = (line: string) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1]?.replace(/""/g, '"') ?? m[2]).trim().replace(/\s+/g, " "));
const quote = (v: string) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const [head, ...rows] = (await read(process.stdin)).replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim()).map(cells);
if (head?.join() !== "Kind,Unit,Under,Leader,Phone") throw new Error("The first line must be: Kind,Unit,Under,Leader,Phone");
const dry = process.argv.includes("--try"), ACTOR = "Server command", out: string[][] = [];
let added = 0, same = 0;
class Undo extends Error {}
try {
  await tx(async (q) => {
    for (const [kind, name, under, leader, rawPhone] of rows) {
      const where = `${name} (${under})`, phone = ghanaPhone(rawPhone ?? "");
      if (!leader || !phone) throw new Error(`${where}: needs a leader and a Ghana number`);
      const [level] = await q("SELECT id, rank FROM levels WHERE name = $1", [kind]);
      if (!level) throw new Error(`${where}: there is no kind of unit called ${kind}`);
      const parents = await q("SELECT u.id, l.rank FROM units u JOIN levels l ON l.id = u.level_id WHERE lower(u.name) = lower($1) AND u.archived_at IS NULL", [under]);
      if (parents.length !== 1 || parents[0].rank >= level.rank) throw new Error(`${where}: ${under} ${parents.length > 1 ? "is not one unit" : "can't hold it"}`);
      let [unit] = await q("SELECT id, level_id FROM units WHERE parent_id = $1 AND lower(name) = lower($2) AND archived_at IS NULL", [parents[0].id, name]);
      if (unit && unit.level_id !== level.id) throw new Error(`${where}: it is not a ${kind}`);
      if (!unit) {
        [unit] = await q("INSERT INTO units (level_id, parent_id, name) VALUES ($1,$2,$3) RETURNING id", [level.id, parents[0].id, name]);
        await audit(q, ACTOR, "unit.create", "unit", unit.id, { name });
        added++;
      }
      const [now] = await q("SELECT name, phone FROM leadership_terms WHERE unit_id = $1 AND role = 'leader' AND ended_at IS NULL", [unit.id]);
      if (now?.phone === phone && now.name.toLowerCase() === leader.toLowerCase()) { same++; continue; }
      if (now) throw new Error(`${where}: ${now.name} already leads it. Change that in the app.`);
      await setLeader(q, ACTOR, unit.id, { name: leader, phone });
      const login = await issueLogin(q, unit.id, false);
      out.push([kind, name, under, leader, phone, login.username, login.password]);
    }
    await syncObligations(q);
    if (dry) throw new Undo();
  });
} catch (e) { if (!(e instanceof Undo)) { console.error(`Nothing was added. ${(e as Error).message}`); process.exit(1); } }
console.error(`${dry ? "Only tried, nothing saved: " : ""}${added} units added, ${out.length} leaders added, ${same} already there`);
if (!dry) console.log([["Kind", "Unit", "Under", "Leader", "Phone", "Username", "Temporary password"], ...out].map((r) => r.map(quote).join(",")).join("\n"));
await pool.end();
