import "./env";
// One-off: brings in TACC web's PFCCs, groups and fellowships. Adds what's missing, changes nothing else.
import { readFile } from "node:fs/promises";
import { pool, tx, type Row } from "../src/server/db";

type Node = { level: string; name: string; children?: Node[] };
const tree = JSON.parse(await readFile("db/structure.json", "utf8")) as Node[];
let added = 0;
await tx(async (q) => {
  const levels = new Map((await q("SELECT id, name FROM levels")).map((l: Row) => [l.name, l.id]));
  const add = async (n: Node, parent: string, sort: number) => {
    let [u] = await q("SELECT id FROM units WHERE parent_id = $1 AND lower(name) = lower($2) AND archived_at IS NULL", [parent, n.name]);
    if (!u) { [u] = await q("INSERT INTO units (level_id, parent_id, name, sort) VALUES ($1,$2,$3,$4) RETURNING id", [levels.get(n.level), parent, n.name, sort]); added++; }
    for (const [i, c] of (n.children ?? []).entries()) await add(c, u.id, i);
  };
  const [root] = await q("SELECT id FROM units WHERE parent_id IS NULL");
  for (const [i, n] of tree.entries()) await add(n, root.id, i);
});
console.log(`added ${added} units`);
await pool.end();
