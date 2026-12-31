"use client";
import { useState } from "react";
import { cedis, day, when } from "@/shared/rules";
import { statusOf } from "./status";
import { api, can, toast, useApi, useStore, type Report } from "./store";
import { Badge, Empty, List, Loading, Page, Problem, Row, Section, Segments, Select, Sheet, Submit, Text, useAction } from "./ui";

type Ev = { id: string; title: string; startsAt: string | null; venue: string | null; service: boolean; mode?: string; online: number | null; dueAt: string; expected: number; submitted: number; present: number; first: number; visitors: number; offering: number; below: { id: string; name: string; expected: number; submitted: number; total: number }[] };
type Data = { unit: { id: string; name: string; level: string; parent_id: string | null }; weeks: { id: string; name: string }[]; week: { id: string; name: string } | null; events: Ev[] };

export function Overview({ unit }: { unit?: string }) {
  const { bundle } = useStore();
  const led = bundle!.units.filter((u) => u.hasBelow);
  const [week, setWeek] = useState("");
  const [mine, setMine] = useState(led[0]?.id ?? "");
  const r = useApi<Data>(`overview?unit=${unit ?? mine}&week=${week}`);
  const d = r.data;
  const own = !unit;
  const leader = bundle!.me.kind === "leader";
  if (!d) return <Page title="Overview" back={own ? undefined : leader ? "overview" : ""}><Loading error={r.error} retry={r.reload} rows={6} /></Page>;
  const up = !own && (d.unit.parent_id && !led.some((u) => u.id === d.unit.id) ? `overview/${d.unit.parent_id}` : leader ? "overview" : "");
  return (
    <Page title={own && !leader ? "Overview" : d.unit.name} back={own ? undefined : (up || "")} lead={own && !leader ? d.unit.name : d.unit.level}>
      {own && led.length > 1 && <Select label="Unit" value={mine} onChange={setMine}>{led.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
      {d.weeks.length > 1 && <Select label="Week" value={d.week!.id} onChange={setWeek}>{d.weeks.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}
      {!d.week ? <Empty title="No week is published yet"><p className="mb-3">Totals show here once leaders start reporting.</p>{can("weeks.manage") && <a className="btn btn-main" href="#/weeks">Set up a week</a>}</Empty>
        : !d.events.length ? <Empty title={`Nothing was expected in ${d.week.name}`} /> : d.events.map((e) => <Event key={e.id} e={e} unit={d.unit.id} />)}
    </Page>
  );
}
function Event({ e, unit }: { e: Ev; unit: string }) {
  const total = e.present + e.first + e.visitors;
  const future = e.startsAt && +new Date(e.startsAt) > Date.now();
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4"><h2>{e.title}</h2><p className="text-muted">{[e.startsAt ? when(e.startsAt) : `Due ${when(e.dueAt)}`, e.venue].filter(Boolean).join(" · ")}</p></div>
        {future && !e.submitted && e.online === null ? <p className="text-muted">Not held yet.</p> : <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
          {e.expected > 0 && <div><p className="text-[36px] leading-[1.11] font-semibold tracking-[-0.9px] tabular-nums">{total.toLocaleString()}</p><p className="text-muted">{e.service ? "onsite" : "attended"}</p></div>}
          {e.online !== null && <div><p className="text-[36px] leading-[1.11] font-semibold tracking-[-0.9px] tabular-nums">{e.online.toLocaleString()}</p><p className="text-muted">online</p></div>}
          {e.expected > 0 && <p className="text-muted tabular-nums">{e.present} members, {e.first} first timers, {e.visitors} visitors{e.offering > 0 && <><br />Offerings {cedis(e.offering)}</>}</p>}
        </div>}
      </div>
      {e.expected > 0 && <div className="rows border-t border-hairline">
        <Row href={`event/${e.id}/${unit}`} title={<span className="tabular-nums">{e.submitted} of {e.expected} reports sent</span>} sub={e.submitted < e.expected ? "See who hasn't sent" : "See every report"} />
        {e.below.map((b) => <Row key={b.id} href={`overview/${b.id}`} title={b.name} sub={<span className="tabular-nums">{b.submitted} of {b.expected} sent</span>} end={<span className="text-[16px] font-semibold tabular-nums">{b.total}</span>} />)}
      </div>}
    </section>
  );
}

type Line = Report & { trail: string[]; total: number };
export function EventReports({ id, unit }: { id: string; unit?: string }) {
  const { bundle } = useStore();
  const r = useApi<Line[]>(`events/${id}/reports?unit=${unit ?? ""}`);
  const [show, setShow] = useState<"missing" | "all">("missing");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const back = bundle!.me.kind === "leader" ? "overview" : unit ? `overview/${unit}` : "";
  if (!r.data) return <Page title="Reports" back={back}><Loading error={r.error} retry={r.reload} rows={8} /></Page>;
  const missing = r.data.filter((o) => ["expected", "missed"].includes(o.status));
  const list = show === "missing" ? missing : r.data;
  const canOpen = can("reports.reopen"), missed = missing.filter((o) => o.status === "missed");
  return (
    <Page title={r.data[0]?.title ?? "Reports"} back={back} lead={r.data[0] && `${day(r.data[0].at)}. Due ${when(r.data[0].dueAt)}.`}>
      <Segments label="Show" value={show} onChange={setShow} options={[["missing", `Not sent (${missing.length})`], ["all", `All (${r.data.length})`]]} />
      {canOpen && show === "missing" && missed.length > 0 && <div className="flex flex-wrap items-center gap-2"><button className="btn btn-line" onClick={() => setPicked(picked.size === missed.length ? new Set() : new Set(missed.map((o) => o.id)))}>{picked.size === missed.length ? "Choose none" : `Choose all ${missed.length} missed`}</button><button className="btn btn-main" disabled={!picked.size} onClick={() => setOpen(true)}>Reopen {picked.size || ""}</button></div>}
      {list.length ? <List>{list.map((o) => {
        const s = statusOf(o);
        const row = <><span className="flex min-w-0 flex-1 flex-col"><span className="font-medium">{o.unit}</span><span className="text-muted">{[o.trail.slice(-1)[0], o.leader].filter(Boolean).join(" · ")}</span></span>{o.version > 0 && !o.noMeetingReason && <span className="font-semibold tabular-nums">{o.total}</span>}<Badge tone={s.tone}>{s.text}</Badge></>;
        return canOpen && show === "missing" && o.status === "missed"
          ? <label key={o.id} className="row cursor-pointer"><input type="checkbox" className="size-5" checked={picked.has(o.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(o.id); else n.delete(o.id); return n; })} />{row}</label>
          : <a key={o.id} className="row" href={`#/view/${o.id}`}>{row}</a>;
      })}</List> : <Empty title={r.data.length ? "Every report is in" : "No reports are expected here"} />}
      {open && <Reopen ids={[...picked]} onClose={() => setOpen(false)} onDone={async () => { setOpen(false); setPicked(new Set()); await r.reload(); }} />}
    </Page>
  );
}
function Reopen({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => Promise<void> }) {
  const [until, setUntil] = useState(() => new Date(Date.now() + 864e5).toISOString().slice(0, 14) + "00");
  const a = useAction();
  return <Sheet title={`Reopen ${ids.length} ${ids.length === 1 ? "report" : "reports"}`} onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { const r = await api<{ reopened: number }>("POST", "reopen", { ids, until: `${until}:00.000Z` }); toast(`${r.reopened} reopened. Their leaders will be texted.`); await onDone(); }); }}><p className="text-muted">The leader can send it until the time you choose. It stays marked late and the fee stays.</p><Text label="Close again at" type="datetime-local" value={until} onChange={setUntil} required /><Problem error={a.error} /><Submit busy={a.busy}>Reopen</Submit></form></Sheet>;
}

type Full = Report & { reviewedBy: string | null; counts: { present: number; absent: number; firstTimers: number; visitors: number }; marks: never } & { marks: { name: string; mark: string; cell: string }[]; visitorNames: { name: string; phone: string }[] };
export function ReportView({ id }: { id: string }) {
  const { bundle } = useStore();
  const r = useApi<Full>(`reports/${id}`);
  const o = r.data;
  const back = bundle!.me.kind === "leader" ? "overview" : "";
  if (!o) return <Page title="Report" back={back}><Loading error={r.error} retry={r.reload} rows={6} /></Page>;
  const s = statusOf(o), marks = o.marks as { name: string; mark: string; cell: string }[];
  const names = (m: string) => marks.filter((x) => x.mark === m).map((x) => x.name);
  const block = (title: string, list: string[]) => list.length > 0 && <Section title={`${title} (${list.length})`}><p className="px-1">{list.join(", ")}</p></Section>;
  return (
    <Page title={o.unit} back={back} lead={`${o.title}, ${day(o.at)}`} action={<Badge tone={s.tone}>{s.text}</Badge>}>
      {o.version ? <>
        <p className="px-1 text-muted">Sent by {o.submittedBy}, {when(o.receivedAt!)}.{o.reviewedBy && ` Reviewed by ${o.reviewedBy}.`}</p>
        {o.noMeetingReason ? <Section title="No meeting"><p className="px-1">{o.noMeetingReason}</p></Section> : <>
          <List>{([["Members", o.counts.present], ["Visitors", o.counts.visitors], ["First timers", o.counts.firstTimers], ["Total attendance", o.counts.present + o.counts.visitors + o.counts.firstTimers], ["Absent", o.counts.absent]] as const).map(([k, v]) => <div key={k} className="row justify-between"><span>{k}</span><span className="font-medium tabular-nums">{v}</span></div>)}
            {o.kind === "meeting" && <div className="row justify-between"><span>Offering{o.recipient && <span className="text-muted">, given to {o.recipient}</span>}</span><span className="font-medium tabular-nums">{cedis(o.offering ?? 0)}</span></div>}</List>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {o.hasPhoto ? <img src={`/api/v1/reports/${id}/photo`} alt={`${o.unit} meeting`} className="card w-full object-cover" /> : o.photoExpected && <p className="px-1 text-ember">The photo hasn&rsquo;t arrived.</p>}
          {block("Present", names("present"))}{block("First timers", names("first_timer"))}{block("Absent", names("absent"))}{block("Visitors", o.visitorNames.map((v) => v.name))}
        </>}
      </> : <Empty title="Nothing has been sent"><p>Due {when(o.dueAt)}.</p></Empty>}
      {o.owed > 0 && <p className="px-1 text-ember">Fee: {cedis(o.owed)}</p>}
    </Page>
  );
}

export function Reviews() {
  const r = useApi<Report[]>("reviews");
  const [open, setOpen] = useState<Report | null>(null);
  return (
    <Page title="Reviews" lead="Cases where a person decides if the fee applies.">
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : r.data.length ? <List>{r.data.map((o) => <Row key={o.id} onClick={() => setOpen(o)} title={o.unit} sub={<>{o.title}, {day(o.at)}<br />{why(o)}</>} />)}</List> : <Empty title="Nothing to review" />}
      {open && <Decide o={open} onClose={() => setOpen(null)} onDone={async () => { setOpen(null); await r.reload(); }} />}
    </Page>
  );
}
const why = (o: Report) => (o.status === "review_no_meeting" ? `No meeting: ${o.noMeetingReason}` : o.status === "review_late" ? `Phone says finished ${when(o.finishedAt!)}, arrived ${when(o.receivedAt!)}` : "The app was down before the deadline");
function Decide({ o, onClose, onDone }: { o: Report; onClose: () => void; onDone: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const a = useAction();
  const act = (approve: boolean) => a.run(async () => { await api("POST", `reviews/${o.id}`, { approve, note }); toast(approve ? "Approved" : "Fee applied"); await onDone(); });
  return <Sheet title={o.unit} onClose={onClose}><div className="flex flex-col gap-4"><p>{o.title}, {day(o.at)}. Due {when(o.dueAt)}.</p><p className="rounded-control bg-canvas p-4">{why(o)}</p>
    {o.status === "review_late" && <a className="underline underline-offset-4" href={`#/view/${o.id}`}>See the report</a>}
    {can("reviews.decide") ? <><Text label="Note to the leader" hint="Needed if you apply the fee." value={note} onChange={setNote} maxLength={500} /><Problem error={a.error} /><div className="grid grid-cols-2 gap-2"><button className="btn btn-danger" disabled={a.busy} onClick={() => act(false)}>Apply the fee</button><Submit type="button" busy={a.busy} onClick={() => act(true)}>Approve, no fee</Submit></div></> : <p className="text-muted">Your account can&rsquo;t decide reviews.</p>}</div></Sheet>;
}

export function Offerings() {
  const { bundle } = useStore();
  const r = useApi<Report[]>("offerings");
  const [open, setOpen] = useState<Report | null>(null);
  const mine = r.data?.filter((o) => o.recipientId === bundle!.me.id && o.offeringStatus !== "confirmed") ?? [];
  const rest = r.data?.filter((o) => !mine.includes(o)) ?? [];
  const row = (o: Report, act: boolean) => <Row key={o.id} onClick={act ? () => setOpen(o) : undefined} href={act ? undefined : `view/${o.id}`} title={<span className="tabular-nums">{cedis(o.offering!)}</span>} sub={<>{o.unit}, {day(o.at)}{!act && ` · to ${o.recipient}`}{o.offeringNote && <><br />{o.offeringNote}</>}</>} end={<Badge tone={o.offeringStatus === "confirmed" ? "solid" : o.offeringStatus === "disputed" ? "red" : "soft"}>{{ pending: "Pending", confirmed: "Confirmed", disputed: "Disputed" }[o.offeringStatus!]}</Badge>} />;
  return (
    <Page title="Offerings" lead="The person who received the money confirms the amount.">
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : !r.data.length ? <Empty title="No offerings yet"><p>They appear when cells and fellowships send meeting reports.</p></Empty> : <>
        {mine.length > 0 && <Section title="Waiting for you"><List>{mine.map((o) => row(o, true))}</List></Section>}
        {rest.length > 0 && <Section title={mine.length ? "Others" : "All offerings"}><List>{rest.map((o) => row(o, false))}</List></Section>}
      </>}
      {open && <Confirm o={open} onClose={() => setOpen(null)} onDone={async () => { setOpen(null); await r.reload(); }} />}
    </Page>
  );
}
function Confirm({ o, onClose, onDone }: { o: Report; onClose: () => void; onDone: () => Promise<void> }) {
  const [wrong, setWrong] = useState(false), [note, setNote] = useState("");
  const a = useAction();
  const act = (confirm: boolean) => a.run(async () => { await api("POST", `offerings/${o.id}`, { confirm, note: confirm ? "" : note }); toast(confirm ? "Confirmed" : "The leader has been told"); await onDone(); });
  return <Sheet title={`${o.unit}'s offering`} onClose={onClose}><div className="flex flex-col gap-4"><p>{o.submittedBy} says they gave you</p><p className="text-[36px] leading-[1.11] font-semibold tracking-[-0.9px] tabular-nums">{cedis(o.offering!)}</p>
    {wrong && <Text label="What is wrong?" hint="For example, the amount you received." value={note} onChange={setNote} maxLength={300} autoFocus />}<Problem error={a.error} />
    <div className="grid grid-cols-2 gap-2">{wrong ? <button className="btn btn-danger" disabled={a.busy} onClick={() => act(false)}>Send</button> : <button className="btn btn-soft" onClick={() => setWrong(true)}>That&rsquo;s not right</button>}<Submit type="button" busy={a.busy} onClick={() => act(true)}>I received it</Submit></div></div></Sheet>;
}
