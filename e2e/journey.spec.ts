import { readFileSync } from "node:fs";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";
import { desk, phone, shot } from "./shot";

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const errors: string[] = [];
const texts = (to: string) => readFileSync(process.env.SMS_LOG!, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { phone: string; text: string }).filter((m) => m.phone === to);
async function open(b: Browser, o: object) {
  const c = await b.newContext(o);
  const p = await c.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  return [c, p] as [BrowserContext, Page];
}
/** A phone or computer that can make passkeys, and always says yes. */
async function passkeyDevice(p: Page) {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
}
/** The whole first sign-in: login, code, own password, how to mark, first person, IDs. */
async function signIn(p: Page, user: string, pass: string, to: string, name?: string, o: { at?: string; first?: [string, string]; leader?: boolean; passkey?: "add" | "later" } = {}) {
  await p.goto(o.at ?? "/");
  await p.getByLabel("Username").fill(user);
  await p.getByLabel("Password").fill(pass);
  if (name) await shot(p, `${name}-sign-in`);
  await p.getByRole("button", { name: "Continue" }).click();
  await expect(p.getByRole("heading", { name: "Enter the code" })).toBeVisible();
  if (name) await shot(p, `${name}-code`);
  await p.getByLabel("6-digit code").fill(texts(to).filter((t) => /sign-in code/.test(t.text)).pop()!.text.slice(0, 6));
  await p.getByRole("button", { name: "Sign in" }).click();
  await expect(p.getByRole("heading", { name: /^Welcome/ })).toBeVisible();
  if (name) await shot(p, `${name}-welcome`);
  await p.getByRole("button", { name: "Get started" }).click();
  await p.getByLabel("New password").fill("a-good-password");
  if (name) await shot(p, `${name}-password`);
  await p.getByRole("button", { name: "Save password" }).click();
  if (o.leader) {
    await expect(p.getByRole("heading", { name: "How will you mark people?" })).toBeVisible();
    if (name) await shot(p, `${name}-way`);
    await p.getByRole("button", { name: "Continue" }).click();
  }
  if (o.first) {
    await p.getByLabel("Name").fill(o.first[0]);
    await p.getByLabel("Phone number").fill(o.first[1]);
    await p.getByRole("button", { name: "Add to my cell" }).click();
    await expect(p.getByText(o.first[0])).toBeVisible();
    if (name) await shot(p, `${name}-first-people`);
    await p.getByRole("button", { name: "Continue" }).click();
  }
  await expect(p.getByRole("heading", { name: "You are all set" })).toBeVisible();
  await expect(p.getByText(/^TACC[A-Z]*\d+/).first()).toBeVisible();
  if (name) await shot(p, `${name}-ids`);
  await p.getByRole("button", { name: o.at ? "Open the report" : "Go to Home" }).click();
  if (o.at) return;
  if (o.passkey) {
    await expect(p.getByRole("heading", { name: "Sign in with a passkey" })).toBeVisible();
    if (name) await shot(p, `${name}-ask-passkey`);
    await p.getByRole("button", { name: o.passkey === "add" ? "Add a passkey" : "Not now" }).click();
  }
  await expect(p.locator("nav:visible").first()).toBeVisible();
}
const login = (to: string) => { const t = texts(to).filter((m) => /Password:/.test(m.text)).pop()!.text; return { user: t.match(/Username: (\S+)/)![1], pass: t.match(/Password: (\S+)/)![1] }; };
async function swipe(p: Page, dx: number, dy: number) {
  const b = (await p.getByTestId("card").boundingBox())!;
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await p.mouse.move(x, y); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
  await p.mouse.up();
}
const photo = () => sharp({ create: { width: 900, height: 700, channels: 3, background: "#8a8a8a" } }).jpeg().toBuffer();

test("a church week, from setup to totals", async ({ browser }) => {
  const pw = JSON.parse(readFileSync("test-results/logins.json", "utf8"));
  const today = new Date().toISOString().slice(0, 10);

  // The office sets up a cell's fellowship and publishes a week.
  const [, admin] = await open(browser, desk);
  await passkeyDevice(admin);
  await signIn(admin, "adamensah", pw.admin, "0240000001", "admin", { passkey: "add" });
  // Next time the passkey takes the place of the code.
  await admin.goto("/#/me");
  await expect(admin.getByText(/^Added /)).toBeVisible();
  await shot(admin, "admin-profile-passkey");
  await admin.getByRole("button", { name: "Sign out" }).click();
  await admin.getByLabel("Username").fill("adamensah");
  await admin.getByLabel("Password").fill("a-good-password");
  await admin.getByRole("button", { name: "Continue" }).click();
  await expect(admin.getByRole("heading", { name: "Use your passkey" })).toBeVisible();
  await shot(admin, "admin-use-passkey");
  await admin.getByRole("button", { name: "Continue" }).click();
  await expect(admin.locator("nav:visible").first()).toBeVisible();
  await shot(admin, "admin-empty-overview");
  await admin.getByRole("link", { name: "Units" }).first().click();
  for (const u of ["PFCC 1", "Pastor's Group", "Empowered"]) await admin.getByRole("link", { name: new RegExp(`^${u}`) }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "Empowered" })).toBeVisible();
  await admin.getByRole("button", { name: "Add leader" }).click();
  await admin.getByLabel("Name").fill("Kojo Antwi");
  await admin.getByLabel("Phone number").fill("024 000 0010");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByText("We sent this by SMS.")).toBeVisible();
  await shot(admin, "admin-unit-login");
  await admin.getByRole("button", { name: "Done" }).click();
  await admin.goto("/#/weeks");
  await admin.getByRole("button", { name: "New week" }).click();
  await admin.getByRole("checkbox", { name: /Charge fees/ }).uncheck();
  await expect(admin.getByText("Nobody pays for a missed report this week.")).toBeVisible();
  await shot(admin, "admin-new-week");
  await admin.getByRole("button", { name: "Create draft" }).click();
  await expect(admin.getByText("No fees this week", { exact: true })).toBeVisible();
  await shot(admin, "admin-week-no-fees");
  await admin.getByRole("button", { name: "Turn fees on" }).click();
  await expect(admin.getByText("Fees are on", { exact: true }).first()).toBeVisible();
  await admin.getByRole("link", { name: "Add service" }).click();
  await admin.getByLabel("Name", { exact: true }).fill("Thanksgiving service");
  await admin.getByLabel("Date").fill(today);
  await admin.getByLabel("Starts").fill("00:00");
  await admin.getByLabel("Venue").fill("Main Auditorium");
  await admin.getByRole("button", { name: "Both" }).click();
  await shot(admin, "admin-service");
  await admin.getByRole("button", { name: "Save service" }).click();
  await shot(admin, "admin-week-draft");
  await admin.getByRole("button", { name: "Publish Week 1" }).click();
  await shot(admin, "admin-publish");
  await admin.getByRole("button", { name: "Publish now" }).click();
  await expect(admin.getByRole("button", { name: /Publish/ })).toHaveCount(0);

  // The fellowship leader creates a cell on a phone.
  const [, fel] = await open(browser, phone);
  const f = login("0240000010");
  await signIn(fel, f.user, f.pass, "0240000010", undefined, { leader: true });
  await fel.getByRole("link", { name: "More" }).click();
  await fel.getByRole("link", { name: "Units" }).click();
  await fel.getByRole("button", { name: "Add cell" }).click();
  await fel.getByLabel("Cell name").fill("Empowered Cell 2");
  await fel.getByLabel("Leader's name").fill("Yaa Osei");
  await fel.getByLabel("Leader's phone number").fill("0240000011");
  await shot(fel, "leader-add-cell");
  await fel.getByRole("button", { name: "Create cell" }).click();
  await fel.getByRole("button", { name: "Done" }).click();
  // An assistant can be added before their number is known.
  await fel.getByRole("button", { name: "Add assistant" }).click();
  await fel.getByRole("button", { name: "Someone not on the list" }).click();
  await fel.getByLabel("Name").fill("Adwoa Mensah");
  await fel.getByRole("button", { name: "Save" }).click();
  await expect(fel.getByText("No number, can't sign in yet")).toBeVisible();
  await shot(fel, "leader-assistant-no-number");
  await fel.getByRole("button", { name: "Add number for Adwoa Mensah" }).click();
  await fel.getByLabel("Phone number").fill("0240000019");
  await shot(fel, "leader-assistant-number");
  await fel.getByRole("button", { name: "Save" }).click();
  await fel.getByRole("button", { name: "Done" }).click();
  await expect(fel.getByText("No number, can't sign in yet")).toHaveCount(0);
  await fel.getByRole("button", { name: "Edit Adwoa Mensah" }).click();
  await fel.getByRole("button", { name: "Remove" }).click();
  await expect(fel.getByRole("button", { name: "Edit Adwoa Mensah" })).toHaveCount(0);

  // The cell leader signs in, adds members and takes attendance.
  const [ctx, cell] = await open(browser, phone);
  const c = login("0240000011");
  // They come from the link in the reminder text, and land on that report once signed in.
  const due = (await db.query("SELECT o.id FROM obligations o JOIN units u ON u.id=o.unit_id JOIN services s ON s.id=o.service_id WHERE u.name='Empowered Cell 2' AND s.name='Thanksgiving service'")).rows[0].id;
  await signIn(cell, c.user, c.pass, "0240000011", "leader", { at: `/r/${due.slice(0, 8)}`, first: ["Ama Mensah", "0241110010"], leader: true });
  await expect(cell.getByRole("heading", { name: "Who is present?" }).first()).toBeVisible();
  await cell.goto("/#/");
  await shot(cell, "leader-home");
  await cell.goto("/#/member/new");
  await shot(cell, "leader-add-member");
  const names = ["Kofi Boateng", "Esi Quaye", "Nana Akua Owusu-Ansah", "Kwame Asante"];
  for (const [i, name] of names.entries()) {
    await cell.getByLabel("Name").fill(name);
    await cell.getByLabel("Phone number").fill(`02411100${11 + i}`);
    await cell.getByRole("button", { name: i < names.length - 1 ? "Save and add another" : "Add member" }).click();
    if (i < names.length - 1) await expect(cell.getByLabel("Name")).toHaveValue("");
  }
  await expect(cell.getByText(/^6 people/)).toBeVisible();
  await shot(cell, "leader-people");
  await cell.getByRole("link", { name: /Kofi Boateng/ }).click();
  await expect(cell.getByText(/^TACC[A-Z]*\d+/).first()).toBeVisible();
  await shot(cell, "leader-member");
  await cell.goto("/#/");
  await cell.getByRole("link", { name: /6 people with missing details/ }).click();
  await expect(cell.getByText("Needs residence, school or work, birthday, date joined, foundation school")).toHaveCount(6);
  await shot(cell, "leader-to-complete");
  await cell.goto("/#/");
  await cell.getByRole("link", { name: /Thanksgiving service/ }).click(); // On a Saturday the meeting report is due at the same time, and the main button may offer that.
  await expect(cell.getByText("6 will be absent")).toBeVisible();
  await shot(cell, "attendance-list-empty");

  await expect(cell.getByRole("button", { name: "Yaa Osei Leader" })).toBeVisible();

  // Swipe: right, left, then undo. Half a swipe, or one downwards, must do nothing.
  await cell.getByRole("button", { name: "Swipe" }).click();
  const card = cell.getByTestId("card");
  await expect(card).toContainText("Ama Mensah");
  await expect(cell.getByRole("button", { name: "Present", exact: true })).toBeInViewport({ ratio: 1 });
  await swipe(cell, 30, 0); await cell.waitForTimeout(300);
  await swipe(cell, 0, 220); await cell.waitForTimeout(300);
  await expect(cell.getByText("Person 1 of 6")).toBeVisible();
  const b = (await card.boundingBox())!;
  await cell.mouse.move(b.x + 100, b.y + 100); await cell.mouse.down(); await cell.mouse.move(b.x + 170, b.y + 104, { steps: 5 });
  await shot(cell, "attendance-swipe");
  await cell.mouse.move(b.x + 340, b.y + 110, { steps: 4 }); await cell.mouse.up();
  await expect(card).toContainText("Esi Quaye");
  await cell.keyboard.press("ArrowRight");
  await expect(card).toContainText("Kofi Boateng");
  await swipe(cell, -260, 10);
  await expect(card).toContainText("Kwame Asante");
  await expect(cell.getByText("Person 4 of 6")).toBeVisible();
  await cell.getByRole("button", { name: "Undo" }).click();
  await expect(card).toContainText("Kofi Boateng");
  await cell.getByRole("button", { name: "Absent", exact: true }).click();
  await cell.keyboard.press("ArrowRight"); await cell.keyboard.press("ArrowRight");
  await expect(card).toContainText("Yaa Osei"); // the leader is marked like everyone else
  await expect(card).toContainText("Leader");
  await shot(cell, "attendance-swipe-leader");
  await cell.keyboard.press("ArrowRight");
  await expect(cell.getByText("Everyone is marked")).toBeVisible();
  await shot(cell, "attendance-swipe-done");
  await cell.getByRole("button", { name: "List" }).click();
  await cell.getByRole("button", { name: "Add person" }).click();
  await cell.getByRole("dialog").getByLabel("Name").fill("Abena First");
  await cell.getByRole("dialog").getByLabel("Phone number").fill("0201234567");
  await shot(cell, "attendance-add-person");
  await cell.getByRole("button", { name: "Add first timer" }).click();
  await shot(cell, "attendance-list");
  await cell.getByRole("button", { name: "Continue" }).click();
  await shot(cell, "attendance-review");

  // No signal: it is kept, survives a full reload, then sends itself.
  await cell.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await cell.waitForTimeout(1500);
  await ctx.setOffline(true);
  await cell.getByRole("button", { name: "Send report" }).click();
  await expect(cell.getByRole("heading", { name: "Saved on this phone" })).toBeVisible();
  await shot(cell, "offline-saved");
  await cell.reload();
  await expect(cell.getByRole("heading", { name: "Saved on this phone" })).toBeVisible();
  expect((await db.query("SELECT count(*)::int n FROM obligations WHERE status='submitted'")).rows[0].n).toBe(0);
  await ctx.setOffline(false);
  await expect(cell.getByRole("heading", { name: "Report sent" })).toBeVisible({ timeout: 30_000 });
  await shot(cell, "report-sent");
  expect((await db.query("SELECT mark, count(*)::int n FROM attendance_marks GROUP BY 1 ORDER BY 1")).rows).toEqual([{ mark: "absent", n: 1 }, { mark: "first_timer", n: 1 }, { mark: "present", n: 5 }]);

  // Changing it before the deadline starts from what was sent.
  await cell.getByRole("link", { name: "Done" }).click();
  await shot(cell, "leader-home-done");
  await cell.goto(`/#/report/${due}/view`);
  await shot(cell, "report-view");
  // The reminder link again, now that they are signed in: a fresh tab, as an SMS app opens it.
  const tab = await ctx.newPage();
  await tab.goto(`/r/${due.slice(0, 8)}`);
  await expect(tab.getByRole("heading", { level: 1, name: "Thanksgiving service" })).toBeVisible();
  await tab.getByRole("link", { name: "Back" }).click();
  await expect(tab.getByRole("heading", { name: /^Good / })).toBeVisible();
  await tab.close();
  await cell.getByRole("link", { name: /Change before/ }).click();
  await cell.getByRole("button", { name: "Kofi Boateng", pressed: false }).click();
  await cell.getByRole("button", { name: "Continue" }).click();
  await cell.getByRole("button", { name: "Send report" }).click();
  await expect(cell.getByRole("heading", { name: "Report sent" })).toBeVisible();
  await expect.poll(async () => (await db.query("SELECT max(version)::int v FROM obligations")).rows[0].v).toBe(2);

  // The fellowship meeting report: whole fellowship, offering, photo.
  await fel.goto("/"); await fel.reload();
  await fel.getByRole("link", { name: "Start meeting report" }).click();
  await fel.getByRole("button", { name: "Everyone is present" }).click();
  await fel.getByRole("button", { name: "Continue" }).click();
  await fel.getByRole("link", { name: "Continue" }).click();
  await fel.getByRole("button", { name: "Send report" }).click();
  await expect(fel.getByText("Add a photo of the meeting.")).toBeVisible();
  await shot(fel, "meeting-errors");
  await fel.getByLabel("Offering (GHS)").fill("250.50");
  await fel.getByLabel("Given to").selectOption({ label: "Ada Mensah" });
  await fel.locator("input[type=file]").setInputFiles({ name: "m.heic", mimeType: "image/heic", buffer: Buffer.from("not a picture") });
  await expect(fel.getByText("This phone can't open that photo.", { exact: false })).toBeVisible();
  await fel.locator("input[type=file]").setInputFiles({ name: "m.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await expect(fel.getByAltText("Meeting photo")).toBeVisible();
  await shot(fel, "meeting-details");
  const sent = fel.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/photo"));
  await fel.getByRole("button", { name: "Send report" }).click();
  expect((await sent).headers()["content-type"]).toBe("image/webp");
  await expect(fel.getByRole("heading", { name: "Report sent" })).toBeVisible();
  await shot(fel, "meeting-sent");
  const met = fel.url().match(/report\/([^/]+)/)![1];
  await fel.goto(`/#/report/${met}/view`);
  await expect(fel.getByText("Pending")).toBeVisible();
  expect(await fel.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("docket-given-")))).toBe(true);

  // The office confirms the offering and sees the totals.
  await admin.goto("/#/offerings"); await admin.reload();
  await admin.getByRole("button", { name: /GHS 250.50/ }).click();
  await shot(admin, "admin-confirm-offering");
  await admin.getByRole("button", { name: "I received it" }).click();
  await expect(admin.getByText("Confirmed", { exact: true }).first()).toBeVisible();
  await admin.goto("/#/");
  await expect(admin.getByText("Thanksgiving service").first()).toBeVisible();
  await shot(admin, "admin-overview");
  // Reports and attendance have their own pages, at the side on a computer and as buttons on a phone.
  const side = admin.getByRole("navigation", { name: "Main" }).first(), ready = () => expect(admin.getByRole("status", { name: "Loading" })).toHaveCount(0);
  const small = admin.viewportSize()!;
  for (const size of [desk, phone]) {
    await admin.setViewportSize(size.viewport);
    const at = size === desk ? "desk" : "phone";
    for (const [path, title] of [["reports", "reports"], ["attendance/overview", "Attendance"], ["attendance/services", "Attendance"]]) { await admin.goto(`/#/${path}`); await ready(); await expect(admin.getByRole("heading", { level: 1 })).toContainText(title); await shot(admin, `${path.replace("/", "-")}-${at}`); }
    await admin.getByRole("button", { name: "Month", exact: true }).waitFor({ state: "detached" });
    await admin.goto("/#/attendance/overview"); await admin.getByRole("button", { name: "Month", exact: true }).click(); await shot(admin, `attendance-month-${at}`);
  }
  await admin.setViewportSize(desk.viewport);
  await expect(side.getByRole("link", { name: "Fellowship", exact: true })).toHaveCount(0); // only under the page that is open
  await side.getByRole("link", { name: "Reports", exact: true }).click();
  await side.getByRole("link", { name: "Fellowship", exact: true }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "Fellowship reports" })).toBeVisible();
  await admin.getByRole("button", { name: /^Sent/ }).click();
  // Each report sent has its numbers in columns, and under its name on a phone.
  const sentRow = admin.getByRole("link", { name: /offering/ }).first();
  for (const label of ["Present", "Absent", "First timers", "Visitors"]) await expect(sentRow.getByText(label, { exact: true })).toBeAttached();
  await shot(admin, "reports-table-desk");
  for (const width of [390, 320]) { await admin.setViewportSize({ width, height: 844 }); await sentRow.scrollIntoViewIfNeeded(); await expect(sentRow.getByText("First timers", { exact: true })).toBeVisible(); await shot(admin, `reports-table-${width}`); }
  await admin.setViewportSize(desk.viewport);
  await sentRow.click();
  // The photo is small and comes after everything else. Tapping it opens it.
  const pic = admin.getByAltText("Empowered meeting"), last = admin.getByRole("heading", { level: 2 }).last();
  await expect(pic).toBeVisible();
  expect((await pic.boundingBox())!.height).toBeLessThan(230);
  await expect(last).toHaveText("Photo");
  await admin.getByRole("button", { name: "See the photo of Empowered meeting" }).click();
  await expect(admin.getByRole("dialog", { name: "Empowered meeting" })).toBeVisible();
  await admin.getByRole("button", { name: "Close" }).click();
  await expect(admin.getByRole("dialog")).toHaveCount(0);
  await shot(admin, "report-open-desk");
  await side.getByRole("link", { name: "Attendance", exact: true }).click();
  await side.getByRole("link", { name: "Services", exact: true }).click();
  await admin.getByRole("link", { name: /Thanksgiving service/ }).click();
  await ready(); await shot(admin, "service-reports-desk");
  await admin.setViewportSize(small);
  for (const path of ["units", "people", "offerings"]) { await admin.goto(`/#/${path}`); await expect(admin.getByRole("status", { name: "Loading" })).toHaveCount(0); await shot(admin, `admin-${path}`); }

  expect(errors).toEqual([]);
  await db.end();
});
