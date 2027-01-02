import { Oops, type Q } from "./db";

/** Everyone who can sign in: office accounts, and each leader or assistant once, however many units they lead. */
export const everyone = (q: Q) => q(`
  WITH who AS (
    SELECT 'user' kind, u.id, u.name, COALESCE((SELECT string_agg(x.name, ', ' ORDER BY x.name) FROM units x WHERE x.id = ANY(u.unit_ids)), 'Church office') || ', ' || r.name place, ARRAY[u.id] ids, u.must_change fresh, u.created_at since FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active
    UNION ALL
    SELECT 'leader', (array_agg(t.id ORDER BY l.rank, t.started_at))[1], (array_agg(t.name ORDER BY l.rank, t.started_at))[1], string_agg(u.name, ', ' ORDER BY l.rank, u.name), array_agg(t.id), bool_and(COALESCE(a.must_change, true)), min(a.first_issued_at)
    FROM leadership_terms t JOIN units u ON u.id = t.unit_id AND u.archived_at IS NULL JOIN levels l ON l.id = u.level_id LEFT JOIN unit_accounts a ON a.unit_id = u.id
    WHERE t.ended_at IS NULL AND t.phone IS NOT NULL GROUP BY t.phone
  )
  SELECT w.kind, w.id, w.name, w.place, w.fresh, w.since, x.seen "seenAt", x.device, COALESCE(x.installed, false) installed, COALESCE(x.alerts, false) alerts,
    GREATEST(x.began, (SELECT max(at) FROM audit_log g WHERE g.action = 'auth.in' AND g.entity_id = ANY(w.ids::text[]))) "lastIn"
  FROM who w LEFT JOIN LATERAL (
    SELECT max(s.created_at) began, max(s.seen_at) seen, (array_agg(s.device ORDER BY COALESCE(s.seen_at, s.created_at) DESC) FILTER (WHERE s.device IS NOT NULL))[1] device, bool_or(s.installed) installed,
      bool_or(EXISTS (SELECT 1 FROM push_subscriptions p WHERE p.session_hash = s.token_hash)) alerts
    FROM sessions s WHERE s.expires_at > now() AND (s.user_id = ANY(w.ids) OR s.term_id = ANY(w.ids))
  ) x ON true ORDER BY "lastIn" DESC NULLS LAST, w.name`);

const PROBLEMS = "('auth.wrong','auth.code','auth.passkey','auth.blocked','text.failed')";
const KINDS: Record<string, string> = {
  all: "true", signins: "g.action LIKE 'auth.%'", reports: "g.action LIKE 'report.%'", texts: "g.action LIKE 'text.%'", problems: `g.action IN ${PROBLEMS}`,
  changes: "g.action NOT LIKE 'auth.%' AND g.action NOT LIKE 'report.%' AND g.action NOT LIKE 'text.%'",
};
/** What happened, newest first. Only the parts support needs: never an amount, a password, a code or a whole phone number. */
export async function logs(q: Q, kind: string, find: string, before: number | null) {
  const where = KINDS[kind];
  if (!where) throw new Oops(400, "That link isn't right.");
  return q(`
    SELECT g.id, g.at, g.action, regexp_replace(g.actor, ' \\([^()]*\\)$', '') who, substring(g.actor from ' \\(([^()]*)\\)$') place, g.action IN ${PROBLEMS} problem,
      CASE WHEN g.action LIKE 'text.%' THEN (CASE g.detail->>'kind' WHEN 'code' THEN 'Sign-in code' ELSE 'Login details' END) || ' to ' || (g.detail->>'to')
        WHEN g.action LIKE 'auth.%' THEN g.detail->>'device'
        WHEN g.entity = 'obligation' THEN (SELECT COALESCE(s.name, l.name || ' meeting') || ', ' || u.name FROM obligations o JOIN units u ON u.id = o.unit_id JOIN levels l ON l.id = u.level_id LEFT JOIN services s ON s.id = o.service_id WHERE o.id::text = g.entity_id)
        WHEN g.entity = 'unit' THEN (SELECT name FROM units u WHERE u.id::text = g.entity_id)
        WHEN g.entity = 'week' THEN (SELECT name FROM weeks w WHERE w.id::text = g.entity_id)
        ELSE g.detail->>'name' END about,
      CASE WHEN g.action = 'text.failed' THEN g.detail->>'why' END why
    FROM audit_log g WHERE ${where} AND ($1::bigint IS NULL OR g.id < $1) AND ($2 = '' OR g.actor ILIKE '%' || $2 || '%') ORDER BY g.id DESC LIMIT 50`, [before, find.replace(/[%_\\]/g, "\\$&")]);
}
