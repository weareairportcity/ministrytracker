import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

const SWAP: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "·": "-", "₵": "GHS " };
/** Plain GSM characters, so one curly quote doesn't double the cost. Names keep their base letters. */
const plain = (s: string) => [...s].map((c) => SWAP[c] ?? c).join("").normalize("NFD").replace(/\p{M}/gu, "").replace(/ɛ/g, "e").replace(/ɔ/g, "o").replace(/[^\n\x20-\x7e]/g, "");

/** mNotify stands in until Moolre approves the sender ID: SMS_PROVIDER=mnotify. Otherwise Moolre. */
const viaMnotify = () => process.env.SMS_PROVIDER === "mnotify";
const hasKey = () => Boolean(viaMnotify() ? process.env.MNOTIFY_API_KEY : process.env.MOOLRE_SMS_VASKEY);

/** Made-up numbers for test people: never texted. */
const isTest = (p: string) => p.startsWith("000");

/** Sends one text. Throws if it was not accepted. SMS_MODE=log writes to SMS_LOG (data/sms.log) instead (development and tests). */
export async function sendSms(phone: string, message: string) {
  const text = plain(message);
  if (process.env.SMS_MODE === "log" || (!hasKey() && process.env.NODE_ENV !== "production")) {
    const log = process.env.SMS_LOG || "data/sms.log";
    await mkdir(path.dirname(log), { recursive: true });
    await appendFile(log, JSON.stringify({ at: new Date().toISOString(), phone, text }) + "\n");
    return;
  }
  if (isTest(phone)) return;
  const sender = viaMnotify() ? process.env.MNOTIFY_SENDER_ID : process.env.MOOLRE_SENDER_ID;
  if (!sender) throw new Error("SMS is not set up");
  if (viaMnotify()) return void (await mnotify("sms/quick", { recipient: [`233${phone.slice(1)}`], sender, message: text, is_schedule: "false", schedule_date: "" }));
  await moolre("send", { type: 1, senderid: sender, messages: [{ recipient: phone, message: text, ref: randomUUID() }] });
}

/** SMS credit left. */
export const smsBalance = async () => (viaMnotify() ? (await mnotify("balance/sms")).balance : (await moolre("status", { type: 2 })).data?.balance);

async function mnotify(path: string, body?: object) {
  const key = process.env.MNOTIFY_API_KEY;
  if (!key) throw new Error("SMS is not set up");
  const res = await fetch(`https://api.mnotify.com/api/${path}?key=${encodeURIComponent(key)}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { status?: string; message?: string; balance?: number };
  if (!res.ok || data.status !== "success") throw new Error(`mNotify refused the text (${res.status}): ${data.message ?? "no reason given"}`);
  return data;
}

/** Moolre can answer HTTP 200 for a refusal, so `status` decides. The SMS key is not the payment key. */
async function moolre(path: "send" | "status", body: object) {
  const key = process.env.MOOLRE_SMS_VASKEY;
  if (!key) throw new Error("SMS is not set up");
  const res = await fetch(`${(process.env.MOOLRE_API_URL || "https://api.moolre.com").replace(/\/$/, "")}/open/sms/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-API-VASKEY": key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { status?: number | string; code?: string; message?: string; data?: { balance?: number } | null };
  if (!res.ok || Number(data.status) !== 1) throw new Error(`Moolre refused the text (${data.code ?? res.status}): ${data.message ?? "no reason given"}`);
  return data;
}
