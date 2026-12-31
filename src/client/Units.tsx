"use client";
import { Copy, Plus } from "lucide-react";
import { useState } from "react";
import { api, can, go, refresh, toast, useApi, useStore } from "./store";
import type { UnitsRes } from "./People";
import { Check, Empty, List, Loading, Page, Problem, Row, Section, Select, Sheet, Submit, Text, useAction } from "./ui";

export type Login = { username: string; password: string; phone?: string | null };
/** Shown once: the password isn't kept anywhere we could show it again. */
export function LoginSheet({ login, texted, name, onClose }: { login: Login; texted?: boolean; name: string; onClose: () => void }) {
  const text = `Ministry Tracker login for ${name}\n${location.origin}\nUsername: ${login.username}\nPassword: ${login.password}`;
  return (
    <Sheet title={`Login for ${name}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p>{texted ? "We texted this to them." : "Give this to them now."} The password is shown only once. They choose their own when they sign in.</p>
        <dl className="rounded-control bg-canvas p-4"><dt className="text-muted">Username</dt><dd className="mb-2 text-[18px] font-semibold break-all">{login.username}</dd><dt className="text-muted">Password</dt><dd className="font-mono text-[18px] font-semibold break-all">{login.password}</dd></dl>
        <button className="btn btn-line" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy. Write it down."))}><Copy size={16} aria-hidden />Copy</button>
        <button className="btn btn-main" onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}

export function UnitPage({ id }: { id?: string }) {
  const { bundle } = useStore();
  const r = useApi<UnitsRes>("units");
  const [open, setOpen] = useState<"add" | "leader" | "assistant" | "edit" | null>(null);
  const [shown, setShown] = useState<{ login: Login; texted: boolean; name: string } | null>(null);
  const a = useAction();
  if (!r.data) return <Page title="Units" back={id ? "units" : undefined}><Loading error={r.error} retry={r.reload} /></Page>;
  const { levels, units } = r.data;
  const leader = bundle!.me.kind === "leader";
  const level = new Map(levels.map((l) => [l.id, l]));
  // Everything below (but not including) a unit you lead is yours to manage.
  const led = new Set(bundle!.units.map((u) => u.id));
  const above = (u: { parentId: string | null }): boolean => { const p = units.find((x) => x.id === u.parentId); return Boolean(p && (led.has(p.id) || above(p))); };
  if (!id && leader && bundle!.units.length > 1) return <Page title="Units"><List>{bundle!.units.map((u) => <Row key={u.id} href={`unit/${u.id}`} title={u.name} sub={u.level} />)}</List></Page>;
  const unit = units.find((u) => u.id === (id ?? (leader ? bundle!.units[0]?.id : units.find((x) => !x.parentId)?.id)));
  if (!unit) return <Page title="Units" back="units"><Empty title="This unit isn't here"><p>It may have been moved or archived.</p></Empty></Page>;
  const kids = units.filter((u) => u.parentId === unit.id);
  const lower = levels.filter((l) => l.rank > level.get(unit.levelId)!.rank);
  const full = can("structure.manage") || above(unit), own = full || led.has(unit.id);
  const parent = units.find((u) => u.id === unit.parentId);
  const head = unit.leaders.find((l) => l.role === "leader");
  const total = (uid: string): number => (units.find((u) => u.id === uid)?.members ?? 0) + units.filter((u) => u.parentId === uid).reduce((n, u) => n + total(u.id), 0);
  const after = async (msg?: string) => { setOpen(null); await r.reload(); void refresh().catch(() => {}); if (msg) toast(msg); };
  const got = async (res: { login: Login | null; texted: boolean }, name: string) => { await after(); if (res.login) setShown({ login: res.login, texted: res.texted, name }); };
  return (
    <Page title={unit.name} back={id ? (parent ? `unit/${parent.id}` : "units") : undefined} lead={`${level.get(unit.levelId)!.name} · ${total(unit.id)} ${total(unit.id) === 1 ? "member" : "members"}`}
      action={own && lower.length > 0 && <button className="btn btn-main" onClick={() => setOpen("add")}><Plus size={16} aria-hidden />Add below</button>}>
      {(unit.parentId || unit.leaders.length > 0) && (
        <Section title="Leaders">
          <List>
            {!head && <div className="row"><span className="flex-1 text-muted">No leader yet, so nobody can sign in for this unit.</span></div>}
            {unit.leaders.map((l) => <div key={l.id} className="row"><span className="flex flex-1 flex-col"><span className="font-medium">{l.name}</span><span className="text-muted">{l.role === "leader" ? "Leader" : "Assistant"}{l.phone && ` · ${l.phone}`}</span></span>
              {l.role === "assistant" && own && <button className="btn btn-danger" disabled={a.busy} onClick={() => a.run(async () => { await api("DELETE", `units/${unit.id}/assistants/${l.id}`); await after(`${l.name} is no longer an assistant`); })}>Remove</button>}</div>)}
          </List>
          <Problem error={a.error} />
          {own && <div className="flex flex-wrap gap-2">
            {full && <button className="btn btn-line" onClick={() => setOpen("leader")}>{head ? "Change leader" : "Add leader"}</button>}
            {head && <button className="btn btn-line" onClick={() => setOpen("assistant")}>Add assistant</button>}
            {full && head && <button className="btn btn-line" disabled={a.busy} onClick={() => a.run(async () => got(await api("POST", `units/${unit.id}/login`, { text: true }), unit.name))}>Reset password</button>}
          </div>}
          {unit.username && full && <p className="px-1 text-muted">Username: <span className="font-medium text-ink">{unit.username}</span></p>}
        </Section>
      )}
      {lower.length > 0 && <Section title={`Below ${unit.name}`}>
        {kids.length ? <List>{kids.map((k) => <Row key={k.id} href={`unit/${k.id}`} title={k.name} sub={`${level.get(k.levelId)!.name} · ${k.leaders.find((l) => l.role === "leader")?.name ?? "No leader yet"}`} end={<span className="text-muted tabular-nums">{total(k.id)}</span>} />)}</List>
          : <Empty title="Nothing below this yet"><p>{own ? "Use Add below to create the first one, with its leader." : "Units show here once they are created."}</p></Empty>}
      </Section>}
      {full && unit.parentId && <button className="btn btn-line self-start" onClick={() => setOpen("edit")}>Rename, move or archive</button>}

      {open === "add" && <AddUnit parent={unit} levels={lower} onClose={() => setOpen(null)} onDone={got} />}
      {open === "leader" && <PersonSheet title={head ? "Change leader" : "Add leader"} note={head ? `${head.name} is signed out straight away and the password changes. Reports and fees stay with ${unit.name}.` : undefined} canText onClose={() => setOpen(null)} onSave={async (b) => got(await api("POST", `units/${unit.id}/leader`, b), unit.name)} />}
      {open === "assistant" && <PersonSheet title="Add assistant" note={`They sign in with ${unit.name}'s username and password. The code goes to their own phone.`} onClose={() => setOpen(null)} onSave={async ({ name, phone }) => { await api("POST", `units/${unit.id}/assistants`, { name, phone }); await after(`${name} added`); }} />}
      {open === "edit" && <EditUnit unit={unit} units={units} levels={levels} onClose={() => setOpen(null)} onDone={after} />}
      {shown && <LoginSheet {...shown} onClose={() => setShown(null)} />}
    </Page>
  );
}

function PersonSheet({ title, note, canText, onClose, onSave }: { title: string; note?: string; canText?: boolean; onClose: () => void; onSave: (b: { name: string; phone: string; text: boolean }) => Promise<void> }) {
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [text, setText] = useState(true);
  const a = useAction();
  return <Sheet title={title} onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(() => onSave({ name, phone, text })); }}>
    {note && <p className="text-muted">{note}</p>}
    <Text label="Name" value={name} onChange={setName} autoCapitalize="words" autoComplete="off" required />
    <Text label="Phone number" type="tel" inputMode="tel" hint="Sign-in codes go to this number." value={phone} onChange={setPhone} autoComplete="off" required />
    {canText && <Check label="Text them the login" checked={text} onChange={setText} />}
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
  </form></Sheet>;
}

function AddUnit({ parent, levels, onClose, onDone }: { parent: { id: string; name: string }; levels: UnitsRes["levels"]; onClose: () => void; onDone: (r: { login: Login | null; texted: boolean }, name: string) => Promise<void> }) {
  const [levelId, setLevel] = useState(levels[0].id), [name, setName] = useState(""), [leader, setLeader] = useState(""), [phone, setPhone] = useState(""), [text, setText] = useState(true);
  const a = useAction();
  const kind = levels.find((l) => l.id === levelId)!.name;
  return (
    <Sheet title={`Add below ${parent.name}`} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => {
        if (Boolean(leader.trim()) !== Boolean(phone.trim())) throw new Error("Enter both the leader's name and number, or leave both empty.");
        await onDone(await api("POST", "units", { parentId: parent.id, levelId, name, leader: leader.trim() ? { name: leader, phone } : null, text: text && Boolean(leader.trim()) }), name);
      }); }}>
        {levels.length > 1 && <Select label="Kind" value={levelId} onChange={setLevel}>{levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}
        <Text label={`${kind} name`} value={name} onChange={setName} autoComplete="off" required />
        <Text label="Leader's name" hint="You can add the leader later." value={leader} onChange={setLeader} autoCapitalize="words" autoComplete="off" />
        <Text label="Leader's phone number" type="tel" inputMode="tel" value={phone} onChange={setPhone} autoComplete="off" />
        {leader.trim() && <Check label="Text them the login" checked={text} onChange={setText} />}
        <Problem error={a.error} /><Submit busy={a.busy}>Create {kind.toLowerCase()}</Submit>
      </form>
    </Sheet>
  );
}

function EditUnit({ unit, units, levels, onClose, onDone }: { unit: UnitsRes["units"][number]; units: UnitsRes["units"]; levels: UnitsRes["levels"]; onClose: () => void; onDone: (m: string) => Promise<void> }) {
  const rank = new Map(levels.map((l) => [l.id, l.rank]));
  const [name, setName] = useState(unit.name), [parentId, setParent] = useState(unit.parentId!);
  const [sure, setSure] = useState(false);
  const a = useAction();
  return (
    <Sheet title={unit.name} onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("PATCH", `units/${unit.id}`, { name, parentId }); await onDone("Saved"); }); }}>
        <Text label="Name" value={name} onChange={setName} required />
        <Select label="Belongs to" hint="Past attendance stays where it was." value={parentId} onChange={setParent}>{units.filter((u) => rank.get(u.levelId)! < rank.get(unit.levelId)!).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
        {!sure ? <button type="button" className="btn btn-danger" onClick={() => setSure(true)}>Archive this unit</button>
          : <button type="button" className="btn btn-danger" disabled={a.busy} onClick={() => a.run(async () => { await api("PATCH", `units/${unit.id}`, { archive: true }); go(`unit/${unit.parentId}`); await onDone(`${unit.name} archived`); })}>Archive {unit.name}? Its leaders are signed out</button>}
      </form>
    </Sheet>
  );
}
