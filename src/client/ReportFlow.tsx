"use client";
import { CalendarOff, CalendarX, Camera, Check, CircleAlert, Clock, FileQuestion, GalleryHorizontalEnd, ListChecks, MessageCircle, MessageSquareText, MonitorPlay, PencilLine, SearchX, Send, Share2, Trash2, TriangleAlert, UserCheck, UserPlus, UsersRound, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cedis, clock, day, ghanaPhone, opensAt, reportText, toPesewas, when, firstName } from "@/shared/rules";
import { Avatar } from "./avatars";
import { Deck } from "./Deck";
import { keepWay, wayKept } from "./First";
import { Leaving } from "./motion";
import { early, isOpen, StatusBadge } from "./status";
import { api, discard, dropDraft, flush, go, loadDraft, saveDraft, send, toast, useStore, type Draft, type LedUnit, type Mark, type Report } from "./store";
import { Badge, Bar, cx, Empty, Fact, Find, Hole, Kpi, Kpis, line, List, Loading, Moment, Page, Problem, Row, Section, Segments, Select, Sheet, Submit, Text, Tick, Tile, Tip, useAction } from "./ui";
import { MarkWait } from "./art";

/** Shrinks a photo on the phone, so it sends on a weak signal. */
async function shrink(file: File): Promise<ArrayBuffer> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.8));
    if (blob) return await blob.arrayBuffer();
  } catch { /* a format this phone can't draw; the server converts it */ }
  return file.arrayBuffer();
}

export function ReportFlow({ id, step }: { id: string; step?: string }) {
  const { bundle, outbox } = useStore();
  const unit = bundle!.units.find((u) => u.obligations.some((o) => o.id === id));
  const report = unit?.obligations.find((o) => o.id === id);
  const waiting = outbox.find((o) => o.reportId === id);
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    if (!report || step === "sent" || step === "view") return setDraft(null); // coming back later starts from what the server has now
    let on = true;
    void loadDraft(id).then((d) => {
      if (!on) return;
      // An unsent copy or an unfinished draft wins over what the server has.
      if (d) return setDraft(d);
      const b = waiting?.body as Partial<{ marks: { personId: string; mark: Mark }[]; newPeople: Draft["newPeople"]; visitors: Draft["visitors"]; offeringPesewas: number | null; recipientId: string }> | undefined;
      const money = b ? b.offeringPesewas : report.offering;
      setDraft({
        reportId: id, baseVersion: report.version, marks: b?.marks ? Object.fromEntries(b.marks.map((m) => [m.personId, m.mark])) : { ...report.marks },
        newPeople: b?.newPeople ?? [], visitors: b?.visitors ?? report.visitors, offering: money == null ? "" : String(money / 100), recipientId: (b ? b.recipientId : report.recipientId) ?? usual(unit!, bundle!.recipients), photo: waiting?.photo ?? null,
      });
    }).catch(() => {});
    return () => { on = false; };
    // Only when a different report opens: a refresh in the background must not undo marks being made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, Boolean(report), step === "sent" || step === "view"]);

  const change = useCallback((f: (d: Draft) => Partial<Draft>) => setDraft((d) => {
    if (!d) return d;
    const next = { ...d, ...f(d) };
    void saveDraft(next).catch(() => toast("This phone couldn't save", true, { sub: "Free some space, then try again." }));
    return next;
  }), []);

  if (!report || !unit) return <Gone />;
  if (early(report)) return <Page title={report.title} back=""><Empty art icon={Clock} hue="yellow" title="Not open yet"><p>You can start from {when(opensAt(report.at))}.</p></Empty></Page>;
  if (!isOpen(report) || step === "view") return <Standing report={report} unit={unit} />;
  if (step === "sent") return <Sent report={report} unit={unit} />;
  if (!draft) return <Page title={report.title} back="" quiet><Loading rows={6} /></Page>;
  // Made needed again while this was being filled in: watching online is absent once more.
  const marks = report.optional ? draft.marks : Object.fromEntries(Object.entries(draft.marks).map(([k, m]) => [k, m === "online" ? "absent" : m] as [string, Mark]));
  const props = { report, unit, draft: { ...draft, marks }, change };
  if (step === "review") return <Review {...props} />;
  if (step === "details" && report.kind === "meeting") return <Details {...props} />;
  return <Marking {...props} />;
}
const Gone = () => <Page title="Report" back=""><Empty art icon={FileQuestion} hue="yellow" title="Report not found"><p>Go back to see what is due.</p><a className="btn btn-main" href="#/">Go to Home</a></Empty></Page>;

/** The short address in a reminder text carries only the start of the report's ID. */
export function ShortLink({ start }: { start: string }) {
  const { bundle, fresh, online } = useStore();
  const r = start.length >= 6 ? bundle!.units.flatMap((u) => u.obligations).find((o) => o.id.startsWith(start.toLowerCase())) : undefined;
  useEffect(() => { if (r) location.replace(`#/report/${r.id}${r.version ? "/view" : ""}`); }, [r]);
  return r || (!fresh && online) ? <Page title="Report" back="" quiet><Loading rows={6} /></Page> : <Gone />;
}
/** Leaders mostly give the offering to the same person, so start from the last one. */
function usual(unit: LedUnit, able: { id: string }[]) {
  const last = [...unit.obligations].sort((a, b) => +new Date(b.at) - +new Date(a.at)).find((o) => o.recipientId)?.recipientId;
  let kept: string | null = null;
  try { kept = localStorage.getItem(`docket-given-${unit.id}`); } catch { /* private mode */ }
  return [kept, last].find((id) => id && able.some((r) => r.id === id)) ?? "";
}

type Step = { report: Report; unit: LedUnit; draft: Draft; change: (f: (d: Draft) => Partial<Draft>) => void };

/** Everyone this report can mark: the unit's members plus people added while taking it. */
function useRoll(unit: LedUnit, draft: Draft) {
  return useMemo(() => {
    const cell = new Map(unit.cells.map((c) => [c.id, c.name]));
    const known = new Set(unit.people.map((p) => p.id));
    return [...unit.people.map((p) => ({ id: p.id, name: p.name, cellId: p.cellId, cell: cell.get(p.cellId) ?? "", role: p.designation && p.designation !== "Member" ? p.designation : p.leads ? "Leader" : "", isNew: false })),
      ...draft.newPeople.filter((p) => !known.has(p.id)).map((p) => ({ id: p.id, name: p.name, cellId: p.cellId, cell: cell.get(p.cellId) ?? "", role: "", isNew: true }))]
      .sort((a, b) => a.cell.localeCompare(b.cell, "en", { numeric: true }) || a.name.localeCompare(b.name));
  }, [unit, draft.newPeople]);
}
const count = (roll: { id: string }[], d: Draft) => ({
  members: roll.filter((p) => d.marks[p.id] === "present").length, absent: roll.filter((p) => d.marks[p.id] === "absent").length,
  firstTimers: roll.filter((p) => d.marks[p.id] === "first_timer").length, online: roll.filter((p) => d.marks[p.id] === "online").length, visitors: d.visitors.length, unmarked: roll.filter((p) => !d.marks[p.id]).length,
});

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
/** Those who watched: on optional reports only, on its own row under the four. */
export const Watched = ({ n }: { n: number }) => <div className="col-span-full grid"><Kpi icon={MonitorPlay} hue="violet" label="Online" value={n} note="Not counted as here or absent" /></div>;
const place = (r: Report) => (r.kind === "meeting" ? "at the meeting" : "at church");

function Marking({ report, unit, draft, change }: Step) {
  const roll = useRoll(unit, draft);
  const c = count(roll, draft);
  const [mode, setMode] = useState<"list" | "swipe">(() => wayKept() ?? "list");
  const [adding, setAdding] = useState(false);
  const [noMeeting, setNoMeeting] = useState(false);
  const [q, setQ] = useState("");
  const [undo, setUndo] = useState<HTMLElement | null>(null), [keys, setKeys] = useState<HTMLElement | null>(null);
  const mark = useCallback((id: string, m: Mark | null) => change((d) => { const marks = { ...d.marks }; if (m) marks[id] = m; else delete marks[id]; return { marks }; }), [change]);
  // Tapping says who is here. Everyone left untapped is absent, and the next screen shows them by name before anything is sent.
  const next = () => { change((d) => ({ marks: { ...Object.fromEntries(roll.map((p) => [p.id, "absent" as Mark])), ...d.marks } })); go(`report/${report.id}/review`); };
  const shown = roll.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = unit.cells.length > 1 ? unit.cells.map((x) => ({ name: x.name, people: shown.filter((p) => p.cellId === x.id) })).filter((g) => g.people.length) : [{ name: "", people: shown }];
  const here = c.members + c.firstTimers + c.visitors, away = c.absent + c.unmarked, full = roll.length > 0 && !away;
  const list = mode === "list" || !roll.length;
  const all = () => { navigator.vibrate?.(12); change((d) => ({ marks: Object.fromEntries(roll.map((p) => [p.id, d.marks[p.id] === "first_timer" ? "first_timer" : full ? "absent" : d.marks[p.id] === "online" ? "online" : "present"] as [string, Mark])) })); };
  return (
    <Page title="Who is here?" bar={report.title} crumb={unit.name} back="" quiet tight
      right={<><span ref={setUndo} className="contents" /><button type="button" className="btn btn-icon" aria-label="Add person" onClick={() => setAdding(true)}><UserPlus size={20} strokeWidth={1.75} aria-hidden /></button></>}
      foot={list ? <div className="flex items-center gap-4"><p className="flex-1 pl-1 tabular-nums" aria-live="polite"><span className="block text-[22px] leading-tight font-semibold tracking-[-0.015em]"><span key={here} className="pop inline-block">{here}</span> here</span><span className="sub">{full && !c.online ? "Everyone is here" : line(c.online > 0 && `${c.online} online`, `${away} will be absent`)}</span></p><button type="button" className="btn btn-main min-h-[52px] min-w-40" disabled={!roll.length && !draft.visitors.length} onClick={next}>Continue</button></div> : <div ref={setKeys} />}>
      <Segments label="How to mark" value={mode} onChange={(m) => { setMode(m); keepWay(m); }} options={[["list", "List", ListChecks], ["swipe", "Swipe", GalleryHorizontalEnd]]} />
      {report.kind === "meeting" && <button type="button" className="btn btn-line md:self-start" onClick={() => setNoMeeting(true)}><CalendarOff size={18} strokeWidth={1.75} aria-hidden />No meeting this week</button>}

      {!roll.length && <div className="card"><Empty art icon={UserPlus} title="Add your first person"><p>People you add stay in {unit.level === "Cell" ? "your cell" : "their cell"}.</p><button type="button" className="btn btn-main" onClick={() => setAdding(true)}>Add a person</button></Empty></div>}

      {!list && <Deck watching={report.optional} people={roll.map((p) => ({ id: p.id, name: p.name, sub: line(p.role, unit.cells.length > 1 && p.cell) || (p.isNew ? "New today" : "Member") }))} marks={draft.marks} onMark={mark} onDone={next} undoAt={undo} keysAt={keys} />}

      {list && roll.length > 0 && <div className="card">
        <div className="flex min-h-[62px] items-center justify-between gap-3 border-b border-line pr-2 pl-[18px]"><h2 className="!text-[20px] !tracking-[-0.015em]">Who is here?</h2><button type="button" className="link px-2.5" onClick={all}>{full ? "Clear all" : c.online ? "The rest are here" : "Everyone is here"}</button></div>
        {roll.length > 12 && <div className="border-b border-line p-3"><Find label="Find a person" placeholder="Find a name" value={q} onChange={setQ} /></div>}
        {groups.map((g) => (
          <div key={g.name} role="group" aria-label={g.name || "People"} className="border-line [&+&]:border-t">
            {g.name && <h3 className="border-b border-line bg-[#faf8f8] px-[18px] py-2 text-[14px] font-semibold text-mute">{g.name}</h3>}
            <div className="rows">{g.people.map((p) => {
              const m = draft.marks[p.id], on = m === "present" || m === "first_timer";
              return (
                <div key={p.id} className="flex items-center">
                  <button type="button" aria-pressed={on} disabled={m === "first_timer"} onClick={() => { mark(p.id, on ? "absent" : "present"); if (!on) navigator.vibrate?.(8); }} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3.5 py-2 pl-[18px] text-left text-[17px] font-medium">
                    {on ? <Tick size={30} /> : <Hole size={30} />}<Avatar name={p.name} size={36} /><span className="min-w-0 flex-1 pr-3 leading-[1.35] break-words">{p.name}{(m === "first_timer" || p.role) && <span className="sub block font-normal">{m === "first_timer" ? "First timer" : p.role}</span>}</span>
                  </button>
                  {report.optional && m !== "first_timer" && <button type="button" aria-pressed={m === "online"} aria-label={`${p.name} watched online`} onClick={() => { mark(p.id, m === "online" ? "absent" : "online"); if (m !== "online") navigator.vibrate?.(8); }} className={cx("press mr-3 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[14px] font-medium", m === "online" ? "border-violet bg-[#f0edfe] text-ink" : "border-control text-mute")}><MonitorPlay size={16} strokeWidth={1.75} aria-hidden />Online</button>}
                  {p.isNew && <button type="button" className="btn btn-icon mr-2" aria-label={`Remove ${p.name}`} onClick={() => change((d) => { const marks = { ...d.marks }; delete marks[p.id]; return { marks, newPeople: d.newPeople.filter((x) => x.id !== p.id) }; })}><Trash2 size={20} strokeWidth={1.75} aria-hidden /></button>}
                </div>
              );
            })}</div>
          </div>
        ))}
        {!shown.length && <Empty icon={SearchX} hue="yellow" title={`No one called ${q}`}><p>Check the spelling or add them.</p><div className="flex flex-wrap justify-center gap-2"><button type="button" className="btn btn-main" onClick={() => setAdding(true)}>Add {q}</button><button type="button" className="btn btn-line" onClick={() => setQ("")}>Clear search</button></div></Empty>}
      </div>}

      {draft.visitors.length > 0 && <Section title="Visitors" count={draft.visitors.length}><List>{draft.visitors.map((v) => <Row key={v.id} lead={<Avatar name={v.name} size={36} />} title={v.name} sub="For the day" end={<button type="button" className="btn btn-icon -mr-2.5" aria-label={`Remove ${v.name}`} onClick={() => change((d) => ({ visitors: d.visitors.filter((x) => x.id !== v.id) }))}><Trash2 size={20} strokeWidth={1.75} aria-hidden /></button>} />)}</List></Section>}

      <Leaving>
        {adding && <AddPerson key="add" start={shown.length ? "" : q} unit={unit} draft={draft} change={change} onClose={() => { setAdding(false); setQ(""); }} />}
        {noMeeting && <NoMeeting key="none" report={report} draft={draft} onClose={() => setNoMeeting(false)} />}
      </Leaving>
    </Page>
  );
}

function AddPerson({ start, unit, draft, change, onClose }: { start: string; unit: LedUnit; draft: Draft; change: Step["change"]; onClose: () => void }) {
  const [kind, setKind] = useState<"first" | "visitor" | "member">("first");
  const [name, setName] = useState(start), [phone, setPhone] = useState(""), [cellId, setCell] = useState(unit.cells.length === 1 ? unit.cells[0].id : "");
  const [err, setErr] = useState<Record<string, string>>({});
  const before = kind === "visitor" ? unit.visitors.filter((v) => !draft.visitors.some((x) => x.id === v.id) && name.trim().length > 1 && v.name.toLowerCase().includes(name.trim().toLowerCase())).slice(0, 3) : [];
  const same = ghanaPhone(phone) && kind !== "visitor" ? unit.people.find((p) => p.phone === ghanaPhone(phone)) : null;
  const added = (n: string) => { toast(`${n} added`, false, { sub: kind === "visitor" ? "For the day" : "Details can wait" }); onClose(); };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const p = ghanaPhone(phone);
    const bad: Record<string, string> = {};
    if (!name.trim()) bad.name = "Enter their name.";
    if (!p) bad.phone = "A phone number has 10 digits.";
    if (kind !== "visitor" && !cellId) bad.cell = "Choose their cell.";
    setErr(bad);
    if (Object.keys(bad).length) return;
    const person = { id: crypto.randomUUID(), name: name.trim(), phone: p! };
    change((d) => kind === "visitor" ? { visitors: [...d.visitors, person] } : { newPeople: [...d.newPeople, { ...person, cellId }], marks: { ...d.marks, [person.id]: kind === "first" ? "first_timer" : "present" } });
    added(person.name);
  };
  return (
    <Sheet title="Add a person" icon={UserPlus} hue="teal" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={save} noValidate>
        <Segments label="Who are they?" value={kind} onChange={setKind} options={[["first", "First timer"], ["visitor", "Visitor"], ["member", "Member"]]} />
        <p className="lead">{kind === "first" ? "New, and joining the cell." : kind === "visitor" ? "Here for the day only." : "In the cell, but not on this list."}</p>
        <Text label="Name" value={name} onChange={setName} error={err.name} autoComplete="off" autoCapitalize="words" />
        {before.length > 0 && <div className="flex flex-wrap gap-2">{before.map((v) => <button key={v.id} type="button" className="btn btn-line" onClick={() => { change((d) => ({ visitors: [...d.visitors, v] })); added(v.name); }}>{v.name}, came before</button>)}</div>}
        <Text label="Phone number" type="tel" inputMode="tel" value={phone} onChange={setPhone} error={err.phone} hint={same ? `${same.name} has this number too. That is fine if they share a phone.` : undefined} autoComplete="off" />
        {kind !== "visitor" && unit.cells.length !== 1 && <Select label="Cell" value={cellId} onChange={setCell} error={err.cell} hint={unit.cells.length ? undefined : "Add a cell first."}><option value="">Choose a cell</option>{unit.cells.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
        <button className="btn btn-main min-h-[52px]">Add {kind === "visitor" ? "visitor" : kind === "first" ? "first timer" : "member"}</button>
      </form>
    </Sheet>
  );
}

function NoMeeting({ report, draft, onClose }: { report: Report; draft: Draft; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const a = useAction();
  return (
    <Sheet title="No meeting this week" icon={CalendarOff} hue="yellow" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => {
        if (reason.trim().length < 5) throw new Error("Tell us why there was no meeting.");
        await send({ reportId: report.id, title: report.title, photo: null, body: { baseVersion: draft.baseVersion, finishedAt: new Date().toISOString(), noMeetingReason: reason.trim(), marks: [], newPeople: [], visitors: [] } });
        go(`report/${report.id}/sent`);
      }); }}>
        <p className="lead">{report.optional ? "The office will see your reason. There is no fee." : "The office will read your reason. If they say no, you pay the fee."}</p>
        <Text label="Reason" value={reason} onChange={setReason} maxLength={500} error={a.error?.message} />
        <Submit busy={a.busy} icon={Send} className="min-h-[52px]">Send reason</Submit>
      </form>
    </Sheet>
  );
}

/** Turns what was marked into a report and puts it in the outbox. */
async function sendReport({ report, unit, draft }: Step, roll: { id: string }[], money: number | null) {
  const ids = new Set(roll.map((p) => p.id)), meeting = report.kind === "meeting";
  if (meeting && money) try { localStorage.setItem(`docket-given-${unit.id}`, draft.recipientId); } catch { /* private mode */ }
  await send({ reportId: report.id, title: report.title, photo: draft.photo, body: {
    baseVersion: draft.baseVersion, finishedAt: new Date().toISOString(), marks: Object.entries(draft.marks).filter(([k]) => ids.has(k)).map(([personId, mark]) => ({ personId, mark })),
    newPeople: draft.newPeople, visitors: draft.visitors, ...(meeting ? { offeringPesewas: money, recipientId: money ? draft.recipientId : null, hasPhoto: true } : {}),
  } });
  go(`report/${report.id}/sent`);
}

function Review(p: Step) {
  const { report, unit, draft } = p;
  const roll = useRoll(unit, draft);
  const c = count(roll, draft);
  const a = useAction();
  const meeting = report.kind === "meeting", here = c.members + c.firstTimers + c.visitors;
  const marked = (m: Mark) => roll.filter((x) => draft.marks[x.id] === m);
  const names = (title: string, list: typeof roll) => list.length > 0 && <Section title={title} count={list.length} action={<a className="link" href={`#/report/${report.id}`}>Change</a>}><List>{list.map((x) => <Row key={x.id} lead={<Avatar name={x.name} size={34} />} title={x.name} sub={unit.cells.length > 1 ? x.cell : undefined} />)}</List></Section>;
  return (
    <Page title="Check and send" bar={report.title} crumb={unit.name} back={`report/${report.id}`} right={meeting && <span className="sub pr-2.5">Step 2 of 3</span>} lead={`${people(here)} ${place(report)}, ${c.online ? `${c.online} online, ` : ""}${c.absent} absent.`}
      foot={c.unmarked ? <a className="btn btn-main min-h-[52px] w-full" href={`#/report/${report.id}`}>Finish marking</a> : meeting ? <a className="btn btn-main min-h-[52px] w-full md:w-auto md:min-w-60" href={`#/report/${report.id}/details`}>Continue</a>
        : <><Submit busy={a.busy} icon={Send} className="min-h-[52px] w-full md:w-auto md:min-w-60" type="button" onClick={() => a.run(() => sendReport(p, roll, null))}>{a.busy ? "Sending" : "Send report"}</Submit></>}>
      <Kpis four>
        <Kpi icon={UsersRound} hue="main" label="Members" value={c.members} note={unit.level === "Cell" ? "In the cell" : "In your cells"} />
        <Kpi icon={CalendarX} hue="wine" label="Absent" value={c.absent} note={c.absent ? "Listed below" : c.online ? "Nobody" : "Everyone came"} />
        <Kpi icon={UserPlus} hue="teal" label="First timers" value={c.firstTimers} note="New today" />
        <Kpi icon={UserCheck} hue="yellow" label="Visitors" value={c.visitors} note="For the day" />
        {report.optional && <Watched n={c.online} />}
      </Kpis>
      {new Date(report.dueAt) < new Date() && <Tip icon={Clock} hue="yellow">This report is late. You still pay the fee.</Tip>}
      {names("Online", marked("online"))}{names("Absent", marked("absent"))}
      <Problem error={a.error} />
    </Page>
  );
}

function PhotoPreview({ photo, reportId }: { photo: ArrayBuffer | null; reportId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (!photo) return setUrl(null); const u = URL.createObjectURL(new Blob([photo], { type: "image/jpeg" })); setUrl(u); return () => URL.revokeObjectURL(u); }, [photo]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url ?? `/api/v1/reports/${reportId}/photo`} alt="Meeting photo" className="pop block aspect-[4/3] w-full rounded-[20px] bg-soft object-cover" />;
}

function Details(p: Step) {
  const { report, unit, draft, change } = p;
  const { bundle } = useStore();
  const roll = useRoll(unit, draft);
  const [err, setErr] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const a = useAction();
  const money = draft.offering.trim() === "" ? null : toPesewas(draft.offering);
  const has = Boolean(draft.photo) || report.hasPhoto;
  const unmarked = count(roll, draft).unmarked > 0;
  const done = () => {
    const bad: Record<string, string> = {};
    if (money === null) bad.offering = "Enter an amount, like 250.50. Put 0 if there was none.";
    if (money && !draft.recipientId) bad.recipient = "Choose who you gave it to.";
    if (!has) bad.photo = "Add a photo of the meeting.";
    setErr(bad);
    if (!Object.keys(bad).length) void a.run(() => sendReport(p, roll, money));
  };
  return (
    <Page title="Offering and photo" bar={report.title} crumb={unit.name} back={`report/${report.id}/review`} right={<span className="sub pr-2.5">Step 3 of 3</span>}
      foot={unmarked ? <a className="btn btn-main min-h-[52px] w-full" href={`#/report/${report.id}`}>Finish marking</a> : <Submit busy={a.busy} icon={Send} type="button" className="min-h-[52px] w-full md:w-auto md:min-w-60" onClick={done}>{a.busy ? "Sending" : "Send report"}</Submit>}>
      <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
        <div className="flex flex-col gap-4">
          <Text label="Offering (GHS)" inputMode="decimal" value={draft.offering} onChange={(v) => { change(() => ({ offering: v })); setErr((x) => ({ ...x, offering: "" })); }} error={err.offering} className="tabular-nums" autoComplete="off" />
          {money !== 0 && <Select label="Given to" value={draft.recipientId} onChange={(v) => { change(() => ({ recipientId: v })); setErr((x) => ({ ...x, recipient: "" })); }} error={err.recipient} hint="They will confirm it."><option value="">Choose a person</option>{bundle!.recipients.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Meeting photo" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { const photo = await shrink(f); change(() => ({ photo })); setErr((x) => ({ ...x, photo: "" })); } }} />
          {has ? <div className="relative"><PhotoPreview photo={draft.photo} reportId={report.id} /><button type="button" className="btn press absolute right-3 bottom-3 !min-h-11 bg-card text-[15px]" onClick={() => input.current?.click()}><Camera size={18} strokeWidth={1.75} aria-hidden />Change photo</button></div>
            : <button type="button" className={cx("press flex min-h-44 flex-col items-center justify-center gap-2 rounded-[20px] border bg-soft p-4", err.photo ? "border-2 border-danger" : "border-control")} onClick={() => input.current?.click()}><Tile icon={Camera} hue="teal" size={40} /><span className="font-medium">Add photo</span><span className="sub">One picture of the meeting</span></button>}
          {err.photo && <Problem error={new Error(err.photo)} />}
        </div>
      </div>
      <Problem error={a.error} />
    </Page>
  );
}

const textFor = (r: Report, u: LedUnit, c: ReturnType<typeof count>, offering: number | null, recipient?: string | null) =>
  reportText({ title: r.title, date: r.at, level: u.level, unit: u.name, leader: u.leader ?? "", members: c.members, visitors: c.visitors, firstTimers: c.firstTimers, online: r.optional ? c.online : undefined, offering, recipient });

async function share(text: string) {
  try { if (navigator.share) return await navigator.share({ text }); await navigator.clipboard.writeText(text); toast("Copied. Paste it in WhatsApp."); }
  catch (e) { if ((e as Error).name !== "AbortError") toast("Couldn't share it", true, { sub: "Take a screenshot instead." }); }
}

/** What a report holds: the copy on this phone if there is one, or what the church has. */
function inside(report: Report, unit: LedUnit, out?: { body: Record<string, unknown> }) {
  const b = out?.body as { marks?: { personId: string; mark: Mark }[]; newPeople?: Draft["newPeople"]; visitors?: unknown[]; offeringPesewas?: number | null; noMeetingReason?: string } | undefined;
  const marks: [string, Mark][] = b?.marks ? b.marks.map((m) => [m.personId, m.mark]) : Object.entries(report.marks);
  const n = (k: Mark) => marks.filter(([, m]) => m === k).length;
  const c = { members: n("present"), firstTimers: n("first_timer"), absent: n("absent"), online: n("online"), visitors: (b?.visitors ?? report.visitors).length, unmarked: 0 };
  const known = new Map([...unit.people, ...(b?.newPeople ?? [])].map((p) => [p.id, p.name]));
  return { b, c, here: c.members + c.firstTimers + c.visitors, names: marks.filter(([, m]) => m === "present" || m === "first_timer").flatMap(([id]) => known.get(id) ?? []), reason: b ? b.noMeetingReason : report.noMeetingReason, money: report.kind === "meeting" ? (b ? b.offeringPesewas ?? 0 : report.offering) : null };
}

/** Straight after sending: it has arrived, or it is safe on the phone. */
function Sent({ report, unit }: { report: Report; unit: LedUnit }) {
  const { bundle, outbox, online } = useStore();
  const out = outbox.find((o) => o.reportId === report.id);
  const i = inside(report, unit, out);
  const landed = (!out || out.sent) && report.version > 0;
  const was = useRef(landed);
  useEffect(() => { if (landed && !was.current) navigator.vibrate?.([12, 60, 24]); was.current = landed; }, [landed]);
  if (out?.problem || (!out && !report.version)) return <Standing report={report} unit={unit} />;
  const done = <a className="btn pill" href="#/">Done</a>;
  if (!landed && online) return <Moment key="going" title="Sending your report" sub="This takes a few seconds." icon={Send} foot={done}><span role="status" className="sr-only">Sending your report</span></Moment>;
  if (!landed) return <Moment key="kept" title="Saved on this phone" sub="It will send when you have signal." icon={WifiOff} hue="yellow" foot={done}><span role="status" className="sr-only">Saved on this phone</span></Moment>;
  const at = report.receivedAt ? ` Sent at ${clock(report.receivedAt)}.` : "";
  return (
    <Moment key="landed" title="Report sent" sub={`Well done, ${firstName(bundle!.me.name)}.${at}`} {...(i.names.length ? { names: i.names } : { icon: Check })}
      foot={<>{done}{!i.reason && <button type="button" className="quiet gap-2" onClick={() => share(textFor(report, unit, i.c, i.money, report.recipient))}><Share2 size={18} strokeWidth={1.75} aria-hidden />Share to WhatsApp</button>}</>}>
      <div role="status" className="flex justify-center">{report.status.startsWith("review") ? <Badge tone="info">The office will check it</Badge> : <Badge tone={report.late ? "warn" : "good"}>{report.late ? "Late" : "On time"}</Badge>}</div>
      {!i.reason && <dl className={cx("grid gap-2", report.optional ? "grid-cols-2" : "grid-cols-3")}>{([[report.kind === "meeting" ? "Here" : "At church", i.here, "#fff0e8"], ...(report.optional ? [["Online", i.c.online, "#f0edfe"] as const] : []), ["Absent", i.c.absent, "#fbecf1"], ["First timers", i.c.firstTimers, "#def5f2"]] as const).map(([label, n, bg]) => <div key={label} className="flex flex-col-reverse items-center rounded-[18px] px-1 py-3 text-center" style={{ background: bg }}><dt className="text-[14px] text-note">{label}</dt><dd className="digit text-[26px] leading-[1.2] font-bold tracking-[-0.02em] tabular-nums">{n}</dd></div>)}</dl>}
      <PhotoGoing reportId={report.id} />
    </Moment>
  );
}

/** The report has arrived; its photo follows. */
function PhotoGoing({ reportId }: { reportId: string }) {
  const { outbox, photo, sending, online } = useStore();
  const out = outbox.find((o) => o.reportId === reportId && o.sent);
  if (!out) return null;
  const mb = (n: number) => (n / 1_000_000).toFixed(1), size = out.photo?.byteLength ?? 0;
  return sending ? <div role="status" className="card flex flex-col gap-3 p-4"><div className="flex items-center gap-3"><MarkWait size={34} /><p className="flex-1 text-[15px] font-medium">Sending the photo<span className="sub block font-normal tabular-nums">{mb(size * photo)} of {mb(size)} MB</span></p><span className="text-[15px] font-semibold tabular-nums">{Math.round(photo * 100)}%</span></div><Bar value={photo} /></div>
    : <div role="status" className="card flex items-center gap-3 py-3 pr-2 pl-4"><Tile icon={CircleAlert} hue="wine" /><p className="flex-1 text-[15px] font-medium">The photo didn&rsquo;t send<span className="sub block font-normal">Your report is still sent.</span></p><button type="button" className="link px-2.5" disabled={!online} onClick={() => void flush()}>Try again</button></div>;
}

/** Later on, or once closed: where the report stands and what is in it. */
function Standing({ report, unit }: { report: Report; unit: LedUnit }) {
  const { bundle, outbox, online } = useStore();
  const out = outbox.find((o) => o.reportId === report.id);
  const i = inside(report, unit, out);
  const a = useAction();
  const [asked, setAsked] = useState(false);
  const has = Boolean(out) || report.version > 0, open = isOpen(report);
  if (!has && !open && report.optional) return (
    <Page title={report.title} bar="Report" crumb={unit.name} back="" lead={`${unit.name}, ${day(report.at)}`} action={<StatusBadge report={report} />}>
      <Tip icon={Check} hue="green">This report was optional, so there is no fee. It closed {when(report.dueAt)}.</Tip>
    </Page>
  );
  if (!has && !open && report.status !== "excused") return (
    <Page title="This report is late" bar={report.title} crumb={unit.name} back="" lead={`It was due ${when(report.dueAt)}.`}
      foot={<div className="flex flex-col gap-3 md:flex-row">{!asked && <Submit busy={a.busy} icon={MessageSquareText} type="button" className="min-h-[52px]" onClick={() => a.run(async () => { await api("POST", `reports/${report.id}/ask`, {}); setAsked(true); })}>Ask to reopen</Submit>}<a className="btn btn-line min-h-[52px]" href={`#/fees/${unit.id}`}>See my fees</a></div>}>
      <List><Fact label="Fee"><span className={cx(report.owed > 0 && "text-danger")}>{report.owed > 0 ? cedis(report.owed) : "None yet"}</span></Fact><Fact label="Who pays">{line(unit.leader, `${unit.level.toLowerCase()} leader`)}</Fact><Fact label="Mark"><Badge tone="bad">Missed</Badge></Fact></List>
      {report.reviewNote && <Tip icon={MessageCircle}>The office says: {report.reviewNote}</Tip>}
      {asked ? <div role="status"><Tip icon={Check} hue="green">We asked the office. You will see it in Notices when it is open.</Tip></div> : <Tip>Only an admin can open it. You still pay the fee.</Tip>}
      <Problem error={a.error} />
    </Page>
  );
  const due = report.reopenedUntil && new Date(report.dueAt) < new Date() ? report.reopenedUntil : report.dueAt;
  return (
    <Page title={report.title} bar="Report" crumb={unit.name} back="" lead={`${unit.name}, ${day(report.at)}`} action={<span role="status"><StatusBadge report={report} /></span>}
      foot={open && !out?.problem ? has ? <a className="btn btn-line min-h-[52px] w-full md:w-auto" href={`#/report/${report.id}`}><PencilLine size={18} strokeWidth={1.75} aria-hidden />Change before {clock(due)}</a> : <a className="btn btn-main min-h-[52px] w-full md:w-auto" href={`#/report/${report.id}`}>{report.kind === "meeting" ? "Start meeting report" : "Take attendance"}</a> : undefined}>
      {out?.problem && <div role="alert" className="card flex flex-col gap-4 p-[18px]"><div className="flex items-start gap-3"><Tile icon={TriangleAlert} hue="wine" /><p className="flex-1 pt-1 font-medium">{out.problem}</p></div>
        <div className="flex flex-wrap gap-2">
          {out.code === "conflict" && open && <button className="btn btn-main" onClick={async () => { await dropDraft(report.id); await saveDraftFrom(out, report); await discard(out.submissionId); go(`report/${report.id}/review`); }}>Use mine</button>}
          {out.code !== "conflict" && open && <button className="btn btn-main" onClick={async () => { await saveDraftFrom(out, report); await discard(out.submissionId); go(`report/${report.id}`); }}>Fix and send again</button>}
          <button className="btn btn-danger" onClick={async () => { await discard(out.submissionId); toast("Removed from this phone"); }}><Trash2 size={18} strokeWidth={1.75} aria-hidden />Remove my copy</button>
        </div></div>}
      {out && !out.problem && !out.sent && <Tip icon={online ? Send : WifiOff} hue="yellow">{online ? "Sending it now." : "Saved on this phone. It will send when you have signal."}</Tip>}
      <PhotoGoing reportId={report.id} />
      {has && !i.reason && <Kpis four>
        <Kpi icon={UsersRound} hue="main" label={report.kind === "meeting" ? "Here" : "At church"} value={i.here} note={`${people(i.c.members)} from the ${unit.level === "Cell" ? "cell" : "cells"}`} />
        <Kpi icon={CalendarX} hue="wine" label="Absent" value={i.c.absent} note={i.c.absent ? "Call to check on them" : i.c.online ? "Nobody" : "Everyone came"} />
        <Kpi icon={UserPlus} hue="teal" label="First timers" value={i.c.firstTimers} note="New that day" /><Kpi icon={UserCheck} hue="yellow" label="Visitors" value={i.c.visitors} note="For the day" />
        {report.optional && <Watched n={i.c.online} />}
      </Kpis>}
      <List>
        {i.reason && <Fact label="No meeting">{i.reason}</Fact>}
        {!out && report.receivedAt && <Fact label="Sent">{line(when(report.receivedAt), report.submittedBy)}</Fact>}
        {report.kind === "meeting" && has && !i.reason && <Fact label="Offering">{cedis(i.money ?? 0)}{!out && report.offeringStatus && <OfferingBadge status={report.offeringStatus} />}</Fact>}
        {report.kind === "meeting" && !out && report.recipient && <Fact label="Given to">{report.recipient}</Fact>}
        {report.owed > 0 && <Fact label="Fee"><span className="text-danger">{cedis(report.owed)}</span></Fact>}
        {report.status === "excused" && <Fact label="Fee">No fee</Fact>}
        <Fact label="Due">{when(due)}</Fact>
      </List>
      {report.offeringNote && !out && <Tip icon={MessageCircle}>{report.recipient}: {report.offeringNote}</Tip>}
      {report.reviewNote && <Tip icon={MessageCircle}>The office says: {report.reviewNote}</Tip>}
      {has && !i.reason && !out?.problem && <button className="btn btn-line md:self-start" onClick={() => share(textFor(report, unit, i.c, i.money, out ? bundle!.recipients.find((r) => r.id === (out.body as { recipientId?: string }).recipientId)?.name : report.recipient))}><Share2 size={18} strokeWidth={1.75} aria-hidden />Share to WhatsApp</button>}
    </Page>
  );
}
export const OfferingBadge = ({ status }: { status: string }) => <Badge tone={status === "confirmed" ? "good" : status === "disputed" ? "bad" : "warn"}>{{ pending: "Pending", confirmed: "Confirmed", disputed: "Disputed" }[status]}</Badge>;
async function saveDraftFrom(o: { body: Record<string, unknown>; photo: ArrayBuffer | null }, r: Report) {
  const b = o.body as { marks: { personId: string; mark: Mark }[]; newPeople: Draft["newPeople"]; visitors: Draft["visitors"]; offeringPesewas?: number; recipientId?: string };
  await saveDraft({ reportId: r.id, baseVersion: r.version, marks: Object.fromEntries(b.marks.map((m) => [m.personId, m.mark])), newPeople: b.newPeople, visitors: b.visitors, offering: b.offeringPesewas == null ? "" : String(b.offeringPesewas / 100), recipientId: b.recipientId ?? "", photo: o.photo });
}
