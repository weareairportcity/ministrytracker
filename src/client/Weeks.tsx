"use client";
import { Archive, ArchiveRestore, Building2, CalendarDays, CalendarX, Church, Clock, Combine, MapPin, Megaphone, MonitorPlay, PencilLine, Plus, ReceiptText, Send, Trash2, TriangleAlert, UsersRound, Waypoints } from "lucide-react";
import { useState } from "react";
import { clock, day, freeName, sameName, when } from "@/shared/rules";
import { api, can, go, toast, useApi } from "./store";
import type { UnitsRes } from "./People";
import { Leaving } from "./motion";
import { Badge, Check, cx, Empty, Field, List, Loading, Page, Problem, Row, Section, Segments, Select, Sheet, Submit, Sure, Text, Tile, useAction } from "./ui";

type Week = { id: string; name: string; starts_on: string; ends_on: string; published_at: string | null; archived_at: string | null; /** Missed reports cost a fee this week. */ fines: boolean; services: number };
type Service = { id: string; type_id: string; type: string; name: string; starts_at: string; venue: string; mode: "onsite" | "online" | "both"; reminders: string[]; due_at: string; online_total: number | null; online_by: string | null; cancelled_at: string | null; unit_ids: string[]; /** Names of the units it is for. */ for_units: string[]; joint: boolean };
export type ServiceType = { id: string; name: string; weekday: number; start_time: string; reminder_times: string[]; due_time: string; in_new_weeks: boolean };
type Meeting = { id: string; level: string; enabled: boolean; due_at: string; reminders: string[] };
type Detail = Omit<Week, "services"> & { /** Has reports or fees, so it can only be archived. */ keep: boolean; meetings: Meeting[]; services: Service[]; types: ServiceType[]; warnings: { on: string; kind: "none" | "twice"; name: string }[] };

// Ghana is UTC all year, so the ISO text is the local time.
const local = (iso: string) => iso.slice(0, 16);
const iso = (v: string) => `${v}:${v.endsWith("23:59") ? "59" : "00"}.000Z`;
const span = (w: { starts_on: string; ends_on: string }) => `${day(w.starts_on)} to ${day(w.ends_on)}`;

/** A short list of times, each removable. */
export function Times({ label, values, onChange, type }: { label: string; values: string[]; onChange: (v: string[]) => void; type: "time" | "datetime-local" }) {
  return (
    <fieldset className="flex flex-col gap-2"><legend className="mb-1.5 text-[14px] font-medium">{label}</legend>
      {values.map((v, i) => <div key={i} className="flex gap-2"><input className="field" type={type} aria-label={`${label} ${i + 1}`} value={v} onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))} /><button type="button" className="btn btn-text btn-icon" aria-label={`Remove ${label.toLowerCase().replace(/s$/, "")} ${i + 1}`} onClick={() => onChange(values.filter((_, j) => j !== i))}><Trash2 size={20} strokeWidth={1.75} aria-hidden /></button></div>)}
      {values.length < 6 && <button type="button" className="btn btn-line self-start" onClick={() => onChange([...values, values[values.length - 1] ?? (type === "time" ? "15:00" : "")])}><Plus size={18} strokeWidth={1.75} aria-hidden />Add reminder</button>}
    </fieldset>
  );
}

export function Weeks() {
  const r = useApi<Week[]>("weeks");
  const [adding, setAdding] = useState(false);
  const live = r.data?.filter((w) => !w.archived_at) ?? [], old = r.data?.filter((w) => w.archived_at) ?? [], last = live[0];
  const row = (w: Week) => <Row key={w.id} href={`week/${w.id}`} icon={w.archived_at ? Archive : CalendarDays} hue={w.archived_at ? "violet" : undefined} title={w.name} sub={`${span(w)}, ${w.services} ${w.services === 1 ? "service" : "services"}${w.fines ? "" : ", no fees"}`} end={<Badge key={String(w.published_at)} tone={w.published_at && !w.archived_at ? "good" : "soft"}>{w.archived_at ? "Archived" : w.published_at ? "Published" : "Draft"}</Badge>} />;
  return (
    <Page title="Weeks" lead="Leaders see a week once you publish it." action={can("weeks.manage") && <button className="btn btn-main" onClick={() => setAdding(true)}><Plus size={18} strokeWidth={1.75} aria-hidden />New week</button>}>
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : live.length ? <List>{live.map(row)}</List>
        : <div className="card"><Empty art icon={CalendarDays} title="No weeks yet"><p>Add the first one. Your usual services are filled in.</p></Empty></div>}
      {old.length > 0 && <Section title="Archived" count={old.length} hint="Kept for the record"><List>{old.map(row)}</List></Section>}
      <Leaving>{adding && <NewWeek key="new" last={last} onClose={() => setAdding(false)} />}</Leaving>
    </Page>
  );
}
function NewWeek({ last, onClose }: { last?: Week; onClose: () => void }) {
  const monday = () => { const d = new Date(last ? Date.parse(last.ends_on) + 864e5 : Date.now()); if (!last) d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const [name, setName] = useState(last?.name.match(/\d+$/) ? last.name.replace(/\d+$/, (n) => String(Number(n) + 1)) : "Week 1"), [start, setStart] = useState(monday), [copy, setCopy] = useState(Boolean(last)), [fines, setFines] = useState(true);
  const a = useAction();
  return <Sheet title="New week" icon={CalendarDays} hue="main" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { const r = await api<{ id: string }>("POST", "weeks", { name, startsOn: start, copyFrom: copy ? last?.id : null, fines }); go(`week/${r.id}`); }); }}>
    <Text label="Name" value={name} onChange={setName} required /><Text label="Starts on" type="date" hint="A week is 7 days, usually from Monday." value={start} onChange={setStart} required />
    {last && <Check label={`Copy ${last.name}`} hint="Same services, places and deadlines." checked={copy} onChange={setCopy} />}
    <Check label="Charge fees" hint={fines ? "Leaders pay for reports they miss." : "Nobody pays for a missed report this week."} checked={fines} onChange={setFines} />
    <Problem error={a.error} /><Submit busy={a.busy}>Create draft</Submit>
  </form></Sheet>;
}

export function WeekPage({ id }: { id: string }) {
  const r = useApi<Detail>(`weeks/${id}`);
  const [editing, setEditing] = useState(false), [sure, setSure] = useState(false), [away, setAway] = useState(false);
  const [online, setOnline] = useState<Service | null>(null);
  const a = useAction(), x = useAction(), f = useAction();
  const w = r.data;
  if (!w) return <Page title="Week" back="weeks"><Loading error={r.error} retry={r.reload} rows={6} /></Page>;
  const manage = can("weeks.manage"), edit = manage && !w.archived_at;
  const groups = [...new Set(w.warnings.map((x) => `${x.on}|${x.kind}`))].map((k) => { const [on, kind] = k.split("|"); return { on, kind, names: w.warnings.filter((x) => x.on === on && x.kind === kind).map((x) => x.name) }; });
  const live = w.services.filter((s) => !s.cancelled_at);
  const twice = live.find((s, i) => live.slice(0, i).some((o) => sameName(o.name, s.name)));
  return (
    <Page title={w.name} crumb="Weeks" back="weeks" lead={`${span(w)}. ${w.archived_at ? "Archived." : w.published_at ? "Published." : "Not published yet."}`} action={edit && <><a className="btn btn-line" href={`#/service/${id}/new`}><Plus size={18} strokeWidth={1.75} aria-hidden />Add service</a>{!w.published_at && <button type="button" className="btn btn-main" onClick={() => setSure(true)}><Megaphone size={18} strokeWidth={1.75} aria-hidden />Publish {w.name}</button>}</>}>
      {edit && twice && <List><Row icon={TriangleAlert} hue="yellow" title={`Two services are called ${twice.name}`} sub={w.published_at ? "Give each one its own name." : "Give each one its own name, then publish."} /></List>}
      {edit && groups.length > 0 && <List>{groups.map((g) => <Row key={g.on + g.kind} icon={TriangleAlert} hue="yellow" title={g.kind === "none" ? `${g.names.length} with no service on ${g.on}` : `${g.names.length} expected twice on ${g.on}`} sub={<>{g.names.slice(0, 8).join(", ")}{g.names.length > 8 && ` and ${g.names.length - 8} more`}</>} />)}</List>}
      <section className="rounded-[20px] bg-soft p-3">
        <h2 className="flex min-h-9 items-center gap-2 px-1.5 pb-2">Services<span className="font-normal text-mute tabular-nums">{live.length}</span></h2>
        {w.services.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{w.services.map((s) => (
          <div key={s.id} className="card flex flex-col gap-3 !rounded-2xl p-4">
            <div className="flex min-h-8 items-center justify-between"><span className="badge !bg-[#fff0e8] !text-strong">{day(s.starts_at)}</span>{s.cancelled_at ? <Badge>Cancelled</Badge> : edit && <a className="btn btn-icon -my-1.5 -mr-2" href={`#/service/${id}/${s.id}`} aria-label={`Edit ${s.name}`}><PencilLine size={18} strokeWidth={1.75} aria-hidden /></a>}</div>
            <h3 className="leading-[1.4] font-semibold break-words">{s.name}</h3>
            <ul className="flex flex-col gap-1.5 text-[15px] text-note [&>li]:flex [&>li]:items-center [&>li]:gap-2.5 [&_svg]:shrink-0">
              <li><UsersRound size={17} strokeWidth={1.75} aria-hidden /><span className="min-w-0 break-words"><span className="sr-only">For </span>{s.joint ? "Whole church" : s.for_units.length > 4 ? `${s.for_units.slice(0, 3).join(", ")} and ${s.for_units.length - 3} more` : s.for_units.join(", ")}</span></li>
              <li><Clock size={17} strokeWidth={1.75} aria-hidden />{clock(s.starts_at)}</li>
              <li className={s.venue || s.mode === "online" ? "" : "!text-[#765400]"}><MapPin size={17} strokeWidth={1.75} aria-hidden />{s.mode === "online" ? "Online only" : s.venue || "No venue yet"}</li>
              {s.mode !== "online" && <li><Send size={17} strokeWidth={1.75} aria-hidden />Due {when(s.due_at)}</li>}
              {s.mode !== "onsite" && <li><MonitorPlay size={17} strokeWidth={1.75} aria-hidden />{s.online_total === null ? "Online total not entered" : `${s.online_total} online, from ${s.online_by}`}</li>}
            </ul>
            {!s.cancelled_at && !w.archived_at && s.mode !== "onsite" && can("online.enter") && <button className="btn btn-line mt-auto" onClick={() => setOnline(s)}>{s.online_total === null ? "Enter online total" : "Change online total"}</button>}
          </div>))}</div> : <Empty icon={Church} title="No services this week"><p>Add one, or leave it if there are only meetings.</p></Empty>}
      </section>
      <Section title="Meetings" hint="One report each week" action={edit && w.meetings.length > 0 && <button className="link" onClick={() => setEditing(true)}>Edit meetings</button>}>
        <List>{w.meetings.map((m) => <Row key={m.id} icon={UsersRound} hue="teal" title={`${m.level} meetings`} sub={m.enabled ? `Due ${when(m.due_at)}` : "Not this week"} end={<Badge tone={m.enabled ? "good" : "soft"}>{m.enabled ? "On" : "Off"}</Badge>} />)}</List>
      </Section>
      <div className="flex flex-col gap-3"><List><Row icon={ReceiptText} hue={w.fines ? "yellow" : "green"} title={w.fines ? "Fees are on" : "No fees this week"} sub={w.fines ? "Leaders pay for reports they miss." : "A missed report still shows as missed, but nobody pays."}
        end={edit ? <button type="button" className="btn btn-line !min-h-11" aria-label={`Turn fees ${w.fines ? "off" : "on"}`} disabled={f.busy} onClick={() => f.run(async () => { await api("PATCH", `weeks/${id}`, { fines: !w.fines }); toast(w.fines ? "No fees this week" : "Fees are on", false, { sub: w.fines ? "Fees already charged stay" : "For reports not due yet" }); await r.reload(); })}>{w.fines ? "Turn off" : "Turn on"}</button> : undefined} /></List><Problem error={f.error} /></div>
      {manage && (w.archived_at ? <div className="flex flex-col items-start gap-3"><Problem error={x.error} /><button type="button" className="btn btn-line max-sm:w-full" disabled={x.busy} onClick={() => x.run(async () => { await api("POST", `weeks/${id}/restore`); toast(`${w.name} is back`); await r.reload(); })}><ArchiveRestore size={18} strokeWidth={1.75} aria-hidden />Bring {w.name} back</button></div>
        : <button type="button" className={cx("btn self-start max-sm:w-full", w.keep ? "btn-line" : "btn-danger")} onClick={() => setAway(true)}>{w.keep ? <Archive size={18} strokeWidth={1.75} aria-hidden /> : <Trash2 size={18} strokeWidth={1.75} aria-hidden />}{w.keep ? "Archive" : "Delete"} {w.name}</button>)}
      <Leaving>{away && <Sure key="away" title={`${w.keep ? "Archive" : "Delete"} ${w.name}?`} icon={w.keep ? Archive : Trash2} yes={w.keep ? "Archive week" : "Delete week"} no="Keep it" busy={x.busy} error={x.error} onClose={() => { setAway(false); x.clear(); void r.reload(); }} onYes={() => x.run(async () => { await api(w.keep ? "POST" : "DELETE", w.keep ? `weeks/${id}/archive` : `weeks/${id}`); toast(w.keep ? `${w.name} is archived` : `${w.name} is deleted`); go("weeks"); })}>{w.keep ? "Reports and fees stay. Reports not sent yet and not due yet are no longer needed. You can bring it back." : <>{w.published_at && "No one has sent a report, so nothing is lost. Leaders stop seeing it. "}You can&rsquo;t undo this.</>}</Sure>}</Leaving>
      <Leaving>{sure && <Sheet key="sure" title={`Publish ${w.name}?`} icon={Megaphone} hue="main" onClose={() => setSure(false)}><p className="lead mb-5">Leaders will see it now. {w.fines ? "Missed reports will cost them a fee." : "There are no fees this week."}</p><Problem error={a.error} /><div className="mt-4 grid grid-cols-2 gap-2.5"><button type="button" className="btn btn-line" onClick={() => setSure(false)}>Not yet</button><Submit busy={a.busy} type="button" onClick={() => a.run(async () => { await api("PATCH", `weeks/${id}`, { publish: true }); setSure(false); toast(`${w.name} is published`); await r.reload(); })}>Publish now</Submit></div></Sheet>}</Leaving>
      <Leaving>{editing && <Meetings key="meetings" week={w} onClose={() => setEditing(false)} onDone={async () => { setEditing(false); toast("Saved"); await r.reload(); }} />}
      {online && <Online key="online" s={online} onClose={() => setOnline(null)} onDone={async () => { setOnline(null); toast("Saved"); await r.reload(); }} />}</Leaving>
    </Page>
  );
}
function Online({ s, onClose, onDone }: { s: Service; onClose: () => void; onDone: () => Promise<void> }) {
  const [n, setN] = useState(s.online_total === null ? "" : String(s.online_total));
  const a = useAction();
  return <Sheet title={s.name} icon={MonitorPlay} hue="violet" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("POST", `services/${s.id}/online`, { total: Number(n) }); await onDone(); }); }}><Text label="People online" hint="We never add this to the people at church." inputMode="numeric" value={n} onChange={(v) => setN(v.replace(/\D/g, ""))} required /><Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
function Meetings({ week, onClose, onDone }: { week: Detail; onClose: () => void; onDone: () => Promise<void> }) {
  const [ms, setMs] = useState(week.meetings.map((m) => ({ ...m, due: local(m.due_at), rem: m.reminders.map(local) })));
  const a = useAction();
  const set = (id: string, p: object) => setMs((x) => x.map((m) => (m.id === id ? { ...m, ...p } : m)));
  return <Sheet title="Meetings this week" icon={UsersRound} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("PATCH", `weeks/${week.id}`, { meetings: ms.map((m) => ({ id: m.id, enabled: m.enabled, dueAt: iso(m.due), reminders: m.rem.filter(Boolean).sort().map(iso) })) }); await onDone(); }); }}>
    {ms.map((m) => <div key={m.id} className="flex flex-col gap-3 border-b border-line pb-6"><Check label={`${m.level} meetings`} checked={m.enabled} onChange={(v) => set(m.id, { enabled: v })} />{m.enabled && <><Text label="Report due" type="datetime-local" value={m.due} onChange={(v) => set(m.id, { due: v })} required /><Times label="Reminders" type="datetime-local" values={m.rem} onChange={(rem) => set(m.id, { rem })} /></>}</div>)}
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
  </form></Sheet>;
}

export function ServicePage({ weekId, id }: { weekId: string; id: string }) {
  const w = useApi<Detail>(`weeks/${weekId}`), u = useApi<UnitsRes>("units");
  if (!w.data || !u.data) return <Page title="Service" back={`week/${weekId}`}><Loading error={w.error ?? u.error} retry={() => { void w.reload(); void u.reload(); }} rows={6} /></Page>;
  return <ServiceForm week={w.data} units={u.data} service={w.data.services.find((s) => s.id === id) ?? null} />;
}
function ServiceForm({ week, units: { units, levels }, service: s }: { week: Detail; units: UnitsRes; service: Service | null }) {
  const root = units.find((u) => !u.parentId)!;
  const onDay = (weekday: number) => { const d = new Date(week.starts_on); d.setUTCDate(d.getUTCDate() + ((weekday - d.getUTCDay() + 7) % 7)); return d.toISOString().slice(0, 10); };
  const t0 = week.types[0];
  const taken = week.services.filter((x) => !x.cancelled_at && x.id !== s?.id).map((x) => x.name);
  const [f, setF] = useState(() => s ? { typeId: s.type_id, name: s.name, date: s.starts_at.slice(0, 10), time: s.starts_at.slice(11, 16), venue: s.venue, mode: s.mode, reminders: s.reminders.map((r) => r.slice(11, 16)), due: s.due_at.slice(11, 16) }
    : { typeId: t0?.id ?? "", name: t0 ? freeName(t0.name, taken) : "", date: t0 ? onDay(t0.weekday) : week.starts_on, time: t0?.start_time ?? "09:00", venue: "", mode: "onsite" as Service["mode"], reminders: t0?.reminder_times ?? [], due: t0?.due_time ?? "23:59" });
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  const [joint, setJoint] = useState(!s || s.unit_ids.includes(root.id));
  const [picked, setPicked] = useState<Set<string>>(new Set(s?.unit_ids.filter((x) => x !== root.id)));
  const [sure, setSure] = useState(false);
  const a = useAction(), c = useAction();
  const holds = new Set(levels.filter((l) => l.holdsMembers).map((l) => l.id));
  const tree = (parent: string, depth: number): React.ReactNode => units.filter((u) => u.parentId === parent && !holds.has(u.levelId)).map((u) => (
    <div key={u.id} style={{ paddingLeft: depth ? 28 : 0 }}><Check label={u.name} checked={picked.has(u.id)} onChange={(v) => setPicked((o) => { const n = new Set(o); if (v) n.add(u.id); else n.delete(u.id); return n; })} />{!picked.has(u.id) && tree(u.id, depth + 1)}</div>));
  const back = `week/${week.id}`, clash = taken.some((n) => sameName(n, f.name));
  return (
    <Page title={s ? s.name : "Add service"} crumb={week.name} back={back}>
      <form className="flex w-full max-w-[720px] flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api(s ? "PATCH" : "POST", s ? `services/${s.id}` : "services", { ...f, reminders: [...new Set(f.reminders.filter(Boolean))].sort(), weekId: week.id, unitIds: joint ? [root.id] : [...picked] }); toast("Saved"); go(back); }); }}>
        <Section title="The service"><div className="flex flex-col gap-4 p-[18px]">
          <Select label="Kind of service" value={f.typeId} onChange={(v) => { const t = week.types.find((x) => x.id === v)!; set(s ? { typeId: v } : { typeId: v, name: freeName(t.name, taken), date: onDay(t.weekday), time: t.start_time, reminders: t.reminder_times, due: t.due_time }); }}>{week.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          <Text label="Name" value={f.name} onChange={(name) => set({ name })} error={clash ? "Another service this week has this name." : undefined} required />
          <div className="grid grid-cols-2 max-[359px]:grid-cols-1 gap-3"><Text label="Date" type="date" min={week.starts_on} max={week.ends_on} value={f.date} onChange={(date) => set({ date })} required /><Text label="Starts" type="time" value={f.time} onChange={(time) => set({ time })} required /></div>
          <Text label="Venue" value={f.venue} onChange={(venue) => set({ venue })} />
          <Field label="Where people attend">{() => <Segments label="Where people attend" value={f.mode} onChange={(mode) => set({ mode })} options={[["onsite", "At church", Building2], ["online", "Online", MonitorPlay], ["both", "Both", Combine]]} />}</Field>
          {f.mode !== "onsite" && <p className="text-mute">Staff enter one online total.{f.mode === "online" && " Cells don't take attendance."}</p>}
        </div></Section>
        <Section title="Who is expected"><div className="flex flex-col gap-4 p-[18px]">
          <Segments label="Who is expected" value={joint ? "joint" : "some"} onChange={(v) => setJoint(v === "joint")} options={[["joint", "Whole church", Church], ["some", "Chosen units", Waypoints]]} />
          {!joint && <div className="pop">{tree(root.id, 0)}</div>}
        </div></Section>
        {f.mode !== "online" && <Section title="Attendance deadline"><div className="flex flex-col gap-4 p-[18px]"><Text label="Due" type="time" hint="On the day of the service." value={f.due} onChange={(due) => set({ due })} required /><Times label="Reminders" type="time" values={f.reminders} onChange={(reminders) => set({ reminders })} /></div></Section>}
        <Problem error={a.error} />
        <div className="flex flex-wrap gap-3 max-sm:[&>.btn]:w-full"><Submit busy={a.busy} disabled={clash} className="min-h-[52px]">Save service</Submit>{s && <button type="button" className="btn btn-danger" onClick={() => setSure(true)}><CalendarX size={18} strokeWidth={1.75} aria-hidden />Cancel this service</button>}</div>
      </form>
      <Leaving>{sure && s && <Sure key="sure" title={`Cancel ${s.name}?`} icon={CalendarX} yes="Cancel service" no="Keep it" busy={c.busy} error={c.error} onClose={() => setSure(false)} onYes={() => c.run(async () => { await api("POST", `services/${s.id}/cancel`, {}); toast(`${s.name} cancelled`); go(back); })}>Its deadline and any fees go away. You can&rsquo;t undo this.</Sure>}</Leaving>
    </Page>
  );
}
