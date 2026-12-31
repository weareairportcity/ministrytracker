"use client";
import { opensAt, when } from "@/shared/rules";
import { useStore, type Report } from "./store";
import { Badge } from "./ui";

/** A service that hasn't begun can't be reported yet. */
export const early = (r: Report) => r.kind === "service" && +opensAt(r.at) > Date.now();

/** Can this still be filled in and sent? */
export function isOpen(r: Report, now = Date.now()) {
  if (["cancelled", "excused", "review_late", "review_outage"].includes(r.status)) return false;
  return +new Date(r.dueAt) > now || Boolean(r.reopenedUntil && +new Date(r.reopenedUntil) > now);
}
export function statusOf(r: Report): { text: string; tone: "solid" | "soft" | "line" | "red" } {
  switch (r.status) {
    case "submitted": return r.photoExpected && !r.hasPhoto ? { text: "Photo missing", tone: "red" } : r.late ? { text: "Late", tone: "red" } : { text: "Received", tone: "solid" };
    case "expected": return +new Date(r.dueAt) > Date.now() ? { text: early(r) ? "Coming up" : "Not sent", tone: "line" } : { text: "Closed", tone: "red" };
    case "missed": return isOpen(r) ? { text: "Reopened", tone: "red" } : { text: "Missed", tone: "red" };
    case "review_no_meeting": return { text: "No meeting, in review", tone: "soft" };
    case "review_late": return { text: "Arrived late, in review", tone: "soft" };
    case "review_outage": return { text: "App was down, in review", tone: "soft" };
    case "excused": return { text: "Excused", tone: "soft" };
    default: return { text: "Cancelled", tone: "soft" };
  }
}
export function StatusBadge({ report }: { report: Report }) {
  const out = useStore().outbox.find((o) => o.reportId === report.id);
  const s = out ? (out.problem ? { text: "Needs attention", tone: "red" as const } : { text: out.sent ? "Sending photo" : "Saved on this phone", tone: "line" as const }) : statusOf(report);
  return <span className="self-start"><Badge tone={s.tone}>{s.text}</Badge></span>;
}
export const dueText = (r: Report) => (+new Date(r.dueAt) > Date.now() ? `Due ${when(r.dueAt)}` : r.reopenedUntil && +new Date(r.reopenedUntil) > Date.now() ? `Open until ${when(r.reopenedUntil)}` : `Was due ${when(r.dueAt)}`);
