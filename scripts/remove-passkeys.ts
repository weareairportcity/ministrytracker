import "./env";
// npm run passkey:remove -- 0241234567
// For somebody who lost every device with their passkey, when nobody in the app can remove it for them.
// They then sign in with their password and an SMS code, and can add a new one.
import { audit, pool, tx } from "../src/server/db";
import { ghanaPhone } from "../src/shared/rules";

const phone = ghanaPhone(process.argv[2] ?? "");
if (!phone) { console.error("Usage: npm run passkey:remove -- 0241234567"); process.exit(1); }
const out = await tx(async (q) => {
  const [u] = await q("SELECT id, name FROM users WHERE phone = $1", [phone]);
  if (!u) throw new Error("No office account has that number");
  const gone = await q("DELETE FROM passkeys WHERE user_id = $1 RETURNING id", [u.id]);
  await q("DELETE FROM sessions WHERE user_id = $1", [u.id]);
  await audit(q, "Server command", "passkey.reset", "user", u.id, { name: u.name });
  return `${u.name}: ${gone.length} passkey(s) removed, and signed out everywhere.`;
});
console.log(out);
await pool.end();
