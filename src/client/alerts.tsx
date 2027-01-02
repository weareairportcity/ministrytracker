"use client";
import { Bell, BellRing, CalendarClock, HandCoins, LockOpen, RotateCcw, Settings, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Mark } from "./art";
import { apple, onPhone } from "./HomeScreen";
import { look } from "./Notices";
import { api, closeBanner, installed, toast, useStore, where } from "./store";
import { List, Moment, Problem, Row, Submit, Tile, useAction, type Hue } from "./ui";

const ASKED = "docket-alerts";
const asked = () => { try { return localStorage.getItem(ASKED); } catch { return "no"; } };
const keepAsked = () => { try { localStorage.setItem(ASKED, "no"); } catch { /* private mode: asked again next time */ } };

/** "home": an iPhone only gives alerts to an app on its Home Screen. */
export type Alerts = "none" | "home" | "ask" | "on" | "off";
export function alertsHere(key: string | null | undefined): Alerts {
  if (!key || !("serviceWorker" in navigator)) return "none";
  if (apple() && !installed()) return "home";
  if (!("PushManager" in window) || !("Notification" in window)) return "none";
  return { granted: "on", denied: "off", default: "ask" }[Notification.permission] as Alerts;
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
/** Tells the server where to reach this phone. Safe to repeat: the phone's address can change. */
export async function keepAlerts(key: string) {
  const r = await navigator.serviceWorker.ready;
  const old = await r.pushManager.getSubscription(), now = bytes(key);
  const same = old?.options.applicationServerKey && String(new Uint8Array(old.options.applicationServerKey)) === String(now);
  if (old && !same) await old.unsubscribe();
  const s = (same && old) || (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: now }));
  const { endpoint, keys } = s.toJSON();
  await api("POST", "alerts", { endpoint, keys });
}
async function turnOn(key: string) {
  if ((await Notification.requestPermission()) !== "granted") return false;
  await keepAlerts(key);
  return true;
}

/** Ask once, in our words, before the phone asks in its own: a "no" to the phone is hard to take back. */
export const shouldAsk = (key: string | null | undefined) => !asked() && alertsHere(key) === "ask";
/** On a phone, Docket needs its alerts on. A phone that can't show any is let in. */
export const mustAsk = (key: string | null | undefined) => onPhone() && installed() && ["ask", "off"].includes(alertsHere(key));
export function AskAlerts({ onEnd, must }: { onEnd: () => void; must?: boolean }) {
  const { bundle } = useStore();
  const key = bundle!.pushKey!, leader = bundle!.me.kind === "leader";
  const a = useAction();
  const end = () => { keepAsked(); onEnd(); };
  const [off, setOff] = useState(() => alertsHere(key) === "off");
  // Back from the phone's settings.
  useEffect(() => {
    if (!must) return;
    const look = () => { const now = alertsHere(key); setOff(now === "off"); if (now === "on") onEnd(); };
    document.addEventListener("visibilitychange", look); addEventListener("focus", look);
    return () => { document.removeEventListener("visibilitychange", look); removeEventListener("focus", look); };
  }, [must, key, onEnd]);
  // Allowed is enough to go on: with no signal, the phone is registered the next time Docket opens.
  const allow = async () => {
    const said = await Notification.requestPermission();
    if (said === "granted") { await keepAlerts(key).catch(() => {}); toast("Reminders are on"); onEnd(); } else if (said === "denied") setOff(true); else throw new Error("Tap Allow when your phone asks.");
  };
  if (must && off) {
    const steps: [typeof Bell, Hue, string][] = apple() ? [[Settings, "main", "Open Settings on your phone"], [Bell, "teal", "Tap Notifications, then Docket"], [BellRing, "green", "Turn on Allow Notifications"], [RotateCcw, "violet", "Come back to Docket"]]
      : [[Settings, "main", "Hold the Docket icon, then tap App info"], [Bell, "teal", "Tap Notifications"], [BellRing, "green", "Turn them on"], [RotateCcw, "violet", "Come back to Docket"]];
    return <Moment key="off" split title="Turn on notifications" sub="They are blocked on this phone. Docket needs them to open."><ol className="rows">{steps.map(([I, hue, label]) => <li key={label} className="flex min-h-[56px] items-center gap-3 font-medium"><Tile icon={I} hue={hue} />{label}</li>)}</ol></Moment>;
  }
  const why: [typeof Bell, Hue, string][] = leader ? [[CalendarClock, "yellow", "When a report is due"], [HandCoins, "green", "When your offering is confirmed"], [LockOpen, "teal", "When a late report is opened"]]
    : [[LockOpen, "teal", "When a leader asks to send a late report"], [HandCoins, "green", "When somebody gives you an offering"], [CalendarClock, "yellow", "When a week is not published"]];
  return (
    <Moment split={must} title={must ? "Turn on notifications" : "Get reminders on this phone"} sub={must ? "Docket needs them to open. Tap Allow when your phone asks." : leader ? "So you don’t forget a report." : "So nobody waits for you."}
      top={<div aria-hidden className="alert-in mx-5 mb-16 flex w-[calc(100%-40px)] max-w-[360px] items-start gap-3 self-center rounded-[22px] bg-card p-3.5"><span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-tint"><Mark size={26} /></span><span className="min-w-0 flex-1"><span className="flex justify-between text-[13px] text-mute"><span className="font-medium">Docket</span>now</span><span className="block leading-[1.4] font-bold">{leader ? "Cell meeting is due tonight" : "Empowered wants to send a late report"}</span><span className="block text-[15px] leading-[1.4] text-note">{leader ? "Send it before 11:59pm." : "Kojo asks you to open it."}</span></span></div>}
      foot={<><Problem error={a.error} /><Submit pill type="button" busy={a.busy} onClick={() => a.run(async () => { if (must) return allow(); if (await turnOn(key)) toast("Reminders are on"); end(); })}>Turn on</Submit>{!must && <button type="button" className="quiet" onClick={end}>Not now</button>}</>}>
      <ul className="rows">{why.map(([I, hue, label]) => <li key={label} className="flex min-h-[56px] items-center gap-3 font-medium"><Tile icon={I} hue={hue} />{label}</li>)}</ul>
    </Moment>
  );
}

/** The same choice, always there in the profile. */
export function AlertsRow() {
  const key = useStore().bundle?.pushKey;
  const [now, setNow] = useState<Alerts>("none");
  const a = useAction();
  useEffect(() => setNow(alertsHere(key)), [key]);
  if (now === "none") return null;
  const sub = { home: "Tap Share, then Add to Home Screen", ask: "Off", on: "On", off: "Blocked. Turn on notifications in your phone’s settings." }[now];
  return <><List><Row icon={Bell} hue="yellow" title={now === "home" ? "Get reminders on this iPhone" : "Reminders on this phone"} sub={sub} end={now === "ask" ? <button type="button" className="btn btn-line !min-h-11" disabled={a.busy} onClick={() => a.run(async () => { const on = await turnOn(key!); setNow(alertsHere(key)); if (on) toast("Reminders are on"); })}>Turn on</button> : undefined} /></List><Problem error={a.error} /></>;
}

/** News that comes while the app is open. */
export function Banner() {
  const n = useStore().banner;
  // The list says the same thing.
  useEffect(() => { const seen = () => { if (where() === "#/notices") closeBanner(); }; addEventListener("hashchange", seen); return () => removeEventListener("hashchange", seen); }, []);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-2.5 top-[calc(6px+env(safe-area-inset-top))] z-50 flex justify-center md:top-5">
      {n && (() => { const [I, hue] = look(n); return (
        <div key={n.id} className="alert-in pointer-events-auto flex min-h-[60px] w-full max-w-[440px] items-center gap-3 rounded-[20px] bg-ink py-1.5 pr-1.5 pl-2.5 text-white">
          <a href={`#/${n.link ?? "notices"}`} onClick={closeBanner} className="flex min-w-0 flex-1 items-center gap-3"><Tile icon={I} hue={hue} size={40} /><span className="min-w-0 flex-1"><span className="block leading-[1.35] font-semibold break-words">{n.title}</span><span className="block truncate text-[14px] text-[#d9d1d1]">{n.body}</span></span></a>
          <button type="button" aria-label="Close" onClick={closeBanner} className="press grid size-11 shrink-0 place-items-center rounded-xl text-[#d9d1d1]"><X size={20} strokeWidth={2} aria-hidden /></button>
        </div>); })()}
    </div>
  );
}
