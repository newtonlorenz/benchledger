/** What people come to do, start to finish, in a real browser against the real server. */
import type { Page } from "@playwright/test";
import { connect, expect, op, start, test } from "./server.js";

const PASSWORD = "a long bench password";

/** A 20 mm cube with its corners pushed out of true, as text, the way a CAD program might export it. */
function cube(): Buffer {
  const at = (n: number): string => [n & 1 ? 20 : 0, n & 2 ? 20 : 0, n & 4 ? 20 : 0].join(" ");
  const faces = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
  const body = faces.map((face) => `facet normal 0 0 0\nouter loop\n${face.map((n) => `vertex ${at(n)}`).join("\n")}\nendloop\nendfacet`).join("\n");
  return Buffer.from(`solid block\n${body}\nendsolid block\n`);
}

const heading = (page: Page, name: string | RegExp, level = 1) => page.getByRole("heading", { level, name });

test("a new owner sets up a password, gets in, and gets back in", async ({ page, context }) => {
  const running = await start("--host", "0.0.0.0");
  try {
    await page.goto(`${running.url}/stock`);
    await page.getByLabel("Setup code").fill(running.setupCode!);
    await page.getByRole("radio", { name: /Only with a password/u }).check();
    await page.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Workshop name").fill("The shed");
    await page.getByRole("button", { name: "Open my workshop" }).click();
    await expect(heading(page, "Your workshop is empty")).toBeVisible();
    await expect(page.getByRole("link", { name: "BenchLedger The shed" })).toBeVisible();

    await context.clearCookies();
    const refused = await page.request.post(`${running.url}/api/ops/find_stock`, { data: {}, headers: { "X-BenchLedger": "1" } });
    expect(refused.status()).toBe(401);
    await page.goto(`${running.url}/settings`);
    await page.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(heading(page, "Settings")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Workshop name" })).toHaveValue("The shed");
  } finally {
    await running.stop();
  }
});

test("an assistant is connected, works next to the person, and is corrected", async ({ page, fresh }) => {
  await page.goto(`${fresh.url}/connect`);
  await page.getByRole("link", { name: /^Claude Code/u }).click();
  const command = await page.getByText(/^claude mcp add/u).innerText();
  const assistant = await connect(fresh.url, /Bearer (bl_[\w-]+)/u.exec(command)![1]!);
  await assistant.call("workshop_overview");
  await expect(heading(page, "Claude Code is connected")).toBeVisible();
  await page.getByRole("link", { name: "Go to the Bench" }).click();
  await expect(heading(page, "Your workshop is empty")).toBeVisible();

  // Nobody reloads anything from here on.
  await assistant.call("save_project", { name: "Hallway lamp", goal: "Even, warm light", parts: [{ name: "M3 insert", quantity: 4 }] });
  await expect(page.getByRole("link", { name: "Hallway lamp" }).first()).toBeVisible();
  await assistant.call("ask_maker", { project: "Hallway lamp", questions: [{ title: "How wide is the wall box?", answer: "number", unit: "mm" }] });
  await page.getByRole("textbox", { name: "How wide is the wall box?" }).fill("68");
  await page.getByRole("listitem").filter({ hasText: "How wide is the wall box?" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "How wide is the wall box?" })).toHaveCount(0);
  expect(await assistant.call("workshop_overview")).toMatch(/How wide is the wall box\?.*68/u);

  await assistant.call("save_stock", { items: [{ name: "M3 insert", estimate: 400, location: "Drawer 4" }] });
  await page.goto(`${fresh.url}/activity`);
  const entry = page.getByRole("listitem").filter({ hasText: /Added M3 insert/u, hasNotText: "Undone: " });
  await expect(entry).toContainText("Claude Code");
  await entry.getByRole("button", { name: /^Undo/u }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Undone: Added M3 insert" })).toBeVisible();
  // The line that was undone stays, and says so.
  await expect(entry).toContainText("Undone");
  expect(await assistant.call("find_stock", { queries: ["M3 insert"] })).not.toContain("Drawer 4");
  await assistant.close();
});

test("a list typed in one go becomes stock, and a project knows what is missing", async ({ page, fresh }) => {
  await op(page.request, fresh.url, "save_project", { name: "Bird box", stage: "source", parts: [{ name: "Wood screw 4x40", quantity: 8 }, { name: "Hinge", quantity: 2 }] });
  await page.goto(`${fresh.url}/stock`);
  await page.getByRole("main").getByRole("button", { name: /^Add/u }).first().click();
  await page.getByLabel(/^What do you have\?/u).fill("120 wood screw 4x40, drawer 2\n1 hinge\nwood glue");
  await page.getByRole("dialog").getByRole("button", { name: "Save 3 things" }).click();
  await expect(page.getByRole("link", { name: /Wood screw 4x40/iu })).toBeVisible();
  await page.goto(`${fresh.url}/projects/bird-box/parts`);
  await expect(page.getByRole("listitem").filter({ hasText: "Wood screw 4x40" }).or(page.getByRole("row").filter({ hasText: "Wood screw 4x40" })).first()).toContainText(/drawer 2/iu);
  await page.goto(`${fresh.url}/shopping`);
  await expect(page.getByText("Hinge").first()).toBeVisible();
  await expect(page.getByText("Wood screw 4x40")).toHaveCount(0);
});

test("parts pasted as a list land on the parts page, and one of them is changed there", async ({ page, fresh }) => {
  await op(page.request, fresh.url, "save_project", { name: "Bird box", stage: "source" });
  await page.goto(`${fresh.url}/projects/bird-box/parts`);
  await page.getByRole("button", { name: "Paste a list" }).click();
  await page.getByRole("textbox", { name: "Parts list" }).fill("8x wood screw 4x40\n2 hinges\n1 perch, 8 mm dowel");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Add 3 parts" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "wood screw 4x40" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^perch/u })).toBeVisible();
  const hinges = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "hinges" }) });
  await expect(hinges).toContainText("2 pcs");
  await hinges.getByRole("link", { name: "hinges" }).click();
  await page.getByLabel("How many", { exact: true }).fill("3");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(hinges).toContainText("3 pcs");
});

test("the name of a drawer finds what is in it, and nothing else", async ({ page, fresh }) => {
  await op(page.request, fresh.url, "save_stock", { items: [
    { name: "Nyloc nuts", count: 60, location: "Drawer 2" }, { name: "Heat-set inserts", count: 25, location: "Drawer 2" },
    { name: "Desoldering braid, 2 mm", count: 1, location: "Drawer 7" }, { name: "Clips for a drawer", count: 24, location: "Box A" }, { name: "Glue sticks", count: 2, location: "Drawer 22" }
  ] });
  await page.goto(fresh.url);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("combobox", { name: "Search everything" }).fill("drawer 2");
  const found = page.getByRole("option");
  await expect(found).toHaveText([/^Drawer 2\s*2 things$/u, /Heat-set inserts.*Drawer 2$/u, /Nyloc nuts.*Drawer 2$/u]);
  await found.first().click();
  await expect(page.getByRole("link", { name: "Heat-set inserts" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Nyloc nuts" })).toBeVisible();
  for (const other of ["Desoldering braid, 2 mm", "Clips for a drawer", "Glue sticks"]) await expect(page.getByText(other)).toHaveCount(0);
});

test("a message makes way for a dialog, and what it was about can still be taken back", async ({ page, demo }) => {
  const question = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Does the v3 lid close flush all the way round?" }) });
  const message = page.getByRole("status", { name: "Messages" });
  await page.goto(demo.url);
  await question.getByRole("button", { name: "Yes" }).click();
  await expect(question).toHaveCount(0);
  await page.getByRole("button", { name: "Add something" }).click();
  await page.getByRole("menuitem", { name: "Something to do" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(message).toHaveText("");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /^Undo: .*Does the v3 lid close flush all the way round/u }).first().click();
  await expect(message).toContainText("Undone");
  await expect(question).toBeVisible();
});

test("what is done inside a dialog can be taken back without closing it", async ({ page, demo }) => {
  const message = page.getByRole("status", { name: "Messages" });
  await page.goto(`${demo.url}/projects/bike-light-mount/runs`);
  await page.getByRole("button", { name: "Write down a print" }).click();
  const busy = page.getByRole("dialog").getByRole("button", { name: "That one is done" });
  await busy.click();
  await expect(busy).toHaveCount(0);
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(message).toContainText("Undone");
  await expect(busy).toBeVisible();
});

test("a model is added, read and turned around in the viewer", async ({ page, fresh }) => {
  await op(page.request, fresh.url, "save_project", { name: "Bird box" });
  await page.goto(`${fresh.url}/projects/bird-box/files`);
  await page.getByRole("button", { name: "Add files" }).click();
  await page.getByLabel("Files to add").setInputFiles({ name: "block.stl", mimeType: "model/stl", buffer: cube() });
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await page.getByRole("link", { name: "block.stl" }).first().click();
  await expect(page.getByText(/20\s*[x×]\s*20\s*[x×]\s*20\s*mm/u).first()).toBeVisible({ timeout: 30_000 });
  const canvas = page.getByRole("dialog").locator("canvas").first();
  await expect(canvas).toBeVisible();
  // The project got a face, although the page asked for its picture before the workshop had drawn it.
  const face = page.locator("nav a", { hasText: "Bird box" }).locator("img").first();
  await expect.poll(() => face.evaluate((picture) => (picture as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const before = await canvas.screenshot();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await expect(async () => expect((await canvas.screenshot()).equals(before)).toBe(false)).toPass();
});
