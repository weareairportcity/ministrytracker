import { expect, test } from "@playwright/test";
import { query } from "../src/server/db";
import { level, root, signIn, unit, user } from "../tests/helpers";
import { desk, phone, shot } from "./shot";

test("services say who they are for, and a week can be deleted or archived", async ({ browser }) => {
  const admin = await user("Ada Admin", "0240000601", "Admin");
  const fel = await unit(admin.api, await root(), "Fellowship", "First Fellowship", { name: "Kojo Antwi", phone: "0240000610" });
  await unit(admin.api, await root(), "Fellowship", "Second Fellowship", { name: "Esi Boateng", phone: "0240000612" });
  await unit(fel.api, fel.id, "Cell", "Test Cell", { name: "Yaa Osei", phone: "0240000611" });
  await level("Cell");
  const token = await signIn("0240000601", "password1", "0240000601");
  const open = async (o: object) => {
    const c = await browser.newContext(o);
    await c.addCookies([{ name: "docket_session", value: token, url: process.env.APP_URL! }]);
    await c.addInitScript(() => localStorage.setItem("docket-passkey-later", String(Date.now() + 864e5)));
    return c.newPage();
  };
  const p = await open(desk);
  const monday = new Date(Date.now() - ((new Date().getUTCDay() + 6) % 7) * 864e5 + 7 * 864e5).toISOString().slice(0, 10);
  const { id } = await admin.api("POST", "weeks", { name: "Week 1", startsOn: monday });

  // The second Sunday service gets its own name, and the same name is refused while typing.
  await p.goto(`/#/service/${id}/new`);
  await p.getByLabel("Kind of service").selectOption({ label: "Sunday service" });
  await expect(p.getByLabel("Name", { exact: true })).toHaveValue("Sunday service 2");
  await p.getByLabel("Name", { exact: true }).fill("sunday service");
  await expect(p.getByText("Another service this week has this name.")).toBeVisible();
  await expect(p.getByRole("button", { name: "Save service" })).toBeDisabled();
  await shot(p, "same-name");
  await p.getByLabel("Name", { exact: true }).fill("Second Sunday service");
  await p.getByRole("button", { name: "Chosen units" }).click();
  await p.getByLabel("First Fellowship").check();
  await p.getByLabel("Second Fellowship").check();
  await p.getByRole("button", { name: "Save service" }).click();
  await expect(p.getByText("First Fellowship, Second Fellowship")).toBeVisible();
  await expect(p.getByText("Whole church").first()).toBeVisible();
  await shot(p, "week");
  const small = await open(phone);
  await small.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  await small.goto(`/#/week/${id}`);
  await expect(small.getByRole("button", { name: "Delete Week 1" })).toBeVisible();
  await shot(small, "week-phone");

  // Two with one name from before: said plainly, and not published.
  await query("UPDATE services SET name = 'Sunday service' WHERE name = 'Second Sunday service'");
  await p.reload();
  await expect(p.getByText("Two services are called Sunday service")).toBeVisible();
  await shot(p, "twice");

  // Nobody reported: delete.
  await p.getByRole("button", { name: "Delete Week 1" }).click();
  await shot(p, "delete");
  await p.getByRole("button", { name: "Delete week", exact: true }).click();
  await expect(p.getByText("No weeks yet")).toBeVisible();

  // Something was entered: archive, and bring it back.
  const { id: two } = await admin.api("POST", "weeks", { name: "Week 2", startsOn: monday });
  await query("UPDATE services SET online_total = 40, online_by = 'Ada' WHERE week_id = $1 AND name = 'Sunday service'", [two]);
  await p.goto(`/#/week/${two}`);
  await p.getByRole("button", { name: "Archive Week 2" }).click();
  await shot(p, "archive");
  await p.getByRole("button", { name: "Archive week", exact: true }).click();
  await expect(p.getByText("Archived", { exact: true }).first()).toBeVisible();
  await shot(p, "archived-list");
  await p.getByRole("link", { name: /Week 2/ }).click();
  await expect(p.getByRole("link", { name: "Add service" })).toHaveCount(0);
  await shot(p, "archived-week");
  await p.getByRole("button", { name: "Bring Week 2 back" }).click();
  await expect(p.getByRole("button", { name: "Archive Week 2" })).toBeVisible();
});

test("a leader of several units sees which report comes next, and each person once", async ({ browser }) => {
  const admin = await user("Efua Admin", "0240000701", "Admin"), boss = { name: "Jerry Many", phone: "0240000710" };
  const fel = await unit(admin.api, await root(), "Fellowship", "Many Fellowship", boss);
  const cellLevel = await level("Cell"), ids: string[] = [];
  for (const name of ["Many Cell 1", "Many Cell 2"]) ids.push((await admin.api("POST", "units", { parentId: fel.id, levelId: cellLevel, name, leader: boss, text: false })).id);
  for (const [i, unitId] of ids.entries()) for (const n of [0, 1]) await admin.api("POST", "people", { unitId, name: `Person ${i}${n}`, phone: `02400007${i + 2}${n}` });
  await query("UPDATE weeks SET archived_at = now()");
  const { id } = await admin.api("POST", "weeks", { name: "Week 9", startsOn: new Date().toISOString().slice(0, 10) });
  await query("UPDATE week_meetings SET due_at = now() + interval '5 hours' + CASE WHEN level_id = $2 THEN interval '0' ELSE interval '1 hour' END WHERE week_id = $1", [id, cellLevel]);
  await admin.api("PATCH", `weeks/${id}`, { publish: true });
  const c = await browser.newContext({ ...phone, viewport: { width: 320, height: 640 } });
  await c.addCookies([{ name: "docket_session", value: fel.token, url: process.env.APP_URL! }]);
  await c.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));
  const p = await c.newPage();
  await p.goto("/");
  await expect(p.getByRole("link", { name: /^Start Many Cell [12] report$/ })).toBeVisible();
  await shot(p, "many-home");
  await expect(p.getByRole("link", { name: /with missing details/ })).toHaveCount(1);
  await p.getByRole("link", { name: /5 people with missing details/ }).click();
  await expect(p.getByLabel("Show", { exact: true }).first()).toHaveValue(fel.id);
  await p.getByLabel("Show", { exact: true }).first().selectOption(ids[1]);
  await p.getByRole("button", { name: "Everyone" }).click();
  await expect(p.getByLabel("Show", { exact: true }).first()).toHaveValue(ids[1]);
  await expect(p.getByText("Person 10")).toBeVisible();
  await shot(p, "many-people");
});
