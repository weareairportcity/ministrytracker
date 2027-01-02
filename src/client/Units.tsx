"use client";
import { Archive, CalendarCheck, CalendarClock, Copy, KeyRound, Network, PencilLine, Plus, UserPlus, UserRoundCog, UserRoundX, UsersRound } from "lucide-react";
import { useState } from "react";
import { api, can, go, refresh, toast, useApi, useStore } from "./store";
import { Members, type UnitsRes } from "./People";
import { Avatar } from "./avatars";
import { Leaving } from "./motion";
import { Badge, Check, Code, Empty, line, List, Loading, Page, Problem, Row, Section, Select, Sheet, Submit, Sure, Text, Tile, useAction, type Hue } from "./ui";

export type Login = { username: string; password: string; phone?: string | null };
/** Shown once: the password isn't kept anywhere we could show it again. */
export function LoginSheet({ login, texted, name, onClose }: { login: Login; texted?: boolean; name: string; onClose: () => void }) {
  const text = `Docket login for ${name}\n${location.origin}\nUsername: ${login.username}\nPassword: ${login.password}`;
  return (
    <Sheet title={`Login for ${name}`} icon={KeyRound} hue="main" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <p>{texted ? "We sent this by SMS." : "Give this to them now."} You see the password only once.</p>
        <dl className="rounded-2xl bg-soft p-[18px]"><dt className="text-mute">Username</dt><dd className="mb-4 text-[22px] font-semibold break-all">{login.username}</dd><dt className="text-mute">Password</dt><dd className="text-[22px] font-semibold tracking-[0.04em] break-all">{login.password}</dd></dl>
        <button className="btn btn-line" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy it. Write it down.", true))}><Copy size={18} strokeWidth={1.75} aria-hidden />Copy</button>
        <button className="btn btn-main" onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}

const COLS = "lg:grid lg:grid-cols-[minmax(0,1.6fr)_110px_160px_minmax(0,1.2fr)_80px]";
const HUES: Hue[] = ["wine", "main", "violet", "yellow", "teal", "green"];
export function UnitPage({ id }: { id?: string }) {
  const { bundle } = useStore();
  const r = useApi<UnitsRes>("units");
  const [open, setOpen] = useState<"add" | "leader" | "assistant" | "edit" | "optional" | null>(null);
  const [ask, setAsk] = useState<{ id: string; name: string } | null>(null);
  const [shown, setShown] = useState<{ login: Login; texted: boolean; name: string } | null>(null);
  const a = useAction();
  if (!r.data) return <Page title="Units" back={id ? "units" : undefined}><Loading error={r.error} retry={r.reload} /></Page>;
  const { levels, units } = r.data;
  const leader = bundle!.me.kind === "leader";
  const level = new Map(levels.map((l) => [l.id, l]));
  // Everything below (but not including) a unit you lead is yours to manage.
  const led = new Set(bundle!.units.map((u) => u.id)), mine = leader ? bundle!.units : bundle!.me.scope?.flatMap((s) => units.filter((u) => u.id === s.id));
  const above = (u: { parentId: string | null }): boolean => { const p = units.find((x) => x.id === u.parentId); return Boolean(p && (led.has(p.id) || above(p))); };
  if (!id && mine && mine.length > 1) return <Page title="Units"><List>{mine.map((u) => <Row key={u.id} href={`unit/${u.id}`} icon={Network} hue="teal" title={u.name} sub={<Code>{u.code}</Code>} />)}</List></Page>;
  const unit = units.find((u) => u.id === (id ?? (mine ? mine[0]?.id : units.find((x) => !x.parentId)?.id)));
  if (!unit) return <Page title="Units" back="units"><Empty art icon={Network} hue="yellow" title="Unit not found"><p>It may have moved.</p></Empty></Page>;
  const kids = units.filter((u) => u.parentId === unit.id);
  const lower = levels.filter((l) => l.rank > level.get(unit.levelId)!.rank);
  const full = can("structure.manage") || above(unit), own = full || led.has(unit.id);
  const parent = units.find((u) => u.id === unit.parentId);
  // Set here, or on a unit above, which covers everything under it.
  const from = (u?: (typeof units)[number]): (typeof units)[number] | undefined => (!u || u.optional ? u : from(units.find((x) => x.id === u.parentId)));
  const free = from(unit);
  const seen = leader || can("view.contacts"); // who may see names and numbers
  const head = unit.leaders.find((l) => l.role === "leader");
  const total = (uid: string): number => (units.find((u) => u.id === uid)?.members ?? 0) + units.filter((u) => u.parentId === uid).reduce((n, u) => n + total(u.id), 0);
  const people = (n: number) => `${n} ${n === 1 ? "member" : "members"}`;
  const under = (u: { parentId: string | null }): boolean => u.parentId === unit.id || Boolean(u.parentId && under(units.find((x) => x.id === u.parentId) ?? { parentId: null }));
  const tree = (of: string, depth: number): { u: (typeof units)[number]; depth: number }[] => units.filter((u) => u.parentId === of).flatMap((u) => [{ u, depth }, ...tree(u.id, depth + 1)]);
  const after = async (msg?: string) => { setOpen(null); setAsk(null); await r.reload(); void refresh().catch(() => {}); if (msg) toast(msg); };
  const got = async (res: { login: Login | null; texted: boolean }, name: string) => { await after(); if (res.login) setShown({ login: res.login, texted: res.texted, name }); };
  return (
    <Page title={unit.name} bar="Units" back={id ? (parent ? `unit/${parent.id}` : "units") : undefined} lead={<span className="flex flex-wrap items-center gap-x-2 gap-y-1">{level.get(unit.levelId)!.name}, {people(total(unit.id))} <Code>{unit.code}</Code></span>}
      action={own && lower.length > 0 && <button className="btn btn-main" onClick={() => setOpen("add")}><Plus size={18} strokeWidth={1.75} aria-hidden />Add {lower.length === 1 ? lower[0].name.toLowerCase() : "unit"}</button>}>
      {(unit.parentId || unit.leaders.length > 0) && (
        <Section title="Leaders" hint={unit.username && full ? <>Username: <span className="font-medium text-ink">{unit.username}</span></> : undefined}>
          <List>
            {!head && <Row icon={UserRoundX} hue="yellow" title="No leader yet" sub="Nobody can sign in for this unit." />}
            {unit.leaders.map((l) => <Row key={l.id} lead={<Avatar name={l.name} />} title={l.name} sub={<span className="tabular-nums">{line(l.role === "assistant" && own && "Assistant", ...(l.noNumber ? ["no number, can't sign in yet"] : [l.code, l.phone]))}</span>}
              end={l.role === "assistant" && own ? <span className="flex shrink-0 flex-col gap-2 sm:flex-row">{l.noNumber && <button className="btn btn-line !min-h-11" aria-label={`Add number for ${l.name}`} onClick={() => setAsk(l)}>Add number</button>}<button className="btn btn-danger !min-h-11" disabled={a.busy} aria-label={`Remove ${l.name}`} onClick={() => a.run(async () => { await api("DELETE", `units/${unit.id}/assistants/${l.id}`); await after(`${l.name} removed`); })}>Remove</button></span> : <Badge tone={l.role === "leader" ? "info" : "soft"} sign="star">{l.role === "leader" ? "Leader" : "Assistant"}</Badge>} />)}
            {own && <div className="flex flex-wrap gap-2 px-[18px] py-3.5">
              {full && <button className="btn btn-line" onClick={() => setOpen("leader")}><UserRoundCog size={18} strokeWidth={1.75} aria-hidden />{head ? "Change leader" : "Add leader"}</button>}
              {head && <button className="btn btn-line" onClick={() => setOpen("assistant")}><UserPlus size={18} strokeWidth={1.75} aria-hidden />Add assistant</button>}
              {full && head && <button className="btn btn-line" disabled={a.busy} onClick={() => a.run(async () => got(await api("POST", `units/${unit.id}/login`, { text: true }), unit.name))}><KeyRound size={18} strokeWidth={1.75} aria-hidden />Reset password</button>}
            </div>}
          </List>
        </Section>
      )}
      {unit.parentId && level.get(unit.levelId)!.holdsMembers && seen && <Members key={`${unit.id} ${total(unit.id)} ${head?.id}`} unit={unit.id} cells={false} />}
      {unit.parentId && (can("settings.manage") || free) && <Section title="Reports"><List>
        <Row icon={free ? CalendarCheck : CalendarClock} hue={free ? "teal" : "yellow"} title={free ? "Reports are optional" : "Reports are needed"}
          sub={free && free.id !== unit.id ? `Because ${free.name}'s are.` : free ? "No reminders, no fees." : "Reminders and fees apply."}
          end={can("settings.manage") && (!free || free.id === unit.id) ? <button className="btn btn-line !min-h-11 shrink-0" onClick={() => setOpen("optional")}>{free ? "Make needed" : "Make optional"}</button> : <span />} />
      </List></Section>}
      <Problem error={a.error} />
      {lower.length > 0 && <Section title={`Under ${unit.name}`} count={units.filter((u) => under(u)).length}>
        {kids.length ? <div className="rows">
          <div aria-hidden className={`hidden items-center gap-3 px-[18px] py-2.5 text-[14px] text-mute ${COLS}`}><span>Name</span><span>Kind</span><span>ID</span><span>Leader</span><span className="text-right">Members</span></div>
          {tree(unit.id, 0).map(({ u, depth }) => { const l = u.leaders.find((x) => x.role === "leader"), kind = level.get(u.levelId)!; return (
            <a key={u.id} href={`#/unit/${u.id}`} className={`row !min-h-[60px] ${COLS}`}>
              <span className="flex min-w-0 flex-1 items-center gap-2.5" style={{ paddingLeft: Math.min(depth, 4) * 18 }}><i aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: `var(--color-${HUES[levels.indexOf(kind) % HUES.length]})` }} /><span className="min-w-0"><span className="block leading-[1.4] font-medium break-words">{u.name}</span><span className="sub block lg:hidden">{kind.name}, {l?.name ?? "no leader yet"}</span>{u.optional && <span className="sub block">Reports are optional</span>}</span></span>
              <span className="hidden text-[15px] text-mute lg:block">{kind.name}</span><span className="hidden lg:block"><Code>{u.code}</Code></span>
              <span className="hidden min-w-0 items-center gap-2 text-[15px] lg:flex">{l ? <><Avatar name={l.name} size={28} /><span className="truncate">{l.name}</span></> : <Badge tone="warn" sign="bang">No leader</Badge>}</span><span className="text-right text-[15px] tabular-nums">{total(u.id)}<span className="sr-only"> members</span></span>
            </a>); })}
        </div>
          : <Empty art icon={UsersRound} hue="teal" title={`No ${lower[lower.length === 1 ? 0 : 0].name.toLowerCase()} yet`}><p>{own ? "Add the first one, with its leader." : "They show here once added."}</p></Empty>}
      </Section>}
      {unit.parentId && !level.get(unit.levelId)!.holdsMembers && seen && total(unit.id) > 0 && <Members key={`${unit.id} ${total(unit.id)} ${head?.id}`} unit={unit.id} cells />}
      {full && unit.parentId && <button className="btn btn-line md:self-start" onClick={() => setOpen("edit")}><PencilLine size={18} strokeWidth={1.75} aria-hidden />Rename or move</button>}

      <Leaving>
      {open === "add" && <AddUnit key="add" parent={unit} levels={lower} onClose={() => setOpen(null)} onDone={got} />}
      {open === "leader" && <PersonSheet key="leader" title={head ? "Change leader" : "Add leader"} note={head ? `${head.name} is signed out and the password changes. Reports and fees stay with ${unit.name}.` : undefined} canText keep={head?.name} onClose={() => setOpen(null)} onSave={async (b) => got(await api("POST", `units/${unit.id}/leader`, b), unit.name)} />}
      {open === "assistant" && <PersonSheet key="assistant" title="Add assistant" note={`They sign in with ${unit.name}'s username and password. The code goes to their own phone.`} later onClose={() => setOpen(null)} onSave={async ({ name, phone }) => { await api("POST", `units/${unit.id}/assistants`, { name, phone: phone.trim() || null }); await after(`${name} added`); }} />}
      {ask && <NumberSheet key="number" name={ask.name} onClose={() => setAsk(null)} onSave={async (phone) => { await api("POST", `units/${unit.id}/assistants/${ask.id}/number`, { phone }); await after("Number added"); }} />}
      {open === "edit" && <EditUnit key="edit" unit={unit} units={units} levels={levels} onClose={() => setOpen(null)} onDone={after} />}
      {open === "optional" && <Optional key="optional" unit={unit} below={kids.length > 0} onClose={() => setOpen(null)} onDone={after} />}
      {shown && <LoginSheet key="login" {...shown} onClose={() => setShown(null)} />}
      </Leaving>
    </Page>
  );
}

function PersonSheet({ title, note, canText, keep, later, onClose, onSave }: { title: string; note?: string; canText?: boolean; /** The leader being replaced, who can stay as an assistant. */ keep?: string; later?: boolean; onClose: () => void; onSave: (b: { name: string; phone: string; text: boolean; keepOld: boolean }) => Promise<void> }) {
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [text, setText] = useState(true), [keepOld, setKeepOld] = useState(false);
  const a = useAction();
  return <Sheet title={title} icon={UserPlus} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(() => onSave({ name, phone, text, keepOld })); }}>
    {note && <p className="text-mute">{note}</p>}
    <Text label="Name" value={name} onChange={setName} autoCapitalize="words" autoComplete="off" required />
    <Text label="Phone number" type="tel" inputMode="tel" hint={later ? "Sign-in codes go to this number. You can add it later." : "Sign-in codes go to this number."} value={phone} onChange={setPhone} autoComplete="off" required={!later} />
    {canText && <Check label="Send them the login by SMS" checked={text} onChange={setText} />}
    {keep && <Check label={`Keep ${keep} as an assistant`} hint="They need the new password to sign in." checked={keepOld} onChange={setKeepOld} />}
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
  </form></Sheet>;
}

function NumberSheet({ name, onClose, onSave }: { name: string; onClose: () => void; onSave: (phone: string) => Promise<void> }) {
  const [phone, setPhone] = useState("");
  const a = useAction();
  return <Sheet title={`Number for ${name}`} icon={UserPlus} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(() => onSave(phone)); }}>
    <Text label="Phone number" type="tel" inputMode="tel" hint="Sign-in codes go to this number." value={phone} onChange={setPhone} autoComplete="off" required />
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
  </form></Sheet>;
}

function AddUnit({ parent, levels, onClose, onDone }: { parent: { id: string; name: string }; levels: UnitsRes["levels"]; onClose: () => void; onDone: (r: { login: Login | null; texted: boolean }, name: string) => Promise<void> }) {
  const [levelId, setLevel] = useState(levels[0].id), [name, setName] = useState(""), [leader, setLeader] = useState(""), [phone, setPhone] = useState(""), [text, setText] = useState(true);
  const a = useAction();
  const kind = levels.find((l) => l.id === levelId)!.name;
  return (
    <Sheet title={`Add under ${parent.name}`} icon={Network} hue="main" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => {
        if (Boolean(leader.trim()) !== Boolean(phone.trim())) throw new Error("Enter the leader's name and number, or leave both empty.");
        await onDone(await api("POST", "units", { parentId: parent.id, levelId, name, leader: leader.trim() ? { name: leader, phone } : null, text: text && Boolean(leader.trim()) }), name);
      }); }}>
        {levels.length > 1 && <Select label="Kind" value={levelId} onChange={setLevel}>{levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}
        <Text label={`${kind} name`} value={name} onChange={setName} autoComplete="off" required />
        <Text label="Leader's name" hint="You can add the leader later." value={leader} onChange={setLeader} autoCapitalize="words" autoComplete="off" />
        <Text label="Leader's phone number" type="tel" inputMode="tel" value={phone} onChange={setPhone} autoComplete="off" />
        {leader.trim() && <Check label="Send them the login by SMS" checked={text} onChange={setText} />}
        <Problem error={a.error} /><Submit busy={a.busy}>Create {kind.toLowerCase()}</Submit>
      </form>
    </Sheet>
  );
}

/** Turns needed reports into optional ones, or back. Says what changes before it does. */
export function Optional({ unit, below, onClose, onDone }: { unit: { id: string; name: string; optional: boolean }; below: boolean; onClose: () => void; onDone: (m: string) => Promise<void> }) {
  const a = useAction(), on = !unit.optional;
  return (
    <Sheet title={on ? "Make reports optional?" : "Make reports needed?"} icon={on ? CalendarCheck : CalendarClock} hue={on ? "teal" : "yellow"} onClose={onClose}>
      <p className="lead">{on ? `${unit.name}${below ? " and everything under it" : ""} can still send reports, but they don't have to. They can mark people who watched online. They get no reminders and no new fees. Fees they already owe stay.` : `${unit.name}${below ? " and everything under it" : ""} must send reports again, with reminders and fees. This starts with their next report.`}</p>
      <Problem error={a.error} />
      <div className="mt-5 grid grid-cols-2 gap-2.5"><button type="button" className="btn btn-line" onClick={onClose}>Cancel</button><Submit type="button" busy={a.busy} onClick={() => a.run(async () => { await api("POST", `units/${unit.id}/optional`, { optional: on }); await onDone(on ? "Reports are optional" : "Reports are needed"); })}>{on ? "Make optional" : "Make needed"}</Submit></div>
    </Sheet>
  );
}

function EditUnit({ unit, units, levels, onClose, onDone }: { unit: UnitsRes["units"][number]; units: UnitsRes["units"]; levels: UnitsRes["levels"]; onClose: () => void; onDone: (m: string) => Promise<void> }) {
  const rank = new Map(levels.map((l) => [l.id, l.rank]));
  const [name, setName] = useState(unit.name), [parentId, setParent] = useState(unit.parentId!);
  const [sure, setSure] = useState(false);
  const a = useAction();
  return (
    <Sheet title={unit.name} icon={PencilLine} hue="main" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("PATCH", `units/${unit.id}`, { name, parentId }); await onDone("Saved"); }); }}>
        <Text label="Name" value={name} onChange={setName} required />
        <Select label="Belongs to" hint="Past attendance stays where it was." value={parentId} onChange={setParent}>{units.filter((u) => rank.get(u.levelId)! < rank.get(unit.levelId)!).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
        <button type="button" className="btn btn-danger" onClick={() => setSure(true)}><Archive size={18} strokeWidth={1.75} aria-hidden />Close this unit</button>
      </form>
      <Leaving>{sure && <Sure key="sure" title={`Close ${unit.name}?`} icon={Archive} yes="Close it" no="Keep it" busy={a.busy} error={a.error} onClose={() => setSure(false)} onYes={() => a.run(async () => { await api("PATCH", `units/${unit.id}`, { archive: true }); go(`unit/${unit.parentId}`); await onDone(`${unit.name} closed`); })}>Its leaders are signed out. Past reports stay.</Sure>}</Leaving>
    </Sheet>
  );
}
