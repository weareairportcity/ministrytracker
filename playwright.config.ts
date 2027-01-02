import { defineConfig } from "@playwright/test";
// Five independent parts, each with its own database and server, so they can run together: npm run test:e2e
const part = process.env.E2E_PART ?? "journey";
const port = { journey: 3111, fees: 3112, alerts: 3113, home: 3114, weeks: 3115 }[part]!;
const env = {
  DATABASE_URL: `${process.env.E2E_DATABASE_URL ?? "postgres://docket@127.0.0.1:54329/docket_e2e"}${part === "journey" ? "" : `_${part}`}`,
  SMS_MODE: "log", SMS_LOG: `data/sms-e2e-${part}.log`, APP_URL: `http://localhost:${port}`,
  // A throwaway public key: alerts are written to a file, never sent.
  ...(["alerts", "home"].includes(part) && { PUSH_MODE: "log", PUSH_LOG: `data/push-e2e-${part}.log`, VAPID_PUBLIC_KEY: "BCnWP7aw0G5n1xmQPbh4X_UW2jxvcuq0uYpF-Xlv8zVvI8qqpw9DqU3_uaBXxn0_AslHhboCpfkVl_KgGtLpbok" }),
};
Object.assign(process.env, env);
export default defineConfig({
  testDir: "e2e", testMatch: `${part}.spec.ts`, outputDir: `test-results/${part}`, workers: 1, timeout: 150_000, reporter: "list", globalSetup: "./e2e/setup.ts",
  use: { baseURL: env.APP_URL, trace: "retain-on-failure" },
  webServer: { command: `npx next start -p ${port}`, url: `${env.APP_URL}/manifest.webmanifest`, env, reuseExistingServer: false },
});
