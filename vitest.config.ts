import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { "@": path.resolve("src") } },
  test: { include: ["tests/**/*.test.ts"], fileParallelism: false, testTimeout: 20_000, env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://docket@127.0.0.1:54329/docket_test", SMS_MODE: "log", SMS_LOG: "data/sms-test.log", PUSH_MODE: "log", PUSH_LOG: "data/push-test.log", VAPID_PUBLIC_KEY: "test", APP_URL: "http://localhost" } },
});
