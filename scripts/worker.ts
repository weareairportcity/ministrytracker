import "./env";
import { pool } from "../src/server/db";
import { tick } from "../src/server/jobs";

const web = process.env.HEALTH_URL || `${process.env.APP_URL || "http://localhost:3000"}/api/v1/health`;
const healthy = () => fetch(web, { signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
let stop = false;
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { stop = true; });
console.log("worker started");
while (!stop) {
  await tick(healthy);
  for (let i = 0; i < 20 && !stop; i++) await new Promise((r) => setTimeout(r, 1000));
}
await pool.end();
