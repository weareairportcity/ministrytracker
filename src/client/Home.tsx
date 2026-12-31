"use client";
import { useEffect } from "react";
import { cedis, day, opensAt, when } from "@/shared/rules";
import { SignOut } from "./App";
import { dueText, early, isOpen, StatusBadge } from "./status";
import { api, refresh, useStore, type Report } from "./store";
import { Empty, List, Page, Row, Section } from "./ui";

const here = (r: Report) => Object.values(r.marks).filter((m) => m !== "absent").length + r.visitors.length;

export function Home() {
  const { bundle, outbox } = useStore();
  const all = bundle!.units.flatMap((u) => u.obligations);
  const out = new Map(outbox.map((o) => [o.reportId, o]));
  const todo = all.filter((r) => (isOpen(r) && !r.version && !out.has(r.id)) || out.get(r.id)?.problem || (r.status === "missed" && isOpen(r) && !out.has(r.id))).sort((a, b) => Number(early(a)) - Number(early(b)) || +new Date(a.reopenedUntil ?? a.dueAt) - +new Date(b.reopenedUntil ?? b.dueAt));
  const rest = all.filter((r) => !todo.includes(r)).sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const next = todo[0];
  const owed = bundle!.units.filter((u) => u.balance > 0);
  const many = bundle!.units.length > 1;
  const link = (r: Report) => (out.has(r.id) || r.version || !isOpen(r) ? `report/${r.id}/sent` : `report/${r.id}`);
  const empty = bundle!.units.find((u) => u.holdsMembers && !u.people.length);
  return (
    <Page title={`Hello, ${bundle!.me.name.split(" ")[0]}`} lead={many ? undefined : bundle!.units[0]?.name}>
      {next ? (
        <div className="card flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="text-[24px] leading-[1.33] tracking-[-0.6px]">{next.title}</h2><p className="text-muted">{[many && next.unit, day(next.at), next.venue].filter(Boolean).join(" · ")}</p></div><StatusBadge report={next} /></div>
          <p className="font-medium">{dueText(next)}</p>
          {early(next) ? <p className="text-muted">You can take attendance from {when(opensAt(next.at))}.</p> : <a className="btn btn-main" href={`#/${link(next)}`}>{out.get(next.id)?.problem ? "See what's wrong" : next.kind === "meeting" ? "Start meeting report" : "Take attendance"}</a>}
        </div>
      ) : <Empty title="Nothing is due right now"><p>New reports appear here when the church office publishes the week.</p></Empty>}

      {empty && <Empty title={`Add the members of ${empty.name}`}><p className="mb-3">Attendance is taken by name, so start with your list.</p><a className="btn btn-line" href="#/people">Add members</a></Empty>}

      {todo.length > 1 && <Section title="Also due"><List>{todo.slice(1).map((r) => <Row key={r.id} href={link(r)} title={r.title} sub={[many && r.unit, dueText(r)].filter(Boolean).join(" · ")} end={<StatusBadge report={r} />} />)}</List></Section>}
      {bundle!.units.some((u) => u.incomplete > 0) && <Section title="Details to complete"><List>{bundle!.units.filter((u) => u.incomplete > 0).map((u) => <Row key={u.id} href="people/incomplete" title={`${u.incomplete} ${u.incomplete === 1 ? "member" : "members"}`} sub={many ? u.name : "Added with only some of their details"} />)}</List></Section>}
      {owed.length > 0 && <Section title="Fees owed"><List>{owed.map((u) => <Row key={u.id} href={`fees/${u.id}`} title={<span className="text-ember tabular-nums">{cedis(u.balance)}</span>} sub={u.name} />)}</List></Section>}
      {rest.length > 0 && <Section title="Earlier reports"><List>{rest.slice(0, 12).map((r) => <Row key={r.id} href={link(r)} title={r.title} sub={[many && r.unit, day(r.at), r.version && !r.noMeetingReason && `${here(r)} here`].filter(Boolean).join(" · ")} end={<StatusBadge report={r} />} />)}</List></Section>}
      <SignOut />
    </Page>
  );
}

export function Notices() {
  const { bundle } = useStore();
  useEffect(() => { if (bundle!.notifications.some((n) => !n.read_at)) { const t = setTimeout(() => void api("POST", "notifications/read", {}).then(refresh).catch(() => {}), 1500); return () => clearTimeout(t); } }, [bundle]);
  return (
    <Page title="Notices" back="">
      {bundle!.notifications.length ? <List>{bundle!.notifications.map((n) => <div key={n.id} className="row items-start"><span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.read_at ? "bg-hairline" : "bg-ink"}`} role="img" aria-label={n.read_at ? "Read" : "New"} /><span className="flex flex-1 flex-col"><span className="font-medium">{n.title}</span><span className="text-muted">{n.body}</span></span><time className="shrink-0 text-[12px] text-muted">{when(n.created_at)}</time></div>)}</List>
        : <Empty title="No notices yet"><p>Reminders, fees and decisions show here.</p></Empty>}
    </Page>
  );
}
