import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { enter, limit, noteSignIn, samePassword, type Ctx } from "./auth";
import { audit, Oops, query, tx } from "./db";

/** A passkey belongs to one website address, so a copy of Docket at another address can't use it. */
const site = () => { const u = new URL(process.env.APP_URL || "http://localhost:3000"); return { origin: u.origin, rpID: u.hostname }; };
const MINUTES = 15;

const keysOf = (userId: string) => query<{ id: string; transports: string[] }>("SELECT credential_id id, transports FROM passkeys WHERE user_id = $1", [userId]);

// Signing in ------------------------------------------------------------------
/** Step 2 for an account with passkeys: what the device must sign. */
export async function askPasskey(challenge: string) {
  const [c] = await query("SELECT user_id FROM login_challenges WHERE id = $1 AND user_id IS NOT NULL AND used_at IS NULL AND expires_at > now()", [challenge]);
  if (!c) throw new Oops(410, "This sign-in has expired. Start again.");
  const options = await generateAuthenticationOptions({ rpID: site().rpID, allowCredentials: await keysOf(c.user_id), userVerification: "required", timeout: 120_000 });
  await query("UPDATE login_challenges SET passkey_challenge = $2 WHERE id = $1", [challenge, options.challenge]);
  return options;
}
/** Step 3: what it signed. Returns a session token for the cookie. */
export async function checkPasskey(challenge: string, response: AuthenticationResponseJSON, device: string | null = null) {
  // Taken away as it is read, so each question can be answered once.
  const [c] = await query(
    `UPDATE login_challenges c SET passkey_challenge = NULL FROM (SELECT id, passkey_challenge asked FROM login_challenges WHERE id = $1 FOR UPDATE) o
     WHERE c.id = o.id AND o.asked IS NOT NULL AND c.used_at IS NULL AND c.expires_at > now() RETURNING c.*, o.asked`, [challenge]);
  if (!c) throw new Oops(410, "This sign-in has expired. Start again.");
  const [k] = await query("SELECT p.* FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = $1 AND p.user_id = $2 AND u.active", [response.id, c.user_id]);
  const done = k && (await verifyAuthenticationResponse({
    response, expectedChallenge: c.asked, expectedOrigin: site().origin, expectedRPID: site().rpID, requireUserVerification: true,
    credential: { id: k.credential_id, publicKey: new Uint8Array(k.public_key), counter: Number(k.counter), transports: k.transports },
  }).catch((e) => { console.error("passkey", (e as Error).message); return null; }));
  if (!done?.verified) {
    await noteSignIn(query, c, "auth.passkey", device);
    throw new Oops(401, "That passkey didn't work. Try again.");
  }
  return enter(c, device, (q) => q("UPDATE passkeys SET counter = $2, used_at = now() WHERE id = $1", [k.id, done.authenticationInfo.newCounter]));
}

// Looking after them ----------------------------------------------------------
const office = (ctx: Ctx) => { if (ctx.kind !== "user") throw new Oops(403, "Passkeys are for office accounts."); };
/** An unlocked computer left on a desk isn't enough to change how somebody signs in: a fresh sign-in or the password is. */
async function prove(ctx: Ctx, password?: string) {
  office(ctx);
  if (!password) {
    const [s] = await query("SELECT 1 FROM sessions WHERE token_hash = $1 AND created_at > now() - make_interval(mins => $2)", [ctx.tokenHash, MINUTES]);
    if (!s) throw new Oops(403, "Enter your password to go on.", { code: "password" });
    return;
  }
  const undo = await limit(`prove:${ctx.id}`, 10, 15);
  if (!(await samePassword(ctx.id, password))) throw new Oops(400, "Wrong password.", { code: "password" });
  await undo();
}
export const myPasskeys = (ctx: Ctx) => { office(ctx); return query('SELECT id, name, created_at "addedAt", used_at "usedAt" FROM passkeys WHERE user_id = $1 ORDER BY created_at', [ctx.id]); };

export async function newPasskey(ctx: Ctx, password?: string) {
  await prove(ctx, password);
  const mine = await keysOf(ctx.id);
  if (mine.length >= 10) throw new Oops(409, "You have 10 passkeys. Remove one first.");
  const options = await generateRegistrationOptions({
    rpName: "Docket", rpID: site().rpID, userName: (await query("SELECT username FROM users WHERE id = $1", [ctx.id]))[0].username, userDisplayName: ctx.name, userID: new TextEncoder().encode(ctx.id), timeout: 120_000,
    excludeCredentials: mine, authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  await query("UPDATE sessions SET passkey_challenge = $2, passkey_asked_at = now() WHERE token_hash = $1", [ctx.tokenHash, options.challenge]);
  return options;
}
export async function keepPasskey(ctx: Ctx, response: RegistrationResponseJSON, device: string | null) {
  office(ctx);
  const [s] = await query(
    `UPDATE sessions s SET passkey_challenge = NULL FROM (SELECT token_hash, passkey_challenge asked FROM sessions WHERE token_hash = $1 FOR UPDATE) o
     WHERE s.token_hash = o.token_hash AND o.asked IS NOT NULL AND s.passkey_asked_at > now() - interval '5 minutes' RETURNING o.asked`, [ctx.tokenHash]);
  if (!s) throw new Oops(410, "That took too long. Try again.");
  const r = await verifyRegistrationResponse({ response, expectedChallenge: s.asked, expectedOrigin: site().origin, expectedRPID: site().rpID, requireUserVerification: true })
    .catch((e) => { console.error("new passkey", (e as Error).message); return null; });
  if (!r?.verified) throw new Oops(400, "The passkey couldn't be added. Try again.");
  const k = r.registrationInfo.credential, name = device ?? "Passkey";
  await tx(async (q) => {
    await q("INSERT INTO passkeys (user_id, credential_id, public_key, counter, transports, name) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.id, k.id, Buffer.from(k.publicKey), k.counter, k.transports ?? [], name]);
    await audit(q, ctx.actor, "passkey.add", "user", ctx.id, { name });
  });
  return {};
}
export async function dropPasskey(ctx: Ctx, id: string, password?: string) {
  await prove(ctx, password);
  await tx(async (q) => {
    const [k] = await q("DELETE FROM passkeys WHERE id = $1 AND user_id = $2 RETURNING name", [id, ctx.id]);
    if (!k) throw new Oops(404, "This passkey was already removed.");
    await audit(q, ctx.actor, "passkey.remove", "user", ctx.id, { name: k.name });
  });
  return {};
}
