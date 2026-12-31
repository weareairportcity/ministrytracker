import "./env";
// npm run user:create -- "Name" 0241234567 Admin
import { hashPassword, tempPassword } from "../src/server/auth";
import { audit, pool, tx } from "../src/server/db";
import { ghanaPhone } from "../src/shared/rules";

const [name, rawPhone, role] = process.argv.slice(2);
const phone = ghanaPhone(rawPhone ?? "");
if (!name || !phone || !role) { console.error('Usage: npm run user:create -- "Name" 0241234567 Admin|Pastor|Staff|External'); process.exit(1); }
const password = tempPassword();
await tx(async (q) => {
  const [r] = await q("SELECT id FROM roles WHERE lower(name) = lower($1)", [role]);
  if (!r) throw new Error(`There is no role called ${role}`);
  const [u] = await q("INSERT INTO users (name, phone, role_id, password_hash) VALUES ($1,$2,$3,$4) RETURNING id", [name, phone, r.id, await hashPassword(password)]);
  await audit(q, "Server command", "user.create", "user", u.id, { name, role });
});
console.log(`${name} can sign in with ${phone} and the password ${password}\nThey choose their own password after signing in.`);
await pool.end();
