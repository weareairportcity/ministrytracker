"use client";
import { Building2, CalendarDays, ClipboardCheck, FileText, HandCoins, History, KeyRound, Plus, PowerOff, Power, Receipt, Settings, ShieldCheck, UserCog, UserPlus, UserRound, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { PERMISSIONS, when, type Permission } from "@/shared/rules";
import { api, can, toast, useApi, useMe } from "./store";
import { LoginSheet, type Login } from "./Units";
import { Avatar } from "./avatars";
import { Leaving } from "./motion";
import { Badge, Check, Empty, List, Loading, Page, Problem, Row, Section, Select, Sheet, Submit, Text, Tile, useAction, type Hue } from "./ui";

type User = { id: string; code?: string; name: string; phone: string; active: boolean; roleId: string; role: string };
type Role = { id: string; name: string; permissions: Permission[]; users: number };
export function Accounts() {
  const r = useApi<{ users: User[]; roles: Role[] }>("accounts");
  const [user, setUser] = useState<User | "new" | null>(null), [role, setRole] = useState<Role | "new" | null>(null);
  const [login, setLogin] = useState<{ login: Login; name: string } | null>(null);
  if (!r.data) return <Page title="Accounts"><Loading error={r.error} retry={r.reload} rows={6} /></Page>;
  const done = async (l?: Login | null, name = "") => { setUser(null); setRole(null); await r.reload(); if (l) setLogin({ login: l, name }); else toast("Saved"); };
  return (
    <Page title="Accounts" lead="For office staff. Leaders get their logins in Units.">
      <Section title="People" action={<button className="btn btn-main" onClick={() => setUser("new")}><UserPlus size={18} strokeWidth={1.75} aria-hidden />Add person</button>}><List>{r.data.users.map((u) => <Row key={u.id} onClick={() => setUser(u)} lead={<Avatar name={u.name} />} title={u.name} sub={<span className="tabular-nums">{[u.phone, u.code].filter(Boolean).join(", ")}</span>} end={<Badge tone={u.active ? "info" : "soft"} sign="star">{u.active ? u.role : "Switched off"}</Badge>} />)}</List></Section>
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
  const [name, setName] = useState(u?.name ?? ""), [phone, setPhone] = useState(u?.phone ?? ""), [roleId, setRole] = useState(u?.roleId ?? "");
  const a = useAction();
  const self = u?.id === me.id;
  const patch = (b: object) => a.run(async () => { const r = await api<{ login: Login | null }>("PATCH", `accounts/users/${u!.id}`, b); await onDone(r.login, u!.name); });
  return <Sheet title={u?.name ?? "Add person"} icon={UserPlus} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (u) void patch({ name, phone: phone === u.phone ? undefined : phone, roleId: self || roleId === u.roleId ? undefined : roleId }); else void a.run(async () => { const r = await api<{ login: Login }>("POST", "accounts/users", { name, phone, roleId }); await onDone(r.login, name); }); }}>
    <Text label="Name" value={name} onChange={setName} autoComplete="off" required /><Text label="Phone number" type="tel" hint="They sign in with this number." value={phone} onChange={setPhone} autoComplete="off" required />
    {!self && <Select label="Role" value={roleId} onChange={setRole}><option value="" disabled>Choose a role</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
    <Problem error={a.error} /><Submit busy={a.busy} disabled={!roleId}>{u ? "Save" : "Add person"}</Submit>
    {u && <div className="grid gap-3 sm:grid-cols-2"><button type="button" className="btn btn-line" disabled={a.busy} onClick={() => patch({ resetPassword: true })}><KeyRound size={18} strokeWidth={1.75} aria-hidden />Reset password</button>{!self && <button type="button" className={u.active ? "btn btn-danger" : "btn btn-line"} disabled={a.busy} onClick={() => patch({ active: !u.active })}>{u.active ? <PowerOff size={18} strokeWidth={1.75} aria-hidden /> : <Power size={18} strokeWidth={1.75} aria-hidden />}{u.active ? "Switch off" : "Switch on"}</button>}</div>}
  </form></Sheet>;
}
function RoleSheet({ r, onClose, onDone }: { r: Role | null; onClose: () => void; onDone: () => Promise<void> }) {
  const [name, setName] = useState(r?.name ?? ""), [perms, setPerms] = useState<Set<Permission>>(new Set(r?.permissions ?? ["view.all"]));
  const a = useAction();
  return <Sheet title={r?.name ?? "Add role"} icon={ShieldCheck} hue="violet" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api(r ? "PATCH" : "POST", `accounts/roles${r ? `/${r.id}` : ""}`, { name, permissions: [...perms] }); await onDone(); }); }}>
    <Text label="Name" value={name} onChange={setName} required />
    <fieldset><legend className="mb-1.5 text-[14px] font-medium">What they can do</legend>{(Object.entries(PERMISSIONS) as [Permission, string][]).map(([k, label]) => <Check key={k} label={label} hint={k === "fees.waive" && !can("fees.waive") ? "Only someone who can waive fees can give this" : undefined} disabled={k === "fees.waive" && !can("fees.waive")} checked={perms.has(k)} onChange={(v) => setPerms((o) => { const n = new Set(o); if (v) n.add(k); else n.delete(k); return n; })} />)}</fieldset>
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit></form></Sheet>;
}

export const WORDS: Record<string, string> = { "report.submit": "sent a report", "report.reopen": "reopened reports", "report.ask": "asked to reopen a report", "settings.church": "changed the church letters", "review.approve": "approved a review", "review.reject": "rejected a review", "fee.waive": "waived a fee", "person.add": "added a member", "person.edit": "edited a member", "person.remove": "removed a member", "unit.create": "created a unit", "unit.change": "changed a unit", "leader.change": "changed a leader", "assistant.add": "added an assistant", "assistant.remove": "removed an assistant", "login.reset": "reset a login", "week.create": "created a week", "week.publish": "published a week", "week.change": "changed a week", "service.create": "added a service", "service.change": "changed a service", "service.cancel": "cancelled a service", "service.online": "entered an online total", "offering.confirm": "confirmed an offering", "offering.dispute": "disputed an offering", "payment.start": "started a payment", "rate.change": "changed a fee", "settings.meetings": "changed meeting deadlines", "settings.service_type": "changed a kind of service", "level.create": "added a level", "level.change": "changed a level", "user.create": "added an account", "user.change": "changed an account", "role.create": "added a role", "role.change": "changed a role" };
const KINDS: Record<string, LucideIcon> = { report: FileText, review: ClipboardCheck, fee: Receipt, person: UserRound, unit: Building2, leader: UserCog, assistant: UserCog, login: KeyRound, week: CalendarDays, service: CalendarDays, offering: HandCoins, payment: HandCoins, user: UserCog, role: ShieldCheck };
const historyIcon = (action: string) => { const I = KINDS[action.split(".")[0]] ?? Settings; return <Tile icon={I} hue={({ fee: "wine", report: "main", week: "yellow", service: "yellow", person: "teal", unit: "violet", offering: "green" } as Record<string, Hue>)[action.split(".")[0]] ?? "main"} />; };
export function HistoryPage() {
  const r = useApi<{ id: number; at: string; actor: string; action: string; detail: { name?: string; to?: string; reason?: string; note?: string } | null }[]>("history");
  return <Page title="History" lead="The last 200 changes. Nobody can edit these.">{!r.data ? <Loading error={r.error} retry={r.reload} rows={8} /> : r.data.length ? <List>{r.data.map((h) => <div key={h.id} className="row !items-start">{historyIcon(h.action)}<span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="text-[15px]"><span className="font-medium">{h.actor}</span> {WORDS[h.action] ?? h.action}</span>{(h.detail?.name ?? h.detail?.to ?? h.detail?.reason ?? h.detail?.note) && <span className="sub">{h.detail?.name ?? h.detail?.to ?? h.detail?.reason ?? h.detail?.note}</span>}<time className="sub">{when(h.at)}</time></span></div>)}</List> : <div className="card"><Empty art icon={History} title="No changes yet" /></div>}</Page>;
}
