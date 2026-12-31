"use client";
import { ChevronLeft, ChevronRight, LoaderCircle, WifiOff, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ApiError } from "./store";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Page({ title, back, action, lead, children }: { title: string; back?: string; action?: ReactNode; lead?: ReactNode; children: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { document.title = `${title} · Ministry Tracker`; scrollTo(0, 0); h.current?.focus({ preventScroll: true }); }, [title]);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <header className="flex flex-col gap-1">
        {back !== undefined && <a href={`#/${back}`} className="-ml-2 inline-flex min-h-11 w-fit items-center gap-1 rounded-control pr-3 pl-1 text-muted hover:text-ink"><ChevronLeft size={18} aria-hidden />Back</a>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 ref={h} tabIndex={-1} className="min-w-0 break-words outline-none">{title}</h1>
          {action}
        </div>
        {lead && <div className="max-w-prose text-muted">{lead}</div>}
      </header>
      {children}
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-3 px-1"><h2>{title}</h2>{action}</div>
      {children}
    </section>
  );
}
export const List = ({ children }: { children: ReactNode }) => <div className="card rows overflow-hidden">{children}</div>;

export function Row({ href, onClick, title, sub, end }: { href?: string; onClick?: () => void; title: ReactNode; sub?: ReactNode; end?: ReactNode }) {
  const inner = (<>
    <span className="flex min-w-0 flex-1 flex-col"><span className="font-medium break-words">{title}</span>{sub && <span className="text-muted break-words">{sub}</span>}</span>
    {end}
    {(href || onClick) && <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />}
  </>);
  if (href) return <a className="row" href={`#/${href}`}>{inner}</a>;
  if (onClick) return <button type="button" className="row" onClick={onClick}>{inner}</button>;
  return <div className="row">{inner}</div>;
}

export function Badge({ tone = "soft", children }: { tone?: "solid" | "soft" | "line" | "red"; children: ReactNode }) {
  return <span className={cx("badge", tone === "solid" && "bg-ink-soft text-surface", tone === "soft" && "bg-canvas text-ink-soft", tone === "line" && "border border-hairline", tone === "red" && "border border-ember/30 text-ember")}>{children}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="card flex flex-col items-start gap-3 p-5"><div><p className="font-medium">{title}</p></div>{children && <div className="max-w-prose text-muted [&_.btn]:text-ink [&_.btn-main]:text-surface">{children}</div>}</div>;
}
/** Shows grey rows while loading and a way out when it fails. */
export function Loading({ error, retry, rows = 4 }: { error?: string | null; retry?: () => void; rows?: number }) {
  if (error) return <Empty title={error.startsWith("No connection") ? "You're offline" : "This couldn't load"}><p className="mb-3">{error}</p><button className="btn btn-line" onClick={retry}>Try again</button></Empty>;
  return <div className="card rows overflow-hidden" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="row"><span className="h-3 animate-pulse rounded-full bg-hairline" style={{ width: `${62 - i * 9}%` }} /></div>)}</div>;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (p: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error || hint;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="px-1 font-medium">{label}</label>
      {children({ id, "aria-describedby": note ? `${id}-n` : undefined, "aria-invalid": error ? true : undefined })}
      {note && <p id={`${id}-n`} className={cx("px-1", error ? "text-ember" : "text-muted")}>{note}</p>}
    </div>
  );
}
type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & { label: string; hint?: string; error?: string; value: string; onChange: (v: string) => void };
export const Text = ({ label, hint, error, onChange, className, ...p }: InputProps) => <Field label={label} hint={hint} error={error}>{(a) => <input {...a} {...p} className={cx("field", className)} onChange={(e) => onChange(e.target.value)} />}</Field>;
export const Select = ({ label, hint, error, value, onChange, children }: { label: string; hint?: string; error?: string; value: string; onChange: (v: string) => void; children: ReactNode }) =>
  <Field label={label} hint={hint} error={error}>{(a) => <select {...a} className="field" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>}</Field>;
export const Check = ({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1"><input type="checkbox" className="size-5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span className="flex flex-col"><span className="font-medium">{label}</span>{hint && <span className="text-muted">{hint}</span>}</span></label>
);

export function Segments<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div role="group" aria-label={label} className="flex w-full gap-1 rounded-control bg-hairline/60 p-1">
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cx("min-h-11 flex-1 rounded-[14px] px-3 font-medium transition-colors duration-150 md:min-h-9", v === value ? "bg-paper shadow-card" : "text-muted hover:text-ink")}>{text}</button>)}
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
export function Submit({ busy, children, className, ...p }: { busy: boolean; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="submit" {...p} disabled={busy || p.disabled} aria-busy={busy} className={cx("btn btn-main", className)}>{busy && <LoaderCircle size={16} className="animate-spin" aria-hidden />}{children}</button>;
}
export const Problem = ({ error }: { error: Error | null }) => (error ? <p role="alert" className="rounded-control border border-ember/30 px-4 py-3 text-ember">{error.message}</p> : null);

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { if (e.target === ref.current && e.clientY < ref.current.getBoundingClientRect().top) onClose(); }}>
      <div className="mb-3 flex items-center justify-between gap-3"><h2 id={id} className="text-[18px]">{title}</h2><button type="button" className="btn btn-soft !px-0 w-11 md:w-10" aria-label="Close" onClick={onClose}><X size={18} aria-hidden /></button></div>
      {children}
    </dialog>
  );
}
export const Offline = () => <p className="flex items-center gap-2 text-muted"><WifiOff size={16} aria-hidden />You&rsquo;re offline. This needs a connection.</p>;
