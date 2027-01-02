"use client";
import { ArrowLeft, CircleCheck, KeyRound, ListChecks, Plus, UserPlus, Users, X, Check, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ghanaPhone, firstName } from "@/shared/rules";
import { Mark } from "./art";
import { Avatar } from "./avatars";
import { api, go, refresh, signOut, toast, useStore, where, type ApiError, type Bundle, type LedUnit } from "./store";
import { Code, cx, Fact, Hole, List, Moment, Problem, Row, Section, Submit, Text, Tick, Tile, useAction, type Hue } from "./ui";

/** The first sign-in: welcome, own password, how to mark, first people, IDs. Only the password can't be skipped. */
type Step = "password" | "way" | "people";
type Kept = { owner: string; steps: Step[]; at: number };
const KEY = "docket-first";
const read = (): Kept | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; } };
const write = (k: Kept | null) => { try { if (k) localStorage.setItem(KEY, JSON.stringify(k)); else localStorage.removeItem(KEY); } catch { /* private mode: the steps simply end at a reload */ } };
export const wayKept = (): "list" | "swipe" | null => { try { const v = localStorage.getItem("docket-mode"); return v === "list" || v === "swipe" ? v : null; } catch { return null; } };
export const keepWay = (v: "list" | "swipe") => { try { localStorage.setItem("docket-mode", v); } catch { /* private mode */ } };

const ownCell = (b: Bundle) => b.units.find((u) => u.holdsMembers);
/** Unfinished steps, or a password that was given out and must be replaced. */
export const firstSteps = (b: Bundle) => b.me.mustChange || read()?.owner === b.me.id;

const INFO: Record<Step, [LucideIcon, Hue, string]> = { password: [KeyRound, "main", "Choose your password"], way: [ListChecks, "teal", "Choose how to mark people"], people: [UserPlus, "yellow", "Add your people"] };

export function FirstSteps({ onEnd }: { onEnd: () => void }) {
  const { bundle } = useStore();
  const b = bundle!;
  const [k, setK] = useState<Kept>(() => {
    const old = read();
    if (old?.owner === b.me.id && !(b.me.mustChange && old.at > 0)) return old;
    const cell = ownCell(b);
    return { owner: b.me.id, at: -1, steps: ["password", ...(b.me.kind === "leader" && !wayKept() ? ["way" as const] : []), ...(cell && cell.people.every((p) => p.leads) ? ["people" as const] : [])] };
  });
  const move = (at: number) => { const next = { ...k, at }; write(next); setK(next); scrollTo(0, 0); };
  const end = () => { write(null); if (!/^#\/(r|report)\//.test(where())) go(""); onEnd(); };
  const step = k.steps[k.at];
  const first = firstName(b.me.name);
  const n = k.steps.length;
  if (k.at < 0) return (
    <Moment split low title={`Welcome, ${first}`} sub={n === 1 ? "One quick step and you can start." : `${n} quick steps and you can start.`}
      foot={<><button type="button" className="btn pill" onClick={() => move(0)}>Get started</button><button type="button" className="quiet" onClick={() => signOut().catch((e) => toast(e.message, true))}>This isn&rsquo;t me</button></>}>
      <ol className="rows">{k.steps.map((s) => { const [I, hue, label] = INFO[s]; return <li key={s} className="flex min-h-[52px] items-center gap-3 font-medium"><Tile icon={I} hue={hue} size={32} />{label}</li>; })}</ol>
    </Moment>
  );
  const bar = { n: k.at + 1, of: n, next: () => move(k.at + 1), back: k.at > 0 && k.steps[k.at - 1] !== "password" ? () => move(k.at - 1) : k.at === 0 ? () => move(-1) : undefined };
  if (step === "password") return <NewPassword key="p" bar={bar} leader={b.me.kind === "leader"} />;
  if (step === "way") return <Way key="w" bar={bar} />;
  if (step === "people") return <FirstPeople key="f" bar={bar} cell={ownCell(b)!} />;
  const cell = ownCell(b) ?? b.units[0];
  const report = /^#\/(r|report)\//.test(where());
  return (
    <Moment split title="You are all set" sub={cell ? "These are your IDs. Keep them." : "This is your ID. Keep it."} names={names(b, cell)} foot={<button type="button" className="btn pill" onClick={end}>{report ? "Open the report" : "Go to Home"}</button>}>
      <div className="rows rounded-[20px] bg-soft [&_.code]:bg-card">{cell && <Fact label={cell.name}><Code>{cell.code}</Code></Fact>}<Fact label={b.me.name}><Code>{b.me.code}</Code></Fact></div>
    </Moment>
  );
}
const names = (b: Bundle, cell?: LedUnit) => [b.me.name, ...(cell?.people.map((p) => p.name).filter((n) => n !== b.me.name) ?? [])];

type Bar = { n: number; of: number; next: () => void; back?: () => void };
function Frame({ bar, title, lead, skip, foot, children }: { bar: Bar; title: string; lead: string; skip?: boolean; foot?: ReactNode; children: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = `${title} · Docket`; h.current?.focus({ preventScroll: true }); }, [title]);
  return (
    <main className="flex min-h-dvh flex-col bg-card md:items-center md:justify-center md:bg-page md:p-6">
      <div className="flex w-full flex-1 flex-col pt-[env(safe-area-inset-top)] md:max-w-[460px] md:flex-none md:rounded-[28px] md:border md:border-line md:bg-card">
        <div role="img" aria-label={`Step ${bar.n} of ${bar.of}`} className="flex gap-1.5 px-4 pt-4">{Array.from({ length: bar.of }, (_, i) => <span key={i} className="bar !h-[5px] flex-1 !bg-line">{i < bar.n && <i style={{ background: "var(--color-primary)" }} />}</span>)}</div>
        <div className="relative flex min-h-[60px] items-center justify-between px-2 pt-2"><span className="absolute top-[17px] left-1/2 -translate-x-1/2"><Mark size={28} /></span>{bar.back ? <button type="button" className="btn btn-icon" aria-label="Back" onClick={bar.back}><ArrowLeft size={20} strokeWidth={1.75} aria-hidden /></button> : <span />}{skip && <button type="button" className="link px-3" onClick={bar.next}>Skip</button>}</div>
        <div className="in flex flex-1 flex-col gap-4 px-4 pt-3 pb-4"><div><h1 ref={h} tabIndex={-1} className="outline-none">{title}</h1><p className="lead mt-1.5">{lead}</p></div>{children}</div>
        {foot && <div className="sticky bottom-0 bg-card px-4 pt-2 pb-[calc(24px+env(safe-area-inset-bottom))] md:static md:rounded-b-[28px]">{foot}</div>}
      </div>
    </main>
  );
}

function NewPassword({ bar, leader }: { bar: Bar; leader: boolean }) {
  const [p, setP] = useState("");
  const a = useAction();
  const long = p.length >= 8;
  return (
    <Frame bar={bar} title="Choose your own password" lead="Use one you will remember."
      foot={<Submit form="new-password" busy={a.busy} disabled={!long} className="min-h-[52px] w-full">Save password</Submit>}>
      <form id="new-password" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("POST", "auth/password", { password: p }); bar.next(); await refresh(); }); }}>
        <Text label="New password" type="password" shown value={p} onChange={(v) => { setP(v); a.clear(); }} error={a.error?.message} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        <p className={cx("flex items-center gap-2 text-[15px] font-medium transition-colors duration-200", long ? "text-good" : "text-mute")}><CircleCheck size={20} strokeWidth={1.75} aria-hidden />At least 8 characters</p>
      </form>
      {leader && <div className="flex items-center gap-3 rounded-2xl bg-soft px-4 py-3.5"><Tile icon={Users} size={32} /><p className="text-[15px]">Keep it to yourself. Each assistant gets their own.</p></div>}
    </Frame>
  );
}

const line = "h-[7px] rounded-full bg-control";
function Way({ bar }: { bar: Bar }) {
  const [way, setWay] = useState<"list" | "swipe">(wayKept() ?? "list");
  const card = (v: "list" | "swipe", title: string, sub: string, art: ReactNode) => (
    <button type="button" role="radio" aria-checked={way === v} onClick={() => setWay(v)} className={cx("press flex flex-col overflow-hidden rounded-[20px] border bg-card text-left", way === v ? "border-primary" : "border-control")}>
      <span aria-hidden className="flex h-[140px] w-full items-center justify-center border-b border-line bg-page">{art}</span>
      <span className="flex w-full items-center gap-3 px-[18px] py-3.5"><span className="flex flex-1 flex-col"><span className="font-semibold">{title}</span><span className="sub">{sub}</span></span>{way === v ? <Tick /> : <Hole />}</span>
    </button>
  );
  return (
    <Frame bar={bar} skip title="How will you mark people?" lead="You can change it later." foot={<button type="button" className="btn btn-main min-h-[52px] w-full" onClick={() => { keepWay(way); bar.next(); }}>Continue</button>}>
      <div role="radiogroup" aria-label="How to take attendance" className="flex flex-col gap-3">
        {card("list", "Tap a list", "See everyone at once", <span className="rows flex w-[210px] flex-col rounded-xl border border-line bg-card">{[1, 0, 1].map((on, i) => <span key={i} className="flex items-center gap-2.5 px-3 py-2">{on ? <Tick size={18} /> : <Hole size={18} />}<span className={line} style={{ width: on ? 96 : 120 }} /></span>)}</span>)}
        {card("swipe", "Swipe cards", "One person at a time", <span className="flex items-center gap-[22px] text-mute"><X size={24} strokeWidth={2.25} /><span className="grid h-[102px] w-[82px] rotate-6 place-items-center rounded-[14px] border border-control bg-card"><Avatar name="Ama Mensah" size={50} /></span><Check size={24} strokeWidth={2.5} className="text-primary" /></span>)}
      </div>
    </Frame>
  );
}

function FirstPeople({ bar, cell }: { bar: Bar; cell: LedUnit }) {
  const [name, setName] = useState(""), [phone, setPhone] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const form = useRef<HTMLFormElement>(null);
  const same = (a.error as ApiError | null)?.code === "same_phone";
  const save = (sharedPhone: boolean) => {
    const bad: Record<string, string> = {};
    if (!name.trim()) bad.name = "Enter their name.";
    if (!ghanaPhone(phone)) bad.phone = "A phone number has 10 digits.";
    setErr(bad);
    if (Object.keys(bad).length) return;
    void a.run(async () => { await api("POST", "people", { unitId: cell.id, name, phone, sharedPhone }); await refresh(); setName(""); setPhone(""); form.current?.querySelector("input")?.focus(); });
  };
  return (
    <Frame bar={bar} skip={cell.people.every((p) => p.leads)} title="Who is in your cell?" lead="Just a name and a number." foot={<button type="button" className="btn btn-main min-h-[52px] w-full" disabled={cell.people.every((p) => p.leads)} onClick={bar.next}>Continue</button>}>
      <form ref={form} noValidate className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(false); }}>
        <Text label="Name" value={name} onChange={(v) => { setName(v); setErr((x) => ({ ...x, name: "" })); }} error={err.name} autoComplete="off" autoCapitalize="words" />
        <Text label="Phone number" type="tel" inputMode="tel" value={phone} onChange={(v) => { setPhone(v); a.clear(); setErr((x) => ({ ...x, phone: "" })); }} error={err.phone} autoComplete="off" />
        <Problem error={a.error} />
        {same ? <button type="button" className="btn btn-line" onClick={() => save(true)}>They share a phone. Add them</button> : <Submit busy={a.busy} icon={Plus} className="!border-control !bg-card !text-ink">Add to my cell</Submit>}
      </form>
      {cell.people.length > 0 && <Section title="In your cell" count={cell.people.length}><List>{[...cell.people].reverse().map((p) => <Row key={p.id} lead={<Avatar name={p.name} />} title={p.name} sub={p.leads ? "Leads this cell" : p.phone} />)}</List></Section>}
    </Frame>
  );
}
