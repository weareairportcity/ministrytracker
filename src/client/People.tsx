"use client";
import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { api, can, go, refresh, toast, useApi, useStore, type ApiError } from "./store";
import { Empty, List, Loading, Page, Problem, Row, Segments, Select, Submit, Text, useAction } from "./ui";

type Person = { id: string; unitId: string; cell: string; name: string; phone: string; designationId: string | null; designation: string | null; residence: string | null; schoolWork: string | null; email: string | null; birthDay: number | null; birthMonth: number | null; birthYear: number | null; joinedDay: number | null; joinedMonth: number | null; joinedYear: number | null; foundation: string };
type Res = { people: Person[]; designations: { id: string; name: string }[] };
export type UnitsRes = { levels: { id: string; name: string; rank: number; holdsMembers: boolean; hasMeetings: boolean }[]; units: { id: string; name: string; parentId: string | null; levelId: string; username: string | null; members: number; leaders: { id: string; name: string; role: string; phone: string | null }[] }[] };
const missing = (p: Person) => [!p.residence && "residence", !p.schoolWork && "school or work", !p.birthMonth && "birthday", !p.joinedYear && "date joined"].filter(Boolean) as string[];
const todo = (p: Person) => missing(p).length;

export function People({ incomplete }: { incomplete: boolean }) {
  const { bundle } = useStore();
  const led = bundle!.units;
  const [unit, setUnit] = useState(led[0]?.id ?? "");
  const [q, setQ] = useState(""), [find, setFind] = useState("");
  useEffect(() => { const t = setTimeout(() => setFind(q), 250); return () => clearTimeout(t); }, [q]);
  const r = useApi<Res>(`people?unit=${unit}&q=${encodeURIComponent(find)}`);
  const people = r.data?.people.filter((p) => !incomplete || todo(p) > 0) ?? [];
  const add = bundle!.me.kind === "leader" || can("people.manage");
  // With no signal, the list kept on the phone still shows who is in the cell.
  const kept = r.error?.startsWith("No connection") ? led.find((u) => u.id === unit)?.people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : null;
  return (
    <Page title="People" action={add && <a className="btn btn-main" href="#/member/new"><UserPlus size={16} aria-hidden />Add member</a>}>
      <div className="flex flex-col gap-3">
        {led.length > 1 && <Select label="Show" value={unit} onChange={setUnit}>{led.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
        <input className="field !border-hairline !bg-paper" type="search" aria-label="Find by name or phone" placeholder="Find by name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <Segments label="Show" value={incomplete ? "incomplete" : "all"} onChange={(v) => go(v === "all" ? "people" : "people/incomplete")} options={[["all", "Everyone"], ["incomplete", "To complete"]]} />
      </div>
      {kept ? <><p className="px-1 text-muted">You&rsquo;re offline. This is the list kept on your phone.</p><List>{kept.map((p) => <Row key={p.id} title={p.name} sub={p.phone} />)}</List></>
        : !r.data ? <Loading error={r.error} retry={r.reload} />
        : people.length ? <><p className="px-1 text-muted tabular-nums">{r.data.people.length === 500 ? "First 500 shown. Search to find someone." : `${people.length} ${people.length === 1 ? "person" : "people"}`}</p>
          <List>{people.map((p) => <Row key={p.id} href={`member/${p.id}`} title={p.name} sub={<>{[p.phone, p.cell, p.designation !== "Member" && p.designation].filter(Boolean).join(" · ")}{incomplete && <><br />Needs {missing(p).join(", ")}</>}</>} />)}</List></>
        : incomplete && !find ? <Empty title="Every member's details are complete" />
        : <Empty title={find ? `Nobody matches “${find}”` : "No members yet"}><p>{find ? "Check the spelling or the number." : "Add each person once. They then appear every time you take attendance."}</p></Empty>}
    </Page>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: string) => (v.trim() ? Number(v) : null);

export function MemberPage({ id }: { id: string }) {
  const fresh = id === "new";
  const { bundle } = useStore();
  const list = useApi<Res>("people?q=");
  const units = useApi<UnitsRes>("units");
  const person = list.data?.people.find((p) => p.id === id);
  if (!list.data || !units.data) return <Page title={fresh ? "Add member" : "Member"} back="people"><Loading error={list.error ?? units.error} retry={() => { void list.reload(); void units.reload(); }} rows={6} /></Page>;
  if (!fresh && !person) return <FindPerson id={id} units={units.data} />;
  return <Form key={id} person={person ?? null} designations={list.data.designations} units={units.data} canEdit={bundle!.me.kind === "leader" || can("people.manage")} />;
}
/** Someone led through another unit, or beyond the first 500, isn't in the first list. */
function FindPerson({ id, units }: { id: string; units: UnitsRes }) {
  const { bundle } = useStore();
  const [hit, setHit] = useState<{ p: Person; d: Res["designations"] } | null | undefined>(undefined);
  useEffect(() => { void (async () => {
    for (const u of bundle!.units.length ? bundle!.units : units.units.filter((u) => u.members)) {
      const r = await api<Res>("GET", `people?unit=${u.id}&q=`).catch(() => null);
      const p = r?.people.find((x) => x.id === id);
      if (p) return setHit({ p, d: r!.designations });
    }
    setHit(null);
  })(); }, [id, bundle, units]);
  if (hit === undefined) return <Page title="Member" back="people"><Loading rows={6} /></Page>;
  if (!hit) return <Page title="Member" back="people"><Empty title="This member isn't here"><p>They may have been moved or removed.</p></Empty></Page>;
  return <Form person={hit.p} designations={hit.d} units={units} canEdit={bundle!.me.kind === "leader" || can("people.manage")} />;
}

function Form({ person: p, designations, units, canEdit }: { person: Person | null; designations: Res["designations"]; units: UnitsRes; canEdit: boolean }) {
  const holds = new Set(units.levels.filter((l) => l.holdsMembers).map((l) => l.id));
  const byId = new Map(units.units.map((u) => [u.id, u]));
  const cells = units.units.filter((u) => holds.has(u.levelId));
  const [f, setF] = useState({
    unitId: p?.unitId ?? (cells.length === 1 ? cells[0].id : ""), name: s(p?.name), phone: s(p?.phone), designationId: p?.designationId ?? designations.find((d) => d.name === "Member")?.id ?? "",
    residence: s(p?.residence), schoolWork: s(p?.schoolWork), email: s(p?.email), birthDay: s(p?.birthDay), birthMonth: s(p?.birthMonth), birthYear: s(p?.birthYear),
    joinedDay: s(p?.joinedDay), joinedMonth: s(p?.joinedMonth), joinedYear: s(p?.joinedYear), foundation: p?.foundation ?? "not_started",
  });
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const a = useAction();
  const [removing, setRemoving] = useState(false);
  const err = (a.error as ApiError | null)?.fields ?? {};
  const save = (another: boolean, sharedPhone = false) => a.run(async () => {
    const body = { ...f, designationId: f.designationId || null, birthDay: n(f.birthDay), birthMonth: n(f.birthMonth), birthYear: n(f.birthYear), joinedDay: n(f.joinedDay), joinedMonth: n(f.joinedMonth), joinedYear: n(f.joinedYear) };
    if (!f.unitId) throw new Error("Choose the cell they belong to.");
    await api(p ? "PATCH" : "POST", p ? `people/${p.id}` : "people", p ? body : { ...body, sharedPhone });
    void refresh().catch(() => {});
    toast(p ? "Saved" : `${f.name} added`);
    if (another) { setF((o) => ({ ...o, name: "", phone: "", residence: "", schoolWork: "", email: "", birthDay: "", birthMonth: "", birthYear: "", joinedDay: "", joinedMonth: "", joinedYear: "" })); scrollTo(0, 0); setTimeout(() => document.querySelector<HTMLInputElement>("form input")?.focus()); }
    else go("people");
  });
  const date = (label: string, d: "birthDay" | "joinedDay", m: "birthMonth" | "joinedMonth", y: "birthYear" | "joinedYear", hint: string) => (
    <fieldset className="flex flex-col gap-1.5"><legend className="mb-1.5 px-1 font-medium">{label}</legend>
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        <input className="field tabular-nums" inputMode="numeric" aria-label={`${label}: day`} placeholder="Day" value={f[d]} onChange={(e) => set(d)(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        <select className="field" aria-label={`${label}: month`} value={f[m]} onChange={(e) => set(m)(e.target.value)}><option value="">Month</option>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>
        <input className="field tabular-nums" inputMode="numeric" aria-label={`${label}: year`} placeholder="Year" value={f[y]} onChange={(e) => set(y)(e.target.value.replace(/\D/g, "").slice(0, 4))} />
      </div>
      <p className="px-1 text-muted">{hint}</p></fieldset>
  );
  return (
    <Page title={p?.name ?? "Add member"} back="people">
      <form className="flex flex-col gap-5" noValidate onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        <fieldset disabled={!canEdit} className="card flex flex-col gap-4 p-5">
          <Text label="Name" value={f.name} onChange={set("name")} error={err.name} autoCapitalize="words" autoComplete="off" />
          <Text label="Phone number" type="tel" inputMode="tel" hint="For a child, use a parent's number." value={f.phone} onChange={set("phone")} error={err.phone} autoComplete="off" />
          <Select label="Cell" value={f.unitId} onChange={set("unitId")} hint={cells.length ? undefined : "There are no cells yet. Create one under Units first."}><option value="">Choose a cell</option>{cells.map((c) => <option key={c.id} value={c.id}>{c.name}{cells.length > 1 && c.parentId && byId.get(c.parentId) ? `, ${byId.get(c.parentId)!.name}` : ""}</option>)}</Select>
          <Select label="Designation" value={f.designationId} onChange={set("designationId")}>{designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
        </fieldset>
        <fieldset disabled={!canEdit} className="card flex flex-col gap-4 p-5">
          <legend className="float-left mb-1 text-[16px] font-semibold">Details you can add later</legend>
          <Text label="Residence" value={f.residence} onChange={set("residence")} autoComplete="off" />
          <Text label="School or work" value={f.schoolWork} onChange={set("schoolWork")} autoComplete="off" />
          <Text label="Email" type="email" inputMode="email" value={f.email} onChange={set("email")} error={err.email} autoComplete="off" />
          {date("Birthday", "birthDay", "birthMonth", "birthYear", "The year is optional.")}
          {date("Joined the church", "joinedDay", "joinedMonth", "joinedYear", "Month and year are enough.")}
          <Select label="Foundation School" value={f.foundation} onChange={set("foundation")}><option value="not_started">Yet to start</option><option value="in_progress">In progress</option><option value="completed">Completed</option></Select>
        </fieldset>
        <Problem error={a.error} />
        {canEdit && <div className="flex flex-wrap gap-2">
          {a.error && (a.error as ApiError).code === "same_phone" ? <button type="button" className="btn btn-main" onClick={() => save(false, true)}>They share a phone. Save</button> : <Submit busy={a.busy}>{p ? "Save changes" : "Add member"}</Submit>}
          {!p && <button type="button" className="btn btn-line" disabled={a.busy} onClick={() => save(true)}>Save and add another</button>}
          {p && !removing && <button type="button" className="btn btn-danger" onClick={() => setRemoving(true)}>Remove member</button>}
        </div>}
        {removing && p && <div className="card flex flex-col gap-3 p-5"><p>Remove {p.name}? They leave the member list. Past attendance stays.</p><div className="flex gap-2"><button type="button" className="btn btn-danger" onClick={() => a.run(async () => { await api("PATCH", `people/${p.id}`, { archive: true }); void refresh().catch(() => {}); toast(`${p.name} removed`); go("people"); })}>Remove</button><button type="button" className="btn btn-soft" onClick={() => setRemoving(false)}>Keep</button></div></div>}
      </form>
    </Page>
  );
}
