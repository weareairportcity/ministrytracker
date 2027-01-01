import pg from "pg";

pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1082, (v) => v); // date stays YYYY-MM-DD

const g = globalThis as { docketPool?: pg.Pool };
export const pool = (g.docketPool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export type Q = <T extends Row = Row>(sql: string, params?: unknown[]) => Promise<T[]>;

export const query: Q = async (sql, params) => (await pool.query(sql, params)).rows as never;

export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(async (sql, params) => (await c.query(sql, params)).rows as never);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** An error whose message is safe and useful to show. */
export class Oops extends Error {
  constructor(public status: number, message: string, public extra: Row = {}) { super(message); }
}

export const audit = (q: Q, actor: string, action: string, entity: string, id: string | null, detail?: unknown) =>
  q("INSERT INTO audit_log (actor, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)", [actor, action, entity, id, detail === undefined ? null : JSON.stringify(detail)]);
