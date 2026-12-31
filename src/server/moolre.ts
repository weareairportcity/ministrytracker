import { randomUUID } from "node:crypto";
import { audit, Oops, query, tx, type Row } from "./db";
import { notify } from "./reports";
import { cedis } from "@/shared/rules";
import type { Ctx } from "./auth";

/**
 * Fee payments by MoMo, ported from TACC web's camp payments
 * (workers/soulwinning/src/moolre.ts). A payment counts only when Moolre's
 * status answer says so; callbacks merely prompt us to ask.
 */
const env = process.env;
export const paymentsReady = () => Boolean(env.MOOLRE_USER && env.MOOLRE_PUBKEY && env.MOOLRE_ACCOUNT);
/** Codes Moolre documents as "not known yet": never treated as a failure. */
const UNKNOWN = new Set(["PY01", "PY02", "TR01", "TR02", "TP11", "TP13", "TP18", "APY10", "APY16", "ASL06", "IS30", "SYS500"]);

async function call(path: string, body: Row): Promise<Row> {
  const res = await fetch(`${(env.MOOLRE_API_URL || "https://api.moolre.com").replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "X-API-USER": env.MOOLRE_USER!, "X-API-PUBKEY": env.MOOLRE_PUBKEY! },
    body: JSON.stringify({ ...body, accountnumber: env.MOOLRE_ACCOUNT }),
    signal: AbortSignal.timeout(20_000),
  });
  return (await res.json()) as Row;
}

async function prompt(p: Row, code?: string): Promise<{ status: string; message?: string }> {
  const ask = (otpcode?: string) => call("/open/transact/payment", { type: 1, channel: p.channel, currency: "GHS", payer: p.phone, amount: (p.pesewas / 100).toFixed(2), externalref: p.external_ref, reference: "Report fee", ...(otpcode ? { otpcode } : {}) });
  try {
    let d = await ask(code);
    // The number is now verified but no prompt went out: ask once more.
    if (Number(d.status) === 1 && d.code === "TP17") d = await ask();
    if (Number(d.status) === 1) return { status: d.code === "TP14" ? "needs_code" : "waiting" };
    if (UNKNOWN.has(String(d.code))) return { status: "waiting" };
    return { status: code ? "needs_code" : "declined", message: String(d.message || "Moolre didn't accept the payment.") };
  } catch (e) {
    console.error("moolre", (e as Error).message); // No readable answer never means it failed.
    return { status: "waiting" };
  }
}

export async function startPayment(ctx: Ctx, unitId: string, pesewas: number, phone: string, channel: string) {
  if (!paymentsReady()) throw new Oops(503, "Paying in the app isn't switched on yet.");
  const p = await tx(async (q) => {
    await q("SELECT id FROM units WHERE id = $1 FOR UPDATE", [unitId]);
    const [{ balance }] = await q("SELECT COALESCE(sum(pesewas),0)::int balance FROM ledger_entries WHERE unit_id = $1", [unitId]);
    if (pesewas > balance) throw new Oops(400, balance > 0 ? `You owe ${cedis(balance)}. Enter that or less.` : "There is nothing to pay.");
    const [open] = await q("SELECT 1 FROM payments WHERE unit_id = $1 AND status = 'waiting' AND created_at > now() - interval '30 minutes'", [unitId]);
    if (open) throw new Oops(409, "A payment is still being confirmed. Check your phone, or wait a few minutes.");
    const [row] = await q("INSERT INTO payments (unit_id, pesewas, phone, channel, external_ref, status, paid_by) VALUES ($1,$2,$3,$4,$5,'waiting',$6) RETURNING *", [unitId, pesewas, phone, channel, `MT-${randomUUID()}`, ctx.name]);
    await audit(q, ctx.actor, "payment.start", "payment", row.id, { unitId, pesewas });
    return row;
  });
  return finish(p, await prompt(p));
}
export async function sendPaymentCode(id: string, code: string) {
  const [p] = await query("SELECT * FROM payments WHERE id = $1 AND status = 'needs_code'", [id]);
  if (!p) throw new Oops(409, "This payment doesn't need a code.");
  return finish(p, await prompt(p, code));
}
async function finish(p: Row, r: { status: string; message?: string }) {
  await query("UPDATE payments SET status = $2 WHERE id = $1 AND status IN ('waiting','needs_code')", [p.id, r.status]);
  return { id: p.id, status: r.status, message: r.message };
}

/** Asks Moolre where a payment stands and credits it once. */
export async function checkPayment(id: string) {
  const [p] = await query("SELECT * FROM payments WHERE id = $1", [id]);
  if (!p || p.status !== "waiting" || !paymentsReady()) return p?.status as string | undefined;
  const d = await call("/open/transact/status", { type: 1, idtype: 1, id: p.external_ref }).catch(() => null);
  const t = d?.data && typeof d.data === "object" ? (d.data as Row) : null;
  const state = t ? Number(t.txstatus) : NaN;
  return tx(async (q) => {
    const [now] = await q("UPDATE payments SET checked_at = now() WHERE id = $1 RETURNING *", [id]);
    if (now.status !== "waiting") return now.status;
    if (state === 2) { await q("UPDATE payments SET status = 'declined' WHERE id = $1", [id]); return "declined"; }
    if (state !== 1) return "waiting";
    if (Math.round(Number(t!.amount) * 100) !== p.pesewas) { console.error(`payment ${id}: Moolre says ${t!.amount}, expected ${p.pesewas / 100}`); return "waiting"; }
    await q("UPDATE payments SET status = 'approved', provider_ref = $2 WHERE id = $1", [id, t!.transactionid ? String(t!.transactionid) : null]);
    await q("INSERT INTO ledger_entries (unit_id, payment_id, kind, pesewas, reason, actor) VALUES ($1,$2,'payment',$3,$4,$5) ON CONFLICT (payment_id) DO NOTHING", [p.unit_id, id, -p.pesewas, `MoMo from ${p.phone}`, p.paid_by]);
    await notify(q, { unitId: p.unit_id, key: `paid:${id}`, title: `Payment received: ${cedis(p.pesewas)}`, body: `Paid by ${p.paid_by}.` });
    return "approved";
  });
}
