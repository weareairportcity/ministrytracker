import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
export const desk = { viewport: { width: 1280, height: 860 } };
let n = 0;
/** Takes a picture, and fails if the page scrolls sideways or breaks an accessibility rule. */
export async function shot(p: Page, name: string) {
  await p.waitForTimeout(300);
  // Let entrances finish (loops like the loader never do), then give counting numbers time to land.
  await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))));
  await p.waitForTimeout(200);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  // Measure the settled page: wait for entrances to finish, but not for things that loop.
  await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity), undefined, { timeout: 5000 }).catch(() => {});
  await p.screenshot({ path: `${process.env.SHOTS ?? "test-results/shots"}/${process.env.E2E_PART ?? "journey"}-${String(++n).padStart(2, "0")}-${name}.png` });
  const { violations } = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect.soft(violations.map((v) => `${name}: ${v.id} ${v.nodes.slice(0, 3).map((x) => x.html.slice(0, 160)).join(" | ")}`)).toEqual([]);
}
