"use client";
import { Fingerprint, LogIn, MessageSquareText, Users } from "lucide-react";
import { useState } from "react";
import { Avatar } from "./avatars";
import { passkeysHere, signWithPasskey } from "./passkeys";
import { api, askSignIn, flush, refresh, toast } from "./store";
import { cx, List, Moment, Problem, Row, Submit, Text, useAction } from "./ui";

type Who = { id: string; name: string; role: string; phone: string };

/** Signed out by the server: say so, and that nothing was lost. */
export const SignedOut = () => <Moment split title="Please sign in again" sub="Your work is saved." icon={LogIn} foot={<button type="button" className="btn pill" onClick={askSignIn}>Sign in</button>} />;

/** One field drawn as six boxes, so the phone can fill the code in from the SMS. */
function CodeBoxes({ value, onChange, bad }: { value: string; onChange: (v: string) => void; bad: boolean }) {
  return (
    <div className={cx("relative", bad && "shake")}>
      <input aria-label="6-digit code" aria-invalid={bad || undefined} aria-describedby={bad ? "code-bad" : undefined} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus className="peer absolute inset-0 z-10 w-full cursor-text opacity-0" />
      <div aria-hidden className="group grid grid-cols-6 gap-2">
        {Array.from({ length: 6 }, (_, i) => <span key={i} className={cx("grid h-14 place-items-center rounded-[14px] text-[24px] font-semibold", bad ? "border-2 border-danger" : i === Math.min(5, value.length) ? "border-2 border-ink" : "border border-ring")}>{value[i] && <span className="pop">{value[i]}</span>}</span>)}
      </div>
    </div>
  );
}

export function SignIn() {
  const [step, setStep] = useState<"login" | "who" | "code" | "passkey">("login");
  const [username, setUser] = useState(""), [password, setPass] = useState(""), [code, setCode] = useState("");
  const [login, setLogin] = useState<{ challenge: string; people: Who[] } | null>(null);
  const [who, setWho] = useState<Who | null>(null);
  const a = useAction();
  const sendTo = async (challenge: string, w: Who) => { setWho(w); await api("POST", "auth/send", { challenge, personId: w.id }); setCode(""); setStep("code"); };
  const restart = () => { setStep("login"); setPass(""); setCode(""); a.clear(); };
  const wrong = a.error && "status" in a.error && a.error.status === 401;

  if (step === "who" && login) return (
    <Moment key="who" split back={restart} title="Who are you?" sub="We will send you a code by SMS." icon={Users}>
      <List>{login.people.map((p) => <Row key={p.id} onClick={() => a.run(() => sendTo(login.challenge, p))} lead={<Avatar name={p.name} />} title={p.name} sub={`${p.role === "assistant" ? "Assistant" : "Leader"}, ${p.phone}`} />)}</List>
      <Problem error={a.error} />
    </Moment>
  );
  if (step === "passkey" && login) return (
    <Moment key="passkey" split low back={restart} title="Use your passkey" sub="Your fingerprint, face or screen lock." icon={Fingerprint}>
      <div className="flex flex-col gap-4">
        {!passkeysHere() && <p className="lead text-center">This browser can&rsquo;t use passkeys. Open Docket in Chrome or Safari.</p>}
        <Problem error={a.error} />
        <Submit pill type="button" busy={a.busy} disabled={!passkeysHere()} onClick={() => a.run(async () => { await signWithPasskey(login.challenge); await refresh(); void flush(); })}>Continue</Submit>
        <p className="lead text-center">Lost it? Ask the church office.</p>
      </div>
    </Moment>
  );
  if (step === "code" && login && who) return (
    <Moment key="code" split low back={restart} title="Enter the code" sub={<>We sent it by SMS to<br /><span className="font-medium text-ink">{who.phone}</span></>} icon={MessageSquareText}>
      {/* The address is left alone, so a link from a reminder still opens its report after sign-in. */}
      <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("POST", "auth/verify", { challenge: login.challenge, code }); await refresh(); void flush(); }); }}>
        <CodeBoxes key={wrong ? "bad" : "ok"} value={code} onChange={(v) => { setCode(v); a.clear(); }} bad={Boolean(wrong)} />
        <div id="code-bad" className="empty:hidden"><Problem error={a.error} /></div>
        <div className="-mx-6 flex flex-col gap-1 border-t border-line px-6 pt-5 md:mx-0 md:border-0 md:px-0 md:pt-0"><Submit pill busy={a.busy} disabled={code.length !== 6}>Sign in</Submit>
          <button type="button" className="quiet" disabled={a.busy} onClick={() => a.run(async () => { await sendTo(login.challenge, who); toast("New code sent"); })}>Send a new code</button></div>
      </form>
    </Moment>
  );
  return (
    <Moment key="login" split low title="Sign in" sub="Welcome back">
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void a.run(async () => {
        const l = await api<{ challenge: string; people: Who[]; passkey: boolean }>("POST", "auth/start", { username, password });
        setLogin(l);
        if (l.passkey) setStep("passkey");
        else if (l.people.length === 1) await sendTo(l.challenge, l.people[0]); else setStep("who");
      }); }}>
        <Text label="Username" hint="Office staff: use your phone number." value={username} onChange={(v) => { setUser(v); a.clear(); }} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        <Text label="Password" type="password" value={password} onChange={(v) => { setPass(v); a.clear(); }} error={wrong ? a.error!.message : undefined} autoComplete="current-password" required />
        {!wrong && <Problem error={a.error} />}
        <div className="-mx-6 mt-1 border-t border-line px-6 pt-5 md:mx-0 md:border-0 md:px-0 md:pt-0"><Submit pill busy={a.busy}>Continue</Submit><p className="lead mt-3.5 text-center">Forgot it? Ask your leader.</p></div>
      </form>
    </Moment>
  );
}
