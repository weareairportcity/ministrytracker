"use client";
import { opensAt, when } from "@/shared/rules";
import { useStore, type Report } from "./store";
import { Badge, type Tone } from "./ui";

/** A service that hasn't begun can't be reported yet. */
export const early = (r: Report) => r.kind === "service" && +opensAt(r.at) > Date.now();

/** Can this still be filled in and sent? */
export function isOpen(r: Report, now = Date.now()) {
  if (["cancelled", "excused", "review_late", "review_outage"].includes(r.status)) return false;
  return +new Date(r.dueAt) > now || Boolean(r.reopenedUntil && +new Date(r.reopenedUntil) > now);
}
type Status = { text: string; tone: Tone };
export function statusOf(r: Report): Status {
  switch (r.status) {
    case "submitted": return r.photoExpected && !r.hasPhoto ? { text: "Photo missing", tone: "warn" } : r.late ? { text: "Late", tone: "warn" } : { text: "Received", tone: "good" };
    case "skipped": return { text: "Not sent", tone: "soft" };
    case "expected": if (r.optional && !early(r)) return { text: +new Date(r.dueAt) > Date.now() ? "Optional" : "Not sent", tone: "soft" };
      return +new Date(r.dueAt) > Date.now() ? (early(r) ? { text: "Coming up", tone: "soft" } : { text: "Not sent", tone: "info" }) : { text: "Closed", tone: "bad" };
    case "missed": return isOpen(r) ? { text: "Reopened", tone: "warn" } : { text: "Missed", tone: "bad" };
    case "review_no_meeting": return { text: "No meeting", tone: "warn" };
    case "review_late": return { text: "Came late", tone: "warn" };
    case "review_outage": return { text: "App was down", tone: "warn" };
    case "excused": return { text: r.optional && r.noMeetingReason ? "No meeting" : "Excused", tone: "soft" };
    default: return { text: "Cancelled", tone: "soft" };
  }
}
export function StatusBadge({ report }: { report: Report }) {
  const out = useStore().outbox.find((o) => o.reportId === report.id);
  const s: Status = out ? (out.problem ? { text: "Needs fixing", tone: "bad" } : out.sent ? { text: "Sending photo", tone: "info" } : { text: "On this phone", tone: "info" }) : statusOf(report);
  return <span key={s.text} className="pop inline-flex shrink-0"><Badge tone={s.tone}>{s.text}</Badge></span>;
}
export const dueText = (r: Report) => (+new Date(r.dueAt) > Date.now() ? `Due ${when(r.dueAt)}` : r.reopenedUntil && +new Date(r.reopenedUntil) > Date.now() ? `Open until ${when(r.reopenedUntil)}` : `Was due ${when(r.dueAt)}`);
/** Still to come from somebody who has to send it. */
export const isMissing = (r: Report) => !r.optional && ["expected", "missed"].includes(r.status);
/** Missing it costs nothing: an optional unit, or a week without fees. A fee already charged still counts. */
export const noFee = (r: Report) => !r.owed && (r.optional || r.fines === false);
/** How long is left, in the largest whole unit. */
export function timeLeft(r: Report) {
  const end = +new Date(r.dueAt) > Date.now() ? r.dueAt : r.reopenedUntil;
  const m = end ? Math.floor((+new Date(end) - Date.now()) / 60_000) : 0;
  if (m < 1) return null;
  const [n, word] = m >= 2880 ? [Math.floor(m / 1440), "day"] : m >= 60 ? [Math.floor(m / 60), "hour"] : [m, "minute"];
  return `${n} ${word}${n === 1 ? "" : "s"} left`;
}
