import { defineConfig } from "@playwright/test";
// Two independent halves, each with its own database and server, so they can run together: npm run test:e2e
const part = process.env.E2E_PART ?? "journey";
const port = part === "fees" ? 3112 : 3111;
const env = {
  DATABASE_URL: `${process.env.E2E_DATABASE_URL ?? "postgres://docket@127.0.0.1:54329/docket_e2e"}${part === "fees" ? "_fees" : ""}`,
  SMS_MODE: "log", SMS_LOG: `data/sms-e2e-${part}.log`, APP_URL: `http://localhost:${port}`,
};
Object.assign(process.env, env);
export default defineConfig({
  testDir: "e2e", testMatch: `${part}.spec.ts`, outputDir: `test-results/${part}`, workers: 1, timeout: 150_000, reporter: "list", globalSetup: "./e2e/setup.ts",
  use: { baseURL: env.APP_URL, trace: "retain-on-failure" },
  webServer: { command: `npx next start -p ${port}`, url: `${env.APP_URL}/manifest.webmanifest`, env, reuseExistingServer: false },
});
