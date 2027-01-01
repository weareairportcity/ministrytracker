"use client";
import { Bell, BellOff, CalendarClock, CloudUpload, HandCoins, ListChecks, LockOpen, ReceiptText, Send, TriangleAlert, UserPlus, UserRoundPen, UsersRound, X, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { cedis, clock, day, opensAt, TZ, when, firstName } from "@/shared/rules";
import { SignOut } from "./App";
import { Avatar } from "./avatars";
import { keepWay, wayKept } from "./First";
import { early, isOpen, StatusBadge, timeLeft } from "./status";
import { api, refresh, useStore, type LedUnit, type Report } from "./store";
import { Code, CopyId, Empty, Fact, Hole, Kpi, Kpis, line, List, Page, Row, Section, Segments, Tick, Tile, Tip, type Hue } from "./ui";

const hour = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hour12: false }).format(new Date()));
export const greeting = (name: string) => `Good ${hour() < 12 ? "morning" : hour() < 17 ? "afternoon" : "evening"}, ${firstName(name)}`;
export const longDay = (d: string | Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(new Date(d)).replace(/^(\w+) /, "$1, ");
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const here = (r: Report) => Object.values(r.marks).filter((m) => m !== "absent").length + r.visitors.length;

export function Home() {
  const { bundle, outbox, online } = useStore();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []); // keeps the time left true
  const units = bundle!.units, all = units.flatMap((u) => u.obligations), many = units.length > 1;
  const out = new Map(outbox.filter((o) => o.owner === bundle!.me.id).map((o) => [o.reportId, o]));
  const until = (r: Report) => +new Date(r.reopenedUntil ?? r.dueAt);
  const todo = all.filter((r) => out.get(r.id)?.problem || (isOpen(r) && !out.has(r.id) && (!r.version || r.status === "missed"))).sort((a, b) => Number(early(a)) - Number(early(b)) || until(a) - until(b));
  const now = todo.filter((r) => !early(r)), next = now[0];
  const waiting = [...out.values()].filter((o) => !o.problem);
  const owed = units.filter((u) => u.balance > 0), owe = owed.reduce((n, u) => n + u.balance, 0);
  const empty = units.find((u) => u.holdsMembers && !u.people.length);
  // This week is the week of whatever is next, or of the latest report.
  const latest = [...all].sort((a, b) => +new Date(b.dueAt) - +new Date(a.dueAt))[0];
  const week = all.filter((r) => r.weekId === (todo[0] ?? latest)?.weekId && r.status !== "cancelled").sort((a, b) => (todo.indexOf(a) + 1 || 999) - (todo.indexOf(b) + 1 || 999) || +new Date(b.at) - +new Date(a.at));
  const earlier = all.filter((r) => !week.includes(r)).sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const sent = week.filter((r) => r.version || out.has(r.id)).length;
  const link = (r: Report) => (out.has(r.id) || r.version || !isOpen(r) ? `report/${r.id}/view` : `report/${r.id}`);
  const tonight = next && day(new Date(until(next))) === day(new Date()) ? (hour() >= 17 ? " tonight" : " today") : "";
  const done = !next && !waiting.length && sent > 0 && sent === week.length;
  const size = (r: Report) => units.find((u) => u.id === r.unitId)?.people.length ?? 0;
  const row = (r: Report) => {
    const due = todo.includes(r), left = due && !early(r) ? timeLeft(r) : null, o = out.get(r.id);
    const plain = !o && (r.status === "submitted" && !(r.photoExpected && !r.hasPhoto));
    return <Row key={r.id} href={link(r)} lead={o?.problem ? <Tile icon={TriangleAlert} hue="wine" size={28} /> : r.version || o ? <Tick /> : isOpen(r) ? <Hole /> : <Tile icon={X} hue="wine" size={28} />} title={r.title}
      sub={due && !o ? early(r) ? line(many && r.unit, `Opens ${when(opensAt(r.at))}`) : <>{many && `${r.unit}, `}{left && <span className={until(r) - Date.now() < 864e5 ? "text-danger" : undefined}>{left}</span>}{left && size(r) ? ", " : ""}{size(r) ? `${people(size(r))} to mark` : ""}</>
        : line(many && r.unit, r.version > 0 && r.receivedAt ? `Sent ${day(r.receivedAt)}, ${r.late ? "late" : "on time"}` : day(r.at), r.version > 0 && !r.noMeetingReason && `${here(r)} here`)}
      end={plain || (due && r.status === "expected" && !o) ? undefined : <StatusBadge report={r} />} />;
  };
  return (
    <Page title={done ? `All done, ${firstName(bundle!.me.name)}` : greeting(bundle!.me.name)} bar={many ? "Home" : units[0]?.name} crumb="Home" over={longDay(new Date())}
      lead={out.get(next?.id ?? "")?.problem ? "One report needs fixing." : next ? `You have ${now.length} ${now.length === 1 ? "report" : "reports"} to send${tonight}.` : waiting.length ? `${waiting.length} ${waiting.length === 1 ? "report" : "reports"} will send ${online ? "in a moment" : "when you have signal"}.` : done ? "All your reports are sent." : todo[0] ? `Next: ${todo[0].title}, ${day(todo[0].at)}.` : "Nothing to send yet."}>
      {next && !empty && <a className="btn btn-main min-h-[52px] md:self-start md:px-8" href={`#/${link(next)}`}><ListChecks size={18} strokeWidth={1.75} aria-hidden />{out.get(next.id)?.problem ? "See what's wrong" : next.kind === "meeting" ? "Start meeting report" : "Take attendance"}</a>}
      {empty && <div className="card"><Empty art icon={UserPlus} title="Add your first person"><p>Then you can mark attendance.</p><a className="btn btn-main" href="#/member/new">Add a person</a></Empty></div>}
      {(week.length > 0 || owe > 0) && <Kpis>
        {next ? <Kpi icon={CalendarClock} hue="orange" label={tonight ? `Due${tonight}` : "To send"} value={now.length} note={tonight ? `Before ${clock(new Date(until(next)))}` : `By ${day(new Date(until(next)))}`} />
          : <Kpi icon={ReceiptText} hue={owe ? "wine" : "green"} label="Fees" value={cedis(owe)} red={owe > 0} note={owe ? "To pay" : "Nothing to pay"} href="fees" />}
        <Kpi icon={Send} hue="main" label="Sent" value={sent} of={week.length} note="This week" />
      </Kpis>}
      {next && owe > 0 && <List>{owed.map((u) => <Row key={u.id} href={`fees/${u.id}`} icon={ReceiptText} hue="wine" title={<>You owe <span className="tabular-nums">{cedis(u.balance)}</span></>} sub={many ? u.name : "See what it is for"} />)}</List>}
      {waiting.length > 0 && <Section title="Waiting to send" count={waiting.length}><List>{waiting.map((o) => <Row key={o.submissionId} href={`report/${o.reportId}/view`} icon={CloudUpload} hue="orange" title={o.title} sub={`Done at ${clock(o.savedAt)}`} />)}</List></Section>}
      {week.some((r) => !waiting.some((o) => o.reportId === r.id)) && <Section title="This week"><List>{week.filter((r) => !waiting.some((o) => o.reportId === r.id)).map(row)}</List></Section>}
      {units.some((u) => u.incomplete > 0) && <List>{units.filter((u) => u.incomplete > 0).map((u: LedUnit) => <Row key={u.id} href="people/incomplete" icon={UserRoundPen} hue="violet" title={`${people(u.incomplete)} with missing details`} sub={many ? u.name : "Add them when you have time"} />)}</List>}
      {earlier.length > 0 && <Section title="Earlier"><List>{earlier.slice(0, 12).map(row)}</List></Section>}
      {!all.length && !empty && <div className="card"><Empty art icon={CalendarClock} title="No reports yet"><p>They show here when the office publishes the week.</p></Empty></div>}
    </Page>
  );
}

const look = (n: { title: string; link: string | null }): [LucideIcon, Hue] =>
  /open again|wants to send/i.test(n.title) ? [LockOpen, "teal"] : /fee|waive|owe|paid|payment/i.test(n.title) ? [ReceiptText, "wine"] : /offering/i.test(n.title) ? [HandCoins, "violet"] : /detail/i.test(n.title) ? [UserRoundPen, "violet"] : /due/i.test(n.title) ? [CalendarClock, "orange"] : [Bell, "main"];
export function Notices() {
  const { bundle } = useStore();
  const all = bundle!.notifications, fresh = all.some((n) => !n.read_at);
  const read = () => void api("POST", "notifications/read", {}).then(refresh).catch(() => {});
  return (
    <Page title="Notices" back="" quiet right={fresh && <button type="button" className="link px-3" onClick={read}>Mark all read</button>}>
      {all.length ? <List>{all.map((n) => { const [I, hue] = look(n); const inside = <><Tile icon={I} hue={hue} /><span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="leading-[1.4] font-medium break-words">{n.title}</span><span className="sub">{n.body}</span><time className="text-[13px] text-mute">{when(n.created_at)}</time></span>{!n.read_at && <span role="img" aria-label="New" className="mt-2 size-2 shrink-0 rounded-full bg-primary" />}</>;
        return n.link ? <a key={n.id} className="row !items-start !py-3.5" href={`#/${n.link}`} onClick={read}>{inside}</a> : <div key={n.id} className="row !items-start !py-3.5">{inside}</div>; })}</List>
        : <Empty art icon={BellOff} title="No notices yet"><p>Reminders and fees show here.</p></Empty>}
    </Page>
  );
}

/** Who is signed in, their IDs, and how they like to mark people. */
export function Me() {
  const { bundle } = useStore();
  const me = bundle!.me, leader = me.kind === "leader";
  const [way, setWay] = useState(wayKept() ?? "list");
  return (
    <Page title={me.name} bar="My profile" back="" lead={leader ? bundle!.units.map((u) => u.name).join(", ") : me.role} face={<Avatar name={me.name} size={72} />}>
      <CopyId code={me.code} />
      {leader && <Section title={bundle!.units.length > 1 ? "What you lead" : bundle!.units[0]?.level ?? "Unit"}><List>{bundle!.units.map((u) => <Row key={u.id} href={`unit/${u.id}`} icon={UsersRound} hue="teal" title={u.name} sub={<Code>{u.code}</Code>} />)}</List></Section>}
      {leader && <Section title="How you mark people"><div className="p-3"><Segments label="How you mark people" value={way} onChange={(v) => { setWay(v); keepWay(v); }} options={[["list", "Tap a list"], ["swipe", "Swipe cards"]]} /></div></Section>}
      {!leader && <List><Fact label="Role">{me.role}</Fact></List>}
      <Tip>You stay signed in on this phone.</Tip>
      <SignOut />
    </Page>
  );
}
