/**
 * Takes every picture the README uses, from the sample workshop: npm run pictures
 *
 * Run `npm run build` first. Nothing here reads a real workshop: the server starts
 * with --demo in a temporary folder, and the conversation is played through the
 * same connection an assistant uses.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { chromium } from "@playwright/test";

const sharp = createRequire(new URL("../packages/core/package.json", import.meta.url))("sharp");
const file = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const OUT = file("../docs/assets/");
const DESKTOP = { width: 1360, height: 860 };
const PHONE = { width: 390, height: 762 };

const JOB = {
  name: "Headphone hook", goal: "A hook for my headphones on the side of the shelf.", stage: "design",
  parts: [
    { name: "PETG black", quantity: 38, unit: "g", item: "PETG black" },
    { name: "M3 x 16 screws", quantity: 2, item: "M3 x 16 socket head screws" }
  ],
  checks: [{ name: "Holds the headphones without bending", expected: "Under 1 mm with 400 g" }]
};
const QUESTION = "How thick is the shelf?";

const server = await startDemo();
const browser = await chromium.launch();
try {
  await mkdir(OUT, { recursive: true });
  await icons();
  await stills();
  await together();
  await social();
} finally {
  await browser.close();
  server.stop();
}

async function startDemo() {
  const child = spawn(process.execPath, [file("../apps/server/dist/cli.js"), "serve", "--demo", "--port", "0"], { stdio: ["ignore", "pipe", "inherit"] });
  const url = await new Promise((resolve, reject) => {
    let said = "";
    child.stdout.on("data", (chunk) => {
      said += chunk;
      const address = /http:\/\/localhost:\d+/u.exec(said);
      if (address) resolve(address[0]);
    });
    child.on("exit", (code) => reject(new Error(`The demo did not start (exit code ${code}). Run npm run build first.`)));
  });
  return { url, stop: () => child.kill("SIGTERM") };
}

async function open(path, { viewport = DESKTOP, dark = false, phone = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", hasTouch: phone, isMobile: phone, locale: "en-GB" });
  const page = await context.newPage();
  await page.goto(server.url + path);
  await ready(page);
  return page;
}

async function ready(page) {
  await page.locator("h1").first().waitFor();
  await page.waitForFunction(() => document.querySelector('[role="status"][aria-label="Loading"]') === null && [...document.images].every((image) => image.complete || !image.checkVisibility() || image.getBoundingClientRect().top > innerHeight));
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(300);
}

/** Flat interface colours compress well with a palette, and stay sharp. */
async function save(name, picture) {
  const { size } = await sharp(picture).png({ palette: true, quality: 90, effort: 10 }).toFile(`${OUT}${name}.png`);
  console.log(`docs/assets/${name}.png  ${Math.round(size / 1000)} kB`);
}

/** Home screen icons, all from the one drawing. Apple rounds the corners itself. Android may cut to a circle, so its mark is smaller. */
async function icons() {
  const mark = await readFile(file("../apps/web/public/mark.svg"), "utf8");
  const square = mark.replace(/ rx="\d+"/u, "");
  const draw = async (name, size, svg) => writeFile(file(`../apps/web/public/${name}.png`), await sharp(Buffer.from(svg), { density: (72 * size) / 64 }).resize(size, size).png({ palette: true, effort: 10 }).toBuffer());
  const [grid, ...shapes] = square.match(/<path[^>]*>/gu);
  const roomy = square.replace(/<path[\s\S]*(?=<\/svg>)/u, `${grid}<g transform="translate(32 32) scale(.8) translate(-31.5 -34)">${shapes.join("")}</g>`);
  await Promise.all([draw("icon-180", 180, square), draw("icon-192", 192, mark), draw("icon-512", 512, mark), draw("icon-maskable-512", 512, roomy)]);
}

async function stills() {
  for (const dark of [false, true]) {
    for (const [name, path] of [["bench", "/"], ["project", "/projects/plant-waterer"]]) {
      const page = await open(path, { dark });
      await save(dark ? `${name}-dark` : name, await page.screenshot());
      await page.context().close();
    }
    await phones(dark);
  }
}

/** Three moments at the workbench, side by side on nothing, so the page behind them shows. */
async function phones(dark) {
  const shots = [];
  for (const [path, act] of [
    ["/projects/bike-light-mount/build", undefined],
    ["/projects/bike-light-mount", (page) => page.getByRole("button", { name: "Done or failed" }).first().click()],
    ["/stock", undefined]
  ]) {
    const page = await open(path, { viewport: PHONE, phone: true, dark });
    await act?.(page);
    await page.waitForTimeout(400);
    shots.push(await page.screenshot());
    await page.context().close();
  }
  const [width, height, gap, corner] = [PHONE.width * 2, PHONE.height * 2, 80, 56];
  const line = dark ? "#4b5a54" : "#b9c4be";
  const rounded = Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${corner}"/></svg>`);
  const edge = Buffer.from(`<svg width="${width}" height="${height}"><rect x="1.5" y="1.5" width="${width - 3}" height="${height - 3}" rx="${corner - 1.5}" fill="none" stroke="${line}" stroke-width="3"/></svg>`);
  const cut = await Promise.all(shots.map((shot) => sharp(shot).composite([{ input: rounded, blend: "dest-in" }, { input: edge }]).png().toBuffer()));
  const row = sharp({ create: { width: width * 3 + gap * 2, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(cut.map((input, n) => ({ input, left: n * (width + gap), top: 0 })));
  await save(dark ? "phones-dark" : "phones", await sharp(await row.png().toBuffer()).resize({ width: 1640 }).toBuffer());
}

/** Left, what is said to the assistant. Right, what the phone shows meanwhile. Every moment comes from a real call. */
async function together() {
  const token = await post("/api/tokens", { name: "Claude Code", client: "claude-code" });
  const assistant = new Client({ name: "claude-code", version: "1.0.0" });
  await assistant.connect(new StreamableHTTPClientTransport(new URL("/mcp", server.url), { requestInit: { headers: { Authorization: `Bearer ${token.secret}` } } }));
  const call = async (name, input) => {
    const answer = await assistant.callTool({ name, arguments: input });
    const said = answer.content.map((part) => part.text ?? "").join("\n");
    if (answer.isError) throw new Error(`${name}: ${said}`);
    return said;
  };
  /** The words on the picture have to be true, so the pictures stop when the sample workshop says something else. */
  const expectSaid = (said, words) => {
    if (!said.includes(words)) throw new Error(`The conversation says "${words}", but BenchLedger answered:\n${said}`);
  };

  const phone = await open("/", { viewport: PHONE, phone: true });
  const stage = await (await browser.newContext({ viewport: { width: 880, height: 700 }, deviceScaleFactor: 2, colorScheme: "light" })).newPage();
  await stage.goto(new URL("./pictures/together.html", import.meta.url).href);

  const frames = [];
  const chat = [];
  const moment = async (delay, line) => {
    if (line) chat.push(line);
    await ready(phone);
    const picture = `data:image/png;base64,${(await phone.screenshot()).toString("base64")}`;
    await stage.evaluate(([lines, source]) => window.show(lines, source), [chat, picture]);
    frames.push({ picture: await stage.screenshot(), delay });
  };
  const did = (text) => ({ kind: "did", text: [text] });

  await moment(2200, { kind: "you", text: "I want a hook for my headphones on the side of the shelf. What do I have for it?" });
  const stock = await call("find_stock", { queries: ["PETG black", "M3 x 16"] });
  expectSaid(stock, "690 g");
  await moment(700, did("Looked in the drawers"));
  const known = await call("recall", { material: "PETG", query: "clamp strong" });
  expectSaid(known, "PETG clamp, strong");
  chat.at(-1).text.push("Looked up what worked before");
  await moment(900);
  await moment(3200, { kind: "says", text: "You have 690 g of black PETG, and your recipe \u201cPETG clamp, strong\u201d has already held up on the bike. I will start from that." });
  await call("save_project", JOB);
  const screen = phone.locator("main");
  const started = screen.getByRole("link", { name: JOB.name }).first();
  await started.waitFor();
  await started.evaluate((card) => card.scrollIntoView({ block: "center" }));
  await moment(1700, did("Started Headphone hook"));
  await phone.evaluate(() => window.scrollTo(0, 0));
  await moment(1600, { kind: "says", text: "One thing I cannot see from here, so I sent it to your phone." });
  await call("ask_maker", { project: JOB.name, questions: [{ title: QUESTION, answer: "number", unit: "mm", detail: "Measure where the hook will sit. I size the slot from it." }] });
  await screen.getByRole("heading", { name: QUESTION }).waitFor();
  chat.push(did(`Asked: ${QUESTION}`));
  await moment(2600);
  await screen.getByRole("textbox", { name: QUESTION }).fill("18");
  await moment(1500);
  await screen.getByRole("listitem").filter({ hasText: QUESTION }).getByRole("button", { name: "Save" }).click();
  await screen.getByRole("heading", { name: QUESTION }).waitFor({ state: "detached" });
  await moment(1300);
  const later = await call("get_project", { project: JOB.name });
  expectSaid(later, "18");
  await call("add_notes", { notes: [{ type: "fact", title: "Shelf thickness", value: "18", unit: "mm", basis: "measured", project: JOB.name }] });
  await moment(5200, { kind: "says", text: "18 mm, thank you. The slot will be 18.4 mm. It is written down, so any assistant you ask next knows it too." });
  await assistant.close();
  await phone.context().close();
  await stage.context().close();

  // A moving picture GitHub plays by itself. The width is twice what the README shows.
  const pages = await Promise.all(frames.map(({ picture }) => sharp(picture).resize({ width: 1540 }).png().toBuffer()));
  const film = await sharp(pages, { join: { animated: true } }).webp({ quality: 82, effort: 5, smartSubsample: true, delay: frames.map(({ delay }) => delay), loop: 0 }).toBuffer();
  await writeFile(`${OUT}together.webp`, film);
  console.log(`docs/assets/together.webp  ${Math.round(film.length / 1000)} kB, ${frames.length} moments`);
}

/** What a link to the repository looks like when somebody shares it. Upload it under Settings, Social preview. */
async function social() {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1, colorScheme: "light" })).newPage();
  await page.goto(new URL("./pictures/social.html", import.meta.url).href);
  await page.evaluate(async (source) => {
    const app = document.getElementById("app");
    app.src = source;
    await app.decode();
    await document.fonts.ready;
  }, new URL("../docs/assets/bench.png", import.meta.url).href);
  await save("social", await page.screenshot());
}

async function post(path, body) {
  const response = await fetch(server.url + path, { method: "POST", headers: { "Content-Type": "application/json", "X-BenchLedger": "1" }, body: JSON.stringify(body) });
  const { result, error } = await response.json();
  if (!response.ok) throw new Error(error?.message ?? `${path} answered ${response.status}`);
  return result;
}
