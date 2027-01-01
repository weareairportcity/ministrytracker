"use client";
import { BadgeCheck, CalendarX, CircleCheck, HandCoins, ReceiptText, Smartphone, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cedis, day, moolreFee, toPesewas } from "@/shared/rules";
import { api, can, refresh, toast, useApi, useStore } from "./store";
import { Leaving } from "./motion";
import { Badge, Empty, Kpi, Kpis, line, List, Loading, Page, Problem, Row, Section, Select, Sheet, Submit, Text, Tick, Tile, Tip, useAction, type Hue } from "./ui";

type Balance = { id: string; name: string; level: string; balance: number; fees: number; leader: string | null };
export function FeesPage() {
  const r = useApi<Balance[]>("fees");
  const owed = r.data?.filter((u) => u.balance > 0) ?? [], clear = r.data?.filter((u) => u.balance <= 0) ?? [];
  const owe = owed.reduce((n, u) => n + u.balance, 0), missed = r.data?.reduce((n, u) => n + u.fees, 0) ?? 0;
  const row = (u: Balance) => <Row key={u.id} href={`fees/${u.id}`} icon={ReceiptText} hue={u.balance > 0 ? "wine" : "green"} title={u.name} sub={line(u.level, u.leader, `${u.fees} missed`)} end={<span className="flex shrink-0 flex-col items-end gap-1"><span className="font-semibold tabular-nums">{cedis(Math.abs(u.balance))}</span><Badge tone={u.balance > 0 ? "bad" : "good"}>{u.balance > 0 ? "To pay" : u.balance < 0 ? "In credit" : "Paid"}</Badge></span>} />;
  return (
    <Page title="Fees" lead={r.data && (owe ? `${owed.length} ${owed.length === 1 ? "unit owes" : "units owe"} ${cedis(owe)}.` : "Nobody owes anything.")}>
      {!r.data ? <Loading error={r.error} retry={r.reload} kpis /> : !r.data.length ? <div className="card"><Empty art icon={CircleCheck} hue="green" title="Nothing to pay"><p>Well done. No missed reports.</p></Empty></div> : <>
        <Kpis><Kpi icon={Wallet} hue="wine" label="To pay" value={cedis(owe)} red={owe > 0} note={`${owed.length} ${owed.length === 1 ? "unit" : "units"}`} /><Kpi icon={CalendarX} hue="yellow" label="Missed" value={missed} note="Reports, so far" /></Kpis>
        {owed.length > 0 && <Section title="To pay" count={owed.length}><List>{owed.map(row)}</List></Section>}
        {clear.length > 0 && <Section title="Paid" count={clear.length}><List>{clear.map(row)}</List></Section>}</>}
    </Page>
  );
}

type Entry = { id: number; obligationId: string | null; kind: "charge" | "waiver" | "payment" | "reversal"; pesewas: number; leader: string | null; reason: string; actor: string; at: string; canWaive: boolean };
const KIND: Record<Entry["kind"], [LucideIcon, Hue, string]> = { charge: [CalendarX, "wine", "Fee"], waiver: [BadgeCheck, "teal", "Waived"], payment: [HandCoins, "green", "Paid"], reversal: [Undo2, "main", "Taken back"] };
export function UnitFees({ id, top }: { id: string; top?: boolean }) {
  const { bundle } = useStore();
  const r = useApi<{ unit: { id: string; name: string; level: string }; entries: Entry[] }>(`fees/${id}`);
  const [waive, setWaive] = useState<Entry | null>(null);
  const [pay, setPay] = useState(false);
  const back = top ? undefined : bundle!.me.kind === "leader" && bundle!.units.length === 1 && !bundle!.units[0].hasBelow ? "" : "fees";
  const own = bundle!.units.some((u) => u.id === id);
  if (!r.data) return <Page title="Fees" back={back}><Loading error={r.error} retry={r.reload} kpis={!r.error} /></Page>;
  const all = r.data.entries, balance = all.reduce((n, e) => n + e.pesewas, 0);
  const missed = all.filter((e) => e.kind === "charge"), off = new Set(all.filter((e) => e.kind === "waiver" || e.kind === "reversal").map((e) => e.obligationId));
  const paid = all.filter((e) => e.kind === "payment").reduce((n, e) => n - e.pesewas, 0);
  const n = (x: number) => `${x} missed ${x === 1 ? "report" : "reports"}`;
  // Payments settle the oldest fee first, so each fee can say on its own whether it is paid.
  const settled = new Set<number>();
  let left = paid;
  for (const e of [...missed].reverse()) if (!off.has(e.obligationId) && left >= e.pesewas) { left -= e.pesewas; settled.add(e.id); }
  const stand = (e: Entry) => (e.kind !== "charge" ? <Badge tone={e.kind === "payment" ? "good" : "info"} sign={e.kind === "payment" ? "tick" : "minus"}>{KIND[e.kind][2]}</Badge> : off.has(e.obligationId) ? <Badge>No longer due</Badge> : settled.has(e.id) ? <Badge tone="good">Paid</Badge> : <Badge tone="bad">To pay</Badge>);
  const done = async () => { await r.reload(); void refresh().catch(() => {}); };
  const open = missed.filter((e) => !off.has(e.obligationId) && !settled.has(e.id)).length;
  return (
    <Page title={balance > 0 ? `${own ? "You owe" : "Owes"} ${cedis(balance)}` : balance < 0 ? `${cedis(-balance)} in credit` : "Nothing to pay"} bar={top ? "Fees" : r.data.unit.name} crumb="Fees" back={back} lead={balance > 0 ? `${own ? "You" : r.data.unit.name} missed ${open} ${open === 1 ? "report" : "reports"}.` : missed.length ? "Every fee is settled." : "Well done. No missed reports."}>
      {!all.length ? <div className="card"><Empty art icon={CircleCheck} hue="green" title="No fees"><p>Every report was on time.</p></Empty></div> : <>
        <Kpis><Kpi icon={Wallet} hue="wine" label="To pay" value={cedis(Math.max(0, balance))} red={balance > 0} note={n(open)} /><Kpi icon={CircleCheck} hue="green" label="Paid" value={cedis(paid)} note={n(settled.size)} /></Kpis>
        {balance > 0 && own && bundle!.paymentsReady && <button className="btn btn-main min-h-[52px] md:self-start" onClick={() => setPay(true)}><Smartphone size={18} strokeWidth={1.75} aria-hidden />Pay with MoMo</button>}
        <Section title="History" hint="What you pay for each missed report"><List>{all.map((e) => { const [I, hue] = KIND[e.kind]; return (
          <div key={e.id} className="row !min-h-[76px] flex-wrap"><Tile icon={I} hue={hue} /><span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="leading-[1.4] font-medium break-words">{e.reason}</span><span className="sub">{line(day(e.at), e.kind === "charge" ? e.leader : e.actor)}</span></span>
            <span className="flex shrink-0 flex-col items-end gap-1"><span className="font-semibold tabular-nums">{e.pesewas > 0 ? cedis(e.pesewas) : `−${cedis(-e.pesewas)}`}</span>{stand(e)}</span>
            {e.canWaive && balance > 0 && can("fees.waive") && <button className="btn btn-line w-full md:w-auto" onClick={() => setWaive(e)}>Waive</button>}</div>); })}</List></Section>
        {own && !bundle!.paymentsReady && <Tip icon={Smartphone} hue="teal" end={<span className="[&_.badge]:!bg-card"><Badge>Soon</Badge></span>}>Pay with MoMo here</Tip>}</>}
      <Leaving>{waive && <Waive key="waive" e={waive} onClose={() => setWaive(null)} onDone={async () => { setWaive(null); toast("Fee waived"); await done(); }} />}
      {pay && <Pay key="pay" unitId={id} balance={balance} onClose={() => { setPay(false); void done(); }} />}</Leaving>
    </Page>
  );
}
function Waive({ e, onClose, onDone }: { e: Entry; onClose: () => void; onDone: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const a = useAction();
  return <Sheet title={`Waive ${cedis(e.pesewas)}`} icon={BadgeCheck} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(x) => { x.preventDefault(); void a.run(async () => { await api("POST", "fees/waive", { obligationId: e.obligationId, reason }); await onDone(); }); }}><p className="lead">{e.reason}. The report still shows as missed or late.</p><Text label="Reason" value={reason} onChange={setReason} required /><Problem error={a.error} /><Submit busy={a.busy}>Waive fee</Submit></form></Sheet>;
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
    <Sheet title="Pay with MoMo" icon={Smartphone} hue="teal" onClose={onClose}>
      {!p || p.status === "declined" ? <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { if (!pesewas) throw new Error("Enter an amount, like 100."); setP(await api<Payment>("POST", "payments", { unitId, pesewas, phone, channel })); }); }}>
        {p && <p role="alert" className="text-danger">{p.message ?? "The payment didn't go through."} Nothing was taken off your fees.</p>}
        <Text label="Amount (GHS)" inputMode="decimal" value={amount} onChange={setAmount} required /><Select label="Network" value={channel} onChange={setChannel}><option value="MTN">MTN</option><option value="TELECEL">Telecel</option><option value="AT">AirtelTigo</option></Select>
        <Text label="MoMo number" type="tel" inputMode="tel" value={phone} onChange={setPhone} required />
        {pesewas ? <dl className="rounded-2xl bg-soft p-4 tabular-nums"><div className="flex justify-between"><dt>Moolre&rsquo;s charge, about</dt><dd>{cedis(moolreFee(pesewas))}</dd></div><div className="flex justify-between font-semibold"><dt>You pay about</dt><dd>{cedis(pesewas + moolreFee(pesewas))}</dd></div></dl> : null}
        <Problem error={a.error} /><Submit busy={a.busy} icon={Smartphone}>Send prompt to my phone</Submit>
      </form> : p.status === "needs_code" ? <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => setP(await api<Payment>("POST", `payments/${p.id}/code`, { code }))); }}><p>Moolre texted a code to your MoMo number.</p>{p.message && <p role="alert" className="text-danger">{p.message}</p>}<Text label="Code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={setCode} required /><Problem error={a.error} /><Submit busy={a.busy}>Continue</Submit></form>
      : <div className="flex flex-col gap-4" role="status">{p.status === "approved" ? <Tick size={64} /> : <Tile icon={Smartphone} hue="teal" size={48} />}<p className="text-[20px] font-semibold">{p.status === "approved" ? "Payment received" : "Approve it on your phone"}</p><p className="text-mute">{p.status === "approved" ? "Your fees have been updated." : "Enter your MoMo PIN when your phone asks. You can close this."}</p><button className="btn btn-line" onClick={onClose}>Close</button></div>}
    </Sheet>
  );
}
