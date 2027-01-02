"use client";
import { typeOf } from "./photo";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Permission } from "@/shared/rules";

/** `online` is only on optional reports: they watched, so they are neither here nor absent. */
export type Mark = "present" | "absent" | "first_timer" | "online";
/** `code` is the church ID, such as TACCP02142027. Someone added offline has none until the server gives it. */
export type Contact = { id: string; code?: string; name: string; phone: string };
export type Report = {
  id: string; unitId: string; unit: string; level: string; kind: "service" | "meeting"; title: string; venue: string | null; at: string; dueAt: string; weekId: string;
  status: string; /** They may send it, but don't have to. */ optional: boolean; /** False: nobody pays for missing it this week. */ fines?: boolean; late: boolean; reopenedUntil: string | null; version: number; submittedBy: string | null; finishedAt: string | null; receivedAt: string | null; leader: string | null;
  noMeetingReason: string | null; offering: number | null; recipientId: string | null; recipient: string | null; offeringStatus: string | null; offeringNote: string | null;
  photoExpected: boolean; hasPhoto: boolean; reviewNote: string | null; owed: number; marks: Record<string, Mark>; visitors: Contact[];
};
export type Member = Contact & { cellId: string; designation: string | null; /** They lead the cell they are in. */ leads: boolean };
export type LedUnit = {
  id: string; code: string; name: string; level: string; role: string; termId: string; leader: string | null; holdsMembers: boolean; hasMeetings: boolean; hasBelow: boolean; balance: number;
  /** Under another unit this person leads. */ within?: boolean; incomplete: number; cells: { id: string; code: string; name: string }[]; people: Member[]; visitors: Contact[]; obligations: Report[];
};
/** `kind` and `about` say what it is for; `todo`, whether it still waits for somebody. */
export type Notice = { id: number; title: string; body: string; link: string | null; created_at: string; read_at: string | null; kind: string; about: string; todo: boolean };
export type Bundle = {
  now: string; me: { kind: "user" | "leader"; id: string; /** Office accounts only. */ username?: string; code: string; name: string; role: string; perms: Permission[]; mustChange: boolean; /** Should add a passkey, and has none. */ askPasskey?: boolean; /** The only units an office account looks after. None: the whole church. */ scope?: { id: string; name: string }[] | null };
  /** Kinds of unit that hold meetings, for the office. */ meetings?: { id: string; name: string }[];
  units: LedUnit[]; recipients: { id: string; name: string }[]; paymentsReady: boolean;
  counts: { people: number; units: number; reviews: number; offerings: number } | null;
  notifications: Notice[];
  /** What a phone needs before it can ask for alerts. Null: alerts are not set up on the server. */
  pushKey?: string | null;
};
export type NewPerson = Contact & { cellId: string };
export type Draft = { reportId: string; baseVersion: number; marks: Record<string, Mark>; newPeople: NewPerson[]; visitors: Contact[]; offering: string; recipientId: string; photo: ArrayBuffer | null };
export type Outgoing = { submissionId: string; reportId: string; owner: string; title: string; body: Record<string, unknown>; photo: ArrayBuffer | null; sent: boolean; problem: string | null; code: string | null; savedAt: string };

// The phone's own storage ----------------------------------------------------
let opening: Promise<IDBDatabase> | null = null;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open("docket", 1);
  r.onupgradeneeded = () => { for (const s of ["kv", "drafts", "outbox"]) r.result.createObjectStore(s); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opening = null; no(r.error); };
}));
async function idb<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const t = (await open()).transaction(store, mode);
  const req = fn(t.objectStore(store));
  return new Promise((ok, no) => { t.oncomplete = () => ok((req as IDBRequest)?.result as T); t.onerror = t.onabort = () => no(t.error); });
}
const put = (s: string, k: string, v: unknown) => idb<void>(s, "readwrite", (o) => o.put(v, k));
const del = (s: string, k: string) => idb<void>(s, "readwrite", (o) => o.delete(k));

// Talking to the server ------------------------------------------------------
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public fields: Record<string, string> = {}) { super(message); }
}
/** status 0 means the server was never reached. */
export async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown, raw?: BodyInit): Promise<T> {
  let res!: Response;
  // While a new version starts, the address answers 502 for a few seconds. Asking again is safe for anything that lands the same twice.
  for (let n = 1; n <= 7; n++) try {
    res = await fetch(`/api/v1/${path}`, { method, headers: raw ? { "Content-Type": "image/jpeg" } : body === undefined ? {} : { "Content-Type": "application/json" }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), signal: AbortSignal.timeout(raw ? 90_000 : 25_000) });
    if (res.status < 502 || res.status > 504 || method === "POST" || res.headers.get("content-type")?.includes("json") || n === 7) break;
    await new Promise((ok) => setTimeout(ok, 2500));
  } catch { set({ online: false }); throw new ApiError(0, "No connection. Try again when you have signal."); }
  // A captive wifi page answers 200 with HTML: that isn't the server either.
  const data = await res.json().catch(() => null);
  if (data === null) throw new ApiError(0, "The church server can't be reached right now.");
  if (!state.online) set({ online: true });
  if (!res.ok) {
    if (res.status === 401 && data.code === "signed_out" && state.phase === "in") {
      // Someone who no longer leads here shouldn't keep the names and numbers. Unsent reports and drafts stay for signing in again.
      void del("kv", "bundle").catch(() => {});
      set({ phase: "out", bundle: null, ended: true });
    }
    throw new ApiError(res.status, data.error ?? "Something went wrong.", data.code, data.fields);
  }
  return data as T;
}

export type Toast = { id: number; text: string; sub?: string; bad?: boolean; to?: [string, string] };
/** `fresh`: the server has answered since the app was opened. `ended`: signed out by the server, not by choice. `photo`: how much of a photo has gone, 0 to 1. */
type State = { phase: "loading" | "out" | "in"; bundle: Bundle | null; outbox: Outgoing[]; online: boolean; sending: boolean; fresh: boolean; ended: boolean; photo: number; toast: Toast | null; banner: Notice | null };
let state: State = { phase: "loading", bundle: null, outbox: [], online: true, sending: false, fresh: false, ended: false, photo: 0, toast: null, banner: null };
const subs = new Set<() => void>();
const set = (s: Partial<State>) => { state = { ...state, ...s }; subs.forEach((f) => f()); };
export const useStore = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => state);
/** A short message at the bottom. Good news leaves by itself; a problem stays until it is closed. */
export const toast = (text: string, bad = false, more: Pick<Toast, "sub" | "to"> = {}) => { const id = Date.now(); set({ toast: { id, text, bad, ...more } }); if (!bad) setTimeout(() => { if (state.toast?.id === id) set({ toast: null }); }, 4500); };
export const closeToast = () => set({ toast: null });
export const askSignIn = () => set({ ended: false });
export const useMe = () => useStore().bundle!.me;
export const can = (p: Permission) => Boolean(state.bundle?.me.perms.includes(p));

export const closeBanner = () => set({ banner: null });
/** Opened from the Home Screen, like any other app. */
export const installed = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

export async function refresh() {
  const bundle = await api<Bundle>("GET", `bundle?installed=${installed() ? 1 : 0}${"Notification" in window && Notification.permission !== "granted" ? "&alerts=0" : ""}`);
  await put("kv", "bundle", bundle);
  const old = state.bundle, last = old?.me.id === bundle.me.id ? Math.max(0, ...old.notifications.map((n) => n.id)) : Infinity;
  const news = bundle.notifications.find((n) => n.id > last && !n.read_at && !(n.link && where() === `#/${n.link}`) && where() !== "#/notices");
  set({ bundle, phase: "in", fresh: true, ended: false, ...(news && { banner: news }) });
  if (news) setTimeout(() => { if (state.banner?.id === news.id) closeBanner(); }, 7000);
}

export async function boot() {
  const kept = await idb<Bundle | undefined>("kv", "readonly", (s) => s.get("bundle")).catch(() => undefined);
  const outbox = await idb<Outgoing[]>("outbox", "readonly", (s) => s.getAll()).catch(() => []);
  set({ outbox, online: navigator.onLine });
  if (kept) set({ bundle: kept, phase: "in" }); // open straight away; freshen behind it
  try { await refresh(); } catch (e) { if ((e as ApiError).status === 401 || !kept) set({ phase: "out" }); }
  void flush();
  navigator.storage?.persist?.().catch(() => {});
}

export async function signOut() {
  if (state.outbox.some((o) => o.owner === state.bundle?.me.id)) throw new Error("A report on this phone hasn't been sent yet. Send it before signing out.");
  await api("POST", "auth/logout");
  await navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).then((s) => s?.unsubscribe()).catch(() => {}); // the next person here gets their own
  for (const s of ["kv", "drafts"]) await idb(s, "readwrite", (o) => o.clear());
  set({ bundle: null, phase: "out" });
  location.hash = "#/";
}

// Drafts and the outbox ------------------------------------------------------
export const loadDraft = (id: string) => idb<Draft | undefined>("drafts", "readonly", (s) => s.get(id));
export const saveDraft = (d: Draft) => put("drafts", d.reportId, d);
export const dropDraft = (id: string) => del("drafts", id);

export async function send(o: Pick<Outgoing, "reportId" | "title" | "photo"> & { body: Record<string, unknown> }) {
  const older = state.outbox.filter((x) => x.reportId === o.reportId);
  const submissionId = crypto.randomUUID();
  const item: Outgoing = { ...o, submissionId, owner: state.bundle!.me.id, sent: false, problem: null, code: null, savedAt: new Date().toISOString(),
    body: { ...o.body, submissionId, replaces: older.flatMap((x) => [x.submissionId, ...((x.body.replaces as string[]) ?? [])]).slice(0, 50) } };
  await put("outbox", submissionId, item); // on the phone before anything else happens
  for (const x of older) await del("outbox", x.submissionId);
  await dropDraft(o.reportId);
  set({ outbox: [...state.outbox.filter((x) => x.reportId !== o.reportId), item] });
  void flush();
}
export async function discard(submissionId: string) {
  await del("outbox", submissionId);
  set({ outbox: state.outbox.filter((o) => o.submissionId !== submissionId) });
}

/** Like `api`, but counts how much of the photo has gone. */
function sendPhoto(reportId: string, photo: ArrayBuffer) {
  set({ photo: 0 });
  return new Promise<void>((ok, no) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/v1/reports/${reportId}/photo`);
    x.setRequestHeader("Content-Type", typeOf(photo));
    x.timeout = 90_000;
    x.upload.onprogress = (e) => { if (e.lengthComputable) set({ photo: e.loaded / e.total }); };
    x.onload = () => { if (x.status < 300) return ok(); let d: { error?: string; code?: string } = {}; try { d = JSON.parse(x.responseText); } catch { /* not our server */ } no(new ApiError(d.error ? x.status : 0, d.error ?? "The photo didn't send.", d.code)); };
    x.onerror = x.ontimeout = () => { set({ online: navigator.onLine }); no(new ApiError(0, "The photo didn't send.")); };
    x.send(photo);
  });
}

/** Sends everything waiting. Only one tab does this at a time. */
export async function flush() {
  if (!state.bundle || state.sending || !state.outbox.length) return;
  const run = async () => {
    set({ sending: true });
    let any = false;
    try {
      // Read from storage, not memory: another tab may have sent some already.
      const all = await idb<Outgoing[]>("outbox", "readonly", (s) => s.getAll());
      set({ outbox: all });
      for (const o of all.filter((o) => o.owner === state.bundle?.me.id && !o.problem)) {
        const late = Date.now() - Date.parse(o.savedAt) > 30_000; // waited for signal, so say when it goes
        const update = async (p: Partial<Outgoing>) => { const next = { ...state.outbox.find((x) => x.submissionId === o.submissionId)!, ...p }; if (!next.submissionId) return; await put("outbox", o.submissionId, next); set({ outbox: state.outbox.map((x) => (x.submissionId === o.submissionId ? next : x)) }); };
        try {
          if (!o.sent) { await api("POST", `reports/${o.reportId}/submit`, o.body); any = true; if (o.photo) await update({ sent: true }); }
          if (o.photo) await sendPhoto(o.reportId, o.photo);
          await discard(o.submissionId);
          if (late) toast(`${o.title} sent`, false, { sub: "Your signal is back", to: ["View", `report/${o.reportId}/sent`] });
          any = true;
        } catch (e) {
          const err = e as ApiError;
          if (!err.status || err.status >= 500 || err.status === 401 || err.status === 429) break; // try again later
          await update({ problem: err.message, code: err.code ?? null });
        }
      }
    } finally { set({ sending: false }); }
    if (any) await refresh().catch(() => {});
  };
  if (navigator.locks) await navigator.locks.request("outbox", { ifAvailable: true }, (l) => (l ? run() : undefined));
  else await run();
}

export function useSync() {
  useEffect(() => {
    void boot();
    const wake = () => { set({ online: navigator.onLine }); if (navigator.onLine && state.phase === "in") { void flush().then(() => refresh().catch(() => {})); } };
    const seen = () => { if (document.visibilityState === "visible") wake(); };
    addEventListener("online", wake); addEventListener("offline", wake); document.addEventListener("visibilitychange", seen);
    const t = setInterval(() => { if (state.outbox.length) void flush(); }, 20_000);
    const look = setInterval(() => { if (state.phase === "in" && state.online && document.visibilityState === "visible") void refresh().catch(() => {}); }, 180_000);
    // An alert that came while the app is open, or one that was tapped.
    const told = (e: MessageEvent) => { if (e.data?.type === "notice" && state.phase === "in") void refresh().catch(() => {}); if (e.data?.type === "go") go(String(e.data.link)); };
    navigator.serviceWorker?.addEventListener("message", told);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then((r) => {
        const urls = ["/icon-192.png", ...performance.getEntriesByType("resource").map((e) => new URL(e.name)).filter((u) => u.origin === location.origin && u.pathname.startsWith("/_next/static/")).map((u) => u.pathname + u.search)];
        r.active?.postMessage({ type: "keep", urls });
      }).catch(() => {});
    return () => { removeEventListener("online", wake); removeEventListener("offline", wake); document.removeEventListener("visibilitychange", seen); clearInterval(t); clearInterval(look); navigator.serviceWorker?.removeEventListener("message", told); };
  }, []);
}

/** Loads something that is only available online. */
export function useApi<T>(path: string | null) {
  const [r, setR] = useState<{ data: T | null; error: string | null; path: string | null }>({ data: null, error: null, path: null });
  const latest = useRef(path);
  latest.current = path;
  const reload = useCallback(async () => {
    if (!path) return;
    try { const data = await api<T>("GET", path); if (latest.current === path) setR({ data, error: null, path }); }
    catch (e) { if (latest.current === path) setR((o) => ({ data: o.path === path ? o.data : null, error: (e as Error).message, path })); }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return { data: r.data, error: r.error, stale: r.path !== path, reload };
}

/** Where the app is. A reminder text opens /r/3fa85f64, which counts until a screen after # is chosen. Next.js owns the address while the page loads, so it is read here and never rewritten. */
export const where = () => location.hash || (location.pathname.startsWith("/r/") ? `#${location.pathname}` : "");

/** The part after #, so Back works and nothing needs the server. */
export function useRoute() {
  const hash = useSyncExternalStore((f) => { addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, where, () => "");
  return hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
}
export const go = (path: string) => { location.hash = `#/${path}`; };
