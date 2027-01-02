"use client";
import { Bell, BellOff, CalendarCheck, CalendarClock, CalendarDays, CircleCheck, ClipboardCheck, HandCoins, KeyRound, LockOpen, ReceiptText, UserRoundPen, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { clock, day } from "@/shared/rules";
import { api, refresh, useStore, type Notice } from "./store";
import { cx, Empty, Page, Tile, type Hue } from "./ui";

const LOOK: Record<string, [LucideIcon, Hue]> = { rem: [CalendarClock, "yellow"], reopen: [LockOpen, "teal"], ask: [LockOpen, "teal"], details: [UserRoundPen, "main"], offering: [HandCoins, "green"], off: [HandCoins, "green"], paid: [HandCoins, "green"], publish: [CalendarDays, "yellow"], fee: [ReceiptText, "wine"], waive: [CircleCheck, "green"], decided: [ClipboardCheck, "violet"], optional: [CalendarCheck, "teal"], login: [KeyRound, "main"] };
export const look = (n: { kind: string }) => LOOK[n.kind] ?? [Bell, "main"];
const ago = (d: string) => (day(d) === day(new Date()) ? clock(d) : day(d) === day(new Date(Date.now() - 864e5)) ? "Yesterday" : day(d));
const read = () => void api("POST", "notifications/read", {}).then(refresh).catch(() => {});

/** What still waits for you, and the rest. Reminders about one thing count once. */
function useNotices() {
  const { bundle, outbox } = useStore();
  const all = bundle?.notifications ?? [], same = (n: Notice) => `${n.kind}:${n.about}`, seen = new Set<string>(), todo: Notice[] = [], rest: Notice[] = [];
  for (const n of all) {
    const open = n.todo && !outbox.some((o) => o.reportId === n.about); // a report waiting on this phone is done
    if (!open) rest.push(n); else if (!seen.has(same(n))) { seen.add(same(n)); todo.push(n); }
  }
  const meeting = (n: Notice) => bundle?.units.some((u) => u.obligations.some((o) => o.id === n.about && o.kind === "meeting"));
  const act = (n: Notice) => (["rem", "reopen"].includes(n.kind) ? (meeting(n) ? "Start meeting report" : "Take attendance") : { details: "Add details", offering: "Check and confirm", ask: "See the report", publish: "Go to the week" }[n.kind] ?? "See it");
  return { todo, rest, act, fresh: all.filter((n) => !n.read_at).length };
}
const New = () => <span role="img" aria-label="New" className="size-[9px] shrink-0 rounded-full bg-primary" />;
const When = ({ n }: { n: Notice }) => <span className="flex shrink-0 items-center gap-[7px]"><time className="text-[13px] text-mute">{ago(n.created_at)}</time>{!n.read_at && <New />}</span>;
const Words = ({ n }: { n: Notice }) => <span className="min-w-0 flex-1"><span className="block leading-[1.4] font-semibold break-words">{n.title}</span><span className="sub block break-words">{n.body}</span></span>;
const Earlier = ({ n, onGo }: { n: Notice; onGo?: () => void }) => {
  const [I, hue] = look(n), inside = <><Tile icon={I} hue={hue} size={36} /><Words n={n} /><When n={n} /></>;
  return <li>{n.link ? <a className="row" href={`#/${n.link}`} onClick={() => { if (!n.read_at) read(); onGo?.(); }}>{inside}</a> : <div className="row">{inside}</div>}</li>;
};
const MarkRead = () => <button type="button" className="link px-3" onClick={read}>Mark all read</button>;

export function Notices() {
  const { todo, rest, act, fresh } = useNotices();
  return (
    <Page title="Notices" back="" quiet right={fresh > 0 && <MarkRead />}>
      {!todo.length && !rest.length && <Empty art icon={BellOff} title="No notices yet"><p>Reminders show here.</p></Empty>}
      {todo.length > 0 && <section><h2 className="mb-2.5 !text-[18px]">To do</h2><ul className="flex flex-col gap-2.5">{todo.map((n, i) => { const [I, hue] = look(n); return (
        <li key={n.id} className="flex flex-col gap-3.5 rounded-[20px] border border-line p-4"><span className="flex items-start gap-3"><Tile icon={I} hue={hue} size={40} /><Words n={n} /><When n={n} /></span><a href={`#/${n.link}`} onClick={() => { if (!n.read_at) read(); }} className={cx("btn", i ? "btn-line" : "btn-main", "md:self-start")}>{act(n)}</a></li>); })}</ul></section>}
      {rest.length > 0 && <section><h2 className="mb-2.5 !text-[18px]">Earlier</h2><ul className="card rows">{rest.map((n) => <Earlier key={n.id} n={n} />)}</ul></section>}
    </Page>
  );
}

/** The bell. On a phone it opens the page; where there is room, a list drops down from it. */
export function NoticesBell() {
  const { todo, rest, act, fresh } = useNotices();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), bell = useRef<HTMLAnchorElement>(null);
  const shut = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) shut(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { shut(); bell.current?.focus(); } };
    addEventListener("pointerdown", out); addEventListener("keydown", key); addEventListener("hashchange", shut);
    return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", key); removeEventListener("hashchange", shut); };
  }, [open]);
  const room = Math.max(0, 5 - todo.length);
  return (
    <div ref={box} className="relative">
      <a ref={bell} href="#/notices" aria-label={fresh ? `Notices, ${fresh} new` : "Notices"} aria-expanded={open || undefined} className="btn-icon press relative grid place-items-center" onClick={(e) => { if (innerWidth < 768 || e.metaKey || e.ctrlKey) return; e.preventDefault(); setOpen(!open); }}>
        <Bell key={fresh} size={20} strokeWidth={1.75} aria-hidden className={cx(fresh > 0 && "swing")} />{fresh > 0 && <span className="pop absolute top-0.5 right-0 min-w-[18px] rounded-full bg-danger px-1 text-center text-[12px] leading-[18px] font-semibold text-white">{fresh > 9 ? "9+" : fresh}</span>}</a>
      {open && <section aria-label="Notices" className="drop absolute top-[50px] right-0 z-50 flex max-h-[min(640px,calc(100dvh-90px))] w-[420px] flex-col overflow-hidden rounded-[20px] border border-line bg-card shadow-[0_14px_36px_rgb(27_18_18/0.14)]">
        <div className="flex min-h-[60px] items-center justify-between border-b border-line pr-2 pl-[18px]"><h2 className="!text-[18px]">Notices</h2>{fresh > 0 && <MarkRead />}</div>
        {!todo.length && !rest.length ? <p className="sub p-6 text-center">No notices yet.</p> : <ul className="rows overflow-y-auto">
          {todo.slice(0, 5).map((n, i) => { const [I, hue] = look(n); return <li key={n.id} className="flex gap-3 px-[18px] py-4"><Tile icon={I} hue={hue} size={36} /><span className="min-w-0 flex-1"><Words n={n} /><a href={`#/${n.link}`} onClick={() => { if (!n.read_at) read(); shut(); }} className={cx("btn mt-2.5 !min-h-11", i ? "btn-line" : "btn-main")}>{act(n)}</a></span><span className="self-start"><When n={n} /></span></li>; })}
          {rest.slice(0, room).map((n) => <Earlier key={n.id} n={n} onGo={shut} />)}</ul>}
        <a href="#/notices" onClick={shut} className="link justify-center border-t border-line">See all</a>
      </section>}
    </div>
  );
}
