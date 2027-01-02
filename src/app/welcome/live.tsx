"use client";
import { useEffect, useRef, useState } from "react";
import { MarkPrint, Sheets } from "@/client/art";
import { Avatar } from "@/client/avatars";
import s from "./welcome.module.css";

const PEOPLE = ["Ama Mensah", "Kofi Boateng", "Esi Quaye", "Kwame Asante", "Nana Owusu"];

/** A report to try: tick, send, and it is torn off. Nothing leaves the page. */
export function LiveSlip() {
  const [here, setHere] = useState<string[]>(["Ama Mensah", "Esi Quaye"]);
  const [sent, setSent] = useState(false);
  const focus = useRef<HTMLButtonElement>(null);
  const turn = (v: boolean) => { setSent(v); requestAnimationFrame(() => focus.current?.focus({ preventScroll: true })); };
  const n = here.length;
  return (
    <div data-ui className={`${s.slip} ${s.live}`}>
      {sent ? (
        <div key="sent" className={s.sent}>
          <MarkPrint size={132} />
          <p role="status"><b>Report sent</b><span>{n} present, {PEOPLE.length - n} absent</span></p>
          <button ref={focus} type="button" className={s.again} onClick={() => turn(false)}>Try it again</button>
        </div>
      ) : (
        <div key="mark" className={s.mark}>
          <p className={s.ask}><b>Who is present?</b><span>Tap a name to try it</span></p>
          <ul>{PEOPLE.map((p) => { const on = here.includes(p); return <li key={p}><button type="button" aria-pressed={on} onClick={() => setHere(on ? here.filter((x) => x !== p) : [...here, p])}><i aria-hidden className={on ? s.tick : s.hole} /><Avatar name={p} size={36} />{p}</button></li>; })}</ul>
          <div className={s.send}><p aria-live="polite"><b>{n}</b> present</p><button ref={focus} type="button" className={s.button} onClick={() => turn(true)}>Send report</button></div>
        </div>
      )}
    </div>
  );
}

const VIEWS = [
  ["List", "list", "Tick down the list", "Everyone in your cell is already there. Tap “Everyone is present”, then untick who is missing.", "A list of six people. Five are ticked as present."],
  ["Swipe", "swipe", "Or swipe each person", "Right for present, left for absent. There are big buttons too, and Undo if you slip.", "A card for Ama Mensah being swiped to Present."],
  ["Check", "check", "Look once, then send", "See the totals and who is absent before it goes to the office.", "Totals before sending: 4 members, 1 absent, 1 first timer, 0 visitors."],
] as const;

export function Plate() {
  const [v, setV] = useState(0);
  const [, file, title, body, alt] = VIEWS[v];
  return (
    <section aria-labelledby="plate-h" className={s.plate}>
      <div className={s.frame}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={file} src={`/welcome/${file}.webp`} width={780} height={1688} alt={`Docket on a phone. ${alt}`} />
      </div>
      <div className={s.beside}>
        <div role="group" aria-label="Choose a screen" className={s.tabs}>{VIEWS.map(([name], i) => <button key={name} type="button" aria-pressed={i === v} onClick={() => setV(i)}>{name}</button>)}</div>
        <div key={file} aria-live="polite" className={s.told}><h2 id="plate-h">{title}</h2><p>{body}</p></div>
        <a href="/" className={s.button}>Open Docket</a>
      </div>
    </section>
  );
}

/** The sheets at the foot of the page. They wait to be seen, so nobody misses them being dealt. */
export function Dealt() {
  const at = useRef<HTMLDivElement>(null);
  const [wait, setWait] = useState(false), [seen, setSeen] = useState(false);
  useEffect(() => {
    setWait(true);
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); o.disconnect(); } }, { threshold: 0.35 });
    o.observe(at.current!);
    return () => o.disconnect();
  }, []);
  return <div ref={at} className={wait ? "deal-later" : undefined} data-seen={seen || undefined}><Sheets at="wide" className={s.sheets} /></div>;
}
