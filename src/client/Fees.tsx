"use client";
import { useEffect, useState } from "react";
import { cedis, moolreFee, toPesewas, when } from "@/shared/rules";
import { api, can, refresh, toast, useApi, useStore } from "./store";
import { Empty, List, Loading, Page, Problem, Row, Section, Select, Sheet, Submit, Text, useAction } from "./ui";

type Balance = { id: string; name: string; level: string; balance: number; fees: number; leader: string | null };
export function FeesPage() {
  const r = useApi<Balance[]>("fees");
  const owed = r.data?.filter((u) => u.balance > 0) ?? [], clear = r.data?.filter((u) => u.balance <= 0) ?? [];
  const row = (u: Balance) => <Row key={u.id} href={`fees/${u.id}`} title={u.name} sub={[u.level, u.leader].filter(Boolean).join(" · ")} end={<span className={`font-semibold tabular-nums ${u.balance > 0 ? "text-ember" : "text-muted"}`}>{u.balance > 0 ? cedis(u.balance) : u.balance < 0 ? `${cedis(-u.balance)} credit` : "Paid up"}</span>} />;
  return (
    <Page title="Fees" lead={owed.length ? <span className="tabular-nums">{cedis(owed.reduce((n, u) => n + u.balance, 0))} owed by {owed.length} {owed.length === 1 ? "unit" : "units"}</span> : undefined}>
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : !r.data.length ? <Empty title="No fees yet"><p>A fee is added when a report is missed.</p></Empty> : <>
        {owed.length > 0 && <Section title="Owed"><List>{owed.map(row)}</List></Section>}
        {clear.length > 0 && <Section title="Settled"><List>{clear.map(row)}</List></Section>}</>}
    </Page>
  );
}

type Entry = { id: number; obligationId: string | null; kind: "charge" | "waiver" | "payment" | "reversal"; pesewas: number; leader: string | null; reason: string; actor: string; at: string; canWaive: boolean };
export function UnitFees({ id, top }: { id: string; top?: boolean }) {
  const { bundle } = useStore();
  const r = useApi<{ unit: { id: string; name: string; level: string }; entries: Entry[] }>(`fees/${id}`);
  const [waive, setWaive] = useState<Entry | null>(null);
  const [pay, setPay] = useState(false);
  const back = top ? undefined : bundle!.me.kind === "leader" && bundle!.units.length === 1 && !bundle!.units[0].hasBelow ? "" : "fees";
  if (!r.data) return <Page title="Fees" back={back}><Loading error={r.error} retry={r.reload} /></Page>;
  const balance = r.data.entries.reduce((n, e) => n + e.pesewas, 0);
  const own = bundle!.units.some((u) => u.id === id);
  const done = async () => { await r.reload(); void refresh().catch(() => {}); };
  const word = { charge: "Fee", waiver: "Waived", payment: "Paid", reversal: "Withdrawn" };
  return (
    <Page title={top ? "Fees" : r.data.unit.name} back={back} lead={top ? r.data.unit.name : r.data.unit.level}>
      <div className="card flex flex-wrap items-end justify-between gap-4 p-5">
        <div><p className="text-muted">{balance < 0 ? "In credit" : "Owed"}</p><p className={`text-[36px] leading-[1.11] font-semibold tracking-[-0.9px] tabular-nums ${balance > 0 ? "text-ember" : ""}`}>{cedis(Math.abs(balance))}</p></div>
        {own && balance > 0 && (bundle!.paymentsReady ? <button className="btn btn-main" onClick={() => setPay(true)}>Pay with MoMo</button> : <p className="max-w-56 text-muted">Paying in the app isn&rsquo;t switched on yet.</p>)}
      </div>
      {r.data.entries.length ? <Section title="Every entry"><List>{r.data.entries.map((e) => (
        <div key={e.id} className="row items-start"><span className="flex min-w-0 flex-1 flex-col"><span className="font-medium">{word[e.kind]}</span><span className="text-muted">{e.reason}</span><span className="text-muted">{when(e.at)}{e.kind === "charge" ? e.leader && ` · ${e.leader}` : ` · ${e.actor}`}</span>
          {e.canWaive && balance > 0 && can("fees.waive") && <button className="btn btn-line mt-2 self-start" onClick={() => setWaive(e)}>Waive</button>}</span><span className="font-semibold tabular-nums">{e.pesewas > 0 ? cedis(e.pesewas) : `−${cedis(-e.pesewas)}`}</span></div>))}</List></Section> : <Empty title="No fees"><p>Every report so far was sent on time.</p></Empty>}
      {waive && <Waive e={waive} onClose={() => setWaive(null)} onDone={async () => { setWaive(null); toast("Fee waived"); await done(); }} />}
      {pay && <Pay unitId={id} balance={balance} onClose={() => { setPay(false); void done(); }} />}
    </Page>
  );
}
function Waive({ e, onClose, onDone }: { e: Entry; onClose: () => void; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const a = useAction();
  return <Sheet title={`Waive ${cedis(e.pesewas)}`} onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(x) => { x.preventDefault(); void a.run(async () => { await api("POST", "fees/waive", { obligationId: e.obligationId, reason }); await onDone(); }); }}><p className="text-muted">{e.reason}. The report stays marked as missed or late.</p><Text label="Reason" value={reason} onChange={setReason} required /><Problem error={a.error} /><Submit busy={a.busy}>Waive fee</Submit></form></Sheet>;
}

type Payment = { id: string; status: "needs_code" | "waiting" | "approved" | "declined"; message?: string };
function Pay({ unitId, balance, onClose }: { unitId: string; balance: number; onClose: () => void }) {
  const [amount, setAmount] = useState(String(balance / 100)), [phone, setPhone] = useState(""), [channel, setChannel] = useState("MTN"), [code, setCode] = useState("");
  const [p, setP] = useState<Payment | null>(null);
  const a = useAction();
  const pesewas = toPesewas(amount);
  useEffect(() => {
    if (p?.status !== "waiting") return;
    const t = setInterval(() => void api<Payment>("GET", `payments/${p.id}`).then((n) => { if (n.status !== "waiting") setP(n); }).catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [p]);
  return (
    <Sheet title="Pay with MoMo" onClose={onClose}>
      {!p || p.status === "declined" ? <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { if (!pesewas) throw new Error("Enter an amount, like 100."); setP(await api<Payment>("POST", "payments", { unitId, pesewas, phone, channel })); }); }}>
        {p && <p role="alert" className="text-ember">{p.message ?? "The payment didn't go through."} Nothing was taken off your fees.</p>}
        <Text label="Amount (GHS)" inputMode="decimal" value={amount} onChange={setAmount} required /><Select label="Network" value={channel} onChange={setChannel}><option value="MTN">MTN</option><option value="TELECEL">Telecel</option><option value="AT">AirtelTigo</option></Select>
        <Text label="MoMo number" type="tel" inputMode="tel" value={phone} onChange={setPhone} required />
        {pesewas ? <dl className="rounded-control bg-canvas p-4 tabular-nums"><div className="flex justify-between"><dt>Moolre&rsquo;s charge, about</dt><dd>{cedis(moolreFee(pesewas))}</dd></div><div className="flex justify-between font-semibold"><dt>You pay about</dt><dd>{cedis(pesewas + moolreFee(pesewas))}</dd></div></dl> : null}
        <Problem error={a.error} /><Submit busy={a.busy}>Send prompt to my phone</Submit>
      </form> : p.status === "needs_code" ? <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => setP(await api<Payment>("POST", `payments/${p.id}/code`, { code }))); }}><p>Moolre texted a code to your MoMo number.</p>{p.message && <p role="alert" className="text-ember">{p.message}</p>}<Text label="Code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={setCode} required /><Problem error={a.error} /><Submit busy={a.busy}>Continue</Submit></form>
      : <div className="flex flex-col gap-4" role="status"><p className="text-[18px] font-semibold">{p.status === "approved" ? "Payment received" : "Approve it on your phone"}</p><p className="text-muted">{p.status === "approved" ? "Your fees have been updated." : "Enter your MoMo PIN when the prompt appears. You can close this; your fees update when the payment is confirmed."}</p><button className="btn btn-line" onClick={onClose}>Close</button></div>}
    </Sheet>
  );
}
