import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { hashPassword, startLogin, sendCode, verifyCode } from "@/server/auth";
import { handle } from "@/server/api";
import { pool, query, type Row } from "@/server/db";

export async function fresh() {
  const [{ db }] = await query("SELECT current_database() db");
  if (!/test/.test(db)) throw new Error("Refusing to wipe a database that isn't a test one");
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  for (const f of (await readdir("db/migrations")).sort()) await pool.query(await readFile(`db/migrations/${f}`, "utf8"));
}
export const codeFor = async (phone: string) => {
  const line = (await readFile(process.env.SMS_LOG!, "utf8")).trim().split("\n").map((l) => JSON.parse(l)).filter((m) => m.phone === phone && /sign-in code/.test(m.text)).pop();
  return line.text.slice(0, 6) as string;
};
/** An office account's username, from its number. */
export const named = async (n: string) => (/^0\d{9}$/.test(n) ? (await query("SELECT username FROM users WHERE phone = $1", [n]))[0].username as string : n);
export async function signIn(username: string, password: string, phone: string, who = 0) {
  const s = await startLogin(await named(username), password, randomUUID());
  await sendCode(s.challenge, s.people[who].id);
  return verifyCode(s.challenge, await codeFor(phone));
}
export function client(token?: string) {
  return async (method: string, path: string, body?: unknown): Promise<Row & { status: number }> => {
    const [p, qs] = path.split("?");
    const res = await handle(new Request(`http://localhost/api/v1/${path}`, { method, headers: { host: "localhost", "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p.split("/"), token);
    void qs;
    const data = await res.json();
    return Array.isArray(data) ? Object.assign(data, { status: res.status }) as never : { ...data, state: data.status, status: res.status };
  };
}
export async function user(name: string, phone: string, role: string) {
  const [u] = await query("INSERT INTO users (name, phone, role_id, password_hash, must_change) SELECT $1,$2,id,$4,false FROM roles WHERE name=$3 RETURNING id", [name, phone, role, await hashPassword("password1")]);
  return { id: u.id as string, api: client(await signIn(phone, "password1", phone)) };
}
export const level = async (name: string) => (await query("SELECT id FROM levels WHERE name=$1", [name]))[0].id as string;
export const root = async () => (await query("SELECT id FROM units WHERE parent_id IS NULL"))[0].id as string;
/** Creates a unit with a leader who has chosen their own password. */
export async function unit(api: ReturnType<typeof client>, parentId: string, lvl: string, name: string, leader: { name: string; phone: string }) {
  const r = await api("POST", "units", { parentId, levelId: await level(lvl), name, leader, text: false });
  if (r.status !== 200) throw new Error(r.error);
  const token = await signIn(r.login.username, r.login.password, leader.phone);
  await client(token)("POST", "auth/password", { password: "password1" });
  return { id: r.id as string, login: r.login as { username: string; password: string }, api: client(token), token };
}
export const report = (o: Partial<Row> = {}) => ({ submissionId: randomUUID(), baseVersion: 0, finishedAt: new Date().toISOString(), marks: [], newPeople: [], visitors: [], ...o });
/** Pretends the clock moved: shifts one obligation's times into the past, with the app healthy throughout. */
export async function expire(id: string, minutesAgo = 1) {
  await query("UPDATE obligations SET due_at = now() - make_interval(mins => $2) WHERE id=$1", [id, minutesAgo]);
  await query("INSERT INTO heartbeats SELECT generate_series(date_trunc('minute', now()) - interval '4 hours', now(), interval '1 minute') ON CONFLICT DO NOTHING");
}
