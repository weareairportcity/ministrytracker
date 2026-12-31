"use client";
import { Bell, CalendarDays, ChartNoAxesColumn, ClipboardCheck, Ellipsis, HandCoins, History, House, Network, ReceiptText, Settings, UserCog, Users, WifiOff, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { Accounts, HistoryPage } from "./Accounts";
import { FeesPage, UnitFees } from "./Fees";
import { Home, Notices } from "./Home";
import { EventReports, Offerings, Overview, ReportView, Reviews } from "./Overview";
import { MemberPage, People } from "./People";
import { ReportFlow } from "./ReportFlow";
import { SettingsPage } from "./Settings";
import { NewPassword, SignIn } from "./SignIn";
import { signOut, toast, useRoute, useStore, useSync, type Bundle } from "./store";
import { UnitPage } from "./Units";
import { ServicePage, WeekPage, Weeks } from "./Weeks";
import { cx, Empty, List, Page, Row } from "./ui";

type Item = { to: string; label: string; icon: LucideIcon };
function itemsFor(b: Bundle): Item[] {
  const p = new Set(b.me.perms);
  if (b.me.kind === "leader") return [
    { to: "", label: "Home", icon: House }, { to: "people", label: "People", icon: Users },
    ...(b.units.some((u) => u.hasBelow) ? [{ to: "overview", label: "Overview", icon: ChartNoAxesColumn }] : []),
    { to: "units", label: "Units", icon: Network }, { to: "fees", label: "Fees", icon: ReceiptText },
  ];
  return ([
    [{ to: "", label: "Overview", icon: ChartNoAxesColumn }, true], [{ to: "weeks", label: "Weeks", icon: CalendarDays }, true], [{ to: "units", label: "Units", icon: Network }, true],
    [{ to: "people", label: "People", icon: Users }, p.has("view.contacts")], [{ to: "reviews", label: "Reviews", icon: ClipboardCheck }, true], [{ to: "offerings", label: "Offerings", icon: HandCoins }, true],
    [{ to: "fees", label: "Fees", icon: ReceiptText }, true], [{ to: "settings", label: "Settings", icon: Settings }, true], [{ to: "accounts", label: "Accounts", icon: UserCog }, p.has("accounts.manage")], [{ to: "history", label: "History", icon: History }, p.has("accounts.manage")],
  ] as [Item, boolean][]).filter((x) => x[1]).map((x) => x[0]);
}

export function App() {
  useSync();
  const s = useStore();
  const route = useRoute();
  useEffect(() => { if (s.phase === "out") document.title = "Sign in · Ministry Tracker"; }, [s.phase]);
  if (s.phase === "loading") return <div className="grid min-h-dvh place-items-center" role="status"><span className="text-muted">Opening…</span></div>;
  if (s.phase === "out" || !s.bundle) return <SignIn />;
  if (s.bundle.me.mustChange) return <NewPassword />;
  const items = itemsFor(s.bundle);
  const small = items.length > 5 ? items.slice(0, 4) : items;
  const here = route[0] ?? "";
  const section = { report: "", event: s.bundle.me.kind === "leader" ? "overview" : "", view: s.bundle.me.kind === "leader" ? "overview" : "", overview: s.bundle.me.kind === "leader" ? "overview" : "", unit: "units", service: "weeks", week: "weeks", member: "people" }[here] ?? here;
  const unread = s.bundle.notifications.filter((n) => !n.read_at).length;
  const waiting = s.outbox.filter((o) => o.owner === s.bundle!.me.id).length;
  return (
    <div className="md:grid md:grid-cols-[232px_1fr]">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }} className="btn btn-main fixed top-2 left-2 z-50 -translate-y-20 focus:translate-y-0">Skip to content</a>
      <nav aria-label="Main" className="sticky top-0 hidden h-dvh flex-col gap-1 overflow-y-auto bg-surface p-4 md:flex">
        <p className="px-3 pt-2 pb-5 text-[16px] font-semibold tracking-[-0.3px]">Ministry Tracker</p>
        {items.map((i) => <a key={i.to} href={`#/${i.to}`} aria-current={section === i.to ? "page" : undefined} className={cx("flex min-h-10 items-center gap-3 rounded-control px-3 font-medium transition-colors duration-150", section === i.to ? "bg-ink-soft text-surface" : "text-muted hover:bg-canvas hover:text-ink")}><i.icon size={18} strokeWidth={1.75} aria-hidden />{i.label}</a>)}
        <div className="mt-auto px-3 pt-6"><p className="font-medium">{s.bundle.me.name}</p><p className="text-muted">{s.bundle.me.kind === "leader" ? s.bundle.units[0]?.name : s.bundle.me.role}</p></div>
      </nav>
      <div className="min-w-0">
        <div className="sticky top-0 z-40 flex min-h-14 items-center justify-between gap-3 bg-canvas/95 px-4 pt-[env(safe-area-inset-top)] md:px-8">
          <p className="flex min-w-0 items-center gap-2 text-muted" role="status">
            {!s.online ? <><WifiOff size={16} aria-hidden />Offline{waiting ? `. ${waiting} not sent` : ""}</> : waiting ? `${waiting} ${s.sending ? "sending" : "not sent yet"}` : <span className="truncate md:hidden">{s.bundle.me.kind === "leader" ? s.bundle.units[0]?.name : "Ministry Tracker"}</span>}
          </p>
          <a href="#/notices" aria-label={unread ? `Notices, ${unread} new` : "Notices"} className="relative grid size-11 place-items-center rounded-control hover:bg-hairline/60"><Bell size={20} strokeWidth={1.75} aria-hidden />{unread > 0 && <span className="absolute top-1.5 right-1 min-w-4.5 rounded-full bg-ink px-1 text-center text-[11px] leading-4.5 font-medium text-surface tabular-nums">{unread > 9 ? "9+" : unread}</span>}</a>
        </div>
        <main id="main" tabIndex={-1} className="px-4 pt-1 pb-[calc(96px+env(safe-area-inset-bottom))] outline-none md:px-8 md:pb-12"><Screen route={route} b={s.bundle} items={items} /></main>
      </div>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-hairline bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">
        {[...small, ...(small.length < items.length ? [{ to: "more", label: "More", icon: Ellipsis }] : [])].map((i) => {
          const on = section === i.to || (i.to === "more" && !small.some((x) => x.to === section));
          return <a key={i.to} href={`#/${i.to}`} aria-current={on ? "page" : undefined} className={cx("flex min-h-16 flex-1 flex-col items-center justify-center gap-1 text-[12px] font-medium", on ? "text-ink" : "text-muted")}><span className={cx("grid h-7 w-12 place-items-center rounded-control transition-colors duration-150", on && "bg-ink text-surface")}><i.icon size={18} strokeWidth={1.75} aria-hidden /></span>{i.label}</a>;
        })}
      </nav>
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 top-[calc(8px+env(safe-area-inset-top))] z-50 flex justify-center">{s.toast && <p key={s.toast.id} className="rounded-control bg-ink px-4 py-2.5 font-medium text-surface">{s.toast.text}</p>}</div>
    </div>
  );
}

function Screen({ route: [a, b, c], b: bundle, items }: { route: string[]; b: Bundle; items: Item[] }) {
  const leader = bundle.me.kind === "leader";
  switch (a ?? "") {
    case "": return leader ? <Home /> : <Overview key="root" />;
    case "report": return <ReportFlow key={b} id={b} step={c} />;
    case "notices": return <Notices />;
    case "overview": return <Overview key={b ?? "own"} unit={b} />;
    case "event": return <EventReports key={`${b}${c}`} id={b} unit={c} />;
    case "view": return <ReportView key={b} id={b} />;
    case "people": return <People key={b ?? "all"} incomplete={b === "incomplete"} />;
    case "member": return <MemberPage key={b} id={b} />;
    case "units": return <UnitPage key="top" />;
    case "unit": return <UnitPage key={b} id={b} />;
    case "weeks": return <Weeks />;
    case "week": return <WeekPage key={b} id={b} />;
    case "service": return <ServicePage key={`${b}${c}`} weekId={b} id={c} />;
    case "reviews": return <Reviews />;
    case "offerings": return <Offerings />;
    case "fees": return b ? <UnitFees key={b} id={b} /> : leader && bundle.units.length === 1 && !bundle.units[0].hasBelow ? <UnitFees id={bundle.units[0].id} top /> : <FeesPage />;
    case "settings": return <SettingsPage />;
    case "accounts": return <Accounts />;
    case "history": return <HistoryPage />;
    case "more": return <More items={items} />;
    default: return <Page title="Page not found" back=""><Empty title="There is nothing here"><p>The link may be old.</p></Empty></Page>;
  }
}
function More({ items }: { items: Item[] }) {
  const { bundle } = useStore();
  return <Page title="More" lead={`Signed in as ${bundle!.me.name}`}><List>{items.slice(4).map((i) => <Row key={i.to} href={i.to} title={<span className="flex items-center gap-3"><i.icon size={18} strokeWidth={1.75} aria-hidden />{i.label}</span>} />)}</List><SignOut /></Page>;
}
export function SignOut() {
  return <button className="btn btn-line self-start" onClick={() => signOut().catch((e) => toast(e.message))}>Sign out</button>;
}
