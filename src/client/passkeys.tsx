"use client";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, KeyRound, MonitorSmartphone, ShieldCheck, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { day } from "@/shared/rules";
import { Leaving } from "./motion";
import { api, refresh, toast, useApi, useStore, type ApiError } from "./store";
import { List, Loading, Moment, Problem, Row, Section, Sheet, Submit, Text, Tile, useAction } from "./ui";

export const passkeysHere = () => typeof window !== "undefined" && browserSupportsWebAuthn();
/** The browser's own errors are in English for programmers. */
const plain = (e: unknown) => {
  const name = (e as Error).name;
  return name === "InvalidStateError" ? new Error("This device already has a passkey for Docket.")
    : ["NotAllowedError", "AbortError"].includes(name) ? new Error("The passkey wasn't used. Try again.")
    : name === "NotSupportedError" ? new Error("This device can't make a passkey.") : e;
};
export async function signWithPasskey(challenge: string) {
  const optionsJSON = await api<never>("POST", "auth/passkey", { challenge });
  const response = await startAuthentication({ optionsJSON }).catch((e) => { throw plain(e); });
  await api("POST", "auth/passkey/verify", { challenge, response });
}
async function addPasskey(password?: string) {
  const optionsJSON = await api<never>("POST", "passkeys/new", { password });
  const response = await startRegistration({ optionsJSON }).catch((e) => { throw plain(e); });
  await api("POST", "passkeys", { response });
  forget();
  await refresh();
  toast("Passkey added");
}
/** Runs something that may need the password first, and says when it does. */
function useProof() {
  const a = useAction();
  const [ask, setAsk] = useState(false), [password, setPassword] = useState("");
  const run = (fn: (password?: string) => Promise<unknown>) => a.run(async () => {
    try { await fn(password || undefined); } catch (e) { if ((e as ApiError).code === "password") { const first = !ask; setAsk(true); if (first) return; } throw e; }
  });
  const field = ask && <Text label="Your password" type="password" hint="So we know it is you." value={password} onChange={(v) => { setPassword(v); a.clear(); }} autoComplete="current-password" required />;
  return { ...a, run, field };
}

// Asked again a week after "Not now", on the home page only.
const LATER = "docket-passkey-later";
const forget = () => { try { localStorage.removeItem(LATER); } catch { /* private mode */ } };
export const shouldAskPasskey = (wanted?: boolean) => { try { return Boolean(wanted) && passkeysHere() && Number(localStorage.getItem(LATER) ?? 0) < Date.now(); } catch { return false; } };
export function AskPasskey({ onEnd }: { onEnd: () => void }) {
  const p = useProof();
  const later = () => { try { localStorage.setItem(LATER, String(Date.now() + 7 * 864e5)); } catch { /* private mode */ } onEnd(); };
  return (
    <Moment split low title="Sign in with a passkey" sub="It is safer than a code by SMS." icon={Fingerprint}>
      <form className="flex flex-col gap-5" onSubmit={(e: FormEvent) => { e.preventDefault(); void p.run(async (pass) => { await addPasskey(pass); onEnd(); }); }}>
        <ul className="rows">{([[Fingerprint, "main", "Use your fingerprint, face or screen lock"], [ShieldCheck, "teal", "A stolen SIM can’t open your account"], [MonitorSmartphone, "violet", "Add one on a second device too, in case you lose this one"]] as const).map(([I, hue, label]) => <li key={label} className="flex min-h-[56px] items-center gap-3 font-medium"><Tile icon={I} hue={hue} />{label}</li>)}</ul>
        {p.field}<Problem error={p.error} />
        <div className="flex flex-col gap-1"><Submit pill busy={p.busy}>Add a passkey</Submit><button type="button" className="quiet" disabled={p.busy} onClick={later}>Not now</button></div>
      </form>
    </Moment>
  );
}

type Key = { id: string; name: string; addedAt: string; usedAt: string | null };
/** In the profile of an office account. */
export function Passkeys() {
  const r = useApi<Key[]>("passkeys");
  const [open, setOpen] = useState<Key | "new" | null>(null);
  const close = () => setOpen(null), done = async () => { close(); await r.reload(); };
  const here = passkeysHere(), adding = open === "new";
  return (
    <Section title="Passkeys" action={here && <button type="button" className="btn btn-line !min-h-11" onClick={() => setOpen("new")}><KeyRound size={18} strokeWidth={1.75} aria-hidden />Add</button>}>
      {!r.data ? <Loading error={r.error} retry={r.reload} rows={1} /> : r.data.length ? <List>{r.data.map((k) => <Row key={k.id} icon={Fingerprint} hue="main" title={k.name} sub={k.usedAt ? `Last used ${day(k.usedAt)}` : `Added ${day(k.addedAt)}`} end={<button type="button" aria-label={`Remove the passkey for ${k.name}`} className="btn-icon press grid place-items-center" onClick={() => setOpen(k)}><Trash2 size={20} strokeWidth={1.75} aria-hidden /></button>} />)}</List>
        : <p className="sub p-4">{here ? "None yet. A passkey is your fingerprint, face or screen lock. It is safer than a code by SMS." : "This browser can’t use passkeys. Open Docket in Chrome or Safari."}</p>}
      <Leaving>{open && <KeySheet key={adding ? "new" : open.id} k={adding ? null : open} last={r.data?.length === 1} onClose={close} onDone={done} />}</Leaving>
    </Section>
  );
}
function KeySheet({ k, last, onClose, onDone }: { k: Key | null; last: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const p = useProof();
  return (
    <Sheet title={k ? `Remove ${k.name}?` : "Add a passkey"} icon={Fingerprint} hue="main" onClose={onClose}>
      <form className="flex flex-col gap-4" onSubmit={(e: FormEvent) => { e.preventDefault(); void p.run(async (pass) => { if (k) { await api("POST", `passkeys/${k.id}/remove`, { password: pass }); await refresh(); toast("Passkey removed"); } else await addPasskey(pass); await onDone(); }); }}>
        <p className="lead">{k ? (last ? "You will sign in with a code by SMS again." : "It can’t be used to sign in any more.") : "Your phone or computer will ask for your fingerprint, face or screen lock. After this, we don’t send you codes by SMS."}</p>
        {p.field}<Problem error={p.error} />
        <Submit busy={p.busy}>{k ? "Remove passkey" : "Add a passkey"}</Submit>
      </form>
    </Sheet>
  );
}
