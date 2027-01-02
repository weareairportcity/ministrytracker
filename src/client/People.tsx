"use client";
import { useEffect, useState } from "react";
import { CheckCheck, Network, Pencil, Phone, Plus, SearchX, Trash2, UserCheck, UserPlus, UserRoundPen, UserRoundX, UsersRound } from "lucide-react";
import { Avatar } from "./avatars";
import { Leaving } from "./motion";
import { api, can, go, refresh, toast, useApi, useStore, type ApiError } from "./store";
import { Badge, Code, CopyId, Empty, Fact, Find, Kpi, Kpis, line, List, Loading, Page, Problem, Row, Section, Segments, Select, Submit, Sure, Text, useAction } from "./ui";

type Person = { id: string; code: string; unitId: string; cell: string; name: string; phone: string; designationId: string | null; designation: string | null; residence: string | null; schoolWork: string | null; email: string | null; birthDay: number | null; birthMonth: number | null; birthYear: number | null; joinedDay: number | null; joinedMonth: number | null; joinedYear: number | null; foundation: string | null; leads: boolean };
type Res = { totals: { members: number; cells: number; fresh: number; visitors: number; incomplete: number }; people: Person[]; designations: { id: string; name: string }[] };
export type UnitsRes = { levels: { id: string; name: string; rank: number; holdsMembers: boolean; hasMeetings: boolean }[]; units: { id: string; code: string; name: string; parentId: string | null; levelId: string; /** Set on this unit, and true for all under it. */ optional: boolean; username: string | null; members: number; leaders: { id: string; code: string | null; name: string; role: string; phone: string | null; noNumber: boolean; /** Assistants only. Without one they still use the unit's. */ ownPassword: boolean }[] }[] };
export type PeopleRes = Res;
export type Numbered = { signedOut?: boolean; officeKept?: boolean };
/** What a changed number means for signing in. */
export const numberNote = (n: Numbered) => (n.officeKept ? "Their office account still has the old number. Ask an admin to change it." : n.signedOut ? "They sign in again with the new number" : undefined);
const missing = (p: Person) => [!p.residence && "residence", !p.schoolWork && "school or work", !p.birthMonth && "birthday", !p.joinedYear && "date joined", !p.foundation && "foundation school"].filter(Boolean) as string[];
const kindOf = (p: Person) => (p.designation && p.designation !== "Member" ? p.designation : p.leads ? "Leader" : "Member");
const todo = (p: Person) => missing(p).length;

const COLS = "lg:grid lg:grid-cols-[minmax(0,1.5fr)_150px_120px_minmax(0,1.1fr)_130px_100px]";
export function People({ incomplete, find: first = "", start }: { incomplete: boolean; find?: string; /** The unit to show first. */ start?: string }) {
  const { bundle } = useStore();
  const led = bundle!.units, office = bundle!.me.kind === "user";
  const [unit, setUnit] = useState((led.find((u) => u.id === start) ?? led[0])?.id ?? "");
  const [q, setQ] = useState(first), [find, setFind] = useState(first);
  useEffect(() => { const t = setTimeout(() => setFind(q), 250); return () => clearTimeout(t); }, [q]);
  const r = useApi<Res>(`people?unit=${unit}&q=${encodeURIComponent(find)}`);
  const people = r.data?.people.filter((p) => !incomplete || todo(p) > 0) ?? [];
  const add = !office || can("people.manage"), t = r.data?.totals;
  const own = led.find((u) => u.id === unit);
  // With no signal, the list kept on the phone still shows who is in the cell.
  const kept = r.error?.startsWith("No connection") ? own?.people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())) : null;
  const n = (x: number) => `${x} ${x === 1 ? "person" : "people"}`;
  return (
    <Page title={own?.name ?? "People"} bar="People" lead={t ? `${n(t.members)}${t.incomplete ? `, ${t.incomplete} with missing details` : ""}` : own?.level ?? (bundle!.me.scope ? "Everyone you look after" : "Everyone in the church")} action={add && <a className="btn btn-main max-md:!hidden" href="#/member/new"><Plus size={18} strokeWidth={1.75} aria-hidden />Add member</a>}>
      {led.length > 1 && <Select label="Show" value={unit} onChange={setUnit}>{led.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
      {office && t && !first && <Kpis four><Kpi icon={UsersRound} hue="main" label="Members" value={t.members} note={`In ${t.cells} ${t.cells === 1 ? "cell" : "cells"}`} /><Kpi icon={UserPlus} hue="teal" label="New" value={t.fresh} note="Last 7 days" /><Kpi icon={UserCheck} hue="violet" label="Visitors" value={t.visitors} note="Last 7 days" /><Kpi icon={UserRoundPen} hue="yellow" label="To finish" value={t.incomplete} note="Missing details" /></Kpis>}
      <div className="card">
        <div className="flex flex-col gap-3 border-b border-line p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="lg:order-2 lg:w-72"><Find label="Find a person" value={q} onChange={setQ} /></div>
          <Segments label="Show" value={incomplete ? "incomplete" : "all"} onChange={(v) => go(unit ? `people/${v}/${unit}` : v === "all" ? "people" : "people/incomplete")} options={[["all", "Everyone"], ["incomplete", "To finish"]]} />
        </div>
        {kept ? <div className="rows">{kept.map((p) => <Row key={p.id} lead={<Avatar name={p.name} />} title={p.name} sub={p.phone} />)}</div>
          : !r.data ? <div className="[&_.card]:rounded-none [&_.card]:border-0"><Loading error={r.error} retry={r.reload} rows={6} /></div>
          : people.length ? <div className="rows">
            <div aria-hidden className={`hidden items-center gap-3 px-[18px] py-2.5 text-[14px] text-mute ${COLS}`}><span>Person</span><span>ID</span><span>Phone</span><span>Cell</span><span>Kind</span><span>Profile</span></div>
            {people.map((p) => { const m = missing(p); return (
              <a key={p.id} href={`#/member/${p.id}`} className={`row ${COLS}`}>
                <span className="flex min-w-0 flex-1 items-center gap-3"><Avatar name={p.name} /><span className="min-w-0"><span className="block leading-[1.4] font-medium break-words">{p.name}</span><span className="sub block tabular-nums lg:hidden">{line(p.code, (led.length > 1 || own?.hasBelow || office) && p.cell)}</span>{incomplete && <span className="sub block">Needs {m.join(", ")}</span>}</span></span>
                <span className="hidden lg:block"><Code>{p.code}</Code></span><span className="hidden text-[15px] tabular-nums lg:block">{p.phone}</span><span className="hidden truncate text-[15px] lg:block">{p.cell}</span><span className="hidden lg:block"><Badge tone={kindOf(p) !== "Member" ? "info" : "soft"} sign="star">{kindOf(p)}</Badge></span>
                {m.length ? <Badge tone="warn" sign="plus">{m.length} to add</Badge> : <span className="hidden text-[15px] text-mute lg:block">Complete</span>}
              </a>); })}
            {r.data.people.length === 500 && <p className="sub px-[18px] py-3">Showing the first 500. Search to find someone.</p>}
          </div>
          : find ? <Empty icon={SearchX} hue="yellow" title={`No one called ${find}`}><p>Check the spelling or add them.</p><div className="flex flex-wrap justify-center gap-2">{add && <a className="btn btn-main" href="#/member/new">Add a person</a>}<button type="button" className="btn btn-line" onClick={() => setQ("")}>Clear search</button></div></Empty>
          : incomplete ? <Empty art icon={CheckCheck} hue="green" title="All details are complete" />
          : <Empty art icon={UserPlus} title="Add your first person"><p>Then you can mark attendance.</p>{add && <a className="btn btn-main" href="#/member/new">Add a person</a>}</Empty>}
      </div>
    </Page>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Everyone in a unit and the cells under it, on the unit's own page. */
export function Members({ unit, cells }: { unit: string; /** Say which cell each one is in. */ cells: boolean }) {
  const r = useApi<Res>(`people?unit=${unit}&q=`), [all, setAll] = useState(false);
  const list = r.data?.people ?? [], shown = all ? list : list.slice(0, 20);
  return (
    <Section title="Members" count={r.data?.totals.members}>
      {!r.data ? <Loading error={r.error} retry={r.reload} /> : !list.length ? <Empty icon={UsersRound} hue="teal" title="No members yet" /> : <List>
        {shown.map((p) => <Row key={p.id} href={`member/${p.id}`} lead={<Avatar name={p.name} />} title={p.name} sub={<span className="tabular-nums">{line(p.code, p.phone, cells && p.cell)}</span>} end={kindOf(p) !== "Member" ? <Badge tone="info" sign="star">{kindOf(p)}</Badge> : undefined} />)}
        {list.length > shown.length && <div className="p-3 text-center"><button type="button" className="btn btn-line" onClick={() => setAll(true)}>Show all {list.length}</button></div>}
        {all && list.length === 500 && <p className="sub px-[18px] py-3">Showing the first 500. Search in People to find someone.</p>}
      </List>}
    </Section>
  );
}

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: string) => (v.trim() ? Number(v) : null);

export function MemberPage({ id, edit }: { id: string; edit?: boolean }) {
  const fresh = id === "new";
  const { bundle } = useStore();
  const list = useApi<Res>("people?q=");
  const units = useApi<UnitsRes>("units");
  const person = list.data?.people.find((p) => p.id === id);
  if (!list.data || !units.data) return <Page title={fresh ? "Add member" : "Member"} back="people"><Loading error={list.error ?? units.error} retry={() => { void list.reload(); void units.reload(); }} rows={6} /></Page>;
  const canEdit = bundle!.me.kind === "leader" || can("people.manage");
  if (!fresh && !person) return <FindPerson id={id} units={units.data} edit={edit} />;
  if (person && !(edit && canEdit)) return <Profile p={person} canEdit={canEdit} units={units.data} />;
  return <Form key={id} person={person ?? null} designations={list.data.designations} units={units.data} canEdit={canEdit} />;
}
/** Someone led through another unit, or beyond the first 500, isn't in the first list. */
function FindPerson({ id, units, edit }: { id: string; units: UnitsRes; edit?: boolean }) {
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
  if (!hit) return <Page title="Member" back="people"><Empty art icon={UserRoundX} hue="yellow" title="Person not found"><p>They may have moved.</p></Empty></Page>;
  const canEdit = bundle!.me.kind === "leader" || can("people.manage");
  return edit && canEdit ? <Form person={hit.p} designations={hit.d} units={units} canEdit /> : <Profile p={hit.p} canEdit={canEdit} units={units} />;
}

const FOUNDATION: Record<string, string> = { not_started: "Not started", in_progress: "In progress", completed: "Completed" };
function Profile({ p, canEdit, units }: { p: Person; canEdit: boolean; units: UnitsRes }) {
  const { bundle } = useStore();
  // A new cell goes beside theirs, so only somebody over both can start it.
  const cell = units.units.find((u) => u.id === p.unitId), over = units.units.find((u) => u.id === cell?.parentId && (bundle!.me.kind === "leader" || can("structure.manage")));
  const none = <span className="font-normal text-mute">Not added</span>, m = missing(p);
  const pencil = <><Pencil size={20} strokeWidth={1.75} aria-hidden /><span className="sr-only">Edit {p.name}</span></>;
  return (
    <Page title={p.name} bar="Member" crumb="People" back="people" lead={p.cell} face={<Avatar name={p.name} size={72} />} right={canEdit && <a className="btn btn-icon" href={`#/member/${p.id}/edit`}>{pencil}</a>}>
      <CopyId code={p.code} />
      <div className="flex flex-wrap gap-3 max-sm:[&>.btn]:w-full"><a className="btn btn-main" href={`tel:${p.phone}`}><Phone size={18} strokeWidth={1.75} aria-hidden />Call {p.phone.replace(/^(\d{3})(\d{3})/, "$1 $2 ")}</a>
        {over && <a className="btn btn-line" href={`#/unit/${over.id}/new/${p.id}`}><Network size={18} strokeWidth={1.75} aria-hidden />Start a new {units.levels.find((l) => l.holdsMembers)!.name.toLowerCase()}</a>}</div>
      <Section title="Details" action={canEdit && m.length > 0 && <a className="link" href={`#/member/${p.id}/edit`}>Add {m.length} missing</a>}><List>
        <Fact label="Birthday">{p.birthDay && p.birthMonth ? line(`${p.birthDay} ${MONTHS[p.birthMonth - 1]}`) : none}</Fact>
        <Fact label="Residence">{p.residence ?? none}</Fact><Fact label="School or work">{p.schoolWork ?? none}</Fact>
        <Fact label="Joined">{p.joinedYear ? `${p.joinedMonth ? `${MONTHS[p.joinedMonth - 1]} ` : ""}${p.joinedYear}` : none}</Fact>
        <Fact label="Foundation school">{p.foundation ? <Badge tone={p.foundation === "completed" ? "good" : p.foundation === "in_progress" ? "info" : "soft"}>{FOUNDATION[p.foundation] ?? p.foundation}</Badge> : none}</Fact>
        {kindOf(p) !== "Member" && <Fact label="Designation">{kindOf(p)}</Fact>}{p.email && <Fact label="Email">{p.email}</Fact>}
      </List></Section>
    </Page>
  );
}

function Form({ person: p, designations, units, canEdit }: { person: Person | null; designations: Res["designations"]; units: UnitsRes; canEdit: boolean }) {
  const holds = new Set(units.levels.filter((l) => l.holdsMembers).map((l) => l.id));
  const byId = new Map(units.units.map((u) => [u.id, u]));
  const cells = units.units.filter((u) => holds.has(u.levelId));
  const [f, setF] = useState({
    unitId: p?.unitId ?? (cells.length === 1 ? cells[0].id : ""), name: s(p?.name), phone: s(p?.phone), designationId: p?.designationId ?? designations.find((d) => d.name === "Member")?.id ?? "",
    residence: s(p?.residence), schoolWork: s(p?.schoolWork), email: s(p?.email), birthDay: s(p?.birthDay), birthMonth: s(p?.birthMonth), birthYear: s(p?.birthYear),
    joinedDay: s(p?.joinedDay), joinedMonth: s(p?.joinedMonth), joinedYear: s(p?.joinedYear), foundation: s(p?.foundation),
  });
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  const a = useAction();
  const [removing, setRemoving] = useState(false);
  const err = (a.error as ApiError | null)?.fields ?? {};
  const save = (another: boolean, sharedPhone = false) => a.run(async () => {
    const body = { ...f, designationId: f.designationId || null, foundation: f.foundation || null, birthDay: n(f.birthDay), birthMonth: n(f.birthMonth), birthYear: n(f.birthYear), joinedDay: n(f.joinedDay), joinedMonth: n(f.joinedMonth), joinedYear: n(f.joinedYear) };
    if (!f.unitId) throw new Error("Choose their cell.");
    const done = await api<Numbered>(p ? "PATCH" : "POST", p ? `people/${p.id}` : "people", p ? body : { ...body, sharedPhone });
    void refresh().catch(() => {});
    toast(p ? "Saved" : `${f.name} added`, false, p ? { sub: numberNote(done) } : { sub: "Details can wait" });
    if (another) { setF((o) => ({ ...o, name: "", phone: "", residence: "", schoolWork: "", email: "", birthDay: "", birthMonth: "", birthYear: "", joinedDay: "", joinedMonth: "", joinedYear: "", foundation: "" })); scrollTo(0, 0); setTimeout(() => document.querySelector<HTMLInputElement>("form input")?.focus()); }
    else go(p ? `member/${p.id}` : "people");
  });
  const date = (label: string, d: "birthDay" | "joinedDay", m: "birthMonth" | "joinedMonth", y: "birthYear" | "joinedYear", hint: string) => (
    <fieldset className="flex min-w-0 flex-col gap-1.5"><legend className="mb-1.5 text-[14px] font-medium">{label}</legend>
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        <input className="field tabular-nums" inputMode="numeric" aria-label={`${label}: day`} placeholder="Day" value={f[d]} onChange={(e) => set(d)(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        <select className="field" aria-label={`${label}: month`} value={f[m]} onChange={(e) => set(m)(e.target.value)}><option value="">Month</option>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>
        <input className="field tabular-nums" inputMode="numeric" aria-label={`${label}: year`} placeholder="Year" value={f[y]} onChange={(e) => set(y)(e.target.value.replace(/\D/g, "").slice(0, 4))} />
      </div>
      <p className="sub">{hint}</p></fieldset>
  );
  return (
    <Page title={p ? `Edit ${p.name}` : "Add a person"} bar={p ? "Edit" : "Add a person"} crumb="People" back={p ? `member/${p.id}` : "people"} lead={p ? undefined : "Name and number are enough for now."}>
      <form className="flex w-full max-w-[760px] flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void save(false); }}>
        <fieldset disabled={!canEdit} aria-label="Who they are" className="grid gap-4 md:grid-cols-2">
          <Text label="Name" value={f.name} onChange={set("name")} error={err.name} autoCapitalize="words" autoComplete="off" />
          <Text label="Phone number" type="tel" inputMode="tel" hint={p ? "This changes it everywhere, sign-in codes too." : "For a child, use a parent's number."} value={f.phone} onChange={set("phone")} error={err.phone} autoComplete="off" />
          {(cells.length !== 1 || p) && <Select label="Cell" value={f.unitId} onChange={set("unitId")} hint={cells.length ? undefined : "There are no cells yet. Add one under Units first."}><option value="">Choose a cell</option>{cells.map((c) => <option key={c.id} value={c.id}>{c.name}{cells.length > 1 && c.parentId && byId.get(c.parentId) ? `, ${byId.get(c.parentId)!.name}` : ""}</option>)}</Select>}
        </fieldset>
        <details open={Boolean(p)} className="card group">
          <summary className="flex min-h-[60px] list-none items-center justify-between px-[18px] font-semibold [&::-webkit-details-marker]:hidden"><span>More details<span className="sub block font-normal">You can add these later</span></span><Plus size={20} strokeWidth={1.75} aria-hidden className="text-mute transition-transform duration-200 group-open:rotate-45" /></summary>
          <fieldset disabled={!canEdit} aria-label="More details" className="grid gap-4 border-t border-line p-[18px] md:grid-cols-2">
            {date("Birthday", "birthDay", "birthMonth", "birthYear", "The year is optional.")}
            {date("Joined the church", "joinedDay", "joinedMonth", "joinedYear", "Month and year are enough.")}
            <Text label="Residence" value={f.residence} onChange={set("residence")} autoComplete="off" />
            <Text label="School or work" value={f.schoolWork} onChange={set("schoolWork")} autoComplete="off" />
            <Text label="Email" type="email" inputMode="email" value={f.email} onChange={set("email")} error={err.email} autoComplete="off" />
            <Select label="Foundation school" value={f.foundation} onChange={set("foundation")}><option value="">Choose</option>{Object.entries(FOUNDATION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
            <Select label="Designation" value={f.designationId} onChange={set("designationId")}>{designations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select>
          </fieldset>
        </details>
        <Problem error={a.error} />
        {canEdit && <div className="flex flex-wrap gap-3 max-sm:[&>.btn]:w-full">
          {a.error && (a.error as ApiError).code === "same_phone" ? <button type="button" className="btn btn-main" onClick={() => save(false, true)}>They share a phone. Save</button> : <Submit busy={a.busy} className="min-h-[52px]">{p ? "Save changes" : "Add member"}</Submit>}
          {!p && <button type="button" className="btn btn-line min-h-[52px]" disabled={a.busy} onClick={() => save(true)}>Save and add another</button>}
          {p && !p.leads && <button type="button" className="btn btn-danger" onClick={() => setRemoving(true)}><Trash2 size={18} strokeWidth={1.75} aria-hidden />Remove from cell</button>}
        </div>}
      </form>
      <Leaving>{removing && p && <Sure key="sure" title={`Remove ${p.name}?`} icon={UserRoundX} yes="Remove from cell" no={`Keep ${p.name.split(" ")[0]}`} busy={a.busy} error={a.error} onClose={() => setRemoving(false)} onYes={() => a.run(async () => { await api("PATCH", `people/${p.id}`, { archive: true }); void refresh().catch(() => {}); toast(`${p.name} removed`); go("people"); })}>They leave your cell. The church keeps their record.</Sure>}</Leaving>
    </Page>
  );
}
