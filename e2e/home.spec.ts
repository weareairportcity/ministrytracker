import { expect, test, type Browser } from "@playwright/test";
import { query } from "../src/server/db";
import { root, signIn, unit, user } from "../tests/helpers";
import { desk, phone, shot } from "./shot";

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  facebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/500.0]",
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
};
const errors: string[] = [];
async function open(b: Browser, o: object, token: string, standalone = false) {
  const c = await b.newContext(o);
  await c.addCookies([{ name: "docket_session", value: token, url: process.env.APP_URL! }]);
  if (standalone) await c.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  // What the phone answers when Docket asks for notifications.
  await c.addInitScript(() => {
    let now = "default", next = "granted";
    Object.assign(window, { say: (v: string, set?: boolean) => { next = v; if (set) now = v; } });
    Object.defineProperty(Notification, "permission", { get: () => now });
    Notification.requestPermission = async () => (now = next) as NotificationPermission;
    PushManager.prototype.getSubscription = async () => null;
    PushManager.prototype.subscribe = async () => ({ toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "B".repeat(87), auth: "B".repeat(22) } }) }) as unknown as PushSubscription;
  });
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto("/");
  return p;
}

test("phones have to add Docket to the Home Screen, and are shown how", async ({ browser }) => {
  const admin = await user("Ada Admin", "0240000501", "Admin");
  const fel = await unit(admin.api, await root(), "Fellowship", "Test Fellowship", { name: "Kojo Antwi", phone: "0240000510" });
  const { token } = await unit(fel.api, fel.id, "Cell", "Test Cell", { name: "Yaa Osei", phone: "0240000511" });
  const title = "Add Docket to your Home Screen";

  // iPhone: the steps, and no way into the app, whatever the address.
  const iphone = await open(browser, { ...phone, userAgent: UA.iphone }, token);
  await expect(iphone.getByRole("heading", { name: title })).toBeVisible();
  await expect(iphone.getByText("Tap Share", { exact: true })).toBeVisible();
  await expect(iphone.getByText("Sign in there once more if it asks.")).toBeVisible();
  await expect(iphone.getByRole("button")).toHaveCount(0);
  await shot(iphone, "iphone");
  await iphone.goto("/#/people"); await iphone.reload();
  await expect(iphone.getByRole("heading", { name: title })).toBeVisible();
  // There is no way past, only help.
  await expect(iphone.getByText("You can also sign in on a computer", { exact: false })).toBeVisible({ timeout: 25_000 });
  await expect(iphone.getByRole("button")).toHaveCount(0);
  await shot(iphone, "iphone-stuck");

  // Opened from the Home Screen: straight in, and the office can see that it is installed.
  const added = await open(browser, { ...phone, userAgent: UA.iphone }, token, true);
  await expect(added.getByRole("heading", { name: "Turn on notifications" })).toBeVisible();
  await expect(added.getByRole("button", { name: "Not now" })).toHaveCount(0);
  await shot(added, "alerts-ask");
  // The phone says no: how to turn them on, and no way in until they are.
  await added.evaluate(() => (window as never as { say: (v: string) => void }).say("denied"));
  await added.getByRole("button", { name: "Turn on" }).click();
  await expect(added.getByText("Turn on Allow Notifications")).toBeVisible();
  await shot(added, "alerts-blocked");
  await added.evaluate(() => { (window as never as { say: (v: string, now?: boolean) => void }).say("granted", true); dispatchEvent(new Event("focus")); });
  await expect(added.locator("nav:visible").first()).toBeVisible();
  expect((await query("SELECT bool_or(installed) i FROM sessions"))[0].i).toBe(true);

  // Inside another app nothing can be added, so it shows the way out first.
  const fb = await open(browser, { ...phone, userAgent: UA.facebook }, token);
  await expect(fb.getByRole("heading", { name: "Open Docket in Safari" })).toBeVisible();
  await shot(fb, "inside-facebook");

  // Android: the menu, or one button once the browser offers it.
  const android = await open(browser, { ...phone, userAgent: UA.android }, token);
  await expect(android.getByText("Open the browser menu")).toBeVisible();
  await shot(android, "android-menu");
  await android.evaluate(() => { const e = new Event("beforeinstallprompt", { cancelable: true }); Object.assign(e, { prompt: async () => { (window as never as { asked: boolean }).asked = true; }, userChoice: Promise.resolve({ outcome: "accepted" }) }); dispatchEvent(e); });
  await shot(android, "android-button");
  await android.getByRole("button", { name: "Add Docket" }).click();
  expect(await android.evaluate(() => (window as never as { asked: boolean }).asked)).toBe(true);
  await android.evaluate(() => dispatchEvent(new Event("appinstalled")));
  await expect(android.getByRole("heading", { name: "Docket is on your phone" })).toBeVisible();
  await shot(android, "android-added");
  await android.reload();
  await expect(android.getByRole("heading", { name: "Docket is on your phone" })).toBeVisible();
  await android.getByRole("button", { name: /Add it again/  }).click();
  await expect(android.getByRole("heading", { name: title })).toBeVisible();

  // First sign-in: this comes before choosing a password. Small phones fit too.
  await query("UPDATE unit_accounts SET must_change = true");
  const small = await open(browser, { ...phone, viewport: { width: 320, height: 568 }, userAgent: UA.iphone }, token);
  await expect(small.getByRole("heading", { name: title })).toBeVisible();
  await shot(small, "small-iphone");

  // Computers are not asked.
  const pc = await open(browser, desk, await signIn("0240000501", "password1", "0240000501"));
  await expect(pc.getByRole("heading", { name: title })).toHaveCount(0);
  await expect(pc.getByRole("heading", { name: "Sign in with a passkey" })).toBeVisible();
  expect(errors).toEqual([]);
});
