"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import { day, when } from "@/shared/rules";
import { api, can, go, toast, useApi } from "./store";
import type { UnitsRes } from "./People";
import { Badge, Check, Empty, Field, List, Loading, Page, Problem, Row, Section, Segments, Select, Sheet, Submit, Text, useAction } from "./ui";

type Week = { id: string; name: string; starts_on: string; ends_on: string; published_at: string | null; services: number };
type Service = { id: string; type_id: string; type: string; name: string; starts_at: string; venue: string; mode: "onsite" | "online" | "both"; reminders: string[]; due_at: string; online_total: number | null; online_by: string | null; cancelled_at: string | null; unit_ids: string[] };
export type ServiceType = { id: string; name: string; weekday: number; start_time: string; reminder_times: string[]; due_time: string; in_new_weeks: boolean };
type Meeting = { id: string; level: string; enabled: boolean; due_at: string; reminders: string[] };
type Detail = Omit<Week, "services"> & { meetings: Meeting[]; services: Service[]; types: ServiceType[]; warnings: { on: string; kind: "none" | "twice"; name: string }[] };

// Ghana is UTC all year, so the ISO text is the local time.
const local = (iso: string) => iso.slice(0, 16);
const iso = (v: string) => `${v}:${v.endsWith("23:59") ? "59" : "00"}.000Z`;
const span = (w: { starts_on: string; ends_on: string }) => `${day(w.starts_on)} to ${day(w.ends_on)}`;

/** A short list of times, each removable. */
export function Times({ label, values, onChange, type }: { label: string; values: string[]; onChange: (v: string[]) => void; type: "time" | "datetime-local" }) {
  return (
    <fieldset className="flex flex-col gap-2"><legend className="mb-1.5 px-1 font-medium">{label}</legend>
      {values.map((v, i) => <div key={i} className="flex gap-2"><input className="field" type={type} aria-label={`${label} ${i + 1}`} value={v} onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))} /><button type="button" className="btn btn-soft" onClick={() => onChange(values.filter((_, j) => j !== i))}>Remove</button></div>)}
      {values.length < 6 && <button type="button" className="btn btn-line self-start" onClick={() => onChange([...values, values[values.length - 1] ?? (type === "time" ? "15:00" : "")])}><Plus size={16} aria-hidden />Add reminder</button>}
    </fieldset>
  );
}

export function Weeks() {
  const r = useApi<Week[]>("weeks");
  const [adding, setAdding] = useState(false);
  const last = r.data?.[0];
  return (
    <Page title="Weeks" lead="Leaders can report once a week is published." action={can("weeks.manage") && <button className="btn btn-main" onClick={() => setAdding(true)}><Plus size={16} aria-hidden />New week</button>}>
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : r.data.length ? <List>{r.data.map((w) => <Row key={w.id} href={`week/${w.id}`} title={w.name} sub={`${span(w)} · ${w.services} ${w.services === 1 ? "service" : "services"}`} end={<Badge tone={w.published_at ? "solid" : "line"}>{w.published_at ? "Published" : "Draft"}</Badge>} />)}</List>
        : <Empty title="No weeks yet"><p>Create the first week. It starts with your usual services and deadlines, and you can change them before publishing.</p></Empty>}
      {adding && <NewWeek last={last} onClose={() => setAdding(false)} />}
    </Page>
  );
}
function NewWeek({ last, onClose }: { last?: Week; onClose: () => void }) {
  const monday = () => { const d = new Date(last ? Date.parse(last.ends_on) + 864e5 : Date.now()); if (!last) d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const [name, setName] = useState(last?.name.match(/\d+$/) ? last.name.replace(/\d+$/, (n) => String(Number(n) + 1)) : "Week 1"), [start, setStart] = useState(monday), [copy, setCopy] = useState(Boolean(last));
  const a = useAction();
  return <Sheet title="New week" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { const r = await api<{ id: string }>("POST", "weeks", { name, startsOn: start, copyFrom: copy ? last?.id : null }); go(`week/${r.id}`); }); }}>
    <Text label="Name" value={name} onChange={setName} required /><Text label="Starts on" type="date" hint="Weeks run for 7 days, usually from Monday." value={start} onChange={setStart} required />
    {last && <Check label={`Copy ${last.name}`} hint="Same services, venues and deadlines, moved to the new dates." checked={copy} onChange={setCopy} />}
    <Problem error={a.error} /><Submit busy={a.busy}>Create draft</Submit>
  </form></Sheet>;
}

export function WeekPage({ id }: { id: string }) {
  const r = useApi<Detail>(`weeks/${id}`);
  const [editing, setEditing] = useState(false);
  const [online, setOnline] = useState<Service | null>(null);
  const a = useAction();
  const w = r.data;
  if (!w) return <Page title="Week" back="weeks"><Loading error={r.error} retry={r.reload} rows={6} /></Page>;
  const edit = can("weeks.manage");
  const groups = [...new Set(w.warnings.map((x) => `${x.on}|${x.kind}`))].map((k) => { const [on, kind] = k.split("|"); return { on, kind, names: w.warnings.filter((x) => x.on === on && x.kind === kind).map((x) => x.name) }; });
  const live = w.services.filter((s) => !s.cancelled_at);
  return (
    <Page title={w.name} back="weeks" lead={span(w)} action={<Badge tone={w.published_at ? "solid" : "line"}>{w.published_at ? "Published" : "Draft"}</Badge>}>
      {!w.published_at && edit && <div className="card flex flex-col gap-3 p-5"><p className="font-medium">Leaders can&rsquo;t see this week yet</p><p className="text-muted">Check the services and deadlines below, then publish. Fees apply to anything missed after that.</p><Problem error={a.error} /><Submit className="self-start" busy={a.busy} type="button" onClick={() => a.run(async () => { await api("PATCH", `weeks/${id}`, { publish: true }); toast(`${w.name} is published`); await r.reload(); })}>Publish {w.name}</Submit></div>}
      {groups.map((g) => <div key={g.on + g.kind} className="rounded-control border border-hairline bg-paper px-4 py-3"><p className="font-medium">{g.kind === "none" ? `${g.names.length} not expected anywhere on ${g.on}` : `${g.names.length} expected twice on ${g.on}`}</p><p className="text-muted">{g.names.slice(0, 8).join(", ")}{g.names.length > 8 && ` and ${g.names.length - 8} more`}</p></div>)}
      <Section title="Services" action={edit && <a className="btn btn-line" href={`#/service/${id}/new`}><Plus size={16} aria-hidden />Add service</a>}>
        {live.length || w.services.length ? <List>{w.services.map((s) => (
          <div key={s.id} className="row flex-wrap">
            <span className="flex min-w-48 flex-1 flex-col"><span className="font-medium">{s.name}</span><span className="text-muted">{when(s.starts_at)}{s.venue && ` · ${s.venue}`}</span><span className="text-muted">{s.mode === "online" ? "Online only" : `Due ${when(s.due_at)}`}{s.mode !== "onsite" && s.online_total !== null && ` · ${s.online_total} online, entered by ${s.online_by}`}</span></span>
            {s.cancelled_at ? <Badge>Cancelled</Badge> : <span className="flex gap-2">{s.mode !== "onsite" && can("online.enter") && <button className="btn btn-line" onClick={() => setOnline(s)}>{s.online_total === null ? "Enter online total" : "Change online total"}</button>}{edit && <a className="btn btn-line" href={`#/service/${id}/${s.id}`}>Edit<span className="sr-only"> {s.name}</span></a>}</span>}
          </div>))}</List> : <Empty title="No services this week"><p>Add one, or leave it empty if only meetings are held.</p></Empty>}
      </Section>
      <Section title="Meetings" action={edit && w.meetings.length > 0 && <button className="btn btn-line" onClick={() => setEditing(true)}>Edit meetings</button>}>
        <List>{w.meetings.map((m) => <div key={m.id} className="row"><span className="flex flex-1 flex-col"><span className="font-medium">{m.level} meetings</span><span className="text-muted">{m.enabled ? `Report due ${when(m.due_at)}` : "Not held this week"}</span></span><Badge tone={m.enabled ? "solid" : "soft"}>{m.enabled ? "On" : "Off"}</Badge></div>)}</List>
      </Section>
      {editing && <Meetings week={w} onClose={() => setEditing(false)} onDone={async () => { setEditing(false); toast("Saved"); await r.reload(); }} />}
      {online && <Online s={online} onClose={() => setOnline(null)} onDone={async () => { setOnline(null); toast("Saved"); await r.reload(); }} />}
    </Page>
  );
}
function Online({ s, onClose, onDone }: { s: Service; onClose: () => void; onDone: () => Promise<void> }) {
  const [n, setN] = useState(s.online_total === null ? "" : String(s.online_total));
  const a = useAction();
  return <Sheet title={s.name} onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("POST", `services/${s.id}/online`, { total: Number(n) }); await onDone(); }); }}><Text label="Total watching online" hint="Shown beside the onsite total, never added to it." inputMode="numeric" value={n} onChange={(v) => setN(v.replace(/\D/g, ""))} required /><Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
function Meetings({ week, onClose, onDone }: { week: Detail; onClose: () => void; onDone: () => Promise<void> }) {
  const [ms, setMs] = useState(week.meetings.map((m) => ({ ...m, due: local(m.due_at), rem: m.reminders.map(local) })));
  const a = useAction();
  const set = (id: string, p: object) => setMs((x) => x.map((m) => (m.id === id ? { ...m, ...p } : m)));
  return <Sheet title="Meetings this week" onClose={onClose}><form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("PATCH", `weeks/${week.id}`, { meetings: ms.map((m) => ({ id: m.id, enabled: m.enabled, dueAt: iso(m.due), reminders: m.rem.filter(Boolean).sort().map(iso) })) }); await onDone(); }); }}>
    {ms.map((m) => <div key={m.id} className="flex flex-col gap-3 border-b border-hairline pb-5"><Check label={`${m.level} meetings`} checked={m.enabled} onChange={(v) => set(m.id, { enabled: v })} />{m.enabled && <><Text label="Report due" type="datetime-local" value={m.due} onChange={(v) => set(m.id, { due: v })} required /><Times label="Reminders" type="datetime-local" values={m.rem} onChange={(rem) => set(m.id, { rem })} /></>}</div>)}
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
  const [f, setF] = useState(() => s ? { typeId: s.type_id, name: s.name, date: s.starts_at.slice(0, 10), time: s.starts_at.slice(11, 16), venue: s.venue, mode: s.mode, reminders: s.reminders.map((r) => r.slice(11, 16)), due: s.due_at.slice(11, 16) }
    : { typeId: t0?.id ?? "", name: t0?.name ?? "", date: t0 ? onDay(t0.weekday) : week.starts_on, time: t0?.start_time ?? "09:00", venue: "", mode: "onsite" as Service["mode"], reminders: t0?.reminder_times ?? [], due: t0?.due_time ?? "23:59" });
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  const [joint, setJoint] = useState(!s || s.unit_ids.includes(root.id));
  const [picked, setPicked] = useState<Set<string>>(new Set(s?.unit_ids.filter((x) => x !== root.id)));
  const [sure, setSure] = useState(false);
  const a = useAction(), c = useAction();
  const holds = new Set(levels.filter((l) => l.holdsMembers).map((l) => l.id));
  const tree = (parent: string, depth: number): React.ReactNode => units.filter((u) => u.parentId === parent && !holds.has(u.levelId)).map((u) => (
    <div key={u.id} style={{ paddingLeft: depth ? 28 : 0 }}><Check label={u.name} checked={picked.has(u.id)} onChange={(v) => setPicked((o) => { const n = new Set(o); if (v) n.add(u.id); else n.delete(u.id); return n; })} />{!picked.has(u.id) && tree(u.id, depth + 1)}</div>));
  const back = `week/${week.id}`;
  return (
    <Page title={s ? s.name : "Add service"} back={back} lead={week.name}>
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api(s ? "PATCH" : "POST", s ? `services/${s.id}` : "services", { ...f, reminders: [...new Set(f.reminders.filter(Boolean))].sort(), weekId: week.id, unitIds: joint ? [root.id] : [...picked] }); toast("Saved"); go(back); }); }}>
        <div className="card flex flex-col gap-4 p-5">
          <Select label="Kind of service" value={f.typeId} onChange={(v) => { const t = week.types.find((x) => x.id === v)!; set(s ? { typeId: v } : { typeId: v, name: t.name, date: onDay(t.weekday), time: t.start_time, reminders: t.reminder_times, due: t.due_time }); }}>{week.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          <Text label="Name" value={f.name} onChange={(name) => set({ name })} required />
          <div className="grid grid-cols-2 gap-3"><Text label="Date" type="date" min={week.starts_on} max={week.ends_on} value={f.date} onChange={(date) => set({ date })} required /><Text label="Starts" type="time" value={f.time} onChange={(time) => set({ time })} required /></div>
          <Text label="Venue" value={f.venue} onChange={(venue) => set({ venue })} />
          <Field label="Where people attend">{() => <Segments label="Where people attend" value={f.mode} onChange={(mode) => set({ mode })} options={[["onsite", "Onsite"], ["online", "Online"], ["both", "Both"]]} />}</Field>
          {f.mode !== "onsite" && <p className="px-1 text-muted">Staff enter one online total for this service.{f.mode === "online" && " Cells don't take attendance."}</p>}
        </div>
        <div className="card flex flex-col gap-3 p-5">
          <h2>Who is expected</h2>
          <Segments label="Who is expected" value={joint ? "joint" : "some"} onChange={(v) => setJoint(v === "joint")} options={[["joint", "Whole church"], ["some", "Chosen units"]]} />
          {!joint && <div>{tree(root.id, 0)}</div>}
        </div>
        {f.mode !== "online" && <div className="card flex flex-col gap-4 p-5"><h2>Attendance deadline</h2><Text label="Due" type="time" hint="On the day of the service." value={f.due} onChange={(due) => set({ due })} required /><Times label="Reminders" type="time" values={f.reminders} onChange={(reminders) => set({ reminders })} /></div>}
        <Problem error={a.error} />
        <div className="flex flex-wrap gap-2"><Submit busy={a.busy}>Save service</Submit>{s && !sure && <button type="button" className="btn btn-danger" onClick={() => setSure(true)}>Cancel this service</button>}</div>
        {sure && s && <div className="card flex flex-col gap-3 p-5"><p>Cancel {s.name}? Its deadlines and any fees it caused are withdrawn. This can&rsquo;t be undone.</p><Problem error={c.error} /><div className="flex flex-wrap gap-2"><button type="button" className="btn btn-danger" disabled={c.busy} onClick={() => c.run(async () => { await api("POST", `services/${s.id}/cancel`, {}); toast(`${s.name} cancelled`); go(back); })}>Cancel service</button><button type="button" className="btn btn-soft" onClick={() => setSure(false)}>Keep it</button></div></div>}
      </form>
    </Page>
  );
}
