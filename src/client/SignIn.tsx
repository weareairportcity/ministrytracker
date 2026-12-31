"use client";
import { useState } from "react";
import { api, refresh, flush } from "./store";
import { Problem, Submit, Text, useAction } from "./ui";

type Who = { id: string; name: string; role: string; phone: string };
const Frame = ({ title, lead, children }: { title: string; lead: string; children: React.ReactNode }) => (
  <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
    <div className="flex flex-col gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.svg" alt="" className="size-12" />
      <div><h1 className="text-[30px] leading-[1.2] tracking-[-0.75px]">{title}</h1><p className="mt-1 text-[16px] text-muted">{lead}</p></div>
    </div>
    {children}
  </main>
);

export function SignIn() {
  const [step, setStep] = useState<"login" | "who" | "code">("login");
  const [username, setUser] = useState(""), [password, setPass] = useState(""), [code, setCode] = useState("");
  const [login, setLogin] = useState<{ challenge: string; people: Who[] } | null>(null);
  const [who, setWho] = useState<Who | null>(null);
  const a = useAction();
  const sendTo = async (challenge: string, w: Who) => { setWho(w); await api("POST", "auth/send", { challenge, personId: w.id }); setCode(""); setStep("code"); };
  const restart = () => { setStep("login"); setPass(""); setCode(""); a.clear(); };

  if (step === "who" && login) return (
    <Frame title="Who is signing in?" lead="We'll text a code to your phone.">
      <div className="card rows overflow-hidden">{login.people.map((p) => <button key={p.id} type="button" className="row" disabled={a.busy} onClick={() => a.run(() => sendTo(login.challenge, p))}><span className="flex flex-1 flex-col"><span className="text-[16px] font-medium">{p.name}</span><span className="text-muted">{p.role === "assistant" ? "Assistant" : "Leader"} · {p.phone}</span></span></button>)}</div>
      <Problem error={a.error} />
      <button type="button" className="btn text-muted" onClick={restart}>Use another login</button>
    </Frame>
  );
  if (step === "code" && login && who) return (
    <Frame title="Enter your code" lead={`Sent to ${who.phone}. It works for 10 minutes.`}>
      <form className="card flex flex-col gap-4 p-5" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { await api("POST", "auth/verify", { challenge: login.challenge, code }); location.hash = "#/"; await refresh(); void flush(); }); }}>
        <Text label="6-digit code" value={code} onChange={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus className="!text-[24px] font-semibold tracking-[0.05em] tabular-nums" />
        <Problem error={a.error} />
        <Submit busy={a.busy} disabled={code.length !== 6}>Sign in</Submit>
      </form>
      <div className="flex flex-wrap justify-center gap-2"><button type="button" className="btn text-muted" disabled={a.busy} onClick={() => a.run(() => sendTo(login.challenge, who))}>Send a new code</button><button type="button" className="btn text-muted" onClick={restart}>Start again</button></div>
    </Frame>
  );
  return (
    <Frame title="Ministry Tracker" lead="The Airport City Church">
      <form className="card flex flex-col gap-4 p-5" onSubmit={(e) => { e.preventDefault(); void a.run(async () => {
        const l = await api<{ challenge: string; people: Who[] }>("POST", "auth/start", { username, password });
        setLogin(l);
        if (l.people.length === 1) await sendTo(l.challenge, l.people[0]); else setStep("who");
      }); }}>
        <Text label="Username" hint="Church staff: use your phone number." value={username} onChange={setUser} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        <Text label="Password" type="password" value={password} onChange={setPass} autoComplete="current-password" required />
        <Problem error={a.error} />
        <Submit busy={a.busy}>Continue</Submit>
      </form>
      <p className="px-1 text-muted">Forgot your login? Ask the leader above you to reset it.</p>
    </Frame>
  );
}

export function NewPassword() {
  const [p, setP] = useState(""), [again, setAgain] = useState("");
  const a = useAction();
  return (
    <Frame title="Choose a password" lead="It replaces the one you were given. Your assistants use it too.">
      <form className="card flex flex-col gap-4 p-5" onSubmit={(e) => { e.preventDefault(); void a.run(async () => { if (p !== again) throw new Error("The two passwords don't match."); await api("POST", "auth/password", { password: p }); await refresh(); }); }}>
        <Text label="New password" type="password" hint="At least 8 characters." value={p} onChange={setP} autoComplete="new-password" minLength={8} required />
        <Text label="Type it again" type="password" value={again} onChange={setAgain} autoComplete="new-password" required />
        <Problem error={a.error} />
        <Submit busy={a.busy}>Save password</Submit>
      </form>
    </Frame>
  );
}
