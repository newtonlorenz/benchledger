/** At the bench, with a phone and one free hand. */
import { expect, op, test } from "./server.js";

test("the first thing on the bench is what needs you, and it is answered in place", async ({ page, demo }) => {
  await page.goto(demo.url);
  await expect(page.locator("h1").first()).toBeVisible();
  const before = await op<{ forYou: { id: string; title: string; answerKind: string }[] }>(page.request, demo.url, "workshop_overview");
  const question = before.forYou.find((task) => task.answerKind === "confirm") ?? before.forYou.find((task) => task.answerKind === "done")!;
  const row = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: question.title }) });
  await row.getByRole("button", { name: question.answerKind === "confirm" ? "Yes" : "Done" }).tap();
  await expect(page.getByRole("heading", { name: question.title })).toHaveCount(0);
  const after = await op<{ forYou: { id: string }[] }>(page.request, demo.url, "workshop_overview");
  expect(after.forYou.map((task) => task.id)).not.toContain(question.id);
  // Pressed by mistake: it comes back.
  await page.getByRole("button", { name: "Undo" }).first().tap();
  await expect(page.getByRole("heading", { name: question.title })).toBeVisible();
});

test("a print that is running is finished from the Bench in three taps, and its project says so", async ({ page, demo }) => {
  await page.goto(demo.url);
  await page.getByRole("button", { name: "Done or failed: Clamp and shoe v2" }).tap();
  const dialog = page.getByRole("dialog", { name: "How did the print come out?" });
  await dialog.getByRole("button", { name: "Good" }).tap();
  await dialog.getByRole("button", { name: "Save" }).tap();
  await expect(page.getByRole("status", { name: "Messages" })).toContainText("Clamp and shoe v2 came out good.");
  await expect(page.getByRole("button", { name: /^Done or failed/u })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Bike light mount" }).first().tap();
  await expect(page.getByRole("heading", { level: 1, name: "Bike light mount" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Prints.*the last one good$/u })).toBeVisible();
});

test("a question and a decision are answered, starting from the Bench", async ({ page, demo }) => {
  const question = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "How many M3 x 16 screws are left in Drawer 1?" }) });
  const decision = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: /^12 V power supply, 2 A: / }) });
  await page.goto(demo.url);
  await question.getByRole("textbox").fill("23");
  await question.getByRole("button", { name: "Save" }).tap();
  await expect(question).toHaveCount(0);
  await decision.getByRole("button", { name: "A weatherproof one outside" }).tap();
  await expect(decision).toHaveCount(0);
  // The part it is about says what was decided, so nobody buys the other one.
  await page.goto(`${demo.url}/projects/plant-waterer/parts`);
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "12 V power supply, 2 A" }) })).toContainText("Decided: A weatherproof one outside");
});

test("a page opened by a tap starts at its top, and going back returns to where you were", async ({ page, demo }) => {
  const scrolled = (): Promise<number> => page.evaluate(() => Math.round(window.scrollY));
  await page.goto(`${demo.url}/projects/plant-waterer`);
  const parts = page.getByRole("main").getByRole("link", { name: /^Parts/u }).first();
  await parts.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  const before = await scrolled();
  expect(before).toBeGreaterThan(100);
  await parts.tap();
  await expect(page.getByRole("heading", { level: 1, name: "Parts" })).toBeVisible();
  await expect.poll(scrolled).toBe(0);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Plant waterer" })).toBeVisible();
  await expect.poll(async () => Math.abs((await scrolled()) - before)).toBeLessThan(80);
});

test("what was used is found by name, with the keyboard already there", async ({ page, demo }) => {
  await page.goto(demo.url);
  await page.getByRole("button", { name: "Add" }).last().tap();
  await page.getByRole("button", { name: /^Something I used/u }).tap();
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("nyloc");
  await page.getByRole("button", { name: /60 pcs/u }).first().tap();
  await expect(page.getByRole("radio", { name: /used/iu })).toBeChecked();
});

test("every corner is one or two taps away, and Back leads back", async ({ page, demo }) => {
  await page.goto(demo.url);
  const nav = page.getByRole("navigation").last();
  for (const name of ["Projects", "Stock"]) {
    await nav.getByRole("link", { name }).tap();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  }
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
});

test("controls are big enough for a thumb", async ({ page, demo }) => {
  for (const path of ["/", "/projects", "/stock", "/shopping", "/machines"]) {
    await page.goto(demo.url + path);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("button, select, input:not([type=hidden]):not([type=file])")]
      .filter((control) => control.checkVisibility())
      .map((control) => ({ name: control.getAttribute("aria-label") ?? control.textContent?.trim() ?? control.tagName, box: (control.closest("label") ?? control).getBoundingClientRect(), after: getComputedStyle(control, "::after") }))
      // A control may be drawn smaller when its touch area reaches further.
      .filter(({ box, after }) => Math.max(box.height, after.position === "absolute" ? Number.parseFloat(after.height) || 0 : 0) < 40)
      .map(({ name, box }) => `${name} (${Math.round(box.width)} x ${Math.round(box.height)})`));
    expect(small, path).toEqual([]);
  }
});

test("building goes one step at a time and remembers where you were", async ({ page, demo }) => {
  await op(page.request, demo.url, "save_project", { name: "Coat rack", stage: "make", steps: [{ title: "Drill the back board" }, { title: "Screw in the pegs" }] });
  await page.goto(`${demo.url}/projects/coat-rack/build`);
  await expect(page.getByRole("heading", { level: 1, name: "Drill the back board" })).toBeVisible();
  await page.getByRole("button", { name: /^Done/u }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Screw in the pegs" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Screw in the pegs" })).toBeVisible();
});
