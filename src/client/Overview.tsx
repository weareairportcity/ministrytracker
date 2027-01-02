"use client";
import { CalendarClock, CalendarX, CheckCheck, Check as CheckIcon, Church, CircleCheck, Clock, FileSearch, HandCoins, Hourglass, ImageOff, Inbox, LockOpen, MonitorPlay, Phone, ReceiptText, Send, UserPlus, UsersRound, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cedis, clock, day, when, firstName } from "@/shared/rules";
import { Avatar } from "./avatars";
import { greeting, longDay } from "./Home";
import { Leaving } from "./motion";
import type { UnitsRes } from "./People";
import { OfferingBadge, Watched } from "./ReportFlow";
import { isMissing, noFee, statusOf } from "./status";
import { api, can, refresh, toast, useApi, useStore, type Report } from "./store";
import { Badge, Bar, cx, Empty, Fact, Find, Hole, Kpi, Kpis, line, List, Loading, Page, Problem, Row, Section, Segments, Select, Sheet, Submit, Text, Tick, Tile, Tip, useAction, type Hue } from "./ui";

type Ev = { id: string; title: string; startsAt: string | null; venue: string | null; service: boolean; /** Services only: when its totals go at the top. */ totalsAt: string | null; mode?: string; online: number | null; dueAt: string; expected: number; submitted: number; present: number; /** Marked online in reports. `online` is the church's own total. */ watched: number; first: number; visitors: number; offering: number; below: { id: string; name: string; expected: number; submitted: number; total: number }[] };
type Data = { unit: { id: string; name: string; level: string; parent_id: string | null }; weeks: { id: string; name: string; archived: boolean }[]; week: { id: string; name: string } | null; events: Ev[] };
export type Line = Report & { trail: string[]; /** Everyone who came: members, first timers and visitors. */ total: number; absent: number; first: number; visitors: number; watched: number; phone: string | null };
const Status = ({ o }: { o: Report }) => { const s = statusOf(o); return <span className="shrink-0"><Badge key={s.text} tone={s.tone}>{s.text}</Badge></span>; };
const reports = (n: number) => `${n} ${n === 1 ? "report" : "reports"}`;

export function Overview({ unit }: { unit?: string }) {
  const { bundle } = useStore();
  const led: { id: string; name: string }[] = bundle!.me.scope ?? bundle!.units.filter((u) => u.hasBelow);
  const [week, setWeek] = useState("");
  const [mine, setMine] = useState(led[0]?.id ?? "");
  const r = useApi<Data>(`overview?unit=${unit ?? mine}&week=${week}`);
  const d = r.data, own = !unit, leader = bundle!.me.kind === "leader", office = own && !leader;
  const begun = (e: Ev) => +new Date(e.startsAt ?? 0) <= Date.now();
  // The latest service whose totals are ready. Until one is, there is nothing to show but zeros.
  const focus = d ? (d.events.some((e) => e.service) ? d.events.filter((e) => e.totalsAt && +new Date(e.totalsAt) <= Date.now()).pop() : d.events[0]) : undefined;
  const late = d ? [...d.events].filter((e) => e.submitted < e.expected && begun(e)).sort((a, b) => +new Date(a.dueAt) - +new Date(b.dueAt) || b.expected - b.submitted - (a.expected - a.submitted))[0] : undefined;
  const missing = useApi<Line[]>(d && late ? `events/${late.id}/reports?unit=${d.unit.id}` : null);
  const reviews = useApi<Report[]>(office && bundle!.counts?.reviews ? "reviews" : null), offerings = useApi<Report[]>(office && bundle!.counts?.offerings ? "offerings" : null);
  if (!d) return <Page title="Overview" crumb="Church" back={own ? undefined : leader ? "overview" : ""}><Loading error={r.error} retry={r.reload} rows={5} kpis /></Page>;
  if (!d.week && office) return <Setup />;
  const due = d.events.reduce((n, e) => n + e.expected, 0), sent = d.events.reduce((n, e) => n + e.submitted, 0);
  const up = !own && (d.unit.parent_id && !led.some((u) => u.id === d.unit.id) ? `overview/${d.unit.parent_id}` : leader ? "overview" : "");
  const gone = (missing.data ?? []).filter(isMissing);
  const mineToConfirm = (offerings.data ?? []).filter((o) => o.recipientId === bundle!.me.id && o.offeringStatus === "pending");
  const total = (e: Ev) => e.present + e.first + e.visitors;
  // The church's own total may already count those marked in reports, so the two are never added up.
  const counted = (e: Ev) => e.watched > 0 && (Boolean(d.unit.parent_id) || e.online === null), online = (e: Ev) => (counted(e) ? e.watched : e.online);
  const need: ReactNode[] = [
    ...(reviews.data ?? []).slice(0, 3).map((o) => <Need key={`r${o.id}`} o={o} icon={o.status === "review_no_meeting" ? CalendarX : Clock} hue="yellow" sub={o.status === "review_no_meeting" ? o.noMeetingReason : `${o.title}, came late`} end={<a className="btn btn-line !min-h-11" href="#/reviews">Review</a>} />),
    ...mineToConfirm.slice(0, 3).map((o) => <Need key={`o${o.id}`} o={o} icon={HandCoins} hue="green" sub={`${o.leader ?? "The leader"} gave you ${cedis(o.offering!)}`} end={<a className="btn btn-line !min-h-11" href="#/offerings">Confirm</a>} />),
    ...gone.slice(0, 6).map((o) => <Need key={o.id} o={o} icon={Clock} hue="wine" sub={line(o.title, o.leader ? `${o.leader} leads it` : "no leader yet")} end={o.phone ? <a className="btn btn-line !min-h-11" href={`tel:${o.phone}`} aria-label={`Call ${o.leader}`}><Phone size={16} strokeWidth={1.75} aria-hidden className="md:hidden" />Call</a> : undefined} />),
  ];
  // Each unit below, one line for every kind of report. A service joins once it has started.
  const below = new Map<string, { id: string; name: string; lines: { id: string; title: string; expected: number; submitted: number }[] }>();
  for (const e of d.events.filter(begun)) for (const b of e.below) { const x = below.get(b.id) ?? { id: b.id, name: b.name, lines: [] }; x.lines.push({ id: e.id, title: e.title, expected: b.expected, submitted: b.submitted }); below.set(b.id, x); }
  return (
    <Page title={office ? greeting(bundle!.me.name) : d.unit.name} bar="Overview" crumb={d.week?.name ?? "Church"} back={own ? undefined : (up || "")} over={office ? longDay(new Date()) : d.unit.level}
      lead={!d.week ? "No week yet." : due === 0 ? "No reports are due." : sent === due ? "Every report is in." : late ? `${late.title}: ${reports(late.expected - late.submitted)} not sent. Due ${when(late.dueAt)}.` : `${sent} of ${reports(due)} in so far.`}
      action={late && <a className="btn btn-main" href={`#/event/${late.id}/${d.unit.id}`}>See the {late.expected - late.submitted} not sent</a>}>
      {(own && led.length > 1 || d.weeks.length > 1) && <div className="grid gap-3 sm:grid-cols-2 lg:max-w-[600px]">{own && led.length > 1 && <Select label="Unit" value={mine} onChange={setMine}>{led.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
        {d.weeks.length > 1 && <Select label="Week" value={d.week!.id} onChange={setWeek}>{d.weeks.map((w) => <option key={w.id} value={w.id}>{w.archived ? `${w.name} (archived)` : w.name}</option>)}</Select>}</div>}
      {focus && <Kpis four>
        <Kpi icon={Church} hue="main" label={focus.service ? "At church" : "Present"} value={total(focus)} note={`From ${reports(focus.submitted)}`} />
        <Kpi icon={MonitorPlay} hue="violet" label="Online" value={online(focus) ?? 0} note={counted(focus) ? "Marked in reports" : focus.mode === "onsite" || !focus.mode ? "Not online" : focus.online === null ? "Not entered yet" : focus.title} />
        <Kpi icon={UserPlus} hue="teal" label="First timers" value={focus.first} note="Joining a cell" />
        <Kpi icon={Send} hue="yellow" label="Reports in" value={focus.submitted} of={focus.expected} note={focus.title} />
      </Kpis>}
      <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-[minmax(0,1.9fr)_minmax(280px,1fr)]">
        {need.length > 0 && <Section title="Needs attention" count={(reviews.data?.length ?? 0) + mineToConfirm.length + gone.length} hint="Oldest first"><List>{need}</List></Section>}
        {below.size > 0 && <Section title="Reports in" hint="This week"><div className="flex flex-col">{[...below.values()].map((b) => <a key={b.id} href={`#/overview/${b.id}`} className="flex flex-col gap-2.5 border-line px-[18px] py-3.5 text-[15px] hover:bg-soft [&+a]:border-t">
          <span className="font-medium break-words">{b.name}</span>
          {b.lines.map((l) => <span key={l.id} className="flex flex-col gap-1.5"><span className="flex justify-between gap-3"><span className="min-w-0 break-words text-mute">{l.title}</span><span className="shrink-0 tabular-nums">{l.submitted} of {l.expected}</span></span><Bar value={l.submitted / l.expected} hue={l.submitted / l.expected > 0.8 ? "green" : "yellow"} /></span>)}
        </a>)}</div></Section>}
      </div>
      {!d.week ? <div className="card"><Empty art icon={Inbox} title="No reports yet"><p>They show here once a week is published.</p></Empty></div>
        : <Section title="This week" hint="Tap one to see every report"><List>{d.events.map((e) => { const wait = e.startsAt && +new Date(e.startsAt) > Date.now() && !e.submitted; return <Row key={e.id} href={e.expected ? `event/${e.id}/${d.unit.id}` : undefined} icon={e.service ? Church : UsersRound} hue={e.service ? "main" : "teal"} title={e.title}
            sub={<>{line(e.startsAt ? when(e.startsAt) : `Due ${when(e.dueAt)}`, e.venue)}{!wait && <span className="block">{line(e.expected > 0 && `${total(e)} present`, online(e) !== null && `${online(e)} online`, e.first > 0 && `${e.first} first ${e.first === 1 ? "timer" : "timers"}`, e.offering > 0 && `${cedis(e.offering)} offering`)}</span>}</>}
            end={wait ? <Badge>Coming up</Badge> : e.expected ? <span className="shrink-0 text-right text-[15px] tabular-nums"><span className="font-semibold">{e.submitted} of {e.expected}</span><span className="sub block">reports in</span></span> : undefined} />; })}</List></Section>}
    </Page>
  );
}
const Need = ({ o, icon, hue, sub, end }: { o: Report; icon: LucideIcon; hue: Hue; sub: ReactNode; end?: ReactNode }) => <div className="row"><Tile icon={icon} hue={hue} /><a href={`#/view/${o.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-[1.4] font-medium break-words">{o.unit}<Status o={o} /></span><span className="sub">{sub}</span></a>{end}</div>;

/** The first days, before any week is published. */
function Setup() {
  const { bundle } = useStore();
  const units = useApi<UnitsRes>("units"), weeks = useApi<{ id: string; name: string; archived_at: string | null }[]>(can("weeks.manage") ? "weeks" : null);
  const n = bundle!.counts?.units ?? 0, led = units.data?.units.filter((u) => u.parentId && u.leaders.some((l) => l.role === "leader")).length ?? 0, w = weeks.data?.find((x) => !x.archived_at);
  const steps = [
    { done: n > 1, title: "Add your units", sub: n > 1 ? `${n} added` : "From church to cell", act: can("structure.manage"), href: "units", go: "Add units" },
    { done: led > 0, title: "Add the leaders", sub: led ? `${led} added` : "Each one gets a login by SMS", act: can("structure.manage"), href: "units", go: "Add leaders" },
    { done: false, title: w ? `Publish ${w.name}` : "Publish a week", sub: "Leaders see their first reports", act: can("weeks.manage"), href: w ? `week/${w.id}` : "weeks", go: "Open week" },
  ];
  const next = steps.find((s) => !s.done);
  return (
    <Page title={`Welcome, ${firstName(bundle!.me.name)}`} bar="Overview" over={longDay(new Date())} lead="3 steps to start.">
      <Section title="Set up the church" hint={`${steps.filter((s) => s.done).length} of 3 done`}><List>{steps.map((s) => <Row key={s.title} lead={s.done ? <Tick /> : <Hole />} title={s.title} sub={s.sub} end={!s.done && s.act ? <a className={cx("btn", s === next ? "btn-main" : "btn-line")} href={`#/${s.href}`}>{s.go}</a> : undefined} />)}</List></Section>
      <Empty art icon={Inbox} title="Reports will show here." />
    </Page>
  );
}

export function EventReports({ id, unit }: { id: string; unit?: string }) {
  const { bundle } = useStore();
  const r = useApi<Line[]>(`events/${id}/reports?unit=${unit ?? ""}`);
  const back = bundle!.me.kind === "leader" ? "overview" : unit ? `overview/${unit}` : "attendance/services";
  if (!r.data) return <Page title="Reports" back={back}><Loading error={r.error} retry={r.reload} rows={8} /></Page>;
  return (
    <Page title={r.data[0]?.title ?? "Reports"} crumb={unit ? "Overview" : "Attendance"} back={back} lead={r.data[0] && `${day(r.data[0].at)}. Due ${when(r.data[0].dueAt)}.`}>
      <ReportList rows={r.data} reload={r.reload} />
    </Page>
  );
}
const COUNTS = [["Present", "total"], ["Absent", "absent"], ["First timers", "first"], ["Visitors", "visitors"]] as const;
/** Who sent a report and who didn't, with a way to reopen the missed ones. Sent ones show their numbers: in columns on a wide screen, under the name on a phone. */
export function ReportList({ rows, reload, money }: { rows: Line[]; reload: () => Promise<void>; money?: boolean }) {
  const [show, setShow] = useState<"missing" | "sent" | "all">("missing");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false), [q, setQ] = useState("");
  const missing = rows.filter(isMissing), sent = rows.filter((o) => o.version > 0);
  const want = q.trim().toLowerCase(), list = { missing, sent, all: rows }[show].filter((o) => !want || `${o.unit} ${o.leader ?? ""} ${o.trail.join(" ")}`.toLowerCase().includes(want));
  const table = show !== "missing" && list.some((o) => o.version > 0 && !o.noMeetingReason), calls = list.some((o) => o.phone && isMissing(o));
  const canOpen = can("reports.reopen"), missed = missing.filter((o) => o.status === "missed");
  return (
    <>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Segments label="Show" value={show} onChange={setShow} options={[["missing", `Not sent (${missing.length})`], ["sent", `Sent (${sent.length})`], ["all", `All (${rows.length})`]]} />
        {rows.length > 8 && <div className="lg:w-72"><Find label="Find a report" placeholder="Unit or leader" value={q} onChange={setQ} /></div>}
      </div>
      {canOpen && show === "missing" && missed.length > 0 && <div className="flex flex-wrap gap-2.5 max-sm:[&>.btn]:flex-1"><button type="button" className="btn btn-line" onClick={() => setPicked(picked.size === missed.length ? new Set() : new Set(missed.map((o) => o.id)))}>{picked.size === missed.length ? "Choose none" : `Choose all ${missed.length} missed`}</button><button type="button" className="btn btn-main" disabled={!picked.size} onClick={() => setOpen(true)}><LockOpen size={18} strokeWidth={1.75} aria-hidden />Reopen {picked.size || ""}</button></div>}
      {list.length ? <List>
        {table && <div aria-hidden className="hidden items-center lg:flex"><div className="row !min-h-11 min-w-0 flex-1 text-[14px] font-medium text-mute"><span className="min-w-0 flex-1">Unit</span>{COUNTS.map(([label]) => <span key={label} className="w-[84px] shrink-0 text-right">{label}</span>)}<span className="w-[150px] shrink-0 pl-5">Report</span></div>{calls && <span className="w-[52px] shrink-0" />}</div>}
        {list.map((o) => {
        const counted = table && o.version > 0 && !o.noMeetingReason;
        const inner = <><span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="leading-[1.4] font-medium break-words">{o.unit}</span><span className="sub">{line(o.trail.slice(-1)[0], o.leader ?? "no leader yet", o.watched > 0 && `${o.watched} online`, money && o.version > 0 && o.offering ? `${cedis(o.offering)} offering` : "")}</span></span>{table && <span className={cx("order-last w-full grid-cols-4 gap-2 lg:order-none lg:flex lg:w-auto lg:gap-3", counted ? "grid" : "hidden")}>{COUNTS.map(([label, key]) => <span key={key} className="flex flex-col-reverse justify-end lg:w-[84px] lg:shrink-0 lg:text-right"><span className="sub lg:sr-only">{label}</span>{counted ? <span className={cx("tabular-nums", key === "total" ? "font-semibold" : !o[key] && "text-mute")}>{o[key]}</span> : <span aria-hidden className="text-mute">–</span>}</span>)}</span>}<span className={cx("shrink-0", table && "lg:w-[150px] lg:pl-5")}><Status o={o} /></span></>;
        const call = o.phone && isMissing(o) && <a className="btn btn-icon mr-2" href={`tel:${o.phone}`} aria-label={`Call ${o.leader}`}><Phone size={20} strokeWidth={1.75} aria-hidden /></a>;
        return <div key={o.id} className="flex items-center">{canOpen && show === "missing" && o.status === "missed"
          ? <label className="row min-w-0 flex-1 cursor-pointer"><input type="checkbox" className="tickbox" checked={picked.has(o.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(o.id); else n.delete(o.id); return n; })} />{inner}</label>
          : <a className={cx("row min-w-0 flex-1", table && "flex-wrap lg:flex-nowrap")} href={`#/view/${o.id}`}>{inner}</a>}{call || (table && calls && <span className="hidden w-[52px] shrink-0 lg:block" />)}</div>;
      })}</List> : want ? <div className="card"><Empty icon={Inbox} title={`Nothing for ${q.trim()}`} /></div>
        : <div className="card"><Empty art icon={show === "missing" && rows.length ? CheckCheck : Inbox} hue={show === "missing" && rows.length ? "green" : "main"} title={show === "sent" && rows.length ? "No reports yet" : rows.some((o) => !o.optional) ? "Every report is in" : "No reports are due here"} /></div>}
      <Leaving>{open && <Reopen key="open" ids={[...picked]} onClose={() => setOpen(false)} onDone={async () => { setOpen(false); setPicked(new Set()); await reload(); }} />}</Leaving>
    </>
  );
}
function Reopen({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => Promise<void> }) {
  const [until, setUntil] = useState(() => new Date(Date.now() + 864e5).toISOString().slice(0, 14) + "00");
  const a = useAction();
  return <Sheet title={`Reopen ${reports(ids.length)}`} icon={LockOpen} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { const r = await api<{ reopened: number }>("POST", "reopen", { ids, until: `${until}:00.000Z` }); toast(`${r.reopened} reopened`, false, { sub: "Their leaders can send them now" }); await onDone(); }); }}><p className="lead">They can send it until the time you choose. It still counts as late, and they still pay the fee.</p><Text label="Close again at" type="datetime-local" value={until} onChange={setUntil} required /><Problem error={a.error} /><Submit busy={a.busy}>Reopen</Submit></form></Sheet>;
}

type Full = Omit<Report, "marks"> & { eventId: string; reviewedBy: string | null; counts: { present: number; absent: number; online: number; firstTimers: number; visitors: number }; marks: { name: string; mark: string; cell: string }[]; visitorNames: { name: string; phone: string }[] };
export function ReportView({ id }: { id: string }) {
  const { bundle } = useStore();
  const r = useApi<Full>(`reports/${id}`);
  const o = r.data, kind = bundle!.meetings?.find((l) => l.name === o?.level);
  const back = bundle!.me.kind === "leader" ? "overview" : !o ? "" : o.kind === "service" ? `event/${o.eventId}` : kind ? `reports/${kind.id}` : "";
  if (!o) return <Page title="Report" back={back}><Loading error={r.error} retry={r.reload} rows={6} kpis /></Page>;
  const names = (m: string) => o.marks.filter((x) => x.mark === m).map((x) => x.name);
  const block = (title: string, list: string[]) => list.length > 0 && <Section title={title} count={list.length}><div className="grid gap-x-2 py-1.5 sm:grid-cols-2 xl:grid-cols-3">{list.map((n, i) => <span key={i} className="flex min-h-12 items-center gap-3 px-[18px] text-[15px] font-medium"><Avatar name={n} size={32} />{n}</span>)}</div></Section>;
  const c = o.counts;
  return (
    <Page title={o.unit} bar="Report" crumb={o.title} back={back} lead={`${o.title}, ${day(o.at)}`} action={<Status o={o as unknown as Report} />}>
      {o.version ? <>
        {o.noMeetingReason ? <Tip icon={CalendarX} hue="yellow"><span className="font-medium">No meeting.</span> {o.noMeetingReason}</Tip> : <Kpis four>
          <Kpi icon={UsersRound} hue="main" label={o.kind === "meeting" ? "Present" : "At church"} value={c.present + c.visitors + c.firstTimers} note={`${c.present} ${c.present === 1 ? "member" : "members"}`} /><Kpi icon={CalendarX} hue="wine" label="Absent" value={c.absent} note="Members" />
          <Kpi icon={UserPlus} hue="teal" label="First timers" value={c.firstTimers} note="New that day" /><Kpi icon={UsersRound} hue="yellow" label="Visitors" value={c.visitors} note="For the day" />{o.optional && <Watched n={c.online} />}</Kpis>}
        <List><Fact label="Sent">{line(when(o.receivedAt!), o.submittedBy)}</Fact>{o.reviewedBy && <Fact label="Reviewed by">{o.reviewedBy}</Fact>}
          {o.kind === "meeting" && !o.noMeetingReason && <Fact label="Offering">{cedis(o.offering ?? 0)}{o.offeringStatus && <OfferingBadge status={o.offeringStatus} />}</Fact>}{o.recipient && <Fact label="Given to">{o.recipient}</Fact>}
          {o.owed > 0 && <Fact label="Fee"><span className="text-danger">{cedis(o.owed)}</span></Fact>}</List>
        {block("Present", names("present"))}{block("First timers", names("first_timer"))}{block("Online", names("online"))}{block("Absent", names("absent"))}{block("Visitors", o.visitorNames.map((v) => v.name))}
        {o.hasPhoto ? <MeetingPhoto src={`/api/v1/reports/${id}/photo`} alt={`${o.unit} meeting`} /> : o.photoExpected && !o.noMeetingReason && <Tip icon={ImageOff} hue="yellow">The photo hasn&rsquo;t come yet.</Tip>}
      </> : <><div className="card"><Empty art icon={Hourglass} hue="yellow" title={o.optional ? "Not sent" : "Not sent yet"}><p>{o.optional ? "This report is optional." : `Due ${when(o.dueAt)}.`}</p></Empty></div>{o.owed > 0 && <List><Fact label="Fee"><span className="text-danger">{cedis(o.owed)}</span></Fact></List>}</>}
    </Page>
  );
}

/** Small, at the end of the report. Tap it to see it properly. */
function MeetingPhoto({ src, alt }: { src: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return <Section title="Photo" hint="Tap to see it bigger">
    <div className="p-[18px]"><button type="button" aria-label={`See the photo of ${alt}`} className="press block max-w-full" onClick={() => setOpen(true)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="h-40 w-auto max-w-full rounded-2xl bg-soft object-cover md:h-52" /></button></div>
    <Leaving>{open && <Sheet key="photo" title={alt} onClose={() => setOpen(false)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-2xl bg-soft object-contain" /></Sheet>}</Leaving>
  </Section>;
}

const short = (o: Report) => (o.status === "review_no_meeting" ? o.noMeetingReason : o.status === "review_late" ? `${o.title}, no signal` : `${o.title}, the app was down`);
export function Reviews() {
  const r = useApi<Report[]>("reviews");
  const [chosen, setChosen] = useState<string | null>(null);
  const o = r.data?.find((x) => x.id === chosen) ?? r.data?.[0];
  const n = r.data?.length ?? 0;
  return (
    <Page title="Reviews" lead={r.data && (n ? `${n} ${n === 1 ? "leader is" : "leaders are"} waiting for your answer.` : "Nobody is waiting for you.")}>
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : !o ? <div className="card"><Empty art icon={CheckCheck} hue="green" title="Nothing to review"><p>Late reports and missed meetings show here.</p></Empty></div>
        : <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Section title="Waiting" count={n}><div className="rows">{r.data.map((x) => <button key={x.id} type="button" aria-pressed={x === o} onClick={() => setChosen(x.id)} className={cx("row", x === o && "!bg-tint")}><Avatar name={x.leader ?? x.unit} /><span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="flex flex-wrap items-center gap-2 leading-[1.4] font-medium break-words">{x.unit}<Status o={x} /></span><span className="sub">{short(x)}</span></span></button>)}</div></Section>
          <Decide key={o.id} o={o} onDone={async () => { setChosen(null); await r.reload(); void refresh().catch(() => {}); }} /></div>}
    </Page>
  );
}
function Decide({ o, onDone }: { o: Report; onDone: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const a = useAction(), free = noFee(o); // nothing to charge in a week without fees
  const act = (approve: boolean) => a.run(async () => { if (!approve && !note.trim()) throw new Error("Write a note so they know why."); await api("POST", `reviews/${o.id}`, { approve, note }); toast(free ? (approve ? "Approved" : "Not approved") : approve ? "No fee" : "Fee charged"); await onDone(); });
  const step = (icon: LucideIcon, hue: Hue, title: string, sub: string) => <li className="relative flex gap-3 pb-4 last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:top-8 [&:not(:last-child)]:before:bottom-0 [&:not(:last-child)]:before:left-4 [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-line"><Tile icon={icon} hue={hue} size={32} /><span><span className="block font-medium">{title}</span><span className="sub">{sub}</span></span></li>;
  return (
    <Section title={o.unit} hint={line(o.leader, o.title, day(o.at))}>
      <div className="pop flex flex-col gap-4 p-[18px]" key={o.id}>
        {o.status === "review_no_meeting" ? <Tip icon={CalendarX} hue="yellow"><span className="font-medium">No meeting.</span> {o.noMeetingReason}</Tip> : <ol>
          {o.finishedAt && step(CircleCheck, "green", "Leader finished", when(o.finishedAt))}{step(CalendarClock, "yellow", "Deadline", when(o.dueAt))}
          {o.receivedAt ? step(Send, "main", "We received it", `${day(o.receivedAt)}, ${clock(o.receivedAt)}`) : step(Hourglass, "wine", "Not received", "The app was down before the deadline")}</ol>}
        {o.version > 0 && !o.noMeetingReason && <a className="link self-start" href={`#/view/${o.id}`}><FileSearch size={18} strokeWidth={1.75} aria-hidden className="mr-2" />See the report</a>}
        {can("reviews.decide") ? <Text label="Note to the leader" hint={free ? "Only if you don’t approve it." : "Only if you charge the fee."} value={note} onChange={(v) => { setNote(v); a.clear(); }} maxLength={500} /> : <p className="lead">Only an admin can decide this.</p>}
        <Problem error={a.error} />
      </div>
      {can("reviews.decide") && <div className="flex justify-end gap-2.5 border-t border-line px-[18px] py-3.5 max-sm:[&>.btn]:flex-1"><button type="button" className="btn btn-line" disabled={a.busy} onClick={() => act(false)}><ReceiptText size={18} strokeWidth={1.75} aria-hidden />{free ? "Don’t approve" : "Charge the fee"}</button><Submit type="button" icon={CheckIcon} busy={a.busy} onClick={() => act(true)}>{free ? "Approve" : "No fee"}</Submit></div>}
    </Section>
  );
}

export function Offerings() {
  const { bundle } = useStore();
  const r = useApi<Report[]>("offerings");
  const [open, setOpen] = useState<Report | null>(null);
  const mine = r.data?.filter((o) => o.recipientId === bundle!.me.id && o.offeringStatus !== "confirmed") ?? [];
  const rest = r.data?.filter((o) => !mine.includes(o)) ?? [];
  const sum = (s: string[]) => (r.data ?? []).filter((o) => s.includes(o.offeringStatus!)).reduce((n, o) => n + (o.offering ?? 0), 0);
  const row = (o: Report, act: boolean) => <Row key={o.id} onClick={act ? () => setOpen(o) : undefined} href={act ? undefined : `view/${o.id}`} icon={HandCoins} hue={o.offeringStatus === "confirmed" ? "green" : o.offeringStatus === "disputed" ? "wine" : "yellow"} title={<span className="tabular-nums">{cedis(o.offering!)}</span>} sub={<>{o.unit}, {day(o.at)}{!act && `, to ${o.recipient}`}{o.offeringNote && <span className="block">{o.offeringNote}</span>}</>} end={<OfferingBadge key={o.offeringStatus!} status={o.offeringStatus!} />} />;
  return (
    <Page title="Offerings" lead="Whoever got the money confirms the amount.">
      {!r.data ? <Loading error={r.error} retry={r.reload} kpis /> : !r.data.length ? <div className="card"><Empty art icon={HandCoins} hue="violet" title="No offerings yet"><p>They come with meeting reports.</p></Empty></div> : <>
        <Kpis><Kpi icon={CircleCheck} hue="green" label="Confirmed" value={cedis(sum(["confirmed"]))} note="Received" /><Kpi icon={Hourglass} hue="yellow" label="Waiting" value={cedis(sum(["pending", "disputed"]))} note="Not confirmed yet" /></Kpis>
        {mine.length > 0 && <Section title="Waiting for you" count={mine.length}><List>{mine.map((o) => row(o, true))}</List></Section>}
        {rest.length > 0 && <Section title={mine.length ? "Others" : "All offerings"}><List>{rest.map((o) => row(o, false))}</List></Section>}
      </>}
      <Leaving>{open && <Confirm key={open.id} o={open} onClose={() => setOpen(null)} onDone={async () => { setOpen(null); await r.reload(); void refresh().catch(() => {}); }} />}</Leaving>
    </Page>
  );
}
function Confirm({ o, onClose, onDone }: { o: Report; onClose: () => void; onDone: () => Promise<void> }) {
  const [wrong, setWrong] = useState(false), [note, setNote] = useState("");
  const a = useAction();
  const act = (confirm: boolean) => a.run(async () => { await api("POST", `offerings/${o.id}`, { confirm, note: confirm ? "" : note }); toast(confirm ? "Confirmed" : "We told the leader"); await onDone(); });
  return <Sheet title={o.unit} icon={HandCoins} hue="violet" onClose={onClose}><div className="flex flex-col gap-4"><p className="lead">{o.submittedBy} says they gave you</p><p className="digit text-[36px] leading-tight font-bold tracking-[-0.03em] tabular-nums">{cedis(o.offering!)}</p>
    {wrong && <Text label="What is wrong?" hint="For example, the amount you got." value={note} onChange={setNote} maxLength={300} autoFocus />}<Problem error={a.error} />
    <div className="grid gap-2.5 sm:grid-cols-2">{wrong ? <button className="btn btn-danger" disabled={a.busy} onClick={() => act(false)}>Tell the leader</button> : <button className="btn btn-line" onClick={() => setWrong(true)}><X size={18} strokeWidth={1.75} aria-hidden />That&rsquo;s not right</button>}<Submit type="button" icon={CheckIcon} busy={a.busy} onClick={() => act(true)}>I received it</Submit></div></div></Sheet>;
}
