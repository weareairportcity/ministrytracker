import { appendFile } from "node:fs/promises";
import { sendNotification } from "web-push";
import { laterTime } from "@/shared/rules";
import { query, type Row } from "./db";

/** PUSH_MODE=log writes alerts to PUSH_LOG instead of sending them (tests). */
const logged = () => process.env.PUSH_MODE === "log";
/** The public half of the key, which a phone needs before it can ask for alerts. Null when alerts are not set up. */
export const pushKey = () => (process.env.VAPID_PUBLIC_KEY && (logged() || process.env.VAPID_PRIVATE_KEY) ? process.env.VAPID_PUBLIC_KEY : null);

/** Phones name the address we send to, so only the browsers' own push services are allowed. */
const SERVICES = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export const goodEndpoint = (s: string) => { const u = URL.canParse(s) ? new URL(s) : null; return Boolean(u && u.protocol === "https:" && !u.port && SERVICES.test(u.hostname)); };

type Sub = { endpoint: string; p256dh: string; auth: string };
async function send(s: Sub, payload: object) {
  if (logged()) return void (await appendFile(process.env.PUSH_LOG || "data/push.log", JSON.stringify({ endpoint: s.endpoint, ...payload }) + "\n"));
  try {
    await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), {
      TTL: 4 * 3600, urgency: "high", timeout: 10_000,
      vapidDetails: { subject: process.env.APP_URL?.startsWith("https") ? process.env.APP_URL : "https://localhost", publicKey: process.env.VAPID_PUBLIC_KEY!, privateKey: process.env.VAPID_PRIVATE_KEY! },
    });
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    // The phone turned alerts off, or the app was removed.
    if (code === 404 || code === 410) await query("DELETE FROM push_subscriptions WHERE endpoint = $1", [s.endpoint]);
    else console.error("alert not sent", code ?? (e as Error).message);
  }
}

const ACT: Record<string, string> = { rem: "Open report", reopen: "Open report", details: "Add details", offering: "Check it", ask: "See it", publish: "Open week" };
async function payload(n: Row) {
  const [kind, about] = n.dedupe_key.split(":") as [string, string];
  const [o] = kind === "rem" ? await query("SELECT due_at FROM obligations WHERE id = $1", [about]) : [];
  return { id: n.id, tag: `${kind}:${about}`, title: n.title, body: n.body, link: n.link, act: n.link ? (ACT[kind] ?? null) : null, later: o ? (laterTime(o.due_at)?.label ?? null) : null };
}

/** Sends new notices to phones with alerts on. Each goes once: better to miss one than to ring twice. */
export async function sendPushes() {
  if (!pushKey()) return;
  const fresh = await query(`UPDATE notifications SET pushed_at = now() WHERE id IN (SELECT id FROM notifications WHERE pushed_at IS NULL ORDER BY id LIMIT 1000 FOR UPDATE SKIP LOCKED) RETURNING *, created_at > now() - interval '1 hour' AS recent`);
  const jobs: [Sub, object][] = [];
  for (const n of fresh.filter((n) => n.recent).sort((a, b) => a.id - b.id)) {
    const subs = await query<Sub>(
      `SELECT p.endpoint, p.p256dh, p.auth FROM push_subscriptions p JOIN sessions s ON s.token_hash = p.session_hash AND s.expires_at > now()
       LEFT JOIN leadership_terms t ON t.id = s.term_id AND t.ended_at IS NULL
       WHERE s.user_id = $1 OR t.phone IN (SELECT phone FROM leadership_terms WHERE unit_id = $2 AND ended_at IS NULL)`, [n.user_id, n.unit_id]);
    if (subs.length) { const body = await payload(n); for (const s of subs) jobs.push([s, body]); }
  }
  // "Remind me at 10pm", unless the report has gone in since.
  for (const l of await query("DELETE FROM push_later WHERE at <= now() RETURNING *")) {
    const [n] = await query(`SELECT n.* FROM notifications n WHERE n.id = $1 AND EXISTS (SELECT 1 FROM obligations o WHERE o.id::text = split_part(n.dedupe_key, ':', 2) AND o.status = 'expected' AND NOT o.optional AND o.due_at > now())`, [l.notification_id]);
    const subs = n ? await query<Sub>("SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE session_hash = $1", [l.session_hash]) : [];
    if (subs.length) { const body = { ...(await payload(n)), later: null }; for (const s of subs) jobs.push([s, body]); }
  }
  for (let i = 0; i < jobs.length; i += 25) await Promise.all(jobs.slice(i, i + 25).map(([s, body]) => send(s, body)));
}
