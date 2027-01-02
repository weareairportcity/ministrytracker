"use client";
import { Building2, CalendarDays, ClipboardCheck, FileText, Fingerprint, HandCoins, History, KeyRound, Plus, PowerOff, Power, Receipt, Settings, ShieldCheck, UserCog, UserPlus, UserRound, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { CHURCH_WIDE, NO_OFFERINGS, PERMISSIONS, when, type Permission } from "@/shared/rules";
import { api, can, toast, useApi, useMe } from "./store";
import type { UnitsRes } from "./People";
import { LoginSheet, type Login } from "./leaders";
import { Avatar } from "./avatars";
import { Leaving } from "./motion";
import { Badge, Check, Empty, List, Loading, Page, Problem, Row, Section, Segments, Select, Sheet, Submit, Text, Tile, useAction, type Hue } from "./ui";

type User = { id: string; code?: string; name: string; username: string; phone: string; active: boolean; roleId: string; role: string; unitIds: string[] | null; unitNames: string[]; passkeys: number };
type Role = { id: string; name: string; permissions: Permission[]; users: number };
export function Accounts() {
  const r = useApi<{ users: User[]; roles: Role[] }>("accounts");
  const [user, setUser] = useState<User | "new" | null>(null), [role, setRole] = useState<Role | "new" | null>(null);
  const [login, setLogin] = useState<{ login: Login; name: string } | null>(null);
  if (!r.data) return <Page title="Accounts"><Loading error={r.error} retry={r.reload} rows={6} /></Page>;
  const done = async (l?: Login | null, name = "") => { setUser(null); setRole(null); await r.reload(); if (l) setLogin({ login: l, name }); else toast("Saved"); };
  return (
    <Page title="Accounts" lead="For office staff. Leaders get their logins in Units.">
      <Section title="People" action={<button className="btn btn-main" onClick={() => setUser("new")}><UserPlus size={18} strokeWidth={1.75} aria-hidden />Add person</button>}><List>{r.data.users.map((u) => <Row key={u.id} onClick={() => setUser(u)} lead={<Avatar name={u.name} />} title={u.name} sub={<span className="tabular-nums">{[u.username, u.phone, u.code].filter(Boolean).join(", ")}{u.unitIds && <span className="block">Only {u.unitNames.join(", ")}</span>}</span>} end={<Badge tone={u.active ? "info" : "soft"} sign="star">{u.active ? u.role : "Switched off"}</Badge>} />)}</List></Section>
      <Section title="Roles" action={<button className="btn btn-line" onClick={() => setRole("new")}><Plus size={18} strokeWidth={1.75} aria-hidden />Add role</button>}><List>{r.data.roles.map((x) => <Row key={x.id} onClick={() => setRole(x)} icon={ShieldCheck} hue="violet" title={x.name} sub={`${x.users} ${x.users === 1 ? "person" : "people"}, ${x.permissions.length} of ${Object.keys(PERMISSIONS).length} permissions`} />)}</List></Section>
      <Leaving>
      {user && <UserSheet key="user" u={user === "new" ? null : user} roles={r.data.roles} onClose={() => setUser(null)} onDone={done} />}
      {role && <RoleSheet key="role" r={role === "new" ? null : role} onClose={() => setRole(null)} onDone={done} />}
      {login && <LoginSheet key="login" {...login} onClose={() => setLogin(null)} />}
      </Leaving>
    </Page>
  );
}
function UserSheet({ u, roles, onClose, onDone }: { u: User | null; roles: Role[]; onClose: () => void; onDone: (l?: Login | null, name?: string) => Promise<void> }) {
  const me = useMe();
  const [name, setName] = useState(u?.name ?? ""), [phone, setPhone] = useState(u?.phone ?? ""), [username, setUsername] = useState(u?.username ?? ""), [roleId, setRole] = useState(u?.roleId ?? "");
  const [part, setPart] = useState<"all" | "some">(u && !u.unitIds ? "all" : "some"), [picked, setPicked] = useState(new Set(u?.unitIds ?? []));
  const a = useAction();
  const self = u?.id === me.id, unitIds = part === "all" ? null : [...picked];
  const same = JSON.stringify(unitIds && [...unitIds].sort()) === JSON.stringify(u?.unitIds ? [...u.unitIds].sort() : null);
  const patch = (b: object) => a.run(async () => { const r = await api<{ login: Login | null }>("PATCH", `accounts/users/${u!.id}`, b); await onDone(r.login, u!.name); });
  return <Sheet title={u?.name ?? "Add person"} icon={UserPlus} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (u) void patch({ name, username: username === u.username ? undefined : username, phone: phone === u.phone ? undefined : phone, roleId: self || roleId === u.roleId ? undefined : roleId, unitIds: self || same ? undefined : unitIds }); else void a.run(async () => { const r = await api<{ login: Login }>("POST", "accounts/users", { name, phone, roleId, unitIds }); await onDone(r.login, name); }); }}>
    <Text label="Name" value={name} onChange={setName} autoComplete="off" required />
    {u && <Text label="Username" hint="They sign in with this." value={username} onChange={setUsername} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />}
    <Text label="Phone number" type="tel" hint={u ? "Their sign-in code goes here." : "Their sign-in code goes here. We make their username."} value={phone} onChange={setPhone} autoComplete="off" required />
    {!self && <Select label="Role" value={roleId} onChange={setRole}><option value="" disabled>Choose a role</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
    {!self && <div className="flex flex-col gap-2.5"><span className="text-[14px] font-medium">What they look after</span><Segments label="What they look after" value={part} onChange={setPart} options={[["all", "Whole church"], ["some", "Only some units"]]} />
      {part === "some" && <><UnitPicker picked={picked} onChange={setPicked} /><p className="sub">They see only these units and what is under them. Weeks, settings and accounts stay with the office.</p></>}</div>}
    <Problem error={a.error} /><Submit busy={a.busy} disabled={!roleId || (part === "some" && !picked.size)}>{u ? "Save" : "Add person"}</Submit>
    {u && <div className="grid gap-3 sm:grid-cols-2"><button type="button" className="btn btn-line" disabled={a.busy} onClick={() => patch({ resetPassword: true })}><KeyRound size={18} strokeWidth={1.75} aria-hidden />Reset password</button>{!self && u.passkeys > 0 && <button type="button" className="btn btn-line" disabled={a.busy} onClick={() => patch({ removePasskeys: true })}><Fingerprint size={18} strokeWidth={1.75} aria-hidden />Remove passkeys</button>}{!self && <button type="button" className={u.active ? "btn btn-danger" : "btn btn-line"} disabled={a.busy} onClick={() => patch({ active: !u.active })}>{u.active ? <PowerOff size={18} strokeWidth={1.75} aria-hidden /> : <Power size={18} strokeWidth={1.75} aria-hidden />}{u.active ? "Switch off" : "Switch on"}</button>}</div>}
  </form></Sheet>;
}
/** The units in their own order. Ticking one brings everything under it. */
function UnitPicker({ picked, onChange }: { picked: Set<string>; onChange: (v: Set<string>) => void }) {
  const r = useApi<UnitsRes>("units");
  if (!r.data) return <Loading error={r.error} retry={r.reload} rows={3} />;
  const { units, levels } = r.data, kind = new Map(levels.map((l) => [l.id, l]));
  const walk = (of: string, depth: number, inside: boolean): { u: (typeof units)[number]; depth: number; inside: boolean }[] =>
    units.filter((u) => u.parentId === of && !kind.get(u.levelId)?.holdsMembers).flatMap((u) => [{ u, depth, inside }, ...walk(u.id, depth + 1, inside || picked.has(u.id))]);
  const top = units.find((u) => !u.parentId);
  const set = (id: string, on: boolean) => {
    const n = new Set(picked), drop = (p: string) => units.filter((u) => u.parentId === p).forEach((u) => { n.delete(u.id); drop(u.id); });
    if (on) { n.add(id); drop(id); } else n.delete(id);
    onChange(n);
  };
  return <div role="group" aria-label="Units" tabIndex={0} className="max-h-[280px] overflow-y-auto rounded-xl border border-control px-3 py-1">{top && walk(top.id, 0, false).map(({ u, depth, inside }) => <div key={u.id} style={{ paddingLeft: Math.min(depth, 3) * 20 }}><Check label={u.name} checked={inside || picked.has(u.id)} disabled={inside} onChange={(v) => set(u.id, v)} /></div>)}</div>;
}
function RoleSheet({ r, onClose, onDone }: { r: Role | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [name, setName] = useState(r?.name ?? ""), [perms, setPerms] = useState<Set<Permission>>(new Set(r?.permissions ?? ["view.all"]));
  const a = useAction();
  const barred = (k: Permission) => k === "offering.receive" && NO_OFFERINGS.some((x) => perms.has(x));
  return <Sheet title={r?.name ?? "Add role"} icon={ShieldCheck} hue="violet" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api(r ? "PATCH" : "POST", `accounts/roles${r ? `/${r.id}` : ""}`, { name, permissions: [...perms].filter((k) => !barred(k)) }); await onDone(); }); }}>
    <Text label="Name" value={name} onChange={setName} required />
    <fieldset><legend className="mb-1.5 text-[14px] font-medium">What they can do</legend>{(Object.entries(PERMISSIONS) as [Permission, string][]).map(([k, label]) => <Check key={k} label={label} hint={barred(k) ? "Not for pastors or support" : k === "fees.waive" && !can("fees.waive") ? "Only someone who can waive fees can give this" : CHURCH_WIDE.includes(k) ? "Only works for someone who looks after the whole church" : undefined} disabled={barred(k) || (k === "fees.waive" && !can("fees.waive"))} checked={perms.has(k) && !barred(k)} onChange={(v) => setPerms((o) => { const n = new Set(o); if (v) n.add(k); else n.delete(k); return n; })} />)}</fieldset>
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}

export const WORDS: Record<string, string> = { "report.submit": "sent a report", "week.delete": "deleted a week", "week.archive": "archived a week", "week.restore": "brought a week back", "report.reopen": "reopened reports", "report.ask": "asked to reopen a report", "settings.church": "changed the church letters", "review.approve": "approved a review", "review.reject": "rejected a review", "fee.waive": "waived a fee", "person.add": "added a member", "person.number": "changed a number", "person.edit": "edited a member", "person.remove": "removed a member", "unit.create": "created a unit", "unit.change": "changed a unit", "unit.optional": "made reports optional", "unit.required": "made reports needed again", "leader.change": "changed a leader", "assistant.add": "added an assistant", "assistant.number": "added an assistant's number", "assistant.login": "sent an assistant a new password", "assistant.remove": "removed an assistant", "login.reset": "reset a login", "passkey.add": "added a passkey", "passkey.remove": "removed a passkey", "passkey.reset": "removed somebody's passkeys", "week.create": "created a week", "week.publish": "published a week", "week.change": "changed a week", "service.create": "added a service", "service.change": "changed a service", "service.cancel": "cancelled a service", "service.online": "entered an online total", "offering.confirm": "confirmed an offering", "offering.dispute": "disputed an offering", "payment.start": "started a payment", "rate.change": "changed a fee", "settings.meetings": "changed meeting deadlines", "settings.service_type": "changed a kind of service", "level.create": "added a level", "level.change": "changed a level", "user.create": "added an account", "user.change": "changed an account", "role.create": "added a role", "role.change": "changed a role" };
const KINDS: Record<string, LucideIcon> = { report: FileText, review: ClipboardCheck, fee: Receipt, person: UserRound, unit: Building2, leader: UserCog, assistant: UserCog, login: KeyRound, passkey: Fingerprint, week: CalendarDays, service: CalendarDays, offering: HandCoins, payment: HandCoins, user: UserCog, role: ShieldCheck };
const historyIcon = (action: string) => { const I = KINDS[action.split(".")[0]] ?? Settings; return <Tile icon={I} hue={({ fee: "wine", report: "main", week: "yellow", service: "yellow", person: "teal", unit: "violet", offering: "green" } as Record<string, Hue>)[action.split(".")[0]] ?? "main"} />; };
export function HistoryPage() {
  const r = useApi<{ id: number; at: string; actor: string; action: string; detail: { name?: string; to?: string; reason?: string; note?: string } | null }[]>("history");
  return <Page title="History" lead="The last 200 changes. Nobody can edit these.">{!r.data ? <Loading error={r.error} retry={r.reload} rows={8} /> : r.data.length ? <List>{r.data.map((h) => <div key={h.id} className="row !items-start">{historyIcon(h.action)}<span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="text-[15px]"><span className="font-medium">{h.actor}</span> {WORDS[h.action] ?? h.action}</span>{(h.detail?.name ?? h.detail?.to ?? h.detail?.reason ?? h.detail?.note) && <span className="sub">{h.detail?.name ?? h.detail?.to ?? h.detail?.reason ?? h.detail?.note}</span>}<time className="sub">{when(h.at)}</time></span></div>)}</List> : <div className="card"><Empty art icon={History} title="No changes yet" /></div>}</Page>;
}
