"use client";
import { Check, ChevronsDown, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Mark } from "./store";

type Person = { id: string; name: string; sub: string };
type Way = "present" | "absent" | "later";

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

function Card({ person, depth, thrown, onGo, onGone }: { person: Person; depth: number; thrown: Throw | null; onGo: (w: Way) => void; onGone: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const m = useRef({ sx: new Spring(), sy: new Spring(), raf: 0, held: false, last: 0, grab: { x: 0, y: 0 }, trail: [] as { x: number; y: number; t: number }[], leaving: false });
  const done = useRef(onGone);
  done.current = onGone;

  const paint = useCallback(() => {
    const { sx, sy } = m.current, s = el.current?.style;
    if (!s) return;
    s.setProperty("transform", `translate3d(${sx.x}px, ${sy.x}px, 0) rotate(${Math.max(-12, Math.min(12, sx.x / 22))}deg)`);
    s.setProperty("--p", String(Math.max(0, Math.min(1, sx.x / 90))));
    s.setProperty("--a", String(Math.max(0, Math.min(1, -sx.x / 90))));
    s.setProperty("--l", String(Math.abs(sx.x) < 50 ? Math.max(0, Math.min(1, sy.x / 90)) : 0));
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
      const far = Math.abs(c.sx.x) > innerWidth * 0.75 + 200 || c.sy.x > innerHeight * 0.8;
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
    c.sx.to = thrown.way === "present" ? innerWidth + 300 : thrown.way === "absent" ? -innerWidth - 300 : 0;
    c.sy.to = thrown.way === "later" ? innerHeight : c.sy.x + project(c.sy.v) * 0.5;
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
    c.sy.x = y < 0 ? (y * 140 * 0.55) / (140 + 0.55 * -y) : y; // nothing lives upward, so it resists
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
    const x = c.sx.x + project(c.sx.v), y = c.sy.x + project(c.sy.v);
    if (e.type !== "pointercancel") {
      if (y > 130 && y > Math.abs(x) * 1.2) return onGo("later");
      if (Math.abs(x) > 110) return onGo(x > 0 ? "present" : "absent");
    }
    c.sx.to = c.sy.to = 0;
    c.sx.damping = c.sy.damping = 0.82;
    animate();
  };

  const tag = "pointer-events-none absolute top-5 flex items-center gap-1.5 rounded-control px-3 py-1.5 font-medium";
  return (
    <div ref={el} data-testid={depth || thrown ? undefined : "card"} aria-hidden={depth > 0 || Boolean(thrown)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className="absolute inset-0 touch-none select-none" style={{ zIndex: thrown ? 20 : 10 - depth, pointerEvents: thrown ? "none" : undefined }}>
      <div className="card flex h-full cursor-grab flex-col justify-end p-6 transition-transform duration-200 ease-out active:cursor-grabbing" style={{ transform: depth ? `translateY(${depth * 10}px) scale(${1 - depth * 0.04})` : undefined }}>
        <span className={`${tag} left-5 bg-ink text-surface`} style={{ opacity: "var(--p, 0)" }}><Check size={16} aria-hidden />Present</span>
        <span className={`${tag} right-5 border-2 border-ink bg-paper`} style={{ opacity: "var(--a, 0)" }}><X size={16} aria-hidden />Absent</span>
        <span className={`${tag} left-1/2 -translate-x-1/2 bg-canvas`} style={{ opacity: "var(--l, 0)" }}><ChevronsDown size={16} aria-hidden />Later</span>
        <p className="text-[30px] leading-[1.2] font-semibold tracking-[-0.75px] break-words">{person.name}</p>
        <p className="mt-1 text-[16px] text-muted">{person.sub}</p>
      </div>
    </div>
  );
}

export function Deck({ people, marks, onMark, onDone, extra }: { extra: ReactNode; people: Person[]; marks: Record<string, Mark>; onMark: (id: string, m: Mark | null) => void; onDone: () => void }) {
  const [queue, setQueue] = useState(() => people.filter((p) => !marks[p.id]).map((p) => p.id));
  const [leaving, setLeaving] = useState<{ id: string; way: Way; n: number; key: string }[]>([]);
  const [past, setPast] = useState<{ id: string; way: Way; was: Mark | null }[]>([]);
  const n = useRef(0);
  const byId = new Map(people.map((p) => [p.id, p]));
  const live = queue.filter((id) => byId.has(id));
  const top = live[0];

  // Each time a card comes round it gets a new key, so one can leave while its next turn waits below.
  const turn = useCallback((id: string) => `${id}-${past.filter((h) => h.id === id).length}`, [past]);

  const act = useCallback((way: Way) => {
    if (!top) return;
    if (way === "later" && live.length === 1) return; // already the only card
    setLeaving((l) => [...l, { id: top, way, n: ++n.current, key: turn(top) }]);
    setPast((h) => [...h, { id: top, way, was: marks[top] ?? null }]);
    setQueue((q) => (way === "later" ? [...q.filter((x) => x !== top), top] : q.filter((x) => x !== top)));
    if (way !== "later") { onMark(top, way); navigator.vibrate?.(8); }
  }, [top, live.length, marks, onMark, turn]);
  const undo = useCallback(() => {
    const last = past[past.length - 1];
    if (!last) return;
    setPast((h) => h.slice(0, -1));
    setLeaving((l) => l.filter((x) => x.id !== last.id));
    setQueue((q) => [last.id, ...q.filter((x) => x !== last.id)]);
    if (last.way !== "later") onMark(last.id, last.was);
  }, [past, onMark]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, dialog") || e.metaKey || e.ctrlKey || e.altKey) return;
      const way = ({ ArrowRight: "present", ArrowLeft: "absent", ArrowDown: "later" } as Record<string, Way>)[e.key];
      if (way) { e.preventDefault(); act(way); } else if (e.key === "Backspace" || e.key === "z") { e.preventDefault(); undo(); }
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [act, undo]);

  const marked = people.length - live.length;
  return (
    <div className="-mx-4 flex flex-col gap-3 overflow-x-clip px-4 pb-2">
      <div className="flex min-h-11 items-center gap-2">
        <p className="flex-1 pl-1 tabular-nums" aria-live="polite">{marked} of {people.length} marked</p>
        {extra}
        <button type="button" className="btn btn-line" onClick={undo} disabled={!past.length}><RotateCcw size={16} aria-hidden />Undo</button>
      </div>
      <div className="relative h-[clamp(176px,32dvh,360px)]">
        {!top && (
          <div className="card absolute inset-0 flex flex-col items-start justify-end gap-3 p-6">
            <p className="text-[24px] font-semibold tracking-[-0.6px]">Everyone is marked</p>
            <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-main" onClick={onDone}>Continue</button><button type="button" className="btn btn-soft" onClick={() => { setQueue(people.filter((p) => marks[p.id] !== "first_timer").map((p) => p.id)); setPast([]); }}>Go through again</button></div>
          </div>
        )}
        {[
          ...live.slice(0, 3).map((id, i) => ({ key: turn(id), id, depth: i, thrown: null as (typeof leaving)[number] | null })),
          ...leaving.map((l) => ({ key: l.key, id: l.id, depth: 0, thrown: l })),
        ].filter((c) => byId.has(c.id)).map((c) => <Card key={c.key} person={byId.get(c.id)!} depth={c.depth} thrown={c.thrown} onGo={act} onGone={() => setLeaving((x) => x.filter((y) => y !== c.thrown))} />)}
      </div>
      <p className="sr-only" aria-live="polite">{top ? `Now: ${byId.get(top)!.name}` : ""}</p>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" className="btn btn-line min-h-14" onClick={() => act("absent")} disabled={!top}><X size={18} aria-hidden />Absent</button>
        <button type="button" className="btn btn-soft min-h-14 !bg-hairline/60" onClick={() => act("later")} disabled={live.length < 2}><ChevronsDown size={18} aria-hidden />Later</button>
        <button type="button" className="btn btn-main min-h-14" onClick={() => act("present")} disabled={!top}><Check size={18} aria-hidden />Present</button>
      </div>
      <p className="text-center text-muted">Swipe right if present, left if absent, down to decide later.<span className="hidden md:inline"> Arrow keys work too.</span></p>
    </div>
  );
}
