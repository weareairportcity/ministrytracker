"use client";
import { CalendarDays, Church, HandCoins, MonitorPlay, Send, UserPlus, UsersRound } from "lucide-react";
import { useState } from "react";
import { cedis, day, TZ, when } from "@/shared/rules";
import { ReportList, type Line } from "./Overview";
import { can, go, useApi, useStore } from "./store";
import { Badge, Bar, Empty, Kpi, Kpis, line, List, Loading, Page, Row, Section, Segments, Select } from "./ui";

type Res = { weeks: { id: string; name: string; archived: boolean }[]; week: { id: string; name: string } | null; level: { id: string; name: string } | null; on: boolean; dueAt: string | null; rows: Line[] };
/** Every meeting report of one kind, week by week. */
export function Reports({ level }: { level?: string }) {
  const kinds = useStore().bundle!.meetings ?? [], id = kinds.find((l) => l.id === level)?.id ?? kinds[0]?.id ?? "";
  const [week, setWeek] = useState("");
  const r = useApi<Res>(`reports?level=${id}&week=${week}`), d = r.data, name = kinds.find((l) => l.id === id)?.name ?? "Meeting";
  const sent = d?.rows.filter((o) => o.version > 0) ?? [], asked = d?.rows.filter((o) => !o.optional || o.version > 0).length ?? 0, money = can("view.money");
  return (
    <Page title={`${name} reports`} bar={name} crumb="Reports" lead={!d ? undefined : !d.week ? "They show here once a week is published." : !d.on && !d.rows.length ? `No ${name.toLowerCase()} meetings in ${d.week.name}.` : `${d.week.name}. Due ${when(d.dueAt!)}.`}>
      {kinds.length > 1 && <div className="md:hidden"><Segments label="Kind of report" value={id} onChange={(v) => go(`reports/${v}`)} options={kinds.map((l) => [l.id, l.name])} /></div>}
      {!d ? <Loading error={r.error} retry={r.reload} rows={6} kpis /> : <>
        {d.weeks.length > 1 && <div className="sm:max-w-[300px]"><Select label="Week" value={d.week!.id} onChange={setWeek}>{d.weeks.map((w) => <option key={w.id} value={w.id}>{w.archived ? `${w.name} (archived)` : w.name}</option>)}</Select></div>}
        {d.rows.length > 0 ? <>
          <Kpis four>
            <Kpi icon={Send} hue="main" label="Reports in" value={sent.length} of={asked} note={d.week!.name} />
            <Kpi icon={UsersRound} hue="teal" label="Present" value={sent.reduce((n, o) => n + o.total, 0)} note="In the reports sent" />
            {money && <Kpi icon={HandCoins} hue="green" label="Offering" value={cedis(sent.reduce((n, o) => n + (o.offering ?? 0), 0))} note="In the reports sent" />}
            <Kpi icon={CalendarDays} hue="yellow" label="No meeting" value={sent.filter((o) => o.noMeetingReason).length} note="They told you why" />
          </Kpis>
          <ReportList key={`${id}${d.week!.id}`} rows={d.rows} reload={r.reload} money={money} />
        </> : <div className="card"><Empty art icon={UsersRound} title="No reports here"><p>{d.week ? "These meetings were off this week." : "Publish a week first."}</p></Empty></div>}
      </>}
    </Page>
  );
}

type Service = { id: string; name: string; type: string; typeId: string; startsAt: string; venue: string; mode: string; weekId: string; week: string; weekStart: string; /** The church's own total. */ online: number | null; expected: number; submitted: number; present: number; first: number; /** Marked online in reports. */ watched: number; visitors: number };
const here = (s: Service) => s.present + s.first + s.visitors;
// The church's own total may already count those marked in reports, so the two are never added up.
const online = (s: Service) => s.online ?? (s.watched || null);
const begun = (s: Service) => +new Date(s.startsAt) <= Date.now();
const mean = (v: number[]) => (v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null);
const month = (d: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, month: "long", year: "numeric" }).format(new Date(d));
/** Only services somebody has reported on have a number to count. */
const counted = (l: Service[]) => l.filter((s) => s.mode !== "online" && s.submitted > 0);

export function Attendance({ tab }: { tab: "overview" | "services" }) {
  const r = useApi<Service[]>("attendance");
  return (
    <Page title="Attendance" bar={tab === "services" ? "Services" : "Overview"} crumb="Attendance" lead={tab === "services" ? "Every service in the last year." : "How many came to our services."}>
      <div className="md:hidden"><Segments label="Attendance" value={tab} onChange={(v) => go(`attendance/${v}`)} options={[["overview", "Overview"], ["services", "Services"]]} /></div>
      {!r.data ? <Loading error={r.error} retry={r.reload} rows={6} kpis /> : !r.data.length ? <div className="card"><Empty art icon={Church} title="No services yet"><p>They show here once a week is published.</p></Empty></div>
        : tab === "services" ? <Services all={r.data} /> : <Summary all={r.data} />}
    </Page>
  );
}
function Services({ all }: { all: Service[] }) {
  const types = [...new Map(all.map((s) => [s.typeId, s.type]))], [type, setType] = useState("");
  const list = all.filter((s) => !type || s.typeId === type), months = [...new Set(list.map((s) => month(s.startsAt)))];
  return <>
    {types.length > 1 && <div className="sm:max-w-[300px]"><Select label="Kind of service" value={type} onChange={setType}><option value="">All services</option>{types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></div>}
    {months.map((m) => <Section key={m} title={m} count={list.filter((s) => month(s.startsAt) === m).length}><List>{list.filter((s) => month(s.startsAt) === m).map((s) => (
      <Row key={s.id} href={s.expected ? `event/${s.id}` : undefined} icon={Church} title={s.name} sub={<>{line(when(s.startsAt), s.venue)}{begun(s) && <span className="block">{line(s.expected > 0 && `${s.submitted} of ${s.expected} reports in`, online(s) !== null && `${online(s)} online`, s.first > 0 && `${s.first} first ${s.first === 1 ? "timer" : "timers"}`)}</span>}</>}
        end={!begun(s) ? <Badge>Coming up</Badge> : s.mode === "online" ? <Badge tone="info">Online only</Badge> : !s.submitted ? <Badge>No reports yet</Badge> : <span className="shrink-0 text-right tabular-nums"><span className="text-[20px] leading-tight font-semibold">{here(s)}</span><span className="sub block">present</span></span>} />))}</List></Section>)}
  </>;
}

/** One week or one month. People come to more than one service, so services are averaged, never added up. */
function Summary({ all }: { all: Service[] }) {
  const [by, setBy] = useState<"week" | "month">("week"), [pick, setPick] = useState("");
  const keyOf = (s: Service) => (by === "week" ? s.weekId : s.startsAt.slice(0, 7)), nameOf = (s: Service) => (by === "week" ? s.week : month(s.startsAt));
  const spans = [...new Map(all.map((s) => [keyOf(s), nameOf(s)]))].map(([key, name]) => ({ key, name, list: all.filter((s) => keyOf(s) === key) }));
  // The one to look at: the latest that has begun.
  const i = Math.max(0, pick && spans.some((x) => x.key === pick) ? spans.findIndex((x) => x.key === pick) : spans.findIndex((x) => x.list.some(begun)));
  const now = spans[i], before = spans[i + 1], held = now.list.filter(begun), had = counted(held);
  const web = held.map(online).filter((n) => n !== null), sum = (k: "first" | "visitors" | "submitted" | "expected") => held.reduce((n, s) => n + s[k], 0);
  const types = [...new Map(now.list.map((s) => [s.typeId, s.type]))], [kind, setKind] = useState("");
  const shown = types.some(([id]) => id === kind) ? kind : (types.find(([id]) => counted(all).some((s) => s.typeId === id)) ?? types[0])[0];
  const bars = spans.slice(i, i + 8).map((x) => ({ ...x, n: mean(counted(x.list.filter((s) => s.typeId === shown)).map(here)) })), top = Math.max(1, ...bars.map((b) => b.n ?? 0));
  const average = mean(had.map(here));
  return <>
    <div className="grid gap-3 sm:grid-cols-[minmax(0,300px)_minmax(0,300px)] sm:items-end">
      <Segments label="Show by" value={by} onChange={(v) => { setBy(v); setPick(""); }} options={[["week", "Week"], ["month", "Month"]]} />
      {spans.length > 1 && <Select label={by === "week" ? "Week" : "Month"} value={now.key} onChange={setPick}>{spans.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</Select>}
    </div>
    <Kpis four>
      <Kpi icon={Church} hue="main" label="At church" value={average ?? 0} note={had.length > 1 ? `Average of ${had.length} services` : had.length ? had[0].name : "No reports yet"} />
      <Kpi icon={MonitorPlay} hue="violet" label="Online" value={mean(web) ?? 0} note={web.length > 1 ? `Average of ${web.length} services` : web.length ? "One service" : "Not entered yet"} />
      <Kpi icon={UserPlus} hue="teal" label="First timers" value={sum("first")} note={`${sum("visitors")} ${sum("visitors") === 1 ? "visitor" : "visitors"}`} />
      <Kpi icon={Send} hue="yellow" label="Reports in" value={sum("submitted")} of={sum("expected")} note={now.name} />
    </Kpis>
    <div className="grid items-start gap-4 md:gap-5 xl:grid-cols-2">
      <Section title={now.name} hint={by === "week" ? "Each kind of service" : "Average for each kind of service"}><List>{types.map(([id, name]) => {
        const list = now.list.filter((s) => s.typeId === id), n = mean(counted(list).map(here)), old = before && mean(counted(before.list.filter((s) => s.typeId === id)).map(here)), step = n !== null && typeof old === "number" ? n - old : null;
        return <Row key={id} icon={Church} title={name} sub={line(list.length === 1 ? day(list[0].startsAt) : `${list.length} services`, step !== null && (step === 0 ? `Same as ${before.name}` : `${Math.abs(step)} ${step > 0 ? "more" : "fewer"} than ${before.name}`))}
          end={n === null ? <Badge>{list.some(begun) ? "No reports yet" : "Coming up"}</Badge> : <span className="shrink-0 text-[20px] font-semibold tabular-nums">{n}</span>} />;
      })}</List></Section>
      <Section title={by === "week" ? "Week by week" : "Month by month"} hint="People at church">
        {types.length > 1 && <div className="px-[18px] pt-3.5"><Select label="Kind of service" value={shown} onChange={setKind}>{types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></div>}
        <ul className="flex flex-col gap-3.5 p-[18px]">{bars.map((b) => <li key={b.key}><span className="mb-1.5 flex justify-between gap-3 text-[15px]"><span className="min-w-0 break-words">{b.name}</span><span className={b.n === null ? "text-mute" : "font-semibold tabular-nums"}>{b.n ?? "No reports"}</span></span><Bar value={(b.n ?? 0) / top} /></li>)}</ul>
      </Section>
    </div>
  </>;
}
