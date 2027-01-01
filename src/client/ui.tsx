"use client";
import { ArrowLeft, Bell, Check as CheckIcon, ChevronRight, CircleAlert, CloudUpload, Copy, Eye, EyeOff, Info, LoaderCircle, RefreshCw, RotateCcw, Search, WifiOff, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Gather, Logo, Mark, MarkWait, Sheets } from "./art";
import { Avatar } from "./avatars";
import { usePresence } from "./motion";
import { toast, useStore, type ApiError } from "./store";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
/** Joins the parts of a small line, leaving out what is missing. */
export const line = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(", ");

export type Hue = "main" | "teal" | "violet" | "green" | "yellow" | "wine";
const PALE: Record<Hue, string> = { main: "#fff0e8", teal: "#def5f2", violet: "#f0edfe", green: "#e4f5e6", yellow: "#fff6d9", wine: "#fbecf1" };
/** A white icon on a small coloured square. */
export const Tile = ({ icon: Icon, hue = "main", size = 34 }: { icon: LucideIcon; hue?: Hue; size?: number }) => <span aria-hidden className="grid shrink-0 place-items-center text-white" style={{ width: size, height: size, borderRadius: size > 30 ? 9 : 7, background: `var(--color-${hue})` }}><Icon size={Math.round(size * 0.6)} strokeWidth={2.25} /></span>;

/** Names the tab and moves the reader to the top of a new screen. */
function useTop(title: string) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = `${title} · Docket`; scrollTo(0, 0); h.current?.focus({ preventScroll: true }); }, [title]);
  return h;
}

/** Says when there is no signal, or when something is still going out. */
function Signal() {
  const { online, sending, outbox, bundle } = useStore();
  const waiting = outbox.filter((o) => o.owner === bundle?.me.id && !o.sent).length;
  if (online && !waiting) return <div role="status" />;
  const Icon = online ? CloudUpload : WifiOff;
  return <div role="status" className="pop flex min-h-10 items-center justify-center gap-2 bg-[#fff6d9] px-4 py-2 text-center text-[14px] font-medium text-[#765400]"><Icon size={18} strokeWidth={1.75} aria-hidden className="shrink-0" />{!online ? "No signal. You can still take attendance." : sending ? "Sending your report." : "1 report will send when you have signal."}</div>;
}
function Notices() {
  const unread = useStore().bundle?.notifications.filter((n) => !n.read_at).length ?? 0;
  return <a href="#/notices" aria-label={unread ? `Notices, ${unread} new` : "Notices"} className="btn-icon press relative grid place-items-center"><Bell key={unread} size={20} strokeWidth={1.75} aria-hidden className={cx(unread > 0 && "swing")} />{unread > 0 && <span className="pop absolute top-0.5 right-0 min-w-[18px] rounded-full bg-danger px-1 text-center text-[12px] leading-[18px] font-semibold text-white">{unread > 9 ? "9+" : unread}</span>}</a>;
}

type PageProps = { title: string; bar?: string; crumb?: string; back?: string; over?: ReactNode; lead?: ReactNode; face?: ReactNode; action?: ReactNode; right?: ReactNode; foot?: ReactNode; tight?: boolean; quiet?: boolean; children?: ReactNode };
/** `bar` is the small name at the top of a phone. `foot` stays at the bottom, within reach of a thumb. `quiet` hides the heading from the eye when the bar already says it. */
export function Page({ title, bar, crumb = "Church", back, over, lead, face, action, right, foot, tight, quiet, children }: PageProps) {
  const h = useTop(title);
  const { bundle } = useStore();
  const head = <h1 ref={h} tabIndex={-1} className={cx("min-w-0 break-words outline-none", quiet && "sr-only")}>{title}</h1>;
  return (
    <div className="flex min-h-dvh flex-1 flex-col md:min-h-0">
      <div className="sticky top-0 z-40 bg-card pt-[env(safe-area-inset-top)] md:static">
        <div className={cx("flex h-[60px] items-center gap-1 border-b border-line pr-2.5 md:h-14 md:pr-3 md:pl-6", back === undefined ? "pl-5" : "pl-2")}>
          {back !== undefined && <a href={`#/${back}`} aria-label="Back" className="btn-icon press grid place-items-center md:-ml-3"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden /></a>}
          <span className={cx("grid shrink-0 md:hidden", back === undefined ? "mr-1.5" : "mr-1 ml-0.5")}><Mark size={26} /></span>
          <p className="min-w-0 flex-1 truncate font-medium md:hidden">{bar ?? title}</p>
          <p className="hidden min-w-0 flex-1 truncate text-[15px] text-mute md:block">{crumb} <span aria-hidden className="px-1">/</span> <span className="font-medium text-ink">{bar ?? title}</span></p>
          {right}
          {back === undefined && <><Notices /><a href="#/me" aria-label="My profile" className="press ml-1 rounded-full md:hidden"><Avatar name={bundle?.me.name ?? ""} size={34} /></a></>}
        </div>
        <Signal />
      </div>
      <div className={cx("in flex w-full flex-1 flex-col px-4 md:px-6", tight ? "gap-3.5 pt-3.5" : "gap-4 pt-5 md:gap-5 md:pt-6", foot ? "pb-4" : "pb-[calc(110px+env(safe-area-inset-bottom))] md:pb-8")}>
        {(!quiet || over || lead || action) ? <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-4">{face}<div className="min-w-0">{over && <p className="sub mb-0.5">{over}</p>}{head}{lead && <div className="lead mt-1.5">{lead}</div>}</div></div>
          {action && <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>.btn]:flex-1">{action}</div>}
        </header> : head}
        {children}
      </div>
      {foot && <div className="sticky bottom-0 z-30 bg-card px-4 pt-2 pb-[calc(20px+env(safe-area-inset-bottom))] md:px-6">{foot}</div>}
    </div>
  );
}

/**
 * The big moments: sign in, all set, sent, nothing here. Docket's logo and report sheets on a soft grey, and a white
 * panel over them. `split` puts the two side by side on a wide screen.
 */
export function Moment({ title, sub, icon: Icon, hue = "main", names, low, back, nav, split, children, foot }: { title: string; sub?: ReactNode; icon?: LucideIcon; hue?: Hue; names?: string[]; low?: boolean; back?: () => void; nav?: boolean; split?: boolean; children?: ReactNode; foot?: ReactNode }) {
  const h = useTop(title);
  const { bundle } = useStore();
  const Box = split || !bundle ? "main" : "div"; // the signed-in screens already stand inside a <main>
  return (
    <Box id={split ? "main" : undefined} className={cx("flex min-h-dvh flex-1 flex-col bg-page", split ? "md:grid md:grid-cols-2 md:gap-2 md:p-2" : "md:min-h-0 md:items-center md:justify-center md:bg-card md:p-6")}>
      <div className={cx("relative flex flex-1 flex-col overflow-hidden", split ? "md:hidden" : "md:w-full md:max-w-[440px] md:flex-none md:rounded-t-[28px] md:bg-page")}>
        {back && <button type="button" onClick={back} aria-label="Back" className="press absolute top-[calc(16px+env(safe-area-inset-top))] left-4 z-10 grid size-11 place-items-center rounded-full bg-card"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden /></button>}
        {names ? <div className="flex flex-1 flex-col items-center justify-center gap-4 pt-[calc(20px+env(safe-area-inset-top))] pb-14"><Logo height={26} className="logo-in" /><Gather names={names} /></div>
          : <><div className="grid min-h-28 flex-1 place-items-center pt-[calc(20px+env(safe-area-inset-top))] pb-1"><Logo height={low ? 34 : 40} className="logo-in" /></div><Sheets at={low ? "low" : "tall"} /></>}
      </div>
      <div className={cx("moment-sheet relative -mt-11 flex flex-col gap-5 rounded-t-[40px] bg-card px-6 pt-3 shadow-[0_-8px_28px_rgb(60_20_20/0.07)]", nav ? "pb-[calc(100px+env(safe-area-inset-bottom))]" : "pb-[calc(20px+env(safe-area-inset-bottom))]",
        split ? "md:mt-0 md:items-center md:justify-center md:rounded-2xl md:shadow-none" : "md:w-full md:max-w-[440px] md:rounded-[28px] md:border md:border-line md:pb-6 md:shadow-none")}>
        <span aria-hidden className="mb-1 h-1 w-[42px] shrink-0 self-center rounded bg-control md:hidden" />
        <div className={cx("flex flex-col gap-5", split && "md:w-full md:max-w-[350px]")}>
          <div className="flex flex-col items-center gap-3.5 text-center md:pt-3">
            {Icon && <span aria-hidden className="pop grid size-[54px] place-items-center rounded-2xl border border-line bg-card shadow-[0_6px_14px_rgb(27_18_18/0.1)]" style={{ color: `var(--color-${hue})` }}><Icon size={26} strokeWidth={2.25} /></span>}
            <div><h1 ref={h} tabIndex={-1} className="outline-none">{title}</h1>{sub && <div className="lead mt-1.5">{sub}</div>}</div>
          </div>
          {children}
          {foot && <div className={cx("-mx-6 flex flex-col gap-1 border-t border-line px-6 pt-5", split && "md:mx-0 md:border-0 md:px-0 md:pt-0")}>{foot}</div>}
        </div>
      </div>
      {split && <div className="hidden flex-col justify-between overflow-hidden md:flex" aria-hidden><div className="flex flex-col gap-10 px-10 pt-8"><Logo height={44} className="logo-in" /><p className="max-w-[420px] text-[44px] leading-[1.1] font-semibold tracking-[-0.03em]">See who came to church.</p></div><Sheets at="side" /></div>}
    </Box>
  );
}

/** One white card with a name at the top. Cards inside it lose their own edge. */
export function Section({ title, hint, count, action, children }: { title: string; hint?: ReactNode; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="flex min-h-[60px] items-center justify-between gap-3 border-b border-line px-[18px] py-2"><div className="min-w-0"><h2 className="flex items-center gap-2 break-words">{title}{count !== undefined && <span className="code">{count}</span>}</h2>{hint && <div className="sub mt-0.5">{hint}</div>}</div>{action}</div>
      <div className="[&_.card]:rounded-none [&_.card]:border-0">{children}</div>
    </section>
  );
}
export const List = ({ children }: { children: ReactNode }) => <div className="card rows">{children}</div>;
/** A grey line of advice. */
export const Tip = ({ icon = Info, hue = "main", children, end }: { icon?: LucideIcon; hue?: Hue; children: ReactNode; end?: ReactNode }) => <div className="flex items-center gap-3 rounded-2xl bg-soft px-[18px] py-3.5"><Tile icon={icon} hue={hue} size={32} /><div className="min-w-0 flex-1 text-[15px]">{children}</div>{end}</div>;

export function Row({ href, onClick, icon, hue, lead, title, sub, end }: { href?: string; onClick?: () => void; icon?: LucideIcon; hue?: Hue; lead?: ReactNode; title: ReactNode; sub?: ReactNode; end?: ReactNode }) {
  const inner = (<>
    {lead ?? (icon && <Tile icon={icon} hue={hue} />)}
    <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="leading-[1.4] font-medium break-words">{title}</span>{sub && <span className="sub break-words">{sub}</span>}</span>
    {end}
    {(href || onClick) && !end && <ChevronRight size={18} strokeWidth={1.75} className="shrink-0 text-mute" aria-hidden />}
  </>);
  if (href !== undefined) return <a className="row" href={`#/${href}`}>{inner}</a>;
  if (onClick) return <button type="button" className="row" onClick={onClick}>{inner}</button>;
  return <div className="row">{inner}</div>;
}
/** Done, and still to do. */
export const Tick = ({ size = 28 }: { size?: number }) => <span aria-hidden className="pop draw grid shrink-0 place-items-center rounded-full bg-primary" style={{ width: size, height: size }}><CheckIcon size={size * 0.6} color="#fff" strokeWidth={3} /></span>;
export const Hole = ({ size = 28 }: { size?: number }) => <span aria-hidden className="shrink-0 rounded-full border-2 border-ring" style={{ width: size, height: size }} />;
export const Find = ({ label, value, onChange, placeholder = "Name, phone or ID" }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) => <div className="relative"><Search size={18} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-[13px] -translate-y-1/2 text-mute" aria-hidden /><input className="field !min-h-11 !py-1.5 !pl-10" type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></div>;
export const CopyId = ({ code }: { code: string }) => <button type="button" aria-label={`Copy ID ${code}`} onClick={() => void navigator.clipboard.writeText(code).then(() => toast("ID copied"), () => toast("Couldn't copy it", true))} className="press flex min-h-[52px] w-full items-center justify-between rounded-2xl bg-soft px-[18px] font-semibold tabular-nums"><span>{code}</span><Copy size={18} strokeWidth={1.75} className="text-mute" aria-hidden /></button>;
/** A label with its value on the right. */
export const Fact = ({ label, children }: { label: ReactNode; children: ReactNode }) => <div className="flex min-h-[50px] items-center justify-between gap-3 px-[18px] py-2 text-[15px]"><span className="text-mute">{label}</span><span className="flex flex-wrap items-center justify-end gap-2 text-right font-medium break-words tabular-nums">{children}</span></div>;

export type Tone = "soft" | "info" | "good" | "warn" | "bad";
// The pale pill, its words, and the solid round icon.
const TONE: Record<Tone, [string, string, string]> = { soft: ["#efeaea", "#54494a", ""], info: ["#ffe3d5", "#8f2e00", "#c23f00"], good: ["#d5f2df", "#0b4f28", "#14824a"], warn: ["#ffefb5", "#5c4100", "#8a6200"], bad: ["#fbdde6", "#741030", "#a61b4b"] };
const SIGN = { tick: "M7 10.3l2.2 2.3 4-4.8", clock: "M10 6.4V10l2.3 1.5", bang: "M10 6v4.6M10 13.6v.1", minus: "M6.8 10h6.4", plus: "M10 6.8v6.4M6.8 10h6.4", star: "M10 6.2l1.2 2.5 2.7.3-2 1.9.5 2.7-2.4-1.3-2.4 1.3.5-2.7-2-1.9 2.7-.3Z", x: "M7.6 7.6l4.8 4.8M12.4 7.6l-4.8 4.8" };
const USUAL = { soft: "minus", info: "clock", good: "tick", warn: "clock", bad: "bang" } as const;
export const Badge = ({ tone = "soft", sign = USUAL[tone], children }: { tone?: Tone; sign?: keyof typeof SIGN; children: ReactNode }) => <span className="badge" style={{ background: TONE[tone][0], color: TONE[tone][1] }}>{tone !== "soft" && <svg aria-hidden width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="10" cy="10" r="10" fill={TONE[tone][2]} stroke="none" /><path d={SIGN[sign]} /></svg>}{children}</span>;
export const Code = ({ children }: { children?: string }) => (children ? <span className="code">{children}</span> : null);

export const Bar = ({ value, hue = "main" }: { value: number; hue?: Hue }) => <span className="bar" aria-hidden><i style={{ width: `${Math.max(0, Math.min(1, value || 0)) * 100}%`, background: `var(--color-${hue})` }} /></span>;

export const Kpis = ({ children, four }: { children: ReactNode; four?: boolean }) => <div className={cx("grid grid-cols-2 gap-2.5 max-[339px]:grid-cols-1", four && "lg:grid-cols-4")}>{children}</div>;
/** One number, big, on its own pale card. Small totals show as blocks you can count. */
export function Kpi({ icon, hue, label, value, of, note, red, href }: { icon: LucideIcon; hue: Hue; label: string; value: ReactNode; of?: number; note: ReactNode; red?: boolean; href?: string }) {
  const n = Number(value), Box = href ? "a" : "div";
  return (
    <Box {...(href ? { href: `#/${href}` } : {})} className={cx("flex min-h-[132px] flex-col rounded-[20px] py-3.5 pr-3.5 pl-4", href && "press")} style={{ background: PALE[hue] }}>
      <span className="flex items-center justify-between gap-2 text-[15px] leading-[1.35] font-medium">{label}<Tile icon={icon} hue={hue} size={32} /></span>
      <span key={String(value)} className={cx("digit mt-1.5 text-[32px] leading-[1.15] font-bold tracking-[-0.03em] break-words tabular-nums max-[374px]:text-[26px]", red && "text-danger")}>{value}{of !== undefined && <span className="ml-1.5 text-[16px] font-medium tracking-normal text-note">of {of}</span>}</span>
      <span className="min-h-1.5 flex-1" />
      {of !== undefined && of > 0 && (of <= 6 ? <span aria-hidden className="mb-[7px] flex gap-1">{Array.from({ length: of }, (_, i) => <span key={i} className="bar !h-[7px] flex-1 !bg-white">{i < n && <i style={{ background: `var(--color-${hue})`, animationDelay: `${200 + i * 90}ms` }} />}</span>)}</span>
        : <span aria-hidden className="bar mb-[7px] !h-[7px] !bg-white"><i style={{ width: `${(100 * n) / of}%`, background: `var(--color-${hue})` }} /></span>)}
      <span className="text-[14px] leading-[1.4] text-note">{note}</span>
    </Box>
  );
}

/** Nothing here yet, or nothing found. `art` shows the report sheets when it is the only thing on the screen. */
export function Empty({ title, icon: Icon, hue = "main", art, children }: { title: string; icon: LucideIcon; hue?: Hue; art?: boolean; children?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[360px] flex-col items-center gap-3 px-4 py-8 text-center">
      {art ? <div className="relative mb-8 w-full rounded-3xl bg-page"><div className="overflow-hidden rounded-3xl"><Sheets at="card" /></div><span aria-hidden className="pop absolute -bottom-7 left-1/2 -ml-[27px] grid size-[54px] place-items-center rounded-2xl border border-line bg-card shadow-[0_6px_14px_rgb(27_18_18/0.1)]" style={{ color: `var(--color-${hue})` }}><Icon size={26} strokeWidth={2.25} /></span></div> : <Tile icon={Icon} hue={hue} size={40} />}
      <p className="text-[18px] leading-[1.35] font-semibold">{title}</p>{children && <div className="lead flex flex-col items-center gap-4">{children}</div>}
    </div>
  );
}
/** Grey shapes while loading, and a way out when it fails. */
export function Loading({ error, retry, rows = 4, kpis }: { error?: string | null; retry?: () => void; rows?: number; kpis?: boolean }) {
  if (error) { const off = error.startsWith("No connection"); return <Empty art icon={off ? WifiOff : RefreshCw} hue="yellow" title={off ? "No signal" : "This couldn't load"}><p>{off ? "Connect, then try again." : error}</p><button className="btn btn-line" onClick={retry}><RotateCcw size={18} strokeWidth={1.75} aria-hidden />Try again</button></Empty>; }
  return (
    <div role="status" aria-label="Loading" className="relative flex flex-col gap-4">
      <span className="wait-late absolute inset-x-0 top-24 z-10 mx-auto grid size-[76px] place-items-center rounded-3xl border border-line bg-card"><MarkWait size={40} /></span>
      {kpis && <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <span key={i} className="flex h-[132px] flex-col justify-between rounded-[20px] bg-soft p-4"><span className="sk h-3 w-2/3" /><span className="sk h-6 w-10" /><span className="sk h-2.5 w-1/2" /></span>)}</div>}
      <div className="card rows">{Array.from({ length: rows }, (_, i) => <div key={i} className="row"><span className="sk size-9 !rounded-full" /><span className="flex flex-1 flex-col gap-2"><span className="sk h-3.5" style={{ width: `${54 - (i % 4) * 8}%` }} /><span className="sk h-2.5" style={{ width: `${70 - (i % 3) * 9}%` }} /></span></div>)}</div>
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-medium">{label}</label>
      {children({ id, "aria-describedby": note ? `${id}-n` : undefined, "aria-invalid": error ? true : undefined })}
      {note && <p key={error ? "e" : "h"} id={`${id}-n`} className={cx("sub", error && "pop flex items-start gap-1.5 !text-danger")}>{error && <CircleAlert size={18} strokeWidth={1.75} aria-hidden className="shrink-0" />}{note}</p>}
    </div>
  );
}
type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & { shown?: boolean; label: string; hint?: ReactNode; error?: string; value: string; onChange: (v: string) => void };
export function Text({ label, hint, error, onChange, className, type, shown = false, ...p }: InputProps) {
  const [seen, setSeen] = useState(shown);
  const secret = type === "password";
  const Icon = seen ? EyeOff : Eye;
  return <Field label={label} hint={hint} error={error}>{(a) => <span className="relative block">
    <input {...a} {...p} type={secret && seen ? "text" : type} className={cx("field", secret && "!pr-12", className)} onChange={(e) => onChange(e.target.value)} />
    {secret && <button type="button" aria-pressed={seen} aria-label="Show what I typed" onClick={() => setSeen(!seen)} className="absolute top-0.5 right-0.5 grid size-11 place-items-center rounded-[10px] text-mute"><Icon size={20} strokeWidth={1.75} aria-hidden /></button>}
  </span>}</Field>;
}
export const Select = ({ label, hint, error, value, onChange, children }: { label: string; hint?: ReactNode; error?: string; value: string; onChange: (v: string) => void; children: ReactNode }) =>
  <Field label={label} hint={hint} error={error}>{(a) => <select {...a} className="field" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>}</Field>;
export const Check = ({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className={cx("flex min-h-12 items-center gap-3 py-1.5", disabled ? "cursor-not-allowed" : "cursor-pointer")}><input type="checkbox" className="tickbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span className="flex flex-col"><span className="font-medium">{label}</span>{hint && <span className="sub">{hint}</span>}</span></label>
);

export function Segments<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string, LucideIcon?][] }) {
  const i = options.findIndex(([v]) => v === value);
  return (
    <div role="group" aria-label={label} className="relative grid w-full shrink-0 rounded-xl bg-soft p-[3px] md:max-w-[480px]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span aria-hidden className="slide absolute inset-y-[3px] left-[3px] rounded-[10px] bg-card shadow-[0_1px_2px_rgb(27_18_18/0.12)]" style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${Math.max(0, i) * 100}%)`, opacity: i < 0 ? 0 : 1 }} />
      {options.map(([v, text, Icon]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cx("relative inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] px-1.5 text-[15px] leading-tight font-medium transition-colors duration-200", v === value ? "text-ink" : "text-mute")}>{Icon && <Icon size={18} strokeWidth={1.75} aria-hidden />}{text}</button>)}
    </div>
  );
}

/** Runs one action at a time, with its error kept beside the button. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  };
  return { busy, error, run, clear: () => setError(null) };
}
export function Submit({ busy, icon: Icon, children, className, pill, ...p }: { busy: boolean; pill?: boolean; icon?: LucideIcon; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="submit" {...p} disabled={busy || p.disabled} aria-busy={busy} className={cx("btn", pill ? "pill" : "btn-main", className)}>{busy ? <LoaderCircle size={18} strokeWidth={2} className="spin" aria-hidden /> : Icon && <Icon size={18} strokeWidth={1.75} aria-hidden />}{children}</button>;
}
export const Problem = ({ error }: { error: Error | null }) => (error ? <p role="alert" className="pop flex items-start gap-2 text-[15px] text-danger"><CircleAlert size={20} strokeWidth={1.75} aria-hidden className="mt-px shrink-0" />{error.message}</p> : null);

/** Slides up on a phone and can be dragged down to close. Put it inside <Leaving> so it can leave the same way. */
export function Sheet({ title, icon, hue = "main", onClose, children }: { title: string; icon?: LucideIcon; hue?: Hue; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [here, gone] = usePresence();
  const drag = useRef<{ y: number; t: number; dy: number; last: { y: number; t: number } } | null>(null);
  useLayoutEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  useEffect(() => {
    if (here) return;
    const s = ref.current!.style;
    s.transition = ""; s.transform = "";
    const t = setTimeout(gone, 220);
    return () => clearTimeout(t);
  }, [here, gone]);
  const move = (dy: number, live: boolean) => { const s = ref.current!.style; s.transition = live ? "none" : ""; s.transform = live ? `translateY(${dy < 0 ? -Math.sqrt(-dy) : dy}px)` : ""; };
  const end = (e: React.PointerEvent) => {
    const g = drag.current;
    drag.current = null;
    if (!g) return;
    const speed = (g.dy - g.last.y) / Math.max(1, e.timeStamp - g.last.t);
    if (e.type !== "pointercancel" && (g.dy > 120 || (g.dy > 12 && speed > 0.4))) { ref.current!.style.transition = ""; return onClose(); }
    move(0, false);
  };
  return (
    <dialog ref={ref} className="sheet" data-leaving={here ? undefined : ""} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target !== ref.current) return; const r = ref.current.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) onClose(); }}>
      <div className="sticky top-0 z-10 -mx-5 mb-3 touch-none bg-card px-5 pt-3 pb-1 md:-mx-6 md:touch-auto md:px-6 md:pt-5"
        onPointerDown={(e) => { if (innerWidth >= 768 || e.button || (e.target as HTMLElement).closest("button")) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, t: e.timeStamp, dy: 0, last: { y: 0, t: e.timeStamp } }; }}
        onPointerMove={(e) => { const g = drag.current; if (!g) return; if (e.timeStamp - g.last.t > 60) g.last = { y: g.dy, t: e.timeStamp }; g.dy = e.clientY - g.y; move(g.dy, true); }}
        onPointerUp={end} onPointerCancel={end}>
        <span className="mx-auto mb-2 block h-1 w-[42px] rounded bg-control md:hidden" aria-hidden />
        <div className="flex items-center gap-3">{icon && <Tile icon={icon} hue={hue} />}<h2 id={id} className="min-w-0 flex-1 !text-[20px] !tracking-[-0.015em] break-words">{title}</h2><button type="button" className="btn btn-icon -mr-2" aria-label="Close" onClick={onClose}><X size={20} strokeWidth={1.75} aria-hidden /></button></div>
      </div>
      {children}
    </dialog>
  );
}
/** Asks once before something that can't be taken back. */
export const Sure = ({ title, children, icon: Icon, yes, no, busy, error, onYes, onClose }: { title: string; children: ReactNode; icon: LucideIcon; yes: string; no: string; busy: boolean; error?: Error | null; onYes: () => void; onClose: () => void }) => (
  <Sheet title={title} icon={Icon} hue="wine" onClose={onClose}><p className="lead mb-5">{children}</p><Problem error={error ?? null} /><div className="mt-4 flex flex-col gap-1 border-t border-line pt-5"><Submit pill type="button" className="!bg-danger" busy={busy} onClick={onYes}>{yes}</Submit><button type="button" className="quiet" onClick={onClose}>{no}</button></div></Sheet>
);
export const delay = (ms: number) => ({ animationDelay: `${ms}ms` }) as CSSProperties;
