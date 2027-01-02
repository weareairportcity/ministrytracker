"use client";
import { Check, MonitorPlay, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Avatar } from "./avatars";
import type { Mark } from "./store";
import { Bar, Tick } from "./ui";

type Person = { id: string; name: string; sub: string };
type Way = "present" | "absent" | "online";

/** One axis of a spring. Keeps its velocity when the target changes, so a card can be caught and thrown again. */
class Spring {
  x = 0; v = 0; to = 0;
  constructor(public damping = 1, public response = 0.32) {}
  step(dt: number) {
    const w = (2 * Math.PI) / this.response;
    this.v += (-w * w * (this.x - this.to) - 2 * this.damping * w * this.v) * dt;
    this.x += this.v * dt;
  }
  get still() { return Math.abs(this.x - this.to) < 0.4 && Math.abs(this.v) < 8; }
}
/** Where a flick would come to rest. */
const project = (v: number, rate = 0.99) => ((v / 1000) * rate) / (1 - rate);
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

type Throw = { way: Way; n: number };

function Card({ person, depth, thrown, hint, onGo, onGone }: { hint: boolean; person: Person; depth: number; thrown: Throw | null; onGo: (w: Way) => void; onGone: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const m = useRef({ sx: new Spring(), sy: new Spring(), raf: 0, held: false, last: 0, grab: { x: 0, y: 0 }, trail: [] as { x: number; y: number; t: number }[], leaving: false });
  const done = useRef(onGone);
  done.current = onGone;

  const paint = useCallback(() => {
    const { sx, sy } = m.current, s = el.current?.style;
    if (!s) return;
    s.setProperty("transform", `translate3d(${sx.x}px, ${sy.x}px, 0) rotate(${Math.max(-12, Math.min(12, sx.x / 22))}deg)`);
    s.setProperty("--p", String(Math.max(0, Math.min(1, (sx.x - 16) / 24))));
    s.setProperty("--a", String(Math.max(0, Math.min(1, (-sx.x - 16) / 24))));
  }, []);
  const animate = useCallback(() => {
    const c = m.current;
    cancelAnimationFrame(c.raf);
    c.last = performance.now();
    const frame = (now: number) => {
      let dt = Math.min(0.05, (now - c.last) / 1000);
      c.last = now;
      for (; dt > 0; dt -= 0.004) { c.sx.step(Math.min(dt, 0.004)); c.sy.step(Math.min(dt, 0.004)); }
      paint();
      const far = Math.abs(c.sx.x) > innerWidth * 0.75 + 200 || Math.abs(c.sy.x) > innerHeight * 0.8;
      if (c.leaving && (far || (c.sx.still && c.sy.still))) return done.current();
      if (c.sx.still && c.sy.still) { c.sx.x = c.sx.to; c.sy.x = c.sy.to; c.sx.v = c.sy.v = 0; paint(); return; }
      c.raf = requestAnimationFrame(frame);
    };
    c.raf = requestAnimationFrame(frame);
  }, [paint]);
  useEffect(() => { const c = m.current; return () => cancelAnimationFrame(c.raf); }, []);

  useEffect(() => {
    const c = m.current;
    if (!thrown) {
      if (c.leaving) { c.leaving = false; c.sx.to = c.sy.to = 0; el.current!.style.opacity = "1"; animate(); } // undone while still flying: turn round
      return;
    }
    c.leaving = true;
    if (calm()) { el.current!.style.transition = "opacity 150ms"; el.current!.style.opacity = "0"; const t = setTimeout(() => done.current(), 150); return () => clearTimeout(t); }
    c.sx.response = c.sy.response = 0.5;
    // Here goes right, absent goes left, online goes up.
    c.sx.to = thrown.way === "online" ? 0 : thrown.way === "present" ? innerWidth + 300 : -innerWidth - 300;
    c.sy.to = thrown.way === "online" ? -innerHeight - 300 : c.sy.x + project(c.sy.v) * 0.5;
    animate();
  }, [thrown, animate]);

  const down = (e: React.PointerEvent) => {
    if (depth || thrown || e.button) return;
    const c = m.current;
    el.current!.setPointerCapture(e.pointerId);
    cancelAnimationFrame(c.raf); // caught mid-flight: carry on from where it is on screen
    c.held = true;
    c.grab = { x: e.clientX - c.sx.x, y: e.clientY - c.sy.x };
    c.trail = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
  };
  const move = (e: React.PointerEvent) => {
    const c = m.current;
    if (!c.held) return;
    c.sx.x = e.clientX - c.grab.x;
    const y = e.clientY - c.grab.y;
    c.sy.x = (y * 140 * 0.55) / (140 + 0.55 * Math.abs(y)); // only left and right mean something, so up and down resist
    c.trail = [...c.trail, { x: e.clientX, y: e.clientY, t: e.timeStamp }].filter((p) => e.timeStamp - p.t < 90);
    paint();
  };
  const up = (e: React.PointerEvent) => {
    const c = m.current;
    if (!c.held) return;
    c.held = false;
    const a = c.trail[0], b = c.trail[c.trail.length - 1], dt = Math.max(1, b.t - a.t) / 1000;
    const idle = e.timeStamp - b.t > 80 || c.trail.length < 2;
    c.sx.v = idle ? 0 : (b.x - a.x) / dt;
    c.sy.v = idle ? 0 : (b.y - a.y) / dt;
    const x = c.sx.x + project(c.sx.v);
    if (e.type !== "pointercancel" && Math.abs(x) > 110) return onGo(x > 0 ? "present" : "absent");
    c.sx.to = c.sy.to = 0;
    c.sx.damping = c.sy.damping = 0.82;
    animate();
  };

  const tag = "pointer-events-none absolute top-5 flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-[20px] font-bold";
  return (
    <div ref={el} data-testid={depth || thrown ? undefined : "card"} aria-hidden={depth > 0 || Boolean(thrown)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className="absolute inset-0 touch-none select-none" style={{ zIndex: thrown ? 20 : 10 - depth, pointerEvents: thrown ? "none" : undefined }}>
      <div className="slide h-full" style={{ transform: `translateY(${depth * 9}px) scale(${1 - depth * 0.05})` }}>
        <div className={`relative flex h-full cursor-grab flex-col items-center justify-center gap-6 rounded-[22px] border bg-card p-5 active:cursor-grabbing ${depth ? "border-line" : "border-control shadow-[0_10px_30px_rgb(27_18_18/0.08)]"} ${hint ? "peek" : ""}`}>
          <Avatar name={person.name} size={156} className="max-h-[42%] w-auto object-contain" />
          <div className="text-center"><p className="text-[32px] leading-[1.2] font-semibold tracking-[-0.025em] break-words">{person.name}</p><p className="mt-1.5 text-mute">{person.sub}</p></div>
          <span className={`${tag} left-5 bg-primary text-white`} style={{ opacity: "var(--p, 0)" }}><Check size={22} strokeWidth={2.5} aria-hidden />Present</span>
          <span className={`${tag} right-5 bg-ink text-white`} style={{ opacity: "var(--a, 0)" }}><X size={22} strokeWidth={2.5} aria-hidden />Absent</span>
        </div>
      </div>
    </div>
  );
}

/** `undoAt` and `keysAt` are the places in the top and bottom bars where its buttons go. `watching` adds Online as a third answer. */
export function Deck({ watching, people, marks, onMark, onDone, undoAt, keysAt }: { watching: boolean; undoAt: HTMLElement | null; keysAt: HTMLElement | null; people: Person[]; marks: Record<string, Mark>; onMark: (id: string, m: Mark | null) => void; onDone: () => void }) {
  const [queue, setQueue] = useState(() => people.filter((p) => !marks[p.id]).map((p) => p.id));
  const [leaving, setLeaving] = useState<{ id: string; way: Way; n: number; key: string }[]>([]);
  const [past, setPast] = useState<{ id: string; way: Way; was: Mark | null }[]>([]);
  const n = useRef(0);
  // The first time on this phone, the top card leans both ways to show that it moves.
  const [hint] = useState(() => { try { if (localStorage.getItem("docket-swiped")) return false; localStorage.setItem("docket-swiped", "1"); return true; } catch { return false; } });
  const byId = new Map(people.map((p) => [p.id, p]));
  const live = queue.filter((id) => byId.has(id));
  const top = live[0];

  // Each time a card comes round it gets a new key, so one can leave while its next turn waits below.
  const turn = useCallback((id: string) => `${id}-${past.filter((h) => h.id === id).length}`, [past]);

  const act = useCallback((way: Way) => {
    if (!top) return;
    setLeaving((l) => [...l, { id: top, way, n: ++n.current, key: turn(top) }]);
    setPast((h) => [...h, { id: top, way, was: marks[top] ?? null }]);
    setQueue((q) => q.filter((x) => x !== top));
    onMark(top, way); navigator.vibrate?.(8);
  }, [top, marks, onMark, turn]);
  const undo = useCallback(() => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast((h) => h.slice(0, -1));
    setLeaving((l) => l.filter((x) => x.id !== last.id));
    setQueue((q) => [last.id, ...q.filter((x) => x !== last.id)]);
    onMark(last.id, last.was);
  }, [past, onMark]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog") || e.metaKey || e.ctrlKey || e.altKey) return;
      const way = ({ ArrowRight: "present", ArrowLeft: "absent", ...(watching && { ArrowUp: "online" }) } as Record<string, Way>)[e.key];
      if (way) { e.preventDefault(); act(way); } else if (e.key === "Backspace" || e.key === "z") { e.preventDefault(); undo(); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [act, undo, watching]);

  const marked = people.length - live.length;
  return (
    <div className="-mx-4 flex flex-1 flex-col gap-4 overflow-x-clip px-4 pb-5">
      <div><p className="mb-2 flex justify-between text-[14px] font-medium text-mute tabular-nums"><span>{top ? `Person ${marked + 1} of ${people.length}` : `${people.length} of ${people.length}`}</span><span>{live.length} left</span></p><Bar value={marked / people.length} /></div>
      <div className="relative min-h-[270px] flex-1 md:max-h-[460px] md:min-h-[420px]">
        {!top && (
          <div className="card in absolute inset-0 flex flex-col items-center justify-center gap-5 p-5 text-center">
            <Tick size={84} />
            <p className="text-[24px] leading-[1.25] font-semibold tracking-[-0.02em]">Everyone is marked</p>
            <button type="button" className="link" onClick={() => { setQueue(people.filter((p) => marks[p.id] !== "first_timer").map((p) => p.id)); setPast([]); }}>Go through again</button>
          </div>
        )}
        {[
          ...live.slice(0, 3).map((id, i) => ({ key: turn(id), id, depth: i, thrown: null as (typeof leaving)[number] | null })),
          ...leaving.map((l) => ({ key: l.key, id: l.id, depth: 0, thrown: l })),
        ].filter((c) => byId.has(c.id)).map((c) => <Card key={c.key} person={byId.get(c.id)!} depth={c.depth} thrown={c.thrown} hint={hint && !past.length && !c.depth && !c.thrown} onGo={act} onGone={() => setLeaving((x) => x.filter((y) => y !== c.thrown))} />)}
      </div>
      <p className="sr-only" aria-live="polite">{top ? `Now: ${byId.get(top)!.name}` : ""}</p>
      {undoAt && createPortal(<button type="button" className="btn btn-text !min-h-11 !px-3 text-[15px] !text-ink" onClick={undo} disabled={!past.length}><Undo2 size={18} strokeWidth={1.75} aria-hidden />Undo</button>, undoAt)}
      {keysAt && createPortal(top ? <div className={watching ? "grid grid-cols-3 gap-2 [&>.btn]:flex-col [&>.btn]:!gap-0.5 [&>.btn]:!px-1 [&>.btn]:!text-[19px]" : "grid grid-cols-2 gap-3"}>
        <button type="button" className="btn btn-line min-h-16 !rounded-[14px] !border-ring text-[20px] !font-bold" onClick={() => act("absent")}><X size={22} strokeWidth={2.25} aria-hidden />Absent</button>
        {watching && <button type="button" className="btn btn-line min-h-16 !rounded-[14px] !border-ring !font-bold" onClick={() => act("online")}><MonitorPlay size={22} strokeWidth={2.25} aria-hidden />Online</button>}
        <button type="button" className="btn btn-main min-h-16 !rounded-[14px] text-[20px] !font-bold" onClick={() => act("present")}><Check size={22} strokeWidth={2.25} aria-hidden />Present</button>
      </div> : <button type="button" className="btn btn-main min-h-16 w-full !rounded-[14px] text-[20px]" onClick={onDone}>Continue</button>, keysAt)}
    </div>
  );
}
