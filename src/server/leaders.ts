import { hashPassword, tempPassword } from "./auth";
import { audit, type Q } from "./db";
import { leaderAsMember, notify } from "./reports";

/** Gives a unit a new password, and a username if it has none. Returns them once: only the hash is kept. */
export async function issueLogin(q: Q, unitId: string, sms: boolean) {
  const [u] = await q("SELECT u.name, a.username, (SELECT phone FROM leadership_terms t WHERE t.unit_id=u.id AND role='leader' AND ended_at IS NULL) phone FROM units u LEFT JOIN unit_accounts a ON a.unit_id=u.id WHERE u.id=$1", [unitId]);
  let username = u.username as string | null;
  if (!username) {
    const base = u.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "").slice(0, 24) || "unit";
    for (let n = 1; !username; n++) { const t = n === 1 ? base : `${base}-${n}`; if (!(await q("SELECT 1 FROM unit_accounts WHERE username=$1 UNION ALL SELECT 1 FROM users WHERE username=$1", [t])).length) username = t; }
  }
  const password = tempPassword();
  await q("INSERT INTO unit_accounts (unit_id, username, password_hash) VALUES ($1,$2,$3) ON CONFLICT (unit_id) DO UPDATE SET password_hash=$3, must_change=true", [unitId, username, await hashPassword(password)]);
  if (sms && u.phone) await notify(q, { unitId, key: `login:${unitId}:${Date.now()}`, title: "Docket login", body: "Your new sign-in details were sent by text." });
  return { username, password, phone: u.phone as string | null, unit: u.name as string };
}
/** Gives one assistant a new password of their own. They use it with the unit's username. */
export async function issueAssistant(q: Q, termId: string) {
  const password = tempPassword();
  const [t] = await q(`UPDATE leadership_terms t SET password_hash=$2, must_change=true FROM units u JOIN unit_accounts a ON a.unit_id=u.id
    WHERE t.id=$1 AND u.id=t.unit_id AND t.role='assistant' AND t.phone IS NOT NULL AND t.ended_at IS NULL RETURNING t.name, t.phone, u.name unit, a.username`, [termId, await hashPassword(password)]);
  return t ? { username: t.username as string, password, phone: t.phone as string, unit: t.unit as string, name: t.name as string } : null;
}
/** Ends the old leader's term and starts the new one. Returns the old leader's term as an assistant, if they stay. */
export async function setLeader(q: Q, actor: string, unitId: string, l: { name: string; phone: string }, /** The old leader stays on as an assistant. */ keepOld = false) {
  const [old] = await q("UPDATE leadership_terms SET ended_at=now() WHERE unit_id=$1 AND role='leader' AND ended_at IS NULL RETURNING id, name, phone, person_id", [unitId]);
  // Sessions opened from the old leader's phone through any of their other units stay; this unit simply drops out of them.
  if (old) await q("DELETE FROM sessions WHERE term_id=$1", [old.id]);
  await q("UPDATE leadership_terms SET ended_at=now() WHERE unit_id=$1 AND phone=$2 AND ended_at IS NULL", [unitId, l.phone]);
  const member = await leaderAsMember(q, actor, unitId, l, old), name = member?.name ?? l.name;
  await q("INSERT INTO leadership_terms (unit_id, role, name, phone, person_id) VALUES ($1,'leader',$2,$3,$4)", [unitId, name, l.phone, member?.id ?? null]);
  const kept = keepOld && old && old.phone !== l.phone;
  const [stays] = kept ? await q("INSERT INTO leadership_terms (unit_id, role, name, phone) VALUES ($1,'assistant',$2,$3) RETURNING id", [unitId, old.name, old.phone]) : [];
  await audit(q, actor, "leader.change", "unit", unitId, { from: old?.name ?? null, to: name, ...(kept && { kept: true }) });
  return stays?.id as string | undefined;
}
