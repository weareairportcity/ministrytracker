import type { Metadata } from "next";
import { ChurchLogo, Crowd, Logo } from "@/client/art";
import { LiveSlip, Plate } from "./live";
import s from "./welcome.module.css";

export const metadata: Metadata = {
  title: "Docket, the church attendance app",
  description: "Docket is how cell and fellowship leaders at The Airport City Church take attendance and send their reports.",
  robots: { index: true },
};

const Open = ({ children = "Open Docket" }: { children?: string }) => <a href="/" className={s.button}>{children}</a>;

/** The same slip, further along each time. */
const Step = ({ ticked, note, tone }: { ticked: number; note: string; tone?: "wait" | "done" }) => (
  <div data-ui className={`${s.slip} ${s.mini}`}>
    <p className="font-semibold">Sunday service</p>
    <ul className="my-3 flex flex-col gap-2.5">{["Ama Mensah", "Kofi Boateng", "Esi Quaye"].map((n, i) => <li key={n} className="flex items-center gap-2.5 text-[15px]"><i aria-hidden className={i < ticked ? s.tick : s.hole} />{n}<span className="sr-only">{i < ticked ? ", here" : ", not marked"}</span></li>)}</ul>
    <p className={`${s.note} ${tone ? s[tone] : ""}`}>{note}</p>
  </div>
);

const HOLDS = [["Who came", "Tick a list or swipe, one person at a time."], ["New people", "A name and a number is enough. The rest can wait."], ["Visitors", "Just the count, for the day."], ["Offering", "The amount, and who you gave it to. They confirm it."], ["A photo", "One picture of your meeting."]];
const ASKED = [
  ["What if there is no signal?", "Take attendance as usual. It stays on your phone, and sends when you are back online with Docket open."],
  ["Do I need to install it?", "No. It opens in your phone’s browser. You can add it to your home screen so it opens like any other app."],
  ["When can I start?", "One hour before the service begins."],
  ["When are reports due?", "Cell and fellowship meetings by Saturday, 11:59pm. Sunday service by Sunday, 11:59pm. Wednesday service by Wednesday, 11pm. You get a text before then."],
  ["What if I miss it?", "A missed report adds a fee of GHS 100. Only the Pastor can remove it."],
  ["Who can see our members?", "You, the leaders above you, and the church office."],
];

export default function Welcome() {
  return (
    <div className={s.page}>
      <a href="#main" className={s.skip}>Skip to content</a>
      <header className={s.top}>
        <a href="/welcome" className={s.word}><Logo height={38} /></a>
        <nav aria-label="Page"><a href="#how">How it works</a><a href="#office">For the office</a><a href="#questions">Questions</a></nav>
      </header>

      <main id="main">
        <section className={s.hero}>
          <div className={s.say}>
            <h1>Know who came to church</h1>
            <p>Docket is the attendance and report app for cell and fellowship leaders at The Airport City Church.</p>
            <Open />
          </div>
          <div className={s.stage}><LiveSlip /></div>
        </section>

        <section id="how" aria-labelledby="how-h" className={s.steps}>
          <div><Step ticked={0} note="Due Sun, 11:59pm" /><div><h2 id="how-h">How it works</h2><p>First, a report is due.</p></div></div>
          <div><Step ticked={2} note="2 here, 1 to mark" /><p>Then you tick who came.</p></div>
          <div><Step ticked={3} note="Saved on this phone" tone="wait" /><p>No signal? It waits.</p></div>
          <div><Step ticked={3} note="Sent, on time" tone="done" /><p>Back online? It sends.</p></div>
        </section>

        <Plate />

        <section aria-labelledby="holds-h" className={s.holds}>
          <div className={s.up}><h2 id="holds-h">One slip holds it all</h2><p>No paper, and no long message to type on WhatsApp.</p></div>
          <div className={`${s.slip} ${s.big}`}><dl>{HOLDS.map(([a, b]) => <div key={a} className={s.up}><dt>{a}</dt><dd>{b}</dd></div>)}</dl></div>
        </section>

        <section aria-labelledby="signal-h" className={s.signal}>
          <div className={s.up}><h2 id="signal-h">Bad signal is fine</h2><p>Mark everyone in church, even with no internet. You always see if the report is still on your phone or has reached the office.</p></div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <figure className={s.up}><img src="/welcome/saved.webp" width={780} height={1688} loading="lazy" alt="Docket on a phone: Saved on this phone. It will send when you have signal." /><figcaption>No signal</figcaption></figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <figure className={s.up}><img src="/welcome/sent.webp" width={780} height={1688} loading="lazy" alt="Docket on a phone: Report sent, on time. 5 at church, 1 absent, 1 first timer." /><figcaption>Back online</figcaption></figure>
        </section>

        <section id="office" aria-labelledby="office-h" className={s.office}>
          <div className={s.officeSay}><h2 id="office-h" className={s.up}>The office sees every report</h2><p className={s.up}>See who was at church, who came for the first time, and which cells have not sent. Call the leader straight from the list.</p></div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className={s.window}><img src="/welcome/office.webp" width={2200} height={1375} loading="lazy" alt="The office screen: 81 at church, 11 of 14 reports in, and the 3 cells that have not sent." /></div>
          <p className={s.small}>The people and numbers on this page are examples.</p>
        </section>

        <section id="questions" aria-labelledby="q-h" className={s.asked}>
          <h2 id="q-h">Questions leaders ask</h2>
          <div>{ASKED.map(([q, a], i) => <details key={q} name="asked" open={!i} className={s.up}><summary>{q}<i aria-hidden /></summary><p>{a}</p></details>)}</div>
        </section>

        <section aria-labelledby="go-h" className={s.go}>
          <div className={s.goSay}><div><h2 id="go-h">See you on Sunday</h2><p>Sign in with the username and password your church gave you.</p><Open /></div><ChurchLogo width={190} left /></div>
          <Crowd rows={4} width={1440} height={430} size={118} className={s.crowd} />
        </section>
      </main>

      <footer className={s.foot}>
        <p aria-hidden className={s.build}>{[..."Docket"].map((c, i) => <span key={i}>{c}</span>)}</p>
        <div><p>Docket, for The Airport City Church</p><nav aria-label="Footer"><a href="#how">How it works</a><a href="#questions">Questions</a><a href="/">Sign in</a></nav></div>
      </footer>
    </div>
  );
}
