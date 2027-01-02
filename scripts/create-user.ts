import "./env";
// npm run user:create -- "Name" 0241234567 Admin
import { hashPassword, tempPassword } from "../src/server/auth";
import { audit, pool, tx } from "../src/server/db";
import { ghanaPhone } from "../src/shared/rules";

// Staff for part of the church only: add the unit names, as in "Group 1, Group 2".
const [name, rawPhone, role, only] = process.argv.slice(2);
const phone = ghanaPhone(rawPhone ?? "");
if (!name || !phone || !role) { console.error('Usage: npm run user:create -- "Name" 0241234567 Admin|Pastor|Staff|External|Support ["Group 1, Group 2"]'); process.exit(1); }
const password = tempPassword();
const username = await tx(async (q) => {
  const [r] = await q("SELECT id FROM roles WHERE lower(name) = lower($1)", [role]);
  if (!r) throw new Error(`There is no role called ${role}`);
  const names = only?.split(",").map((n) => n.trim()).filter(Boolean) ?? [], ids: string[] = [];
  for (const n of names) {
    const found = await q("SELECT id FROM units WHERE lower(name) = lower($1) AND archived_at IS NULL", [n]);
    if (found.length !== 1) throw new Error(found.length ? `More than one unit is called ${n}` : `There is no unit called ${n}`);
    ids.push(found[0].id);
  }
  const [u] = await q("INSERT INTO users (name, phone, role_id, password_hash, unit_ids) VALUES ($1,$2,$3,$4,$5) RETURNING id, username", [name, phone, r.id, await hashPassword(password), ids.length ? ids : null]);
  await audit(q, "Server command", "user.create", "user", u.id, { name, role, units: names });
  return u.username as string;
});
console.log(`${name} can sign in with ${username} and the password ${password}\nThey choose their own password after signing in.`);
await pool.end();
