/** Every screen of the sample workshop, on a computer and on a phone, in both themes: it opens, fits and passes axe. */
import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, op, start, test as base } from "./server.js";
import type { Running } from "./server.js";

/** Nothing here changes what another test looks at, so the tests of one worker share a workshop. */
const test = base.extend<{}, { sample: Running }>({
  sample: [async ({}, use) => {
    const running = await start("--demo");
    await use(running);
    await running.stop();
  }, { scope: "worker" }]
});

const SCREENS = [
  "/", "/activity", "/projects", "/stock", "/stock/I-22", "/stock/count", "/stock/labels", "/shopping", "/shopping/O-3", "/machines", "/machines/I-1", "/machines/what-worked",
  "/connect", "/connect?app=claude-code", "/settings"
];
const TABS = ["", "/versions", "/parts", "/steps", "/runs", "/files", "/notes", "/build"];

async function settle(page: Page): Promise<void> {
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Controls that stand outside the panel they belong to, which a page without a scroll bar can hide. */
const strays = (page: Page): Promise<string[]> => page.evaluate(() => {
  const scrolls = (from: Element, to: Element): boolean => {
    for (let up = from.parentElement; up && up !== to; up = up.parentElement) if (getComputedStyle(up).overflowX !== "visible") return true;
    return false;
  };
  return [...document.querySelectorAll("main section :is(button, a, input, select, textarea)")].flatMap((control) => {
    const panel = control.closest("section")!;
    const [inner, outer] = [control.getBoundingClientRect(), panel.getBoundingClientRect()];
    const out = inner.width > 1 && (inner.right > outer.right + 1 || inner.left < outer.left - 1) && !scrolls(control, panel);
    return out ? [`${control.textContent || control.getAttribute("aria-label")} (${Math.round(inner.right - outer.right)} px)`] : [];
  });
});

async function sound(page: Page, where: string): Promise<void> {
  await expect(page.locator("h1").first(), `${where} has a title`).toBeVisible();
  await settle(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, `${where} does not scroll sideways`).toBeLessThanOrEqual(0);
  expect(await strays(page), `${where} keeps everything in its panel`).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((rule) => `${rule.id}: ${rule.nodes.map((node) => node.target.join(" ")).slice(0, 3).join(" | ")}`), `${where} passes axe`).toEqual([]);
}

test("every page fits a window of any width", async ({ page, sample }, { project }) => {
  test.skip(project.name !== "desktop", "The window of a phone has one width");
  test.setTimeout(240_000);
  const { projects } = await op<{ projects: { slug: string }[] }>(page.request, sample.url, "list_projects");
  const paths = ["/", "/stock", "/shopping", "/machines", ...projects.flatMap(({ slug }) => [`/projects/${slug}`, `/projects/${slug}/parts`])];
  for (const width of [320, 700, 1040, 1720]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(sample.url + path);
      await expect(page.locator("h1").first()).toBeVisible();
      await settle(page);
      expect(await strays(page), `${path} at ${width} px`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${path} at ${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, reducedMotion: "reduce" } as object);

    for (const path of SCREENS) {
      test(`${path} is sound`, async ({ page, sample }) => {
        await page.goto(sample.url + path);
        await sound(page, path);
      });
    }

    test("every tab of every project is sound", async ({ page, sample }) => {
      test.setTimeout(240_000);
      const { projects } = await op<{ projects: { slug: string }[] }>(page.request, sample.url, "list_projects");
      expect(projects.length).toBeGreaterThan(2);
      for (const { slug } of projects) {
        for (const tab of TABS) {
          await page.goto(`${sample.url}/projects/${slug}${tab}`);
          await sound(page, `${slug}${tab}`);
        }
      }
    });
  });
}
