/** Rules used by both the server and the phone. No server imports. */

export const PERMISSIONS = {
  "view.all": "See the whole church",
  "view.contacts": "See phone numbers and personal details",
  "view.money": "See offerings and fees",
  "structure.manage": "Manage units, leaders and logins",
  "people.manage": "Add and edit members",
  "weeks.manage": "Create and publish weeks and services",
  "online.enter": "Enter online totals",
  "reviews.decide": "Decide reviews",
  "reports.reopen": "Reopen closed reports",
  "offering.receive": "Receive and confirm offerings",
  "settings.manage": "Change levels, deadlines and fee rates",
  "accounts.manage": "Manage staff accounts and roles",
  "fees.waive": "Waive fees",
  "support.view": "See the support pages: users and logs",
} as const;
export type Permission = keyof typeof PERMISSIONS;
/** Pastors (who can waive fees) and support are never given offerings, whatever their role is called. The database holds to this too. */
export const NO_OFFERINGS: readonly Permission[] = ["fees.waive", "support.view"];
/** These change or show things for everyone, so an account that looks after only part of the church never has them, whatever its role says. */
export const sameName = (a: string, b: string) => { const k = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase(); return k(a) === k(b); };
/** "Sunday service", or "Sunday service 2" when that is taken. */
export const freeName = (name: string, taken: string[]) => { let n = name; for (let i = 2; taken.some((t) => sameName(t, n)); i++) n = `${name} ${i}`; return n; };
export const CHURCH_WIDE: readonly Permission[] = ["weeks.manage", "online.enter", "settings.manage", "accounts.manage", "support.view"];

/** "+233 24 123 4567", "233241234567" or "0241234567" → "0241234567", or null. */
export function ghanaPhone(input: string): string | null {
  let d = input.replace(/[\s\-().]/g, "").replace(/^\+/, "");
  if (d.startsWith("233") && d.length === 12) d = `0${d.slice(3)}`;
  return /^0\d{9}$/.test(d) ? d : null;
}

export const cedis = (pesewas: number) =>
  `GHS ${(pesewas / 100).toLocaleString("en-GH", { minimumFractionDigits: pesewas % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** "250", "250.5" or "1,250.50" → pesewas, or null. */
export function toPesewas(input: string): number | null {
  const s = input.replace(/[,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [c, p = ""] = s.split(".");
  return Number(c) * 100 + Number(p.padEnd(2, "0"));
}

/** What Moolre adds to the payer's prompt. Same published rates as Commune's moolreFeeFor. An estimate: Moolre charges the real one. */
export function moolreFee(pesewas: number): number {
  if (pesewas <= 0) return 0;
  const one = Math.ceil(pesewas / 100);
  return Math.min(1000, Math.max(50, one)) + Math.min(2000, one);
}

/** Attendance opens an hour before a service starts, so nobody reports one that hasn't happened. */
export const opensAt = (startsAt: string | Date) => new Date(+new Date(startsAt) - 3_600_000);

export const TZ = "Africa/Accra";
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o });
export const day = (d: string | Date) => fmt({ weekday: "short", day: "numeric", month: "short" }).format(new Date(d)).replace(",", "");
export const clock = (d: string | Date) => fmt({ hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(d)).replace(/\s/g, "").toLowerCase();
export const when = (d: string | Date) => `${day(d)}, ${clock(d)}`;
const hourOf = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "numeric", hour12: false }).format(d));
/** What a reminder says: "Sunday service is due tonight", "Send it before 11:59pm". */
export function dueWords(title: string, unit: string, due: Date, now = new Date()) {
  const today = day(due) === day(now);
  return { title: `${title} is due ${today ? (hourOf(due) >= 17 ? "tonight" : "today") : day(due)}`, body: `${unit}: send it before ${clock(due)}.` };
}
/** One more reminder, on the hour at least an hour before a deadline later today. Null if that is too soon to be of use. */
export function laterTime(due: Date, now = new Date()) {
  const at = new Date(Math.floor((+due - 3_600_000) / 3_600_000) * 3_600_000);
  return day(due) === day(now) && +at - +now > 1_800_000 ? { at, label: clock(at).replace(":00", "") } : null;
}

function ordinal(d: Date) {
  const n = d.getUTCDate();
  const s = n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s} ${fmt({ month: "long" }).format(d)}`;
}

export type Counts = { members: number; visitors: number; firstTimers: number };

/** The message leaders already send on WhatsApp. */
export function reportText(r: Counts & { title: string; date: string; level: string; unit: string; leader: string; /** Left out where watching online is not marked. */ online?: number; offering?: number | null; recipient?: string | null }) {
  const lines = [
    `${r.title.toUpperCase()} ATTENDANCE`, ordinal(new Date(r.date)), "",
    `${r.level}: ${r.unit}`, `${r.level} leader: ${r.leader}`,
    `No. of members in service: ${r.members}`, `No. of visitors: ${r.visitors}`, `No. of first timers: ${r.firstTimers}`, "",
    `Total attendance: ${r.members + r.visitors + r.firstTimers}`,
  ];
  if (r.online !== undefined) lines.push(`Watched online: ${r.online}`);
  if (r.offering != null) lines.push(`Offering: ${cedis(r.offering)}${r.recipient ? `, given to ${r.recipient}` : ""}`);
  return lines.join("\n");
}

/** What to call someone: "Pastor John" keeps the title, everyone else is their first name. */
export const firstName = (name: string) => name.match(/^(?:(?:pastor|ps|rev|bishop|deacon|deaconess|mr|mrs|ms|dr)\.?\s+)?\S+/i)?.[0] ?? name;
