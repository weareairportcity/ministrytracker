import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

const SWAP: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "·": "-", "₵": "GHS " };
/** Plain GSM characters, so one curly quote doesn't double the cost. Names keep their base letters. */
const plain = (s: string) => [...s].map((c) => SWAP[c] ?? c).join("").normalize("NFD").replace(/\p{M}/gu, "").replace(/ɛ/g, "e").replace(/ɔ/g, "o").replace(/[^\n\x20-\x7e]/g, "");

/** Made-up numbers for test people: never texted. */
const isTest = (p: string) => p.startsWith("000");

/** Sends one text. Throws if it was not accepted. SMS_MODE=log writes to SMS_LOG (data/sms.log) instead (development and tests). */
export async function sendSms(phone: string, message: string) {
  const text = plain(message);
  if (process.env.SMS_MODE === "log" || (!process.env.MNOTIFY_API_KEY && process.env.NODE_ENV !== "production")) {
    const log = process.env.SMS_LOG || "data/sms.log";
    await mkdir(path.dirname(log), { recursive: true });
    await appendFile(log, JSON.stringify({ at: new Date().toISOString(), phone, text }) + "\n");
    return;
  }
  if (isTest(phone)) return;
  const { MNOTIFY_API_KEY: key, MNOTIFY_SENDER_ID: sender } = process.env;
  if (!key || !sender) throw new Error("SMS is not set up");
  const res = await fetch(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: [`233${phone.slice(1)}`], sender, message: text, is_schedule: "false", schedule_date: "" }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as { status?: string };
  if (!res.ok || data.status !== "success") throw new Error(`mNotify refused the text (${res.status})`);
}
