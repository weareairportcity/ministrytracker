import { randomUUID } from "node:crypto";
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
  if (process.env.SMS_MODE === "log" || (!process.env.MOOLRE_SMS_VASKEY && process.env.NODE_ENV !== "production")) {
    const log = process.env.SMS_LOG || "data/sms.log";
    await mkdir(path.dirname(log), { recursive: true });
    await appendFile(log, JSON.stringify({ at: new Date().toISOString(), phone, text }) + "\n");
    return;
  }
  if (isTest(phone)) return;
  const sender = process.env.MOOLRE_SENDER_ID;
  if (!sender) throw new Error("SMS is not set up");
  await moolre("send", { type: 1, senderid: sender, messages: [{ recipient: phone, message: text, ref: randomUUID() }] });
}

/** SMS credit left. */
export const smsBalance = async () => (await moolre("status", { type: 2 })).data?.balance;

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
