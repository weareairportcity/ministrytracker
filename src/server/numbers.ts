import { needManage, type Ctx } from "./auth";
import { audit, Oops, type Q, type Row } from "./db";
import { sameName } from "./reports";

/** On one phone, "Rena Aba Johnson" and "Sis Aba Johnson" are one person. A husband and wife share only one name. */
const alike = (a: string, b: string) => sameName(a, b) || a.toLowerCase().split(/\s+/).filter((w) => w.length > 1 && b.toLowerCase().split(/\s+/).includes(w)).length > 1;

/**
 * Changes somebody's number in every place it is kept: as a member, a leader, an assistant and in the office.
 * Sign-in codes follow the number, so whoever changes it must be allowed to for every unit the person leads or
 * helps in. All their devices are signed out: the next sign-in proves the new number is theirs.
 */
export async function changeNumber(q: Q, ctx: Ctx, who: { name: string; phone: string; code: string; personId?: string }, next: string, /** Whether this account may change that office account. */ office: (userId: string) => Promise<boolean>) {
  if (next === who.phone) return { signedOut: false, officeKept: false };
  const same = (r: Row) => r.code === who.code || alike(r.name, who.name);
  const terms = (await q("SELECT t.id, t.unit_id, t.role, t.name, t.code, t.person_id, u.name unit FROM leadership_terms t JOIN units u ON u.id=t.unit_id WHERE t.ended_at IS NULL AND (t.phone=$1 OR t.person_id=$2) ORDER BY t.role DESC, u.name FOR UPDATE OF t", [who.phone, who.personId ?? null]))
    .filter((t) => same(t) || (who.personId && t.person_id === who.personId));
  const me = ctx.kind === "leader" && terms.some((t) => t.id === ctx.id);
  if (!me && !ctx.perms.has("accounts.manage")) for (const t of terms) {
    // A unit's leader looks after its assistants. Its assistants look after neither each other nor the leader.
    if (t.role === "assistant" && ctx.units.some((u) => u.id === t.unit_id && u.role === "leader")) continue;
    await needManage(q, ctx, t.unit_id).catch((e) => { throw e instanceof Oops ? new Oops(403, t.role === "leader" ? `${t.name} leads ${t.unit}. Only someone above them can change their number.` : `${t.name} is an assistant in ${t.unit}. Only its leader or someone above can change their number.`) : e; });
  }
  const ids = terms.map((t) => t.id);
  if (ids.length) {
    // Two leaders on one number would open each other's units.
    const [taken] = (await q("SELECT t.name, u.name unit, t.unit_id FROM leadership_terms t JOIN units u ON u.id=t.unit_id WHERE t.ended_at IS NULL AND t.phone=$1 AND NOT t.id = ANY($2)", [next, ids]))
      .filter((t) => !alike(t.name, who.name) || terms.some((x) => x.unit_id === t.unit_id));
    if (taken) throw new Oops(409, "Another leader or assistant already uses that number.");
    await q("UPDATE leadership_terms SET phone=$2 WHERE id = ANY($1)", [ids, next]);
    await q("DELETE FROM sessions WHERE term_id = ANY($1)", [ids]);
  }
  const people = (await q("SELECT id, name, code FROM people WHERE archived_at IS NULL AND (phone=$1 OR id=$2)", [who.phone, who.personId ?? null])).filter((p) => same(p) || p.id === who.personId);
  await q("UPDATE people SET phone=$2 WHERE id = ANY($1)", [people.map((p) => p.id), next]);
  let officeKept = false;
  for (const u of (await q("SELECT id, name, code FROM users WHERE active AND phone=$1", [who.phone])).filter(same)) {
    if (!(await office(u.id))) { officeKept = true; continue; }
    if ((await q("SELECT 1 FROM users WHERE phone=$1", [next])).length) throw new Oops(409, "Another office account already uses that number.");
    await q("UPDATE users SET phone=$2 WHERE id=$1", [u.id, next]);
    await q("DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2", [u.id, ctx.tokenHash]);
  }
  await audit(q, ctx.actor, "person.number", "person", who.personId ?? people[0]?.id ?? null, { name: who.name });
  return { signedOut: ids.length > 0, officeKept };
}
