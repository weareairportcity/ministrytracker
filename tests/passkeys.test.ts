import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sendCode, startLogin, verifyCode } from "@/server/auth";
import { pool, query } from "@/server/db";
import { askPasskey, checkPasskey } from "@/server/passkeys";
import { client, codeFor, fresh, named, root, signIn, unit, user } from "./helpers";

/** A phone with a passkey, made by hand: just enough CBOR for a key with no attestation. */
function device(origin = "http://localhost", rpId = "localhost") {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }), id = randomBytes(32), b64 = (b: Buffer) => b.toString("base64url");
  let count = 0;
  const auth = (flags: number) => { const n = Buffer.alloc(4); n.writeUInt32BE(++count); return Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([flags]), n]); };
  const said = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const text = (s: string) => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);
  return {
    add(challenge: string, verified = true) {
      const cose = Buffer.concat([Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32]), Buffer.from(jwk.x!, "base64url"), Buffer.from([0x22, 0x58, 32]), Buffer.from(jwk.y!, "base64url")]);
      const data = Buffer.concat([auth(verified ? 0x45 : 0x41), Buffer.alloc(16), Buffer.from([0, 32]), id, cose]);
      const object = Buffer.concat([Buffer.from([0xa3]), text("fmt"), text("none"), text("attStmt"), Buffer.from([0xa0]), text("authData"), Buffer.from([0x58, data.length]), data]);
      return { id: b64(id), rawId: b64(id), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: b64(said("webauthn.create", challenge)), attestationObject: b64(object), transports: ["internal"] } };
    },
    sign(challenge: string, verified = true) {
      const data = auth(verified ? 5 : 1), client = said("webauthn.get", challenge);
      const signature = sign("sha256", Buffer.concat([data, createHash("sha256").update(client).digest()]), privateKey);
      return { id: b64(id), rawId: b64(id), type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: b64(client), authenticatorData: b64(data), signature: b64(signature) } } as never;
    },
  };
}
type U = Awaited<ReturnType<typeof user>>;
let admin: U, pastor: U;
const PHONE = "0240000401", phone = device();
const start = async () => startLogin(await named(PHONE), "password1", randomUUID());
beforeAll(async () => { await fresh(); admin = await user("Ada Admin", PHONE, "Admin"); pastor = await user("Pastor P", "0240000402", "Pastor"); });
afterAll(() => pool.end());

describe("how long a sign-in lasts", () => {
  it("ends an office sign-in after 7 days, however often it is used, and keeps a leader for 90", async () => {
    const f = await unit(admin.api, await root(), "Fellowship", "Empowered", { name: "Kojo Fel", phone: "0240000410" });
    const days = async (col: string) => (await query(`SELECT round(extract(epoch FROM max(expires_at) - now()) / 86400)::int d FROM sessions WHERE ${col} IS NOT NULL`))[0].d;
    expect([await days("user_id"), await days("term_id")]).toEqual([7, 90]);
    await query("UPDATE sessions SET expires_at = now() + interval '3 days'");
    await admin.api("GET", "bundle"); await pastor.api("GET", "bundle"); await f.api("GET", "bundle");
    expect([await days("user_id"), await days("term_id")]).toEqual([3, 90]);
  });
});

describe("passkeys", () => {
  it("are asked of those who hold the keys to the church, and not for leaders", async () => {
    expect((await admin.api("GET", "bundle")).me.askPasskey).toBe(true);
    expect((await pastor.api("GET", "bundle")).me.askPasskey).toBe(true);
    const staff = await user("Sam Staff", "0240000403", "External");
    expect((await staff.api("GET", "bundle")).me.askPasskey).toBe(false);
    const leader = client(await signIn("empowered", "password1", "0240000410"));
    expect((await leader("POST", "passkeys/new", {})).status).toBe(403);
  });
  it("need a fresh sign-in or the password to add", async () => {
    await query("UPDATE sessions SET created_at = now() - interval '1 hour' WHERE user_id = $1", [admin.id]);
    expect(await admin.api("POST", "passkeys/new", {})).toMatchObject({ status: 403, code: "password" });
    expect(await admin.api("POST", "passkeys/new", { password: "nope" })).toMatchObject({ status: 400 });
    const o = await admin.api("POST", "passkeys/new", { password: "password1" });
    expect(o.status).toBe(200);
    // Made for another site, or without a fingerprint or PIN: refused, and the question is used up each time.
    expect((await admin.api("POST", "passkeys", { response: device("https://docket.example").add(o.challenge) })).status).toBe(400);
    expect((await admin.api("POST", "passkeys", { response: phone.add(o.challenge) })).status).toBe(410);
    const o2 = await admin.api("POST", "passkeys/new", { password: "password1" });
    expect((await admin.api("POST", "passkeys", { response: phone.add(o2.challenge, false) })).status).toBe(400);
    const o3 = await admin.api("POST", "passkeys/new", { password: "password1" });
    expect((await admin.api("POST", "passkeys", { response: phone.add(o3.challenge) })).status).toBe(200);
    expect((await admin.api("GET", "bundle")).me.askPasskey).toBe(false);
  });
  it("open the account in place of a code, once for each question", async () => {
    const s = await start();
    expect(s.passkey).toBe(true);
    const { challenge } = await askPasskey(s.challenge), answer = phone.sign(challenge);
    expect((await client(await checkPasskey(s.challenge, answer))("GET", "bundle")).status).toBe(200);
    await expect(checkPasskey(s.challenge, answer)).rejects.toThrow("expired");
    const again = await start();
    await askPasskey(again.challenge);
    await expect(checkPasskey(again.challenge, answer)).rejects.toThrow("didn't work");
  });
  it("refuse another person's key, another site, and a device that didn't check who it was", async () => {
    for (const bad of [(c: string) => device().sign(c), (c: string) => phone.sign(c, false)]) {
      const s = await start();
      await expect(checkPasskey(s.challenge, bad((await askPasskey(s.challenge)).challenge))).rejects.toThrow("didn't work");
    }
    const other = await startLogin(await named("0240000402"), "password1", randomUUID());
    await expect(checkPasskey(other.challenge, phone.sign((await askPasskey(other.challenge)).challenge))).rejects.toThrow("didn't work");
  });
  it("close the SMS door, even for a code sent before", async () => {
    const s = await start();
    await expect(sendCode(s.challenge, admin.id)).rejects.toThrow("passkey");
    const [k] = await query("DELETE FROM passkeys WHERE user_id = $1 RETURNING *", [admin.id]);
    const early = await start();
    await sendCode(early.challenge, admin.id);
    await query("INSERT INTO passkeys (id, user_id, credential_id, public_key, counter, transports, name) VALUES ($1,$2,$3,$4,$5,$6,$7)", [k.id, k.user_id, k.credential_id, k.public_key, k.counter, k.transports, k.name]);
    await expect(verifyCode(early.challenge, await codeFor(PHONE))).rejects.toThrow("passkey");
  });
  it("can be removed by their owner, or by someone allowed to manage that account", async () => {
    const [mine] = await admin.api("GET", "passkeys") as never as { id: string }[];
    expect((await pastor.api("POST", `passkeys/${mine.id}/remove`, {})).status).toBe(404);
    expect((await admin.api("PATCH", `accounts/users/${admin.id}`, { removePasskeys: true })).status).toBe(400);
    expect((await admin.api("PATCH", `accounts/users/${pastor.id}`, { removePasskeys: true })).status).toBe(403); // an admin can't weaken the Pastor's account
    expect((await pastor.api("PATCH", `accounts/users/${admin.id}`, { removePasskeys: true })).status).toBe(200);
    expect((await admin.api("GET", "bundle")).status).toBe(401);
    expect((await start()).passkey).toBe(false);
    expect((await client(await signIn(PHONE, "password1", PHONE))("GET", "passkeys"))).toHaveLength(0);
  });
});
