"use client";
import { Award, Banknote, CalendarCheck, CalendarClock, Church, Layers, PencilLine, Plus, Trash2, type LucideIcon } from "lucide-react";
import { Fragment, useState } from "react";
import { cedis, clock, toPesewas } from "@/shared/rules";
import { api, can, toast, useApi } from "./store";
import { Times, type ServiceType } from "./Weeks";
import { Leaving } from "./motion";
import type { UnitsRes } from "./People";
import { Check, line, List, Loading, Page, Problem, Section, Select, Row, Sheet, Submit, Text, Tile, useAction, type Hue } from "./ui";

type Level = { id: string; name: string; rank: number; holdsMembers: boolean; hasMeetings: boolean; units: number };
type Slot = { day: number; time: string };
type S = { levels: Level[]; optional: { id: string; name: string; level: string }[]; designations: { id: string; name: string }[]; serviceTypes: ServiceType[]; meetings: { reminders: Slot[]; due: Slot }; rates: { serviceTypeId: string | null; levelId: string | null; pesewas: number }[] };
const icon = (I: LucideIcon, hue: Hue) => <Tile icon={I} hue={hue} />;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function SettingsPage() {
  const r = useApi<S>("settings");
  const [sheet, setSheet] = useState<React.ReactNode>(null);
  if (!r.data) return <Page title="Settings"><Loading error={r.error} retry={r.reload} rows={8} /></Page>;
  const d = r.data, edit = can("settings.manage");
  const close = () => setSheet(null);
  const done = async () => { close(); toast("Saved"); await r.reload(); };
  const Edit = ({ label, onClick }: { label: string; onClick: () => void }) => (edit ? <button className="btn btn-icon -mr-2" onClick={onClick}><PencilLine size={18} strokeWidth={1.75} aria-hidden /><span className="sr-only">Edit {label}</span></button> : null);
  const base = d.rates.find((x) => !x.serviceTypeId && !x.levelId)?.pesewas ?? 0;
  const rates = [{ label: "Standard fee", key: {}, pesewas: base, own: true }, ...d.serviceTypes.map((t) => ({ label: `${t.name} attendance`, key: { serviceTypeId: t.id }, x: d.rates.find((y) => y.serviceTypeId === t.id) })), ...d.levels.filter((l) => l.hasMeetings).map((l) => ({ label: `${l.name} meeting report`, key: { levelId: l.id }, x: d.rates.find((y) => y.levelId === l.id) }))]
    .map((x) => ("x" in x ? { label: x.label, key: x.key, pesewas: x.x?.pesewas ?? base, own: Boolean(x.x) } : x));
  const at = (t: string) => clock(`2026-01-01T${t}:00Z`), slot = (s: Slot) => `${DAYS[s.day]} ${at(s.time)}`;
  return (
    <Page title="Settings" lead="Changes start now. Old weeks and fees stay the same.">
      <Section title="Fees for missed reports"><List>{rates.map((x) => <div key={x.label} className="row">{icon(Banknote, "wine")}<span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold break-words text-ink">{x.label}</span>{!x.own && <span className="sub">Same as the standard fee</span>}</span><span className="font-medium tabular-nums">{cedis(x.pesewas)}</span><Edit label={x.label} onClick={() => setSheet(<RateForm label={x.label} target={x.key} pesewas={x.pesewas} onClose={close} onDone={done} />)} /></div>)}</List></Section>
      <Section title="Meeting deadlines"><List><div className="row">{icon(CalendarClock, "yellow")}<span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold break-words text-ink">Due {slot(d.meetings.due)}</span><span className="sub">Reminders: {d.meetings.reminders.map(slot).join(", ") || "none"}</span></span><Edit label="meeting deadlines" onClick={() => setSheet(<MeetingTimes m={d.meetings} onClose={close} onDone={done} />)} /></div></List></Section>
      <Section title="Optional reports" hint="No reminders, no fees" action={edit && <button className="link" onClick={() => setSheet(<OptionalForm onClose={close} onDone={done} />)}>Add</button>}><List>{d.optional.length ? d.optional.map((u) => <Row key={u.id} href={`unit/${u.id}`} icon={CalendarCheck} hue="teal" title={u.name} sub={`${u.level} and all under it`} />) : <Row icon={CalendarCheck} hue="teal" title="Nobody yet" sub="Every unit has to send its reports." />}</List></Section>
      <Section title="Kinds of service" action={edit && <button className="link" onClick={() => setSheet(<TypeForm onClose={close} onDone={done} />)}>Add</button>}><List>{d.serviceTypes.map((t) => <div key={t.id} className="row">{icon(Church, "main")}<span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold break-words text-ink">{t.name}</span><span className="sub">{DAYS[t.weekday]} {at(t.start_time)}, due {at(t.due_time)}. Reminders: {t.reminder_times.map(at).join(", ") || "none"}</span></span><Edit label={t.name} onClick={() => setSheet(<TypeForm t={t} onClose={close} onDone={done} />)} /></div>)}</List></Section>
      <Section title="Levels" action={edit && <button className="link" onClick={() => setSheet(<LevelForm levels={d.levels} onClose={close} onDone={done} />)}>Add</button>}><List>{d.levels.map((l) => <div key={l.id} className="row">{icon(Layers, "violet")}<span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold break-words text-ink">{l.name}</span><span className="sub">{[l.holdsMembers && "Holds members and takes service attendance", l.hasMeetings && "Sends meeting reports"].filter(Boolean).join(". ") || `${l.units} ${l.units === 1 ? "unit" : "units"}`}</span></span><Edit label={l.name} onClick={() => setSheet(<LevelForm l={l} levels={d.levels} onClose={close} onDone={done} />)} /></div>)}</List></Section>
      <Section title="Designations" action={edit && <button className="link" onClick={() => setSheet(<Name title="Add designation" onClose={close} save={async (name) => { await api("POST", "settings/designations", { name }); await done(); }} />)}>Add</button>}><List>{d.designations.map((x) => <div key={x.id} className="row">{icon(Award, "teal")}<span className="flex-1 font-medium">{x.name}</span><Edit label={x.name} onClick={() => setSheet(<Name title="Rename designation" value={x.name} onClose={close} save={async (name) => { await api("PATCH", `settings/designations/${x.id}`, { name }); await done(); }} />)} /></div>)}</List></Section>
      <Leaving>{sheet && <Fragment key="sheet">{sheet}</Fragment>}</Leaving>
    </Page>
  );
}
type P = { onClose: () => void; onDone: () => Promise<void> };
function Name({ title, value = "", onClose, save }: { title: string; value?: string; onClose: () => void; save: (n: string) => Promise<void> }) {
  const [n, setN] = useState(value); const a = useAction();
  return <Sheet title={title} icon={Award} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(() => save(n)); }}><Text label="Name" value={n} onChange={setN} required /><Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
/** Any unit that isn't covered yet, church itself aside. */
function OptionalForm({ onClose, onDone }: P) {
  const r = useApi<UnitsRes>("units"), [unit, setUnit] = useState(""), a = useAction();
  const units = r.data?.units ?? [], by = new Map(units.map((u) => [u.id, u])), covered = (u?: (typeof units)[number]): boolean => Boolean(u && (u.optional || covered(by.get(u.parentId ?? ""))));
  return <Sheet title="Make reports optional" icon={CalendarCheck} hue="teal" onClose={onClose}>{!r.data ? <Loading error={r.error} retry={r.reload} /> : <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { if (!unit) throw new Error("Choose a unit."); await api("POST", `units/${unit}/optional`, { optional: true }); await onDone(); }); }}>
    <p className="lead">They can still send reports, but they don&rsquo;t have to. They get no reminders and no new fees. Fees they already owe stay.</p>
    <Select label="Unit" hint="This covers everything under it too." value={unit} onChange={(v) => { setUnit(v); a.clear(); }}><option value="">Choose one</option>{r.data.levels.map((l) => { const list = units.filter((u) => u.parentId && u.levelId === l.id && !covered(u)); return list.length > 0 && <optgroup key={l.id} label={l.name}>{list.map((u) => <option key={u.id} value={u.id}>{line(u.name, by.get(u.parentId!)?.name)}</option>)}</optgroup>; })}</Select>
    <Problem error={a.error} /><Submit busy={a.busy}>Make optional</Submit></form>}</Sheet>;
}
function RateForm({ label, target, pesewas, onClose, onDone }: P & { label: string; target: object; pesewas: number }) {
  const [v, setV] = useState(String(pesewas / 100)); const a = useAction();
  return <Sheet title={label} icon={Banknote} hue="wine" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { const p = toPesewas(v); if (p === null) throw new Error("Enter an amount, like 100."); await api("POST", "settings/rates", { ...target, pesewas: p }); await onDone(); }); }}><Text label="Fee (GHS)" hint="0 means no fee. Reports already due keep the old fee." inputMode="decimal" value={v} onChange={setV} required /><Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
const DaySelect = ({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) => <Select label={label} value={String(value)} onChange={(v) => onChange(Number(v))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select>;
function MeetingTimes({ m, onClose, onDone }: P & { m: S["meetings"] }) {
  const [due, setDue] = useState(m.due), [rem, setRem] = useState(m.reminders); const a = useAction();
  const upd = (i: number, p: Partial<Slot>) => setRem((r) => r.map((x, j) => (i === j ? { ...x, ...p } : x)));
  return <Sheet title="Meeting deadlines" icon={CalendarClock} hue="yellow" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("PUT", "settings/meetings", { due, reminders: rem }); await onDone(); }); }}>
    <div className="grid grid-cols-2 gap-3"><DaySelect label="Due day" value={due.day} onChange={(day) => setDue({ ...due, day })} /><Text label="Due time" type="time" value={due.time} onChange={(time) => setDue({ ...due, time })} required /></div>
    {rem.map((r, i) => <div key={i} className="flex flex-col gap-2 border-t border-line pt-4"><div className="grid grid-cols-2 gap-3"><DaySelect label={`Reminder ${i + 1}`} value={r.day} onChange={(day) => upd(i, { day })} /><Text label="Time" type="time" value={r.time} onChange={(time) => upd(i, { time })} required /></div><button type="button" className="btn btn-text self-start" onClick={() => setRem(rem.filter((_, j) => j !== i))}><Trash2 size={18} strokeWidth={1.75} aria-hidden />Remove reminder</button></div>)}
    {rem.length < 6 && <button type="button" className="btn btn-line self-start" onClick={() => setRem([...rem, { day: 6, time: "18:00" }])}><Plus size={18} strokeWidth={1.75} aria-hidden />Add reminder</button>}
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
function TypeForm({ t, onClose, onDone }: P & { t?: ServiceType }) {
  const [f, setF] = useState({ name: t?.name ?? "", weekday: t?.weekday ?? 0, startTime: t?.start_time ?? "09:00", dueTime: t?.due_time ?? "23:59", reminders: t?.reminder_times ?? ["15:00"], inNewWeeks: t?.in_new_weeks ?? true }); const a = useAction();
  const set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  return <Sheet title={t ? t.name : "Add kind of service"} icon={Church} hue="main" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api(t ? "PATCH" : "POST", `settings/service-types${t ? `/${t.id}` : ""}`, { ...f, reminders: f.reminders.filter(Boolean) }); await onDone(); }); }}>
    <Text label="Name" value={f.name} onChange={(name) => set({ name })} required /><DaySelect label="Usual day" value={f.weekday} onChange={(weekday) => set({ weekday })} />
    <div className="grid grid-cols-2 gap-3"><Text label="Starts" type="time" value={f.startTime} onChange={(startTime) => set({ startTime })} required /><Text label="Attendance due" type="time" value={f.dueTime} onChange={(dueTime) => set({ dueTime })} required /></div>
    <Times label="Reminders" type="time" values={f.reminders} onChange={(reminders) => set({ reminders })} /><Check label="Add to every new week" checked={f.inNewWeeks} onChange={(inNewWeeks) => set({ inNewWeeks })} /><Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
function LevelForm({ l, levels, onClose, onDone }: P & { l?: Level; levels: Level[] }) {
  const [name, setName] = useState(l?.name ?? ""), [after, setAfter] = useState("0"), [holds, setHolds] = useState(false), [meets, setMeets] = useState(l?.hasMeetings ?? false); const a = useAction();
  return <Sheet title={l ? l.name : "Add level"} icon={Layers} hue="violet" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await (l ? api("PATCH", `settings/levels/${l.id}`, { name, hasMeetings: meets }) : api("POST", "settings/levels", { name, afterRank: Number(after), holdsMembers: holds, hasMeetings: meets })); await onDone(); }); }}>
    <Text label="Name" value={name} onChange={setName} required />{!l && <><Select label="Comes below" value={after} onChange={setAfter}>{levels.map((x) => <option key={x.id} value={x.rank}>{x.name}</option>)}</Select><Check label="Members belong to it" hint="These units take service attendance. This can't be changed later." checked={holds} onChange={setHolds} /></>}
    <Check label="Sends meeting reports" hint="Applies to weeks you create from now on." checked={meets} onChange={setMeets} /><Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}
