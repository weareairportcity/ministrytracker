"use client";
import { BellRing, CircleAlert, LifeBuoy, ListFilter, LogIn, MessageSquareText, MessageSquareX, Pencil, SearchX, Send, Smartphone, UsersRound, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { clock, day } from "@/shared/rules";
import { WORDS } from "./Accounts";
import { Avatar } from "./avatars";
import { api, toast, useApi } from "./store";
import { Badge, cx, Empty, Find, Kpi, Kpis, line, List, Loading, Page, Problem, Row, Section, Tile, useAction, type Hue } from "./ui";

type Person = { kind: "user" | "leader"; id: string; name: string; place: string; fresh: boolean; since: string | null; seenAt: string | null; device: string | null; /** Also signed in on a computer. */ computer: boolean | null; /** The kind of phone they used before. */ before: string | null; installed: boolean; alerts: boolean; lastIn: string | null };
type Data = { users: Person[]; failedTexts: number };
const DAY = 864e5;
const at = (d: string) => `${day(d) === day(new Date()) ? "Today" : day(d) === day(new Date(Date.now() - DAY)) ? "Yesterday" : day(d)}, ${clock(d)}`;
const opened = (u: Person) => { if (!u.lastIn) return u.since ? `Added ${day(u.since)}` : "No login yet"; if (!u.seenAt) return "Signed out"; const m = Math.floor((Date.now() - +new Date(u.seenAt)) / 60_000); return m < 5 ? "Open now" : m < 60 ? `Opened ${m} min ago` : m < 1440 ? `Opened ${Math.floor(m / 60)} ${m < 120 ? "hour" : "hours"} ago` : `Opened ${day(u.seenAt)}`; };
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

export function Support() {
  const r = useApi<Data>("support");
  if (!r.data) return <Page title="Support" crumb="Support"><Loading error={r.error} retry={r.reload} kpis /></Page>;
  const u = r.data.users, now = Date.now(), age = (x: Person) => (x.lastIn ? now - +new Date(x.lastIn) : Infinity), n = u.length;
  const today = u.filter((x) => x.lastIn && day(x.lastIn) === day(new Date())).length, week = u.filter((x) => age(x) < 7 * DAY).length, never = u.filter((x) => !x.lastIn).length;
  const count = (k: "installed" | "alerts") => u.filter((x) => x[k]).length, office = u.filter((x) => x.kind === "user").length;
  const bars: [string, number, string][] = [["Today", today, "#ff5406"], ["Earlier this week", week - today, "#ff9b69"], ["Longer ago", n - never - week, "#ffbc98"], ["Never", never, "#a61b4b"]];
  return (
    <Page title="Support" crumb="Support" lead="How people are using Docket.">
      <Kpis four>
        <Kpi icon={UsersRound} hue="main" label="Users" value={n} note={`${n - office} leading, ${office} in the office`} href="users" />
        <Kpi icon={LogIn} hue="teal" label="Signed in this week" value={week} note={n - week ? `${n - week} ${n - week === 1 ? "has" : "have"} not` : "Everyone"} />
        <Kpi icon={Smartphone} hue="violet" label="On their phone" value={count("installed")} note="On the Home Screen" href="users/phone" />
        <Kpi icon={BellRing} hue="yellow" label="Alerts on" value={count("alerts")} note={n - count("alerts") ? `${n - count("alerts")} still off` : "Everyone"} href="users/alerts" />
      </Kpis>
      <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <Section title="Last sign-ins" action={<a className="btn btn-line !min-h-11" href="#/users">All users</a>}>{week || n > never ? <List>{u.filter((x) => x.lastIn).slice(0, 6).map((x) => <Row key={x.id} lead={<Avatar name={x.name} size={36} />} title={x.name} sub={x.place} end={<span className="shrink-0 text-right text-[15px]">{at(x.lastIn!)}<span className="sub block">{x.device ?? "Not known"}</span></span>} />)}</List> : <p className="sub p-[18px]">Nobody has signed in yet.</p>}</Section>
        <div className="flex flex-col gap-4 md:gap-5">
          <Section title="When people last signed in"><ul className="flex flex-col gap-3.5 p-[18px]">{bars.map(([t, x, c]) => <li key={t}><span className="flex justify-between text-[15px]"><span>{t}</span><span className="font-semibold tabular-nums">{x}</span></span><span aria-hidden className="bar mt-1.5 !h-2"><i style={{ width: `${n ? (100 * x) / n : 0}%`, background: c }} /></span></li>)}</ul></Section>
          {(never > 0 || r.data.failedTexts > 0) && <Section title="Needs help"><List>
            {never > 0 && <Row icon={LogIn} hue="wine" title={`${people(never)} never signed in`} sub="Send their login again" end={<a className="btn btn-line !min-h-11" href="#/users/never">See</a>} />}
            {r.data.failedTexts > 0 && <Row icon={MessageSquareX} hue="yellow" title={`${r.data.failedTexts} ${r.data.failedTexts === 1 ? "text" : "texts"} not sent`} sub="In the last 7 days" end={<a className="btn btn-line !min-h-11" href="#/logs/problems">See</a>} />}</List></Section>}
        </div>
      </div>
    </Page>
  );
}

/** Choices that change what the list shows. They wrap when there is no room. */
function Show<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string, number?][] }) {
  return <div role="group" aria-label="Show" className="flex flex-wrap rounded-xl bg-soft p-[3px]">{options.map(([v, t, n]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cx("min-h-11 rounded-[10px] px-3 text-[14px] font-medium transition-colors duration-200", v === value ? "bg-card text-ink shadow-[0_1px_2px_rgb(27_18_18/0.12)]" : "text-mute")}>{t}{n !== undefined && <span className="ml-1.5 font-normal tabular-nums">{n}</span>}</button>)}</div>;
}
const Bar = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 [&>:last-child]:w-full [&>:last-child]:md:w-[250px]">{children}</div>;
const Head = ({ cols, names }: { cols: string; names: string[] }) => <div aria-hidden className={cx("hidden gap-3 border-b border-line px-[18px] py-2.5 text-[14px] text-mute lg:grid", cols)}>{names.map((n, i) => <span key={i}>{n}</span>)}</div>;
const More = ({ onClick, busy }: { onClick: () => void; busy?: boolean }) => <div className="border-t border-line p-3 text-center"><button type="button" className="btn btn-line" disabled={busy} onClick={onClick}>Show more</button></div>;

type Want = "all" | "phone" | "alerts" | "never";
const UCOLS = "lg:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_110px_90px_128px]";
export function SupportUsers({ want = "all" }: { want?: string }) {
  const r = useApi<Data>("support");
  const [show, setShow] = useState<Want>((["phone", "alerts", "never"] as const).find((w) => w === want) ?? "all"), [q, setQ] = useState(""), [max, setMax] = useState(50);
  const a = useAction();
  // Somebody who just changed phone shows up without opening the page again.
  const { reload } = r;
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void reload(); }, 30_000); return () => clearInterval(t); }, [reload]);
  if (!r.data) return <Page title="Users" crumb="Support" back="support"><Loading error={r.error} retry={r.reload} rows={8} /></Page>;
  const all = r.data.users, is: Record<Want, (u: Person) => boolean> = { all: () => true, phone: (u) => u.installed, alerts: (u) => u.alerts, never: (u) => !u.lastIn };
  const found = all.filter((u) => is[show](u) && `${u.name} ${u.place}`.toLowerCase().includes(q.trim().toLowerCase()));
  const sendLogin = (u: Person) => a.run(async () => { await api("POST", "support/login", { kind: u.kind, id: u.id }); toast(`Login sent to ${u.name}`); await r.reload(); });
  return (
    <Page title="Users" crumb="Support" back="support" lead="Everyone who can sign in.">
      <Problem error={a.error} />
      <div className="card">
        <Bar><Show value={show} onChange={(v) => { setShow(v); setMax(50); }} options={[["all", "All", all.length], ["phone", "On their phone", all.filter(is.phone).length], ["alerts", "Alerts on", all.filter(is.alerts).length], ["never", "Never signed in", all.filter(is.never).length]]} /><Find label="Search users" placeholder="Name or unit" value={q} onChange={setQ} /></Bar>
        <Head cols={UCOLS} names={["User", "Last sign-in", "Uses", "On their phone", "Alerts", ""]} />
        {!found.length ? <Empty icon={SearchX} hue="yellow" title={q ? "No one found" : "No one here yet"} /> : <ul className="rows">{found.slice(0, max).map((u) => (
          <li key={u.kind + u.id} className={cx("grid gap-x-3 gap-y-2.5 px-[18px] py-3 text-[15px] leading-[1.35] lg:items-center", UCOLS)}>
            <span className="flex min-w-0 items-center gap-3"><Avatar name={u.name} size={36} /><span className="min-w-0"><span className="block font-medium break-words">{u.name}</span><span className="sub block break-words">{u.place}</span></span></span>
            <span><span className="text-mute lg:hidden">Last sign-in: </span>{u.lastIn ? at(u.lastIn) : "Never"}<span className="sub block">{opened(u)}</span></span>
            <span className={cx(!u.device && "text-mute", !u.device && "max-lg:hidden")}>{u.device ?? "Not known"}{(u.before || u.computer) && <span className="sub block">{line(u.before && `Was ${u.before}`, u.computer && "Also a computer")}</span>}</span>
            <span className="contents max-lg:flex max-lg:flex-wrap max-lg:gap-2"><span><Badge tone={u.installed ? "good" : "soft"}>{u.installed ? "Installed" : "Not installed"}</Badge></span><span><Badge tone={u.alerts ? "good" : "soft"}>{u.alerts ? "Alerts on" : "Alerts off"}</Badge></span></span>
            {!u.lastIn && u.fresh ? <button type="button" className="btn btn-line !min-h-11 justify-self-start" disabled={a.busy} onClick={() => sendLogin(u)}>Send login</button> : <span className="max-lg:hidden" />}
          </li>))}</ul>}
        {found.length > max && <More onClick={() => setMax(max + 50)} />}
      </div>
      <p className="sub">Docket can only tell it is installed after somebody opens it from their Home Screen.</p>
    </Page>
  );
}

type Log = { id: number; at: string; action: string; who: string; place: string | null; about: string | null; why: string | null; problem: boolean };
const KINDS = [["all", "All"], ["signins", "Sign-ins"], ["reports", "Reports"], ["changes", "Changes"], ["texts", "Texts"], ["problems", "Problems"]] as const;
type Kind = (typeof KINDS)[number][0];
const SAY: Record<string, string> = { ...WORDS, "auth.in": "signed in", "auth.out": "signed out", "auth.wrong": "wrong password", "auth.code": "wrong sign-in code", "auth.passkey": "passkey didn't work", "auth.blocked": "too many wrong passwords", "text.sent": "sent a text", "text.failed": "could not send a text" };
const say = (a: string) => { const s = SAY[a] ?? a; return s[0].toUpperCase() + s.slice(1); };
const face = (l: Log): [LucideIcon, Hue] => { const k = l.action.split(".")[0]; return l.problem ? [k === "text" ? MessageSquareX : CircleAlert, "wine"] : k === "auth" ? [LogIn, "teal"] : k === "text" ? [MessageSquareText, "green"] : k === "report" ? [Send, "main"] : [Pencil, "violet"]; };
const LCOLS = "lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_90px]";
export function SupportLogs({ want = "all" }: { want?: string }) {
  const [kind, setKind] = useState<Kind>(KINDS.find(([k]) => k === want)?.[0] ?? "all"), [q, setQ] = useState(""), [find, setFind] = useState("");
  const [older, setOlder] = useState<Log[]>([]), [end, setEnd] = useState(false);
  const a = useAction();
  useEffect(() => { const t = setTimeout(() => setFind(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const path = `support/logs?kind=${kind}&q=${encodeURIComponent(find)}`, r = useApi<Log[]>(path);
  useEffect(() => { setOlder([]); setEnd(false); }, [path]);
  const all = [...(r.data ?? []), ...older];
  return (
    <Page title="Logs" crumb="Support" back="support" lead="What happened, newest first. Nobody can change it.">
      <div className="card">
        <Bar><Show value={kind} onChange={setKind} options={KINDS.map(([k, t]) => [k, t])} /><Find label="Search logs" placeholder="Name or unit" value={q} onChange={setQ} /></Bar>
        <Head cols={LCOLS} names={["What happened", "Who", "When", "Result"]} />
        {!r.data ? <div className="p-4"><Loading error={r.error} retry={r.reload} rows={6} /></div> : !all.length ? <Empty icon={kind === "problems" ? LifeBuoy : ListFilter} hue={kind === "problems" ? "green" : "main"} title={kind === "problems" ? "No problems" : "Nothing here yet"} /> : <ul className={cx("rows transition-opacity", r.stale && "opacity-50")}>{all.map((l) => { const [I, hue] = face(l); return (
          <li key={l.id} className={cx("grid gap-x-3 gap-y-1.5 px-[18px] py-3 text-[15px] leading-[1.35] lg:items-center", LCOLS)}>
            <span className="flex min-w-0 items-center gap-3"><Tile icon={I} hue={hue} size={36} /><span className="min-w-0"><span className="block font-medium break-words">{say(l.action)}</span>{(l.about || l.why) && <span className="sub block break-words">{line(l.about, l.why)}</span>}</span></span>
            <span className="min-w-0 max-lg:pl-12"><span className="block break-words max-lg:text-mute">{l.who}<span className="lg:hidden">, {at(l.at)}</span></span>{l.place && <span className="sub block break-words max-lg:hidden">{l.place}</span>}</span>
            <span className="text-mute max-lg:hidden">{at(l.at)}</span>
            <span className={cx("max-lg:pl-12", !l.problem && "max-lg:hidden")}><Badge tone={l.problem ? "bad" : "good"} sign={l.problem ? "x" : "tick"}>{l.action === "auth.blocked" ? "Blocked" : l.problem ? "Failed" : "Done"}</Badge></span>
          </li>); })}</ul>}
        <Problem error={a.error} />
        {r.data?.length === 50 && !end && <More busy={a.busy} onClick={() => a.run(async () => { const next = await api<Log[]>("GET", `${path}&before=${all[all.length - 1].id}`); setOlder([...older, ...next]); setEnd(next.length < 50); })} />}
      </div>
    </Page>
  );
}
