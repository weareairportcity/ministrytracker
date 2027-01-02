"use client";
import { CalendarDays, ChartNoAxesColumn, CircleAlert, CircleCheck, ClipboardCheck, Ellipsis, FileText, HandCoins, History, House, LifeBuoy, ListChecks, LogOut, MapPinOff, Network, Plus, ReceiptText, ScrollText, Search, Settings, UserCog, Users, UsersRound, X, type LucideIcon } from "lucide-react";
import { AnimatePresence, domAnimation, LazyMotion, MotionConfig } from "motion/react";
import * as m from "motion/react-m";
import { useEffect, useMemo, useState } from "react";
import { Accounts, HistoryPage } from "./Accounts";
import { FLIP_MS, Mark, MarkFlip, Sheets } from "./art";
import { Avatar } from "./avatars";
import { FeesPage, UnitFees } from "./Fees";
import { FirstSteps, firstSteps } from "./First";
import { Home, Me } from "./Home";
import { HomeScreen, needsHome } from "./HomeScreen";
import { AskAlerts, alertsHere, Banner, keepAlerts, mustAsk, shouldAsk } from "./alerts";
import { Attendance, Reports } from "./Reports";
import { Notices } from "./Notices";
import { Support, SupportLogs, SupportUsers } from "./Support";
import { EASE_OUT } from "./motion";
import { EventReports, Offerings, Overview, ReportView, Reviews } from "./Overview";
import { MemberPage, People } from "./People";
import { ReportFlow, ShortLink } from "./ReportFlow";
import { SettingsPage } from "./Settings";
import { SignedOut, SignIn } from "./SignIn";
import { AskPasskey, shouldAskPasskey } from "./passkeys";
import { can, closeToast, go, signOut, toast, useRoute, useStore, useSync, type Bundle } from "./store";
import { UnitPage } from "./Units";
import { ServicePage, WeekPage, Weeks } from "./Weeks";
import { cx, Empty, List, Page, Row, Section, Tile } from "./ui";

type Item = { to: string; label: string; icon: LucideIcon; count?: number; /** Shown under it at the side while it is open. On a phone they are buttons on the page itself. */ subs?: { to: string; label: string }[] };
function itemsFor(b: Bundle): Item[] {
  const p = new Set(b.me.perms), c = b.counts;
  if (b.me.kind === "leader") {
    const above = b.units.some((u) => u.hasBelow), below = above || b.units.some((u) => !u.holdsMembers); // a new fellowship has no cells yet, and must be able to add the first
    const own = { to: "units", label: below ? "Units" : "My cell", icon: Network };
    return [
      { to: "", label: "Home", icon: House }, { to: "people", label: "People", icon: Users },
      ...(below ? [own, ...(above ? [{ to: "overview", label: "Overview", icon: ChartNoAxesColumn }] : []), { to: "fees", label: "Fees", icon: ReceiptText }] : [{ to: "fees", label: "Fees", icon: ReceiptText }]),
    ];
  }
  return ([
    [{ to: "", label: "Overview", icon: ChartNoAxesColumn }, true], [{ to: "weeks", label: "Weeks", icon: CalendarDays }, true],
    [{ to: "reports", label: "Reports", icon: FileText, subs: b.meetings?.map((l) => ({ to: `reports/${l.id}`, label: l.name })) }, Boolean(b.meetings?.length)],
    [{ to: "attendance", label: "Attendance", icon: ListChecks, subs: [{ to: "attendance/overview", label: "Overview" }, { to: "attendance/services", label: "Services" }] }, true],
    [{ to: "people", label: "People", icon: Users, count: c?.people }, p.has("view.contacts")], [{ to: "units", label: "Units", icon: Network, count: c?.units }, true],
    [{ to: "offerings", label: "Offerings", icon: HandCoins, count: c?.offerings }, p.has("view.money")], [{ to: "fees", label: "Fees", icon: ReceiptText }, p.has("view.money")], [{ to: "reviews", label: "Reviews", icon: ClipboardCheck, count: c?.reviews }, true],
    [{ to: "accounts", label: "Accounts", icon: UserCog }, p.has("accounts.manage")], [{ to: "history", label: "History", icon: History }, p.has("accounts.manage")], [{ to: "settings", label: "Settings", icon: Settings }, !b.me.scope],
  ] as [Item, boolean][]).filter((x) => x[1]).map((x) => x[0]);
}
const SUPPORT: Item[] = [{ to: "support", label: "Support", icon: LifeBuoy }, { to: "users", label: "Users", icon: UsersRound }, { to: "logs", label: "Logs", icon: ScrollText }];

export function App() {
  return <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user"><Shell /><Toast /><Banner /></MotionConfig></LazyMotion>;
}

/** Slides up above the bottom bar and goes back the same way. */
function Toast() {
  const { toast: t } = useStore();
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-50 grid justify-items-center md:right-6 md:bottom-6 md:left-auto">
      <AnimatePresence>
        {t && <m.div key={t.id} initial={{ opacity: 0, transform: "translateY(24px)" }} animate={{ opacity: 1, transform: "translateY(0px)" }} exit={{ opacity: 0, transform: "translateY(24px)", transition: { duration: 0.18, ease: EASE_OUT } }} transition={{ duration: 0.32, ease: EASE_OUT }}
          className="pointer-events-auto col-start-1 row-start-1 flex min-h-16 w-full max-w-[420px] items-center gap-3 rounded-2xl border border-line bg-card py-2 pr-2 pl-3.5 shadow-[0_10px_30px_rgb(27_18_18/0.14)] md:w-[360px]">
          <Tile icon={t.bad ? CircleAlert : CircleCheck} hue={t.bad ? "wine" : "green"} />
          <p className="min-w-0 flex-1 text-[15px] leading-[1.4] font-medium break-words">{t.text}{t.sub && <span className="sub block font-normal">{t.sub}</span>}</p>
          {t.to && <a className="link px-3" href={`#/${t.to[1]}`} onClick={closeToast}>{t.to[0]}</a>}
          {!t.to && <button type="button" className="btn btn-icon" aria-label="Close message" onClick={closeToast}><X size={20} strokeWidth={1.75} aria-hidden /></button>}
        </m.div>}
      </AnimatePresence>
    </div>
  );
}

function Shell() {
  useSync();
  const s = useStore();
  const route = useRoute();
  const [, again] = useState(0);
  useEffect(() => { if (s.phase === "out") document.title = "Sign in · Docket"; }, [s.phase]);
  // Opening the app: let the flip land on the mark once, and play it again for as long as loading takes.
  const [turn, setTurn] = useState(0);
  // Somebody who said yes before stays reachable, whatever changed on the phone or the server.
  const key = s.fresh && s.phase === "in" ? s.bundle?.pushKey : null, me = s.bundle?.me.id;
  useEffect(() => { if (key && me && alertsHere(key) === "on") void keepAlerts(key).catch(() => {}); }, [key, me]);
  // Asked once for each sign-in or visit, never in the middle of a report.
  const home = useMemo(() => s.phase === "in" && Boolean(me) && needsHome(), [s.phase, me]);
  const opening = s.phase === "loading" || turn === 0;
  useEffect(() => { if (!opening) return; const t = setTimeout(() => setTurn((n) => n + 1), turn || !matchMedia("(prefers-reduced-motion: reduce)").matches ? FLIP_MS + (turn ? 700 : 0) : 0); return () => clearTimeout(t); }, [opening, turn]);
  if (opening) return <div className="flex min-h-dvh flex-col items-center overflow-hidden bg-page" role="status"><div className="flex flex-1 flex-col items-center justify-center gap-5"><MarkFlip key={turn} size={84} /><p className="text-[20px] font-semibold tracking-[-0.015em]">Docket</p></div><Sheets at="open" className="max-w-[620px]" /><span className="sr-only">Opening…</span></div>;
  if (s.phase === "out" || !s.bundle) return s.ended ? <SignedOut /> : <SignIn />;
  if (home) return <HomeScreen />;
  if (firstSteps(s.bundle)) return <FirstSteps onEnd={() => again((n) => n + 1)} />;
  if (mustAsk(s.bundle.pushKey)) return <AskAlerts must onEnd={() => again((n) => n + 1)} />;
  if (!route.length && s.fresh && shouldAskPasskey(s.bundle.me.askPasskey)) return <AskPasskey onEnd={() => again((n) => n + 1)} />;
  if (!route.length && s.fresh && shouldAsk(s.bundle.pushKey)) return <AskAlerts onEnd={() => again((n) => n + 1)} />;
  const items = itemsFor(s.bundle), support = can("support.view") ? SUPPORT : [];
  const leader = s.bundle.me.kind === "leader";
  const here = route[0] ?? "";
  const section = { report: "", r: "", event: leader ? "overview" : route[2] ? "" : "attendance", view: leader ? "overview" : "reports", overview: leader ? "overview" : "", unit: "units", service: "weeks", week: "weeks", member: "people" }[here] ?? here;
  const small = items.length > 3 ? items.slice(0, 2) : items;
  const tabs = [...small, ...(small.length < items.length ? [{ to: "more", label: "More", icon: Ellipsis }] : [])];
  const found = small.findIndex((i) => i.to === section);
  const tab = found >= 0 ? found : ["notices", "me"].includes(section) ? -1 : tabs.length - 1;
  const flat = items.flatMap((i) => [i, ...(i.to === section ? i.subs ?? [] : []).map((x) => ({ ...x, icon: null }))]), subs = items.find((i) => i.to === section)?.subs;
  const at = !subs ? section : here === "view" ? section : here === "event" ? "attendance/services" : subs.find((x) => x.to === route.slice(0, 2).join("/"))?.to ?? subs[0]?.to ?? section;
  const side = flat.findIndex((i) => i.to === at);
  const help = support.findIndex((i) => i.to === section);
  const link = (i: Omit<Item, "icon"> & { icon: LucideIcon | null }) => { const on = at === i.to; return <a key={i.to} href={`#/${i.to}`} aria-current={on ? "page" : undefined} className={cx("relative flex h-11 items-center gap-3 rounded-[10px] px-3 text-[15px] transition-colors duration-200", on ? "font-medium text-strong" : "hover:bg-soft")}>{i.icon ? <i.icon size={18} strokeWidth={1.75} aria-hidden /> : <span aria-hidden className="w-[18px]" />}<span className="flex-1">{i.label}</span>{Boolean(i.count) && <span className={cx("text-[14px] tabular-nums", !on && "text-mute")}>{i.count}</span>}</a>; };
  const adds = leader ? s.bundle.units.some((u) => u.cells.length) : can("people.manage");
  // A screen with its own button at the bottom doesn't share that place with the bar.
  const bar = !["report", "r", "member", "service"].includes(here);
  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[232px_minmax(0,1fr)] md:gap-2 md:p-2 lg:grid-cols-[247px_minmax(0,1fr)]">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }} className="btn btn-main !fixed top-2 left-2 z-50 -translate-y-20 focus:translate-y-0">Skip to content</a>
      <div className="sticky top-2 hidden h-[calc(100dvh-16px)] flex-col overflow-hidden rounded-2xl border border-line bg-card md:flex">
        <div className="flex h-[70px] shrink-0 items-center gap-3 border-b border-line px-4"><Mark size={34} /><p className="min-w-0 text-[15px] leading-[1.3] font-semibold">Docket<span className="sub block text-[13px] font-normal">The Airport City Church</span></p></div>
        {items.some((i) => i.to === "people") && <form role="search" className="relative shrink-0 border-b border-line p-2" onSubmit={(e) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get("q") ?? "").trim(); if (q) go(`people/q/${encodeURIComponent(q)}`); }}>
          <Search size={18} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2" /><input name="q" type="search" aria-label="Search people" placeholder="Search" autoComplete="off" className="min-h-11 w-full rounded-[10px] bg-transparent pr-3 pl-10 text-[15px] placeholder:text-mute focus:bg-soft" /></form>}
        <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto p-2">
          <div className="relative flex flex-col">
            <span aria-hidden className="slide absolute inset-x-0 top-0 h-11 rounded-[10px] bg-tint" style={{ transform: `translateY(${Math.max(0, side) * 100}%)`, opacity: side < 0 ? 0 : 1 }} />
            {flat.map(link)}
          </div>
          {support.length > 0 && <div className="mt-2 border-t border-line pt-3"><p className="px-3 pb-1.5 text-[14px] font-medium text-mute">For support only</p><div className="relative flex flex-col"><span aria-hidden className="slide absolute inset-x-0 top-0 h-11 rounded-[10px] bg-tint" style={{ transform: `translateY(${Math.max(0, help) * 100}%)`, opacity: help < 0 ? 0 : 1 }} />{support.map(link)}</div></div>}
        </nav>
        <a href="#/me" className="flex min-h-[68px] shrink-0 items-center gap-3 border-t border-line px-4 hover:bg-soft" aria-current={section === "me" ? "page" : undefined}><Avatar name={s.bundle.me.name} size={36} /><span className="min-w-0 flex-1 text-[15px] leading-[1.35] font-medium"><span className="block truncate">{s.bundle.me.name}</span><span className="block truncate text-[13px] font-normal text-mute">{leader ? s.bundle.units[0]?.name : s.bundle.me.role}</span></span></a>
      </div>
      <main id="main" tabIndex={-1} className="flex min-w-0 flex-col bg-card outline-none md:rounded-2xl md:border md:border-line md:[overflow:clip]"><Screen route={route} b={s.bundle} items={items} rest={items.slice(small.length)} support={support} /></main>
      {bar && <div className="pointer-events-none fixed inset-x-4 bottom-[calc(18px+env(safe-area-inset-bottom))] z-40 flex items-center justify-center gap-2.5 md:hidden">
        <nav aria-label="Main" className="pointer-events-auto relative grid min-w-0 flex-1 rounded-full border border-line bg-card p-[5px] shadow-[0_6px_20px_rgb(27_18_18/0.08)]" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          <span aria-hidden className="slide absolute inset-y-[5px] left-[5px] rounded-full bg-tint" style={{ width: `calc((100% - 10px) / ${tabs.length})`, transform: `translateX(${Math.max(0, tab) * 100}%)`, opacity: tab < 0 ? 0 : 1 }} />
          {tabs.map((i, n) => { const on = n === tab; return <a key={i.to} href={`#/${i.to}`} aria-current={on ? "page" : undefined} className={cx("press relative flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-full text-[14px]", on ? "font-semibold text-strong" : "text-mute")}><i.icon size={19} strokeWidth={1.75} aria-hidden className="shrink-0" />{i.label}</a>; })}
        </nav>
        {adds && <a href="#/member/new" aria-label="Add a person" className="press pointer-events-auto grid size-[60px] shrink-0 place-items-center rounded-full bg-primary text-white shadow-[0_6px_20px_rgb(27_18_18/0.14)]"><Plus size={24} strokeWidth={2} aria-hidden /></a>}
      </div>}
    </div>
  );
}

function Screen({ route: [a, b, c, d], b: bundle, items, rest, support }: { route: string[]; b: Bundle; items: Item[]; rest: Item[]; support: Item[] }) {
  const leader = bundle.me.kind === "leader";
  switch (a ?? "") {
    case "": return leader ? <Home /> : <Overview key="root" />;
    case "report": return <ReportFlow key={b} id={b} step={c} />;
    case "r": return <ShortLink start={b ?? ""} />;
    case "notices": return <Notices />;
    case "me": return <Me />;
    case "overview": return <Overview key={b ?? "own"} unit={b} />;
    case "event": return <EventReports key={`${b}${c}`} id={b} unit={c} />;
    case "view": return <ReportView key={b} id={b} />;
    case "people": return <People key={`${b ?? "all"}${c ?? ""}`} incomplete={b === "incomplete"} find={b === "q" ? c : ""} start={b === "q" ? undefined : c} />;
    case "member": return <MemberPage key={b} id={b} edit={c === "edit"} />;
    case "units": return <UnitPage key="top" />;
    case "unit": return <UnitPage key={b} id={b} start={c === "new" ? d : undefined} />;
    case "weeks": return <Weeks />;
    case "week": return <WeekPage key={b} id={b} />;
    case "service": return <ServicePage key={`${b}${c}`} weekId={b} id={c} />;
    case "reports": if (!leader) return <Reports key={b} level={b} />; break;
    case "attendance": if (!leader) return <Attendance tab={b === "services" ? "services" : "overview"} />; break;
    case "reviews": return <Reviews />;
    case "offerings": return <Offerings />;
    case "fees": return b ? <UnitFees key={b} id={b} /> : leader && bundle.units.length === 1 && !bundle.units[0].hasBelow ? <UnitFees id={bundle.units[0].id} top /> : <FeesPage />;
    case "settings": return <SettingsPage />;
    case "accounts": return <Accounts />;
    case "history": return <HistoryPage />;
    case "support": case "users": case "logs": if (support.length) return a === "support" ? <Support /> : a === "users" ? <SupportUsers key={b} want={b} /> : <SupportLogs key={b} want={b} />; break;
    case "more": return <Page title="More" quiet><List>{(rest.length ? rest : items).map((i) => <Row key={i.to} href={i.to} icon={i.icon} title={i.label} />)}</List>{support.length > 0 && <Section title="For support only"><List>{support.map((i) => <Row key={i.to} href={i.to} icon={i.icon} hue="violet" title={i.label} />)}</List></Section>}<SignOut /></Page>;
  }
  return <Page title="Page not found" back=""><Empty art icon={MapPinOff} hue="yellow" title="Page not found"><p>Go back to Home.</p><a className="btn btn-main" href="#/">Go to Home</a></Empty></Page>;
}
export function SignOut() {
  return <button className="btn btn-line self-start max-sm:w-full" onClick={() => signOut().catch((e) => toast(e.message, true))}><LogOut size={18} strokeWidth={1.75} aria-hidden />Sign out</button>;
}
