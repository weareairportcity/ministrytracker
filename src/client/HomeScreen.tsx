"use client";
import { Check, Copy, Download, EllipsisVertical, Plus, Share, Smartphone, SquarePlus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Mark } from "./art";
import { installed, toast } from "./store";
import { Moment } from "./ui";

/** Chrome's own "install" question, kept until somebody taps our button. It comes once, early, so this listens from the start. */
type Ask = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let ask: Ask | null = null;
const heard = new Set<() => void>();
const tell = () => heard.forEach((f) => f());
const ADDED = "docket-home", LATER = "docket-home-later";
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: asked again next time */ } };
if (typeof window !== "undefined") {
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e as Ask; tell(); });
  addEventListener("appinstalled", () => { ask = null; put(ADDED, "1"); tell(); });
}

export const apple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/** The small browser inside another app, such as Facebook. It can't add anything to the Home Screen. */
const inside = () => (apple() ? !/Safari\//.test(navigator.userAgent) : /; wv\)/.test(navigator.userAgent)) || /FBAN|FBAV|Instagram/.test(navigator.userAgent);

/** On a phone, Docket is used from the Home Screen. Not asked without signal, when nothing can be added and attendance can't wait. */
export const needsHome = () => {
  if (installed()) { put(ADDED, "1"); return false; }
  return (apple() || /Android/.test(navigator.userAgent)) && navigator.onLine && Number(get(LATER) ?? 0) < Date.now();
};

const Look = ({ children }: { children: ReactNode }) => <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl border border-control bg-card">{children}</span>;
const Docket = ({ size = 48 }: { size?: number }) => <span aria-hidden className="grid shrink-0 place-items-center rounded-[24%] border border-line bg-tint" style={{ width: size, height: size }}><Mark size={size * 0.64} /></span>;
const I = { size: 24, strokeWidth: 1.75 };

export function HomeScreen({ onEnd }: { onEnd: () => void }) {
  const [, again] = useState(0);
  const [stuck, setStuck] = useState(false);
  const [back, setBack] = useState(() => get(ADDED) === "1" && !apple());
  useEffect(() => { const f = () => { setBack(get(ADDED) === "1" && !apple()); again((n) => n + 1); }; heard.add(f); return () => { heard.delete(f); }; }, []);
  // A phone that really can't do it must not keep a leader from a report that is due.
  useEffect(() => { const t = setTimeout(() => setStuck(true), 20_000); return () => clearTimeout(t); }, []);
  const ios = apple(), other = inside(), chrome = /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent);
  const out = stuck && <button type="button" className="quiet" onClick={() => { put(LATER, String(Date.now() + 864e5)); onEnd(); }}>It won&rsquo;t work on my phone</button>;
  const top = <div aria-hidden className="mx-auto mb-16 grid grid-cols-4 gap-4">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i === 5 ? <span key={i} className="pop"><Docket size={54} /></span> : <span key={i} className="size-[54px] rounded-[24%] bg-control opacity-60" />))}</div>;

  if (back) return (
    <Moment key="added" split title="Docket is on your phone" sub="Close this page. Then open Docket from your Home Screen." top={top} foot={<><button type="button" className="quiet" onClick={() => { try { localStorage.removeItem(ADDED); } catch { /* nothing was kept */ } setBack(false); }}>I can&rsquo;t find it. Add it again</button>{out}</>}>
      <p role="status" className="flex items-center justify-center gap-2 font-medium text-good"><Check size={20} strokeWidth={2.25} aria-hidden />Added</p>
    </Moment>
  );

  const open: [ReactNode, string, string] = [<Docket key="d" />, "Open Docket from your Home Screen", ios ? "Sign in there once more if it asks." : "You stay signed in."];
  const steps: [ReactNode, string, string][] = other ? [
    [<Look key="c"><Copy {...I} /></Look>, "Copy the link", "Use the button below."],
    [<Look key="s"><Smartphone {...I} /></Look>, `Open ${ios ? "Safari" : "Chrome"} and paste it`, "Paste it where you type a web address."],
    [<Docket key="d" />, "Sign in there", "Then we show you how to add Docket."],
  ] : ios ? [
    [<Look key="s"><Share {...I} /></Look>, "Tap Share", chrome ? "It is at the top, beside the address." : "Can’t see it? Tap the three dots first."],
    [<Look key="a"><SquarePlus {...I} /></Look>, "Tap Add to Home Screen", "Scroll down the list to find it."],
    [<Look key="o"><span className="text-[15px] font-semibold text-[#0062cc]">Add</span></Look>, "Tap Add", "It is at the top right."],
    open,
  ] : ask ? [
    [<Look key="p"><Plus {...I} /></Look>, "Tap Add Docket below", "Your phone asks if you are sure."],
    [<Look key="i"><Download {...I} /></Look>, "Tap Install", "It takes a few seconds."],
    open,
  ] : [
    [<Look key="m"><EllipsisVertical {...I} /></Look>, "Open the browser menu", "Three dots at the top, or lines at the bottom."],
    [<Look key="a"><SquarePlus {...I} /></Look>, "Tap Add to Home screen", "On some phones it says Install app."],
    [<Look key="i"><Download {...I} /></Look>, "Tap Install or Add", "It takes a few seconds."],
    open,
  ];
  const add = async () => { const a = ask; if (!a) return; ask = null; await a.prompt(); await a.userChoice; again((n) => n + 1); };
  const copy = () => navigator.clipboard.writeText(location.origin).then(() => toast("Link copied"), () => toast("Couldn't copy it", true, { sub: location.host }));
  return (
    <Moment key="how" split title={other ? `Open Docket in ${ios ? "Safari" : "Chrome"}` : "Add Docket to your Home Screen"} sub={other ? "This page can’t be added to your phone." : "You use Docket from there, like any other app."} top={top}
      foot={other || ask || out ? <>{other ? <button type="button" className="btn pill" onClick={copy}>Copy the link</button> : ask && <button type="button" className="btn pill" onClick={() => void add()}>Add Docket</button>}{out}</> : undefined}>
      <ol className="flex flex-col gap-4">{steps.map(([art, title, sub]) => <li key={title} className="flex items-center gap-3.5">{art}<span className="min-w-0 flex-1"><span className="block leading-[1.35] font-semibold">{title}</span><span className="sub block">{sub}</span></span></li>)}</ol>
    </Moment>
  );
}
