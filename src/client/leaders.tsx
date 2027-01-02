"use client";
import { Copy, KeyRound, UserPlus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Avatar } from "./avatars";
import type { PeopleRes } from "./People";
import { toast, useApi } from "./store";
import { Check, Find, line, Loading, Problem, Row, Sheet, Submit, Text, useAction } from "./ui";

export type Login = { username: string; password: string; phone?: string | null };
/** Shown once: the password isn't kept anywhere we could show it again. */
export function LoginSheet({ login, texted, name, onClose }: { login: Login; texted?: boolean; name: string; onClose: () => void }) {
  const text = `Docket login for ${name}\n${location.origin}\nUsername: ${login.username}\nPassword: ${login.password}`;
  return (
    <Sheet title={`Login for ${name}`} icon={KeyRound} hue="main" onClose={onClose}>
      <div className="flex flex-col gap-5">
        <p>{texted ? "We sent this by SMS." : "Give this to them now."} You see the password only once. It is for the first sign-in: Docket then asks for a new one.</p>
        <dl className="rounded-2xl bg-soft p-[18px]"><dt className="text-mute">Username</dt><dd className="mb-4 text-[22px] font-semibold break-all">{login.username}</dd><dt className="text-mute">Password</dt><dd className="text-[22px] font-semibold tracking-[0.04em] break-all">{login.password}</dd></dl>
        <button className="btn btn-line" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy it. Write it down.", true))}><Copy size={18} strokeWidth={1.75} aria-hidden />Copy</button>
        <button className="btn btn-main" onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}

export type Who = { name: string; phone: string };
export type Member = PeopleRes["people"][number];
/** Who it is: a member picked from the list, so nobody is typed twice, or somebody new. */
export function WhoFields({ unit, skip, who, onChange, first, later, label = "", hint }: { /** Its members, and those of the cells under it. */ unit: string; /** Numbers of people who can't be chosen. */ skip: (string | null)[]; who: Who; onChange: (w: Who, member: Member | null) => void; /** The id of somebody already chosen. */ first?: string; /** The number can wait. */ later?: boolean; /** Put before each label. */ label?: string; hint?: string }) {
  const [typing, setTyping] = useState(false), [picked, setPicked] = useState<Member | null>(null), [q, setQ] = useState(""), [find, setFind] = useState("");
  useEffect(() => { const t = setTimeout(() => setFind(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const r = useApi<PeopleRes>(`people?unit=${unit}&q=${encodeURIComponent(find)}`);
  const list = (r.data?.people ?? []).filter((p) => !skip.includes(p.phone));
  const name = (s: string) => (label ? `${label}${s}` : `${s[0].toUpperCase()}${s.slice(1)}`);
  const choose = (p: Member | null) => { setPicked(p); onChange(p ? { name: p.name, phone: p.phone } : { name: "", phone: "" }, p); };
  const [start, setStart] = useState(first), chosen = start ? list.find((p) => p.id === start) : undefined;
  useEffect(() => { if (chosen) { setStart(undefined); choose(chosen); } }); // once, when the list arrives
  // Nobody to pick from, or the list can't be had: type them.
  const none = Boolean(r.data && !find && !list.length) || Boolean(r.error && !r.data);
  if (typing || none) return <>
    <Text label={name("name")} value={who.name} onChange={(v) => onChange({ ...who, name: v }, null)} autoCapitalize="words" autoComplete="off" required={!label} />
    <Text label={name("phone number")} type="tel" inputMode="tel" hint={hint ?? (later ? "Sign-in codes go to this number. You can add it later." : "Sign-in codes go to this number.")} value={who.phone} onChange={(v) => onChange({ ...who, phone: v }, null)} autoComplete="off" required={!later && !label} />
    {!none && <button type="button" className="btn btn-line" onClick={() => { setTyping(false); choose(null); }}>Choose a member instead</button>}
  </>;
  if (picked) return <div className="rows"><Row lead={<Avatar name={picked.name} />} title={picked.name} sub={<span className="tabular-nums">{line(picked.phone, picked.cell)}</span>} end={<button type="button" className="btn btn-line !min-h-11" aria-label={`Change ${picked.name}`} onClick={() => choose(null)}>Change</button>} /></div>;
  if (!r.data) return <Loading rows={3} />; // no search box yet: it may be about to turn into fields to type in
  return <div className="flex flex-col gap-3">
    <Find label={name("name")} value={q} onChange={setQ} />
    <div className="rows max-h-[264px] overflow-y-auto overscroll-contain">
      {list.length ? list.map((p) => <Row key={p.id} onClick={() => choose(p)} lead={<Avatar name={p.name} />} title={p.name} sub={p.cell} />) : <p className="sub px-[18px] py-4">No member called {find}.</p>}
    </div>
    <button type="button" className="btn btn-line" onClick={() => setTyping(true)}><UserPlus size={18} strokeWidth={1.75} aria-hidden />Someone not on the list</button>
  </div>;
}

export function PersonSheet({ unit, skip, title, note, keep, later, onClose, onSave }: { unit: string; skip: (string | null)[]; title: string; note?: string; /** The leader being replaced, who can stay as an assistant. */ keep?: string; later?: boolean; onClose: () => void; onSave: (b: Who & { text: boolean; keepOld: boolean }) => Promise<void> }) {
  const [who, setWho] = useState<Who>({ name: "", phone: "" }), [text, setText] = useState(true), [keepOld, setKeepOld] = useState(false);
  const a = useAction();
  return <Sheet title={title} icon={UserPlus} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { if (!who.name.trim()) throw new Error("Choose who it is."); await onSave({ ...who, text, keepOld }); }); }}>
    {note && <p className="text-mute">{note}</p>}
    <WhoFields unit={unit} skip={skip} who={who} onChange={(w) => { setWho(w); a.clear(); }} later={later} />
    <Check label="Send them the login by SMS" checked={text} onChange={setText} />
    {keep && <Check label={`Keep ${keep} as an assistant`} hint="They get a password of their own." checked={keepOld} onChange={setKeepOld} />}
    <Problem error={a.error} /><Submit busy={a.busy}>Save</Submit>
  </form></Sheet>;
}

export function NumberSheet({ name, now = "", note, children, onClose, onSave }: { name: string; /** The number being replaced. */ now?: string; note?: string; children?: ReactNode; onClose: () => void; onSave: (phone: string) => Promise<void> }) {
  const [phone, setPhone] = useState(now);
  const a = useAction();
  return <Sheet title={now ? name : `Number for ${name}`} icon={UserPlus} hue="teal" onClose={onClose}><form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(() => onSave(phone)); }}>
    {note && <p className="text-mute">{note}</p>}
    <Text label="Phone number" type="tel" inputMode="tel" hint="Sign-in codes go to this number." value={phone} onChange={setPhone} autoComplete="off" required />
    <Problem error={a.error} /><Submit busy={a.busy}>{now ? "Save number" : "Save"}</Submit>
    {children}
  </form></Sheet>;
}
