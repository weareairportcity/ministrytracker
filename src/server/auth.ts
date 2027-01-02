import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { Permission } from "@/shared/rules";
import { CHURCH_WIDE } from "@/shared/rules";
import { audit, Oops, query, tx, type Q, type Row } from "./db";
import { text } from "./sms";

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await kdf(p.normalize("NFKC"), salt, 64)).toString("hex")}`;
}
async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await kdf(p.normalize("NFKC"), Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}
/** Whether this is the office account's own password. */
export const samePassword = async (userId: string, p: string) => { const [u] = await query("SELECT password_hash FROM users WHERE id = $1", [userId]); return Boolean(u) && checkPassword(p, u.password_hash); };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alikes: it gets read out and typed
export const tempPassword = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

/** What a passkey signed, as the browser sends it. Checked properly by the passkey library. */
export const signed = z.looseObject({ id: z.string().min(1).max(1400), rawId: z.string().max(1400), type: z.literal("public-key"), response: z.record(z.string(), z.unknown()) });

export type LedUnit = { id: string; code: string; name: string; level: string; role: "leader" | "assistant"; termId: string };
export type Ctx = {
  kind: "user" | "leader";
  id: string; // users.id or leadership_terms.id
  code: string; // the person's church ID
  name: string;
  phone: string;
  actor: string;
  perms: Set<Permission>;
  roleName: string;
  units: LedUnit[]; // what a leader leads; empty for staff
  scope: string[] | null; // the units an office account looks after; null is the whole church
  mustChange: boolean;
  tokenHash: string;
};

/**
 * Counts a try under a key; refuses past the limit. In its own transaction, so it still counts if the
 * caller fails, and locked, so tries sent together can't slip past. Returns a way to take the try back.
 */
export async function limit(key: string, max: number, minutes: number) {
  const at = await tx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
    const [{ n }] = await q("SELECT count(*)::int n FROM rate_hits WHERE key = $1 AND at > now() - make_interval(mins => $2)", [key, minutes]);
    if (n >= max) throw new Oops(429, "Too many tries. Wait a few minutes and try again.");
    return (await q("INSERT INTO rate_hits (key, at) VALUES ($1, clock_timestamp()) RETURNING at::text", [key]))[0].at as string;
  });
  return () => query("DELETE FROM rate_hits WHERE key = $1 AND at = $2::timestamptz", [key, at]);
}

/** Once an office account has a passkey, an SMS code no longer opens it: a stolen SIM would get round the passkey. */
const hasPasskey = async (userId: string) => (await query("SELECT 1 FROM passkeys WHERE user_id = $1 LIMIT 1", [userId])).length > 0;
const mask = (p: string) => `${p.slice(0, 3)} ••• ••${p.slice(-2)}`;
let dummy: Promise<string> | undefined;

/** Step 1: username and password. Returns who a code can go to. */
export async function startLogin(username: string, password: string, ip: string) {
  const name = username.trim().toLowerCase();
  // Only wrong passwords count: a whole congregation may share one connection. The tight limit is per
  // connection, so a stranger guessing at a cell's login can't keep its leader out.
  const undo = [await limit(`ip:${ip}`, 60, 15), await limit(`login:${name}:${ip}`, 10, 15), await limit(`login:${name}`, 100, 15)];
  const [user] = await query("SELECT u.id, u.name, u.phone, u.password_hash, r.name role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.username = $1 AND u.active", [name]);
  const [unit] = user ? [] : await query("SELECT a.unit_id, a.password_hash, u.name FROM unit_accounts a JOIN units u ON u.id = a.unit_id WHERE a.username = $1 AND u.archived_at IS NULL", [name]);
  const main = await checkPassword(password, (user ?? unit)?.password_hash ?? (await (dummy ??= hashPassword("no such account"))));
  // An assistant's own password opens only their name. The unit's opens its leader, and any assistant who has none of their own yet.
  const terms = unit ? await query("SELECT id, name, role, phone, password_hash FROM leadership_terms WHERE unit_id = $1 AND phone IS NOT NULL AND ended_at IS NULL ORDER BY role DESC, started_at", [unit.unit_id]) : [];
  const fits = await Promise.all(terms.map((t) => (t.password_hash ? checkPassword(password, t.password_hash) : main)));
  const mine = terms.filter((_, i) => fits[i]), ok = main || mine.length > 0;
  if (!ok || !(user ?? unit)) {
    // Noted only for real accounts: what was typed for any other name may be a password in the wrong box.
    if (user ?? unit) {
      const [{ n }] = await query("SELECT count(*)::int n FROM rate_hits WHERE key = $1 AND at > now() - interval '15 minutes'", [`login:${name}:${ip}`]);
      await audit(query, user ? `${user.name} (${user.role})` : `${unit.name} (Unit login)`, n >= 10 ? "auth.blocked" : "auth.wrong", user ? "user" : "unit", user?.id ?? unit.unit_id);
    }
    throw new Oops(401, "Wrong username or password.");
  }
  for (const u of undo) await u();
  const [c] = await query("INSERT INTO login_challenges (user_id, unit_id, people) VALUES ($1,$2,$3) RETURNING id", [user?.id ?? null, unit?.unit_id ?? null, unit ? mine.map((t) => t.id) : null]);
  const people = user
    ? [{ id: user.id, name: user.name, role: "", phone: mask(user.phone) }]
    : mine.map((t) => ({ id: t.id, name: t.name, role: t.role, phone: mask(t.phone) }));
  if (!people.length) throw new Oops(409, "This login has no leader yet. Ask the leader above you to add one.");
  return { challenge: c.id as string, people, passkey: Boolean(user) && (await hasPasskey(user.id)) };
}

/** Step 2: text a code to the person chosen. */
export async function sendCode(challenge: string, personId: string) {
  const [c] = await query("SELECT * FROM login_challenges WHERE id = $1 AND used_at IS NULL AND expires_at > now()", [challenge]);
  if (!c) throw new Oops(410, "This sign-in has expired. Start again.");
  if (c.user_id && (await hasPasskey(c.user_id))) throw new Oops(409, "This account signs in with a passkey.");
  const [p] = c.user_id
    ? await query("SELECT phone FROM users WHERE id = $1 AND id = $2 AND active", [c.user_id, personId])
    : await query("SELECT phone FROM leadership_terms WHERE id = $1 AND unit_id = $2 AND phone IS NOT NULL AND ended_at IS NULL AND ($3::uuid[] IS NULL OR id = ANY($3))", [personId, c.unit_id, c.people]);
  if (!p) throw new Oops(404, "Choose who you are from the list.");
  if (c.sends >= 3) throw new Oops(429, "Three codes were already sent. Start again in a few minutes.");
  await limit(`code:${p.phone}`, 6, 60);
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  const [took] = await query("UPDATE login_challenges SET code_hash = $2, term_id = $3, sends = sends + 1, attempts = 0, code_expires_at = now() + interval '10 minutes' WHERE id = $1 AND sends < 3 AND used_at IS NULL RETURNING id", [challenge, sha(challenge + code), c.user_id ? null : personId]);
  if (!took) throw new Oops(429, "Three codes were already sent. Start again in a few minutes.");
  try {
    await text(p.phone, "code", `${code} is your Docket sign-in code. It works for 10 minutes. Don't share it with anyone.`);
  } catch (e) {
    console.error("sign-in code", (e as Error).message);
    throw new Oops(502, "The code couldn't be sent. Try again in a moment.");
  }
  return { phone: mask(p.phone) };
}

/** The kind of phone or computer, from what the browser says about itself. */
export const deviceOf = (ua: string | null) => (!ua ? null : /iPhone|iPod/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet") : /Windows|Macintosh|Linux|CrOS/.test(ua) ? "Computer" : null);

/** Step 3: the code. Returns a session token for the cookie. */
export async function verifyCode(challenge: string, code: string, device: string | null = null) {
  // Counted first, in its own statement, so parallel guesses can't share one attempt.
  const [c] = await query("UPDATE login_challenges SET attempts = attempts + 1 WHERE id = $1 AND used_at IS NULL AND code_hash IS NOT NULL AND code_expires_at > now() AND attempts < 5 RETURNING *", [challenge]);
  if (!c) throw new Oops(410, "This code has expired. Send a new one.");
  if (c.user_id && (await hasPasskey(c.user_id))) throw new Oops(409, "This account signs in with a passkey.");
  if (c.code_hash !== sha(challenge + code.trim())) {
    await noteSignIn(query, c, "auth.code", device);
    throw new Oops(401, c.attempts >= 5 ? "Wrong code too many times. Send a new one." : "Wrong code. Check your SMS.");
  }
  return enter(c, device);
}

/** Writes down a sign-in, or one that failed. */
export async function noteSignIn(q: Q, c: Row, action: string, device: string | null) {
  const [who] = c.user_id ? await q("SELECT u.name, r.name place FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1", [c.user_id]) : await q("SELECT t.name, u.name place FROM leadership_terms t JOIN units u ON u.id = t.unit_id WHERE t.id = $1", [c.term_id]);
  await audit(q, `${who.name} (${who.place})`, action, c.user_id ? "user" : "leader", c.user_id ?? c.term_id, { device });
}
/** The last step, once the code or passkey is right. Office accounts reach the whole church, so theirs ends after 7 days; a leader's lasts 90 from the last visit. */
export async function enter(c: Row, device: string | null, also?: (q: Q) => Promise<unknown>) {
  const token = randomBytes(32).toString("base64url");
  await tx(async (q) => {
    const [won] = await q("UPDATE login_challenges SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id", [c.id]);
    if (!won) throw new Oops(410, "This sign-in was already used. Start again.");
    await q("INSERT INTO sessions (token_hash, user_id, term_id, device, seen_at, expires_at) VALUES ($1,$2,$3,$4, now(), now() + make_interval(days => $5))", [sha(token), c.user_id, c.user_id ? null : c.term_id, device, c.user_id ? 7 : 90]);
    await also?.(q);
    await noteSignIn(q, c, "auth.in", device);
  });
  return token;
}

export async function readSession(token: string | undefined): Promise<Ctx | null> {
  if (!token) return null;
  const tokenHash = sha(token);
  const [s] = await query(
    `SELECT s.user_id, s.term_id, COALESCE(u.code, t.code) code, u.name uname, u.phone uphone, u.must_change, u.unit_ids, r.name role, r.permissions, t.name tname, t.phone tphone, CASE WHEN t.password_hash IS NULL THEN a.must_change ELSE t.must_change END unit_must
     FROM sessions s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN roles r ON r.id = u.role_id
     LEFT JOIN leadership_terms t ON t.id = s.term_id LEFT JOIN unit_accounts a ON a.unit_id = t.unit_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND (u.active OR (t.id IS NOT NULL AND t.ended_at IS NULL))`, [tokenHash]);
  if (!s) return null;
  if (s.user_id) return { kind: "user", id: s.user_id, code: s.code, name: s.uname, phone: s.uphone, actor: `${s.uname} (${s.role})`, perms: new Set((s.permissions as Permission[]).filter((p) => !s.unit_ids || !CHURCH_WIDE.includes(p))), roleName: s.role, units: [], scope: s.unit_ids, mustChange: s.must_change, tokenHash };
  // One person can lead at several levels: the code proved the phone, so every unit led from it opens.
  const units = await query<LedUnit>(
    `SELECT u.id, u.code, u.name, l.name level, t.role, t.id "termId" FROM leadership_terms t JOIN units u ON u.id = t.unit_id JOIN levels l ON l.id = u.level_id
     WHERE t.phone = $1 AND t.ended_at IS NULL AND u.archived_at IS NULL ORDER BY (t.id = $2) DESC, l.rank`, [s.tphone, s.term_id]);
  return { kind: "leader", id: s.term_id, code: s.code, name: s.tname, phone: s.tphone, actor: `${s.tname} (${units[0]?.name ?? "leader"})`, perms: new Set(), roleName: "Leader", units, scope: null, mustChange: s.unit_must ?? false, tokenHash };
}

export async function changePassword(ctx: Ctx, password: string) {
  if (password.length < 8) throw new Oops(400, "Use at least 8 characters.");
  const hash = await hashPassword(password);
  if (ctx.kind === "user") {
    await query("UPDATE users SET password_hash = $2, must_change = false WHERE id = $1", [ctx.id, hash]);
    await query("DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2", [ctx.id, ctx.tokenHash]);
  } else if (!(await query("UPDATE leadership_terms SET password_hash = $2, must_change = false WHERE id = $1 AND password_hash IS NOT NULL RETURNING id", [ctx.id, hash])).length)
    // The unit's own password. Assistants with none of their own use it too, so the others stay signed in.
    await query("UPDATE unit_accounts SET password_hash = $2, must_change = false WHERE unit_id = (SELECT unit_id FROM leadership_terms WHERE id = $1)", [ctx.id, hash]);
}

// Who can see and change what -------------------------------------------------

export function need(ctx: Ctx, p: Permission) {
  if (!ctx.perms.has(p)) throw new Oops(403, "Your account can't do that.");
}
/** Whether the unit is in the part of the church this office account looks after. */
const inScope = async (q: Q, ctx: Ctx, unitId: string) => !ctx.scope || Boolean((await q("SELECT unit_path($1::uuid) && $2::uuid[] hit", [unitId, ctx.scope]))[0].hit);
/** Whether this account may see the unit. */
export const canView = async (q: Q, ctx: Ctx, unitId: string) => (ctx.perms.has("view.all") && (await inScope(q, ctx, unitId))) || below(q, ctx, unitId, false);
/** True if the unit is one this leader leads, or below one. */
async function below(q: Q, ctx: Ctx, unitId: string, strict: boolean) {
  if (!ctx.units.length) return false;
  const [r] = await q("SELECT unit_path($1::uuid) && $2::uuid[] AS hit, $1::uuid = ANY($2::uuid[]) AS own", [unitId, ctx.units.map((u) => u.id)]);
  if (!r.hit) return false;
  if (!strict || !r.own) return true;
  const [up] = await q("SELECT unit_path(parent_id) && $2::uuid[] AS hit FROM units WHERE id = $1", [unitId, ctx.units.map((u) => u.id)]);
  return Boolean(up?.hit);
}
export async function needView(q: Q, ctx: Ctx, unitId: string) {
  if (await canView(q, ctx, unitId)) return;
  throw new Oops(403, "That is outside the part of the church you look after.");
}
/** Managing a unit itself needs someone above it; `own` lets its own leader through too. */
export async function needManage(q: Q, ctx: Ctx, unitId: string, own = false, perm: Permission = "structure.manage") {
  if ((ctx.perms.has(perm) && (await inScope(q, ctx, unitId))) || (await below(q, ctx, unitId, !own))) return;
  throw new Oops(403, "Only someone above this unit can do that.");
}
