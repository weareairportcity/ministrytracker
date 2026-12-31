"use client";
import { Camera, Check, Search, Share2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cedis, clock, day, ghanaPhone, opensAt, reportText, toPesewas, when } from "@/shared/rules";
import { Deck } from "./Deck";
import { early, isOpen, StatusBadge } from "./status";
import { discard, dropDraft, go, loadDraft, saveDraft, send, toast, useStore, type Draft, type LedUnit, type Mark, type Report } from "./store";
import { Badge, cx, Empty, List, Loading, Page, Problem, Section, Segments, Select, Sheet, Submit, Text, useAction } from "./ui";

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
    if (!report || step === "sent") return setDraft(null); // coming back later starts from what the server has now
    let on = true;
    void loadDraft(id).then((d) => {
      if (!on) return;
      // An unsent copy or an unfinished draft wins over what the server has.
      if (d) return setDraft(d);
      const b = waiting?.body as Partial<{ marks: { personId: string; mark: Mark }[]; newPeople: Draft["newPeople"]; visitors: Draft["visitors"]; offeringPesewas: number | null; recipientId: string }> | undefined;
      const money = b ? b.offeringPesewas : report.offering;
      setDraft({
        reportId: id, baseVersion: report.version, marks: b?.marks ? Object.fromEntries(b.marks.map((m) => [m.personId, m.mark])) : { ...report.marks },
        newPeople: b?.newPeople ?? [], visitors: b?.visitors ?? report.visitors, offering: money == null ? "" : String(money / 100), recipientId: (b ? b.recipientId : report.recipientId) ?? "", photo: waiting?.photo ?? null,
      });
    }).catch(() => {});
    return () => { on = false; };
    // Only when a different report opens: a refresh in the background must not undo marks being made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, Boolean(report), step === "sent"]);

  const change = useCallback((f: (d: Draft) => Partial<Draft>) => setDraft((d) => {
    if (!d) return d;
    const next = { ...d, ...f(d) };
    void saveDraft(next).catch(() => toast("This phone couldn't save. Free some space, then try again."));
    return next;
  }), []);

  if (!report || !unit) return <Page title="Report" back=""><Empty title="This report isn't on this phone"><p>Go back to see what is due.</p></Empty></Page>;
  if (early(report)) return <Page title={report.title} back=""><Empty title="Not open yet"><p>You can take attendance from {when(opensAt(report.at))}.</p></Empty></Page>;
  if (!isOpen(report) || step === "sent") return <Sent report={report} unit={unit} />;
  if (!draft) return <Page title={report.title} back=""><Loading rows={6} /></Page>;
  const props = { report, unit, draft, change };
  if (step === "details" && report.kind === "meeting") return <Details {...props} />;
  if (step === "review") return <Review {...props} />;
  return <Marking {...props} />;
}

type Step = { report: Report; unit: LedUnit; draft: Draft; change: (f: (d: Draft) => Partial<Draft>) => void };

/** Everyone this report can mark: the unit's members plus people added while taking it. */
function useRoll(unit: LedUnit, draft: Draft) {
  return useMemo(() => {
    const cell = new Map(unit.cells.map((c) => [c.id, c.name]));
    const known = new Set(unit.people.map((p) => p.id));
    return [...unit.people.map((p) => ({ id: p.id, name: p.name, cellId: p.cellId, cell: cell.get(p.cellId) ?? "", role: p.designation && p.designation !== "Member" ? p.designation : "", isNew: false })),
      ...draft.newPeople.filter((p) => !known.has(p.id)).map((p) => ({ id: p.id, name: p.name, cellId: p.cellId, cell: cell.get(p.cellId) ?? "", role: "", isNew: true }))]
      .sort((a, b) => a.cell.localeCompare(b.cell, "en", { numeric: true }) || a.name.localeCompare(b.name));
  }, [unit, draft.newPeople]);
}
const count = (roll: { id: string }[], d: Draft) => ({
  members: roll.filter((p) => d.marks[p.id] === "present").length, absent: roll.filter((p) => d.marks[p.id] === "absent").length,
  firstTimers: roll.filter((p) => d.marks[p.id] === "first_timer").length, visitors: d.visitors.length, unmarked: roll.filter((p) => !d.marks[p.id]).length,
});

function Marking({ report, unit, draft, change }: Step) {
  const roll = useRoll(unit, draft);
  const c = count(roll, draft);
  const [mode, setMode] = useState<"list" | "swipe">(() => { try { return localStorage.getItem("mt-mode") === "swipe" ? "swipe" : "list"; } catch { return "list"; } });
  const [adding, setAdding] = useState(false);
  const [noMeeting, setNoMeeting] = useState(false);
  const [q, setQ] = useState("");
  const [warn, setWarn] = useState(false);
  const mark = useCallback((id: string, m: Mark | null) => change((d) => { const marks = { ...d.marks }; if (m) marks[id] = m; else delete marks[id]; return { marks }; }), [change]);
  const next = () => {
    if (c.unmarked) { setWarn(true); setQ(""); if (mode === "list") setTimeout(() => document.querySelector("[data-unmarked]")?.scrollIntoView({ block: "center", behavior: "smooth" })); return; }
    go(`report/${report.id}/${report.kind === "meeting" ? "details" : "review"}`);
  };
  const shown = roll.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = unit.cells.length > 1 ? unit.cells.map((x) => ({ name: x.name, people: shown.filter((p) => p.cellId === x.id) })).filter((g) => g.people.length) : [{ name: "", people: shown }];

  return (
    <Page title={report.title} back="" lead={<>{unit.name} · {day(report.at)}. Due {when(report.reopenedUntil && new Date(report.dueAt) < new Date() ? report.reopenedUntil : report.dueAt)}.</>}>
      <div className="flex flex-col gap-3">
        <Segments label="How to mark" value={mode} onChange={(m) => { setMode(m); setWarn(false); try { localStorage.setItem("mt-mode", m); } catch { /* private mode */ } }} options={[["list", "List"], ["swipe", "Swipe"]]} />
        <div className="flex flex-wrap gap-2 empty:hidden">
          {(mode === "list" || !roll.length) && <button type="button" className="btn btn-line" onClick={() => setAdding(true)}><UserPlus size={16} aria-hidden />Add person</button>}
          {mode === "list" && c.unmarked > 0 && <button type="button" className="btn btn-line" onClick={() => change((d) => ({ marks: { ...d.marks, ...Object.fromEntries(roll.filter((p) => !d.marks[p.id]).map((p) => [p.id, "present" as Mark])) } }))}><Check size={16} aria-hidden />Mark {c.unmarked === roll.length ? "all" : `other ${c.unmarked}`} present</button>}
          {report.kind === "meeting" && <button type="button" className="btn text-muted hover:text-ink" onClick={() => setNoMeeting(true)}>No meeting this week</button>}
        </div>
      </div>

      {!roll.length && <Empty title="No members in this list yet"><p className="mb-3">Add the people who came. Members you add stay in {unit.level === "Cell" ? "your cell" : "their cell"} from now on.</p></Empty>}

      {mode === "swipe" && roll.length > 0 && <Deck people={roll.map((p) => ({ id: p.id, name: p.name, sub: [p.role, unit.cells.length > 1 && p.cell].filter(Boolean).join(" · ") || "Member" }))} marks={draft.marks} onMark={mark} onDone={next} extra={<button type="button" className="btn btn-line" onClick={() => setAdding(true)}><UserPlus size={16} aria-hidden /><span className="sr-only">Add person</span></button>} />}

      {mode === "list" && roll.length > 0 && (<>
        {roll.length > 12 && <div className="relative"><Search size={16} className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden /><input className="field !bg-paper !border-hairline !pl-10" type="search" aria-label="Find a member" placeholder="Find a member" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
        {groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-2">
            {g.name && <h2 className="px-1">{g.name}</h2>}
            <List>{g.people.map((p) => {
              const m = draft.marks[p.id];
              return (
                <div key={p.id} className="row !pr-3" data-unmarked={m ? undefined : ""}>
                  <span className="flex min-w-0 flex-1 flex-col"><span className={cx("font-medium break-words", m === "absent" && "text-muted")}>{p.name}</span>
                    {m === "first_timer" ? <span className="text-muted">First timer</span> : warn && !m ? <span className="text-ember">Not marked</span> : p.role && <span className="text-muted">{p.role}</span>}</span>
                  {m === "first_timer"
                    ? (p.isNew && <button type="button" className="btn btn-line w-11 !px-0" aria-label={`Remove ${p.name}`} onClick={() => change((d) => { const marks = { ...d.marks }; delete marks[p.id]; return { marks, newPeople: d.newPeople.filter((x) => x.id !== p.id) }; })}><X size={18} aria-hidden /></button>)
                    : <span className="flex gap-1.5" role="group" aria-label={p.name}>
                        <button type="button" aria-pressed={m === "absent"} aria-label={`${p.name} absent`} onClick={() => mark(p.id, "absent")} className={cx("btn w-12 !px-0 !min-h-11", m === "absent" ? "border-2 border-ink bg-paper" : "bg-canvas text-muted")}><X size={18} aria-hidden /></button>
                        <button type="button" aria-pressed={m === "present"} aria-label={`${p.name} present`} onClick={() => mark(p.id, "present")} className={cx("btn w-12 !px-0 !min-h-11", m === "present" ? "btn-main" : "bg-canvas text-muted")}><Check size={18} aria-hidden /></button>
                      </span>}
                </div>
              );
            })}</List>
          </div>
        ))}
        {!shown.length && <Empty title={`Nobody called “${q}”`}><p>Check the spelling, or add them with Add person.</p></Empty>}
      </>)}

      {draft.visitors.length > 0 && <Section title="Visitors"><List>{draft.visitors.map((v) => <div key={v.id} className="row !pr-3"><span className="flex flex-1 flex-col"><span className="font-medium">{v.name}</span><span className="text-muted">{v.phone}</span></span><button type="button" className="btn btn-line w-11 !px-0" aria-label={`Remove ${v.name}`} onClick={() => change((d) => ({ visitors: d.visitors.filter((x) => x.id !== v.id) }))}><X size={18} aria-hidden /></button></div>)}</List></Section>}

      {(mode === "list" || !roll.length) && <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-30 md:bottom-4">
        <div className="card flex items-center justify-between gap-3 p-3 pl-5">
          <p className="tabular-nums" aria-live="polite"><span className="font-medium">{c.members + c.firstTimers + c.visitors} here</span><span className={cx("block", warn && c.unmarked ? "text-ember" : "text-muted")}>{c.unmarked ? `${c.unmarked} not marked` : `${c.absent} absent`}</span></p>
          <button type="button" className="btn btn-main" onClick={next}>Continue</button>
        </div>
      </div>}

      {adding && <AddPerson unit={unit} draft={draft} change={change} onClose={() => setAdding(false)} />}
      {noMeeting && <NoMeeting report={report} draft={draft} onClose={() => setNoMeeting(false)} />}
    </Page>
  );
}

function AddPerson({ unit, draft, change, onClose }: { unit: LedUnit; draft: Draft; change: Step["change"]; onClose: () => void }) {
  const [kind, setKind] = useState<"first" | "visitor" | "member">("first");
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [cellId, setCell] = useState(unit.cells.length === 1 ? unit.cells[0].id : "");
  const [err, setErr] = useState<Record<string, string>>({});
  const before = kind === "visitor" ? unit.visitors.filter((v) => !draft.visitors.some((x) => x.id === v.id) && name.trim().length > 1 && v.name.toLowerCase().includes(name.trim().toLowerCase())).slice(0, 3) : [];
  const same = ghanaPhone(phone) && kind !== "visitor" ? unit.people.find((p) => p.phone === ghanaPhone(phone)) : null;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const p = ghanaPhone(phone);
    const bad: Record<string, string> = {};
    if (!name.trim()) bad.name = "Enter their name";
    if (!p) bad.phone = "Enter a Ghana number, like 024 123 4567";
    if (kind !== "visitor" && !cellId) bad.cell = "Choose their cell";
    setErr(bad);
    if (Object.keys(bad).length) return;
    const person = { id: crypto.randomUUID(), name: name.trim(), phone: p! };
    change((d) => kind === "visitor" ? { visitors: [...d.visitors, person] } : { newPeople: [...d.newPeople, { ...person, cellId }], marks: { ...d.marks, [person.id]: kind === "first" ? "first_timer" : "present" } });
    toast(`${person.name} added`);
    onClose();
  };
  return (
    <Sheet title="Add person" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={save} noValidate>
        <Segments label="Who are they?" value={kind} onChange={setKind} options={[["first", "First timer"], ["visitor", "Visitor"], ["member", "Member"]]} />
        <p className="px-1 text-muted">{kind === "first" ? "Joining us for good. They become a member of the cell." : kind === "visitor" ? "Here for today only." : "Already a member, but missing from this list."}</p>
        <Text label="Name" value={name} onChange={setName} error={err.name} autoComplete="off" autoCapitalize="words" />
        {before.length > 0 && <div className="flex flex-wrap gap-2">{before.map((v) => <button key={v.id} type="button" className="btn btn-line" onClick={() => { change((d) => ({ visitors: [...d.visitors, v] })); toast(`${v.name} added`); onClose(); }}>{v.name} · came before</button>)}</div>}
        <Text label="Phone number" type="tel" inputMode="tel" value={phone} onChange={setPhone} error={err.phone} hint={same ? `${same.name} already has this number. Add them anyway if they share a phone.` : undefined} autoComplete="off" />
        {kind !== "visitor" && unit.cells.length !== 1 && <Select label="Cell" value={cellId} onChange={setCell} error={err.cell} hint={unit.cells.length ? undefined : "This unit has no cells yet. Create one first."}><option value="">Choose a cell</option>{unit.cells.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
        <button className="btn btn-main">Add {kind === "visitor" ? "visitor" : kind === "first" ? "first timer" : "member"}</button>
      </form>
    </Sheet>
  );
}

function NoMeeting({ report, draft, onClose }: { report: Report; draft: Draft; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const a = useAction();
  return (
    <Sheet title="No meeting this week" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => {
        if (reason.trim().length < 5) throw new Error("Say why there was no meeting.");
        await send({ reportId: report.id, title: report.title, photo: null, body: { baseVersion: draft.baseVersion, finishedAt: new Date().toISOString(), noMeetingReason: reason.trim(), marks: [], newPeople: [], visitors: [] } });
        go(`report/${report.id}/sent`);
      }); }}>
        <p className="text-muted">Your reason goes to the church office. If it isn&rsquo;t accepted, the fee applies.</p>
        <Text label="Reason" value={reason} onChange={setReason} maxLength={500} />
        <Problem error={a.error} />
        <Submit busy={a.busy}>Send reason</Submit>
      </form>
    </Sheet>
  );
}

function PhotoPreview({ photo, reportId }: { photo: ArrayBuffer | null; reportId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (!photo) return setUrl(null); const u = URL.createObjectURL(new Blob([photo], { type: "image/jpeg" })); setUrl(u); return () => URL.revokeObjectURL(u); }, [photo]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url ?? `/api/v1/reports/${reportId}/photo`} alt="Meeting photo" className="aspect-[4/3] w-full rounded-[10px] bg-canvas object-cover" />;
}

function Details({ report, draft, change }: Step) {
  const { bundle } = useStore();
  const [err, setErr] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const money = draft.offering.trim() === "" ? null : toPesewas(draft.offering);
  const has = Boolean(draft.photo) || report.hasPhoto;
  const next = () => {
    const bad: Record<string, string> = {};
    if (money === null) bad.offering = "Enter an amount, like 250 or 250.50. Put 0 if there was none.";
    if (money && !draft.recipientId) bad.recipient = "Choose who you gave it to";
    if (!has) bad.photo = "Add a photo of the meeting";
    setErr(bad);
    if (!Object.keys(bad).length) go(`report/${report.id}/review`);
  };
  return (
    <Page title="Offering and photo" back={`report/${report.id}`} lead={`${report.title}, ${report.unit}`}>
      <div className="card flex flex-col gap-5 p-5">
        <Text label="Offering (GHS)" inputMode="decimal" value={draft.offering} onChange={(v) => { change(() => ({ offering: v })); setErr((x) => ({ ...x, offering: "" })); }} error={err.offering} className="tabular-nums" autoComplete="off" />
        {money !== 0 && <Select label="Given to" value={draft.recipientId} onChange={(v) => { change(() => ({ recipientId: v })); setErr((x) => ({ ...x, recipient: "" })); }} error={err.recipient} hint="They will be asked to confirm the amount."><option value="">Choose a person</option>{bundle!.recipients.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>}
        <div className="flex flex-col gap-2">
          <p className="px-1 font-medium" id="photo-label">Meeting photo</p>
          {has && <PhotoPreview photo={draft.photo} reportId={report.id} />}
          <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-labelledby="photo-label" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { const photo = await shrink(f); change(() => ({ photo })); setErr((x) => ({ ...x, photo: "" })); } }} />
          <button type="button" className="btn btn-line" onClick={() => input.current?.click()}><Camera size={16} aria-hidden />{has ? "Change photo" : "Add photo"}</button>
          {err.photo && <p role="alert" className="px-1 text-ember">{err.photo}</p>}
        </div>
      </div>
      <button type="button" className="btn btn-main" onClick={next}>Continue</button>
    </Page>
  );
}

const textFor = (r: Report, u: LedUnit, c: ReturnType<typeof count>, offering: number | null, recipient?: string | null) =>
  reportText({ title: r.title, date: r.at, level: u.level, unit: u.name, leader: u.leader ?? "", members: c.members, visitors: c.visitors, firstTimers: c.firstTimers, offering, recipient });

async function share(text: string) {
  try { if (navigator.share) return await navigator.share({ text }); await navigator.clipboard.writeText(text); toast("Copied. Paste it in WhatsApp."); }
  catch (e) { if ((e as Error).name !== "AbortError") toast("Couldn't share. Take a screenshot instead."); }
}

function Review({ report, unit, draft }: Step) {
  const { bundle } = useStore();
  const roll = useRoll(unit, draft);
  const c = count(roll, draft);
  const a = useAction();
  const meeting = report.kind === "meeting";
  const money = meeting ? toPesewas(draft.offering || "") : null;
  const ready = !c.unmarked && (!meeting || (money !== null && (money === 0 || draft.recipientId) && (draft.photo || report.hasPhoto)));
  const absent = roll.filter((p) => draft.marks[p.id] === "absent");
  const reopened = new Date(report.dueAt) < new Date();
  const line = (label: string, n: number | string) => <div className="flex justify-between gap-4 py-2"><dt className="text-muted">{label}</dt><dd className="text-right font-medium tabular-nums">{n}</dd></div>;
  return (
    <Page title="Check and send" back={`report/${report.id}${meeting ? "/details" : ""}`} lead={`${report.title}, ${day(report.at)}`}>
      <div className="card p-5">
        <div className="mb-3 flex items-baseline justify-between gap-4"><p className="font-medium">{unit.name}</p><p className="text-muted">{unit.leader}</p></div>
        <p className="text-[36px] leading-[1.11] font-semibold tracking-[-0.9px] tabular-nums">{c.members + c.visitors + c.firstTimers}</p>
        <p className="mb-3 text-muted">Total attendance</p>
        <dl className="divide-y divide-hairline border-t border-hairline">
          {line("Members", c.members)}{line("Visitors", c.visitors)}{line("First timers", c.firstTimers)}
          {meeting && money !== null && line("Offering", cedis(money))}
          {meeting && Boolean(money) && line("Given to", bundle!.recipients.find((r) => r.id === draft.recipientId)?.name ?? "")}
        </dl>
      </div>
      {absent.length > 0 && <Section title={`Absent (${absent.length})`}><p className="px-1 text-muted">{absent.map((p) => p.name).join(", ")}</p></Section>}
      {reopened && <p className="px-1 text-ember">This was reopened after its deadline, so it will be marked late and the fee stays.</p>}
      {!ready && <p className="px-1 text-ember">Something is still missing. <a className="underline underline-offset-4" href={`#/report/${report.id}`}>Go back and finish it.</a></p>}
      <Problem error={a.error} />
      <Submit busy={a.busy} type="button" disabled={!ready} onClick={() => a.run(async () => {
        const ids = new Set(roll.map((p) => p.id));
        await send({ reportId: report.id, title: report.title, photo: draft.photo, body: {
          baseVersion: draft.baseVersion, finishedAt: new Date().toISOString(), marks: Object.entries(draft.marks).filter(([k]) => ids.has(k)).map(([personId, mark]) => ({ personId, mark })),
          newPeople: draft.newPeople, visitors: draft.visitors, ...(meeting ? { offeringPesewas: money, recipientId: money ? draft.recipientId : null, hasPhoto: true } : {}),
        } });
        go(`report/${report.id}/sent`);
      })}>Send report</Submit>
    </Page>
  );
}

/** After sending, or once closed: where the report stands and what is in it. */
function Sent({ report, unit }: { report: Report; unit: LedUnit }) {
  const { outbox, online, sending } = useStore();
  const out = outbox.find((o) => o.reportId === report.id);
  const b = out?.body as { marks?: { mark: Mark }[]; visitors?: unknown[]; offeringPesewas?: number | null; noMeetingReason?: string } | undefined;
  const marks = b?.marks ? b.marks.map((m) => m.mark) : Object.values(report.marks);
  const c = { members: marks.filter((m) => m === "present").length, firstTimers: marks.filter((m) => m === "first_timer").length, absent: marks.filter((m) => m === "absent").length, visitors: (b?.visitors ?? report.visitors).length, unmarked: 0 };
  const reason = b ? b.noMeetingReason : report.noMeetingReason;
  const has = Boolean(out) || report.version > 0;
  const open = isOpen(report);
  return (
    <Page title={report.title} back="" lead={`${unit.name}, ${day(report.at)}`}>
      <div className="card flex flex-col gap-3 p-5" role="status">
        <StatusBadge report={report} />
        {out?.problem ? <><p className="font-medium text-ember">{out.problem}</p>
          <div className="flex flex-wrap gap-2">
            {out.code === "conflict" && open && <button className="btn btn-main" onClick={async () => { await dropDraft(report.id); await saveDraftFrom(out, report); await discard(out.submissionId); go(`report/${report.id}/review`); }}>Check mine and replace theirs</button>}
            {out.code !== "conflict" && open && <button className="btn btn-main" onClick={async () => { await saveDraftFrom(out, report); await discard(out.submissionId); go(`report/${report.id}`); }}>Fix and send again</button>}
            <button className="btn btn-danger" onClick={async () => { await discard(out.submissionId); toast("Removed from this phone"); }}>Remove my copy</button>
          </div></>
          : out ? <p>{sending ? "Sending it now." : online ? "Saved on this phone. It will be sent in a moment." : "Saved on this phone, but not sent yet. Open the app again when you have signal."}</p>
          : report.version > 0 ? <p>{report.status.startsWith("review") ? "The church office has it and is reviewing it." : `The church received this from ${report.submittedBy} on ${when(report.receivedAt!)}.`}{report.photoExpected && !report.hasPhoto && " The photo hasn't arrived."}</p>
          : <p>{report.status === "excused" ? "This was excused, so no fee applies." : `Nothing was sent before ${when(report.dueAt)}. Ask an admin to reopen it if you still need to report.`}</p>}
        {report.reviewNote && <p className="text-muted">Note from the office: {report.reviewNote}</p>}
        {report.owed > 0 && <p className="text-ember">Fee: {cedis(report.owed)}</p>}
      </div>
      {has && (reason ? <Section title="No meeting"><p className="px-1">{reason}</p></Section> : (
        <List>
          <div className="row justify-between"><span>Members</span><span className="font-medium tabular-nums">{c.members}</span></div>
          <div className="row justify-between"><span>Visitors</span><span className="font-medium tabular-nums">{c.visitors}</span></div>
          <div className="row justify-between"><span>First timers</span><span className="font-medium tabular-nums">{c.firstTimers}</span></div>
          <div className="row justify-between"><span className="font-medium">Total attendance</span><span className="font-medium tabular-nums">{c.members + c.visitors + c.firstTimers}</span></div>
          {report.kind === "meeting" && <div className="row justify-between"><span>Offering{report.recipient && !out && <span className="text-muted">, given to {report.recipient}</span>}</span><span className="flex items-center gap-2 font-medium tabular-nums">{cedis(b ? b.offeringPesewas ?? 0 : report.offering ?? 0)}{!out && report.offeringStatus && <Badge tone={report.offeringStatus === "disputed" ? "red" : report.offeringStatus === "confirmed" ? "solid" : "soft"}>{{ pending: "Pending", confirmed: "Confirmed", disputed: "Disputed" }[report.offeringStatus]}</Badge>}</span></div>}
          {report.offeringNote && !out && <div className="row"><span className="text-muted">{report.recipient}: {report.offeringNote}</span></div>}
        </List>
      ))}
      <div className="flex flex-wrap gap-2">
        {has && !reason && !out?.problem && <button className="btn btn-main" onClick={() => share(textFor(report, unit, c, report.kind === "meeting" ? (b ? b.offeringPesewas ?? 0 : report.offering) : null, out ? null : report.recipient))}><Share2 size={16} aria-hidden />Share to WhatsApp</button>}
        {open && has && !out?.problem && <a className="btn btn-line" href={`#/report/${report.id}`}>Change before {clock(report.reopenedUntil && new Date(report.dueAt) < new Date() ? report.reopenedUntil : report.dueAt)}</a>}
      </div>
    </Page>
  );
}
async function saveDraftFrom(o: { body: Record<string, unknown>; photo: ArrayBuffer | null }, r: Report) {
  const b = o.body as { marks: { personId: string; mark: Mark }[]; newPeople: Draft["newPeople"]; visitors: Draft["visitors"]; offeringPesewas?: number; recipientId?: string };
  await saveDraft({ reportId: r.id, baseVersion: r.version, marks: Object.fromEntries(b.marks.map((m) => [m.personId, m.mark])), newPeople: b.newPeople, visitors: b.visitors, offering: b.offeringPesewas == null ? "" : String(b.offeringPesewas / 100), recipientId: b.recipientId ?? "", photo: o.photo });
}
