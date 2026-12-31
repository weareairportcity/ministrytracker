import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
export const desk = { viewport: { width: 1280, height: 860 } };
let n = 0;
/** Takes a picture, and fails if the page scrolls sideways or breaks an accessibility rule. */
export async function shot(p: Page, name: string) {
  await p.waitForTimeout(300);
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  await p.screenshot({ path: `${process.env.SHOTS ?? "test-results/shots"}/${process.env.E2E_PART ?? "journey"}-${String(++n).padStart(2, "0")}-${name}.png` });
  const { violations } = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect.soft(violations.map((v) => `${name}: ${v.id} ${v.nodes.slice(0, 3).map((x) => x.html.slice(0, 160)).join(" | ")}`)).toEqual([]);
}
