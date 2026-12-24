import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openApp } from "../../testing/app.js";
import type { ServerStatus } from "../../api/status.js";
import { headline } from "./connect.js";
import { keepWords, keptWords } from "./kept-words.js";
import type { Token } from "./keys.js";
import { firstQuestions } from "./success.js";

const token = (id: string, more: Partial<Token> = {}): Token => ({ id, name: "Claude Code", client: "claude-code", scope: "write", via: "token", createdAt: "2026-12-01T09:00:00Z", lastUsedAt: null, expiresAt: null, ...more });

/** Keeps keys like the server does, and hands out made-up ones. */
function keyServer(...tokens: Token[]) {
  let made = 0;
  let looks = 0;
  let refusal: string | null = null;
  const respond = (path: string, init: RequestInit): unknown => {
    if (!path.startsWith("/api/tokens")) return undefined;
    if (init.method === "DELETE") {
      tokens.splice(tokens.findIndex(({ id }) => path.endsWith(id)), 1);
      return { ok: true, result: {} };
    }
    if (init.method !== "POST" && init.method !== "PATCH") return { ok: true, result: { tokens }, looks: ++looks };
    if (refusal) return new Response(JSON.stringify({ ok: false, error: { code: "internal", message: refusal } }), { status: 500 });
    if (init.method === "PATCH") {
      const at = tokens.findIndex(({ id }) => path.endsWith(id));
      tokens[at] = { ...tokens[at]!, ...(JSON.parse(String(init.body)) as { name: string }) };
      return { ok: true, result: { token: tokens[at] } };
    }
    const added = token(`K-${++made + 90}`, JSON.parse(String(init.body)) as Partial<Token>);
    tokens.push(added);
    return { ok: true, result: { secret: `bl_made-up-${made}`, token: added } };
  };
  return { tokens, respond, refuse: (why: string | null) => void (refusal = why), looks: () => looks };
}

async function open(path: string, server = keyServer(), status: Partial<ServerStatus> = {}) {
  return { ...(await openApp(path, { respond: server.respond, status })), ...server };
}
type User = Awaited<ReturnType<typeof open>>["user"];
const press = async (user: User, name: RegExp) => user.click(await screen.findByRole("button", { name }));
const pick = async (user: User, name: RegExp) => user.click(await screen.findByRole("link", { name }));
const onPhone = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: coarse"), addEventListener: () => undefined, removeEventListener: () => undefined }));
const soon = { timeout: 5000 };

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("connecting an assistant", () => {
  it("makes a key, shows one command to paste, and says by itself when the assistant gets in", async () => {
    const { user, tokens } = await open("/connect");
    await pick(user, /^Claude Code/);
    const command = await screen.findByText(/^claude mcp add/u);
    expect(command.textContent).toContain('http://localhost:3000/mcp --header "Authorization: Bearer bl_made-up-1"');
    expect(tokens).toMatchObject([{ name: "Claude Code", client: "claude-code", scope: "write" }]);

    await user.click(screen.getByRole("button", { name: "Copy the command" }));
    expect(await navigator.clipboard.readText()).toBe(command.textContent);
    expect(screen.getByText("Copied the command")).toBeTruthy();

    tokens[0]!.lastUsedAt = new Date().toISOString();
    expect(await screen.findByRole("heading", { level: 1, name: "Claude Code is connected" }, soon)).toBeTruthy();
    expect(screen.getAllByRole("status").map((part) => part.textContent)).toContain("Claude Code is connected");
    expect(await screen.findByText(/^Help me fill BenchLedger/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: /BenchLedger skill/u })).toBeTruthy();
  });

  it("changes what it may do with a new key in place of the first, and shows an address that works from the other computer", async () => {
    const { user, tokens } = await open("/connect", keyServer(), { lanUrls: ["http://192.0.2.10:8792", "http://192.0.2.11:8792"] });
    await pick(user, /^Cursor/);
    await user.click(await screen.findByRole("radio", { name: "Only read" }));
    await waitFor(() => expect(tokens).toMatchObject([{ id: "K-92", name: "Cursor", scope: "read" }]));
    expect(screen.getByRole("link", { name: "Open Cursor" }).getAttribute("href")).toMatch(/^cursor:/u);

    await user.click(screen.getByRole("radio", { name: "On another computer, yours or somebody else's" }));
    expect(screen.getByText("Do this on that computer, or send it to the person who uses it.")).toBeTruthy();
    await user.selectOptions(screen.getByLabelText("Address to use"), "http://192.0.2.11:8792");
    expect(screen.queryByRole("link", { name: "Open Cursor" })).toBeNull();
    expect(screen.getByText(/"mcpServers"/u).textContent).toMatch(/192\.0\.2\.11:8792\/mcp[^]*bl_made-up-2/u);
  });

  it("takes a key back that nobody copied, and leaves the one that was", async () => {
    const { user, tokens } = await open("/connect");
    await pick(user, /^VS Code/);
    await user.click(await screen.findByText("If VS Code does not open"));
    await user.click(screen.getByRole("button", { name: "Copy the setting" }));
    await user.click(screen.getByRole("link", { name: "All assistants" }));
    await pick(user, /^Antigravity/);
    await screen.findByText(/^agy mcp add/u);
    expect(tokens.map(({ name }) => name)).toEqual(["VS Code", "Antigravity"]);
    await user.click(screen.getAllByRole("link", { name: "Settings" })[0]!);
    await waitFor(() => expect(tokens.map(({ name }) => name)).toEqual(["VS Code"]));
  });

  it("leaves nothing behind when the window is closed after a look", async () => {
    const { user, tokens } = await open("/connect?app=claude-code");
    await screen.findByText(/^claude mcp add/u);
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(tokens).toEqual([]));
    await user.click(screen.getByRole("radio", { name: "Only read" }));
    await user.click(await screen.findByRole("button", { name: "Copy the command" }));
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(tokens).toMatchObject([{ id: "K-92" }]));
  });

  it("shows an app it does not know the address, and the command for the few that want one", async () => {
    const { user, tokens } = await open("/connect");
    await pick(user, /^Another app/);
    expect(await screen.findByText(/^Authorization: Bearer/u)).toBeTruthy();
    expect(tokens).toMatchObject([{ name: "My assistant", client: "other" }]);
    await user.click(screen.getByText("Does it want a command instead of an address?"));
    expect(screen.getByRole("link", { name: "Download bridge.mjs" }).getAttribute("href")).toBe("http://localhost:3000/connect/bridge.mjs");
    expect(screen.getByText(/full path of each folder it may take them from/u)).toBeTruthy();
  });

  it("takes another name without a new key, and says when a new key replaced one somebody had copied", async () => {
    const { user, tokens } = await open("/connect?app=claude&where=away");
    const name = await screen.findByLabelText("Its name here");
    await user.click(await screen.findByRole("button", { name: "Copy the key" }));
    await user.clear(name);
    await user.type(name, "Anna's Claude{Enter}");
    await waitFor(() => expect(tokens).toMatchObject([{ id: "K-91", name: "Anna's Claude", client: "claude" }]));
    expect(screen.getByRole("heading", { name: "Waiting for Anna's Claude" })).toBeTruthy();
    expect(screen.queryByText(/This is a new key/u)).toBeNull();
    await user.click(screen.getByRole("radio", { name: "Only read" }));
    expect(await screen.findByText(/The one you copied before no longer works/u)).toBeTruthy();
    await waitFor(() => expect(tokens).toMatchObject([{ id: "K-92", name: "Anna's Claude", scope: "read" }]));
  });

  it("shows what lets another computer in first, and makes no key for an address nobody else can open", async () => {
    const server = keyServer();
    let lanUrls: string[] = [];
    const reach = { access: { mode: "open", signedIn: true }, openUp: { docker: false, command: "npm start -- --host 0.0.0.0" } };
    const respond = (path: string, init: RequestInit): unknown => (path === "/api/status" ? { ...reach, lanUrls } : server.respond(path, init));
    await openApp("/connect?app=claude&where=away", { respond });
    expect(await screen.findByRole("heading", { name: "First let other computers in" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "On another computer, yours or somebody else's" }).checked).toBe(true);
    expect(screen.getByText("npm start -- --host 0.0.0.0")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Waiting for/u })).toBeNull();
    expect(server.tokens).toEqual([]);

    expect(screen.getByText("It goes on by itself. It may ask for a code once. You find the code in the window where you started it.")).toBeTruthy();

    // It has been started again, and now has an address for others.
    lanUrls = ["http://192.0.2.10:8792"];
    expect(await screen.findByText("http://192.0.2.10:8792/connect/benchledger.mcpb", {}, soon)).toBeTruthy();
    expect(await screen.findByText("bl_made-up-1")).toBeTruthy();
  });

  it("asks for one command in Docker, and says which address to open then", async () => {
    await open("/connect?app=codex&where=away", keyServer(), { lanUrls: [], openUp: { docker: true, command: "BENCHLEDGER_BIND_ADDRESS=0.0.0.0 docker compose up -d" } });
    expect(await screen.findByText("BENCHLEDGER_BIND_ADDRESS=0.0.0.0 docker compose up -d")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Open this page at the address of that computer" })).toBeTruthy();
    expect(screen.queryByText(/press Ctrl and C/u)).toBeNull();
  });

  it("says why a key could not be made, and tries again", async () => {
    const server = keyServer();
    server.refuse("The disk is full. Nothing was saved.");
    const { user } = await open("/connect?app=codex", server);
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full");
    server.refuse(null);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findAllByText(/\[mcp_servers\.benchledger\]/u))[0]!.textContent).toContain("codex mcp remove benchledger");
  });

  it("selects the text when the browser does not let a page copy", async () => {
    const { user } = await open("/connect");
    await pick(user, /^Claude Code/);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Not allowed"));
    await user.click(await screen.findByRole("button", { name: "Copy the command" }));
    expect(await screen.findByText(/It is selected/u)).toBeTruthy();
    expect(window.getSelection()?.toString()).toContain("claude mcp add");
  });
});

describe("assistants on the internet", () => {
  it("says on the tile what works from here, before anybody taps it", async () => {
    await open("/connect");
    expect((await screen.findByRole("link", { name: /^ChatGPT/ })).textContent).toBe("ChatGPTOn your computerNot from your phone or the browser");
    expect(screen.getByRole("link", { name: /^Claude ?On/ }).textContent).toBe("ClaudeOn your computerNot from your phone or the browser");
    expect(screen.getByRole("link", { name: /^Another app/ }).textContent).toBe("Another appFor experts: anything that speaks MCP");
  });

  it("promises the web and the phone once there is a public address", async () => {
    await open("/connect", keyServer(), { publicUrl: "https://bench.example", passwordRequired: true });
    expect((await screen.findByRole("link", { name: /^ChatGPT/ })).textContent).toBe("ChatGPTOn your computer, the web and your phone");
  });

  it("connects ChatGPT on this computer without a terminal, and says what that has to do with Codex", async () => {
    const { user, tokens } = await open("/connect");
    await pick(user, /^ChatGPT/);
    expect(await screen.findByText("Bearer bl_made-up-1")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Connect ChatGPT" })).toBeTruthy();
    expect(screen.getByText("Copy these across. You do not need to know what they mean.")).toBeTruthy();
    expect(screen.getByText("ChatGPT shares these settings with Codex, so if you use both, this connects both.")).toBeTruthy();
    expect(tokens).toMatchObject([{ name: "ChatGPT", client: "chatgpt" }]);
    expect(screen.getByText(/^codex mcp remove/u).closest("details")!.querySelector("summary")!.textContent).toBe("For people who use a terminal");
  });

  it("says why the web cannot reach a workshop at home, and leads back to what works", async () => {
    const { user } = await open("/connect");
    await pick(user, /^Claude ?On/);
    expect((await screen.findByRole("link", { name: "Download for Claude" })).getAttribute("href")).toMatch(/benchledger\.mcpb$/u);
    await user.click(screen.getByRole("radio", { name: "In the browser or on a phone" }));
    expect(screen.getByText("Claude works over the internet there, and your workshop is only open at home. Use the Claude app on your computer.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "For experts: open it to the internet" }).getAttribute("href")).toContain("docs/self-hosting.md");
    await press(user, /^Set it up on my computer$/);
    expect(await screen.findByText("bl_made-up-1")).toBeTruthy();
  });

  it("needs no key with a public address, and notices the sign-in", async () => {
    const { user, tokens, looks } = await open("/connect", keyServer(token("K-1", { name: "Claude", client: "claude", via: "oauth", lastUsedAt: "2026-12-02T09:00:00Z" })), { publicUrl: "https://bench.example", passwordRequired: true });
    await pick(user, /^Claude ?On/);
    expect((await screen.findByRole("link", { name: "Open Claude" })).getAttribute("href")).toContain(encodeURIComponent("https://bench.example/mcp"));
    expect(screen.getByRole("heading", { name: "Waiting for Claude" })).toBeTruthy();
    // Whoever is in at the first look was there before.
    const before = looks();
    await waitFor(() => expect(looks()).toBeGreaterThan(before), soon);
    tokens.push(token("K-2", { name: "Claude", client: "claude", via: "oauth", scope: "read" }));
    expect(await screen.findByText(/It cannot change anything/u, {}, soon)).toBeTruthy();
    expect(tokens).toHaveLength(2);
  });

  it("walks through ChatGPT with a public address", async () => {
    const { user } = await open("/connect", keyServer(), { publicUrl: "https://bench.example", passwordRequired: true });
    await pick(user, /^ChatGPT/);
    expect(await screen.findByText("https://bench.example/mcp")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open ChatGPT" })).toBeTruthy();
  });
});

describe("who can get in", () => {
  it("gives one another name where the name stands, also one that signed in, and takes it back", async () => {
    const { user, tokens } = await open("/connect", keyServer(token("K-1", { name: "Codex", lastUsedAt: "2026-12-02T09:00:00Z" }), token("a1b2c3", { name: "Claude", client: "claude", via: "oauth", lastUsedAt: "2026-12-01T09:00:00Z" })));
    await press(user, /^Rename Claude$/);
    const field = screen.getByLabelText<HTMLInputElement>("New name for Claude");
    expect(document.activeElement).toBe(field);
    await user.keyboard("Anna's Claude{Enter}");
    expect(await screen.findByText("Claude is now called Anna's Claude.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Rename Anna's Claude"));
    expect(tokens.map(({ id, name }) => [id, name])).toEqual([["K-1", "Codex"], ["a1b2c3", "Anna's Claude"]]);

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Anna's Claude is now called Claude.")).toBeTruthy();
    expect(tokens[1]!.name).toBe("Claude");
  });

  it("keeps the old name on Escape and for an empty field, and the new one when the field is left", async () => {
    const { user, tokens } = await open("/connect", keyServer(token("K-1", { lastUsedAt: "2026-12-02T09:00:00Z" })));
    await press(user, /^Rename Claude Code$/);
    await user.keyboard("Something{Escape}");
    await press(user, /^Rename Claude Code$/);
    await user.clear(screen.getByLabelText("New name for Claude Code"));
    await user.tab();
    await press(user, /^Rename Claude Code$/);
    expect(tokens[0]!.name).toBe("Claude Code");
    await user.keyboard("Shed laptop");
    await user.click(screen.getByRole("heading", { name: /^Who can get in/u }));
    expect(await screen.findByRole("button", { name: "Rename Shed laptop" })).toBeTruthy();
  });

  it("says why a name was not kept, and leaves what was typed", async () => {
    const server = keyServer(token("K-1", { lastUsedAt: "2026-12-02T09:00:00Z" }));
    const { user } = await open("/connect", server);
    server.refuse("The disk is full. Nothing was saved.");
    await press(user, /^Rename Claude Code$/);
    await user.keyboard("Shed laptop{Enter}");
    expect(await screen.findByText("The disk is full. Nothing was saved.")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("New name for Claude Code").value).toBe("Shed laptop");
  });

  it("removes one in two steps, and can be talked out of it", async () => {
    const { user, tokens } = await open("/connect", keyServer(token("K-1", { lastUsedAt: "2026-12-02T09:00:00Z" }), token("K-2", { name: "Codex", scope: "read", lastUsedAt: "2026-12-01T09:00:00Z" })));
    expect(await screen.findByText(/^Claude Code and Codex are connected\. Pick another/u)).toBeTruthy();
    await press(user, /^Remove Codex$/);
    expect(document.activeElement?.textContent).toBe("Keep it");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove Codex"));
    expect(tokens).toHaveLength(2);

    await user.keyboard("{Enter}");
    await user.click(within(screen.getByRole("group", { name: "Remove Codex" })).getByRole("button", { name: "Remove Codex" }));
    expect(await screen.findByText("Codex can no longer open this workshop.")).toBeTruthy();
    expect(tokens.map(({ id }) => id)).toEqual(["K-1"]);
  });

  it("lists a key nobody has used, with another name, a way to go on with it and a way to end it", async () => {
    const { user, tokens } = await open("/connect", keyServer(token("K-1", { lastUsedAt: "2026-12-02T09:00:00Z" }), token("K-2", { name: "Anna's Codex", client: "codex", scope: "read" }), token("K-3", { name: "Cursor", client: "cursor" })));
    expect(await screen.findByRole("heading", { level: 2, name: /^Who can get in ?3$/u })).toBeTruthy();
    expect(screen.getByText("Claude Code is connected. Pick another to add it.")).toBeTruthy();
    expect(screen.getAllByText(/Not used yet, made/u)).toHaveLength(2);
    await press(user, /^Remove Cursor$/);
    const sure = within(screen.getByRole("group", { name: "Remove Cursor" }));
    expect(sure.getByText("The key of Cursor stops working at once, also for somebody you sent it to. You can make a new one.")).toBeTruthy();
    await user.click(sure.getByRole("button", { name: "Remove Cursor" }));
    expect(await screen.findByText("Cursor can no longer open this workshop.")).toBeTruthy();

    expect(screen.getByText(/^May only read\. Not used yet, made/u)).toBeTruthy();
    await press(user, /^Rename Anna's Codex$/);
    await user.keyboard("Ben's Codex{Enter}");
    expect(await screen.findByText("Anna's Codex is now called Ben's Codex.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Ben's Codex is now called Anna's Codex.")).toBeTruthy();
    await pick(user, /^Continue with Anna's Codex$/);
    expect(await screen.findByRole("heading", { name: "Anna's Codex has a key, and has not used it yet" })).toBeTruthy();
    expect(screen.getByText(/it is shown only once/u)).toBeTruthy();
    // The one that was sent to Anna goes on working for as long as nobody asks for another.
    expect(tokens.map(({ id }) => id)).toEqual(["K-1", "K-2"]);

    await press(user, /^Make a new key$/);
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Only read" }).checked).toBe(true);
    await waitFor(() => expect(tokens).toMatchObject([{ id: "K-1" }, { id: "K-91", name: "Anna's Codex", scope: "read" }]));
  });

  it("notices when a key from before gets in after all", async () => {
    const { tokens } = await open("/connect?app=codex&key=K-2", keyServer(token("K-2", { name: "Anna's Codex", client: "codex" })));
    await screen.findByRole("heading", { name: "Anna's Codex has a key, and has not used it yet" });
    tokens[0]!.lastUsedAt = new Date().toISOString();
    expect(await screen.findByRole("heading", { level: 1, name: "Anna's Codex is connected" }, soon)).toBeTruthy();
    expect(tokens).toHaveLength(1);
  });

  it("starts with the latest when there are many", async () => {
    const many = Array.from({ length: 30 }, (_, n) => token(`K-${n}`, { name: `Assistant ${n}`, lastUsedAt: `2026-12-02T09:00:${String(n).padStart(2, "0")}Z` }));
    const { user } = await open("/connect", keyServer(...many));
    expect((await screen.findAllByRole("button", { name: /^Remove Assistant/u })).map((button) => button.getAttribute("aria-label"))).toHaveLength(8);
    await user.click(screen.getByRole("button", { name: "Show 22 more" }));
    expect(screen.getAllByRole("button", { name: /^Remove Assistant/u })[0]!.getAttribute("aria-label")).toBe("Remove Assistant 29");
    expect(screen.getAllByRole("button", { name: /^Remove Assistant/u })).toHaveLength(30);
  });

  it("names the connected ones without listing a crowd", () => {
    const used = (name: string) => token(name, { name, lastUsedAt: "2026-12-02T09:00:00Z" });
    expect(headline(undefined)).toMatch(/^You do not need one/u);
    expect(headline([used("Codex"), used("Codex"), used("Claude"), token("K-9", { name: "Cursor" })])).toBe("Codex and Claude are connected. Pick another to add it.");
    expect(headline([token("K-9", { name: "Cursor" })])).toBe("Cursor has a key, but has not got in yet.");
    expect(headline(["A", "B", "C", "D"].map(used))).toBe("A, B and 2 others are connected. Pick another to add it.");
  });

  it("only suggests questions the assistant is able to answer", () => {
    const workshop = (empty: boolean, projects: object[] = []) => ({ workshop: { empty }, projects }) as unknown as Parameters<typeof firstQuestions>[0];
    expect(firstQuestions(workshop(true), true)[0]).toMatch(/^Help me fill BenchLedger/u);
    expect(firstQuestions(workshop(false, [{ name: "Desk lamp", stage: "done" }, { name: "Plant waterer", stage: "testing" }]), true)).toEqual([
      "Look in BenchLedger. Where did I stop with Plant waterer, and what comes next?", "Do I have any M3 screws, and which drawer are they in?", "I just used eight M3 inserts. Take them out of stock."
    ]);
    expect(firstQuestions(workshop(false), false).join(" ")).not.toMatch(/take|start|fill/iu);
  });
});

describe("letting other computers in", () => {
  /** Answers like the server on a computer where the app can do it, and remembers what it was asked. */
  function network(first: { mode?: "open" | "password"; open?: boolean; lan?: string[] } = {}) {
    const keys = keyServer();
    const asked: unknown[] = [];
    let mode = first.mode ?? "open";
    let open = first.open ?? false;
    let refusal: string | null = null;
    const now = (): object => ({ name: "BenchLedger", version: "1.0.0", demo: false, minPasswordLength: 10, publicUrl: null, access: { mode, signedIn: true, needsSetupCode: false }, passwordRequired: open, openUp: null, network: { open, here: true }, lanUrls: open ? (first.lan ?? ["http://192.0.2.10:8792"]) : [] });
    const respond = (path: string, init: RequestInit): unknown => {
      if (path === "/api/status") return now();
      if (path !== "/api/network") return keys.respond(path, init);
      const body = JSON.parse(String(init.body)) as { open: boolean; password?: string };
      asked.push(body);
      if (refusal) return new Response(JSON.stringify({ ok: false, error: { code: "conflict", message: refusal } }), { status: 409 });
      if (body.password) mode = "password";
      open = body.open;
      return { ok: true, result: now() };
    };
    return { respond, asked, refuse: (why: string | null) => void (refusal = why), tokens: keys.tokens };
  }
  const theSwitch = () => screen.findByRole<HTMLInputElement>("switch", { name: "Let your phone and other computers in" });

  it("asks for a password first, and then shows the code, all in one place", async () => {
    const { respond, asked } = network();
    const { user } = await openApp("/connect", { respond });
    await user.click(await theSwitch());
    expect(asked).toEqual([]);
    const field = screen.getByLabelText("New password");
    expect(document.activeElement).toBe(field);
    await user.type(field, "short{Enter}");
    expect(screen.getByText("That is 5 characters. It needs at least 10.")).toBeTruthy();
    expect(asked).toEqual([]);
    await user.type(field, " but longer{Enter}");
    expect(await screen.findByRole("img", { name: "Code that opens http://192.0.2.10:8792" })).toBeTruthy();
    expect(asked).toEqual([{ open: true, password: "short but longer" }]);
    expect((await theSwitch()).checked).toBe(true);
    expect(screen.getByText(/^On the same Wi-Fi, point your phone's camera/u)).toBeTruthy();
  });

  it("does it at once when there is a password, and closes it again", async () => {
    const { respond, asked } = network({ mode: "password" });
    const { user } = await openApp("/connect", { respond });
    await user.click(await theSwitch());
    expect(await screen.findByRole("img", { name: /^Code that opens/u })).toBeTruthy();
    await user.click(await theSwitch());
    expect(await screen.findByText("Only this computer can open it now. Everybody else is signed out.")).toBeTruthy();
    expect(asked).toEqual([{ open: true }, { open: false }]);
    expect(screen.queryByRole("img", { name: /^Code that opens/u })).toBeNull();
  });

  it("says why it did not work, and stays off", async () => {
    const { respond, refuse } = network({ mode: "password" });
    refuse("Another program on this computer answers your network at port 8792.");
    const { user } = await openApp("/connect", { respond });
    await user.click(await theSwitch());
    expect(await screen.findByText("Another program on this computer answers your network at port 8792.")).toBeTruthy();
    expect((await theSwitch()).checked).toBe(false);
  });

  it("goes on with the steps for the other computer as soon as it is on", async () => {
    const { respond, tokens } = network({ mode: "password" });
    const { user } = await openApp("/connect?app=claude&where=away", { respond });
    expect(await screen.findByRole("heading", { name: "First let other computers in" })).toBeTruthy();
    // What it may do is asked here as well, and is not forgotten on the way.
    await user.click(screen.getByRole("radio", { name: "Only read" }));
    expect(tokens).toEqual([]);
    await user.click(await theSwitch());
    expect(await screen.findByText("http://192.0.2.10:8792/connect/benchledger.mcpb")).toBeTruthy();
    await waitFor(() => expect(tokens).toMatchObject([{ client: "claude", scope: "read" }]));
  });

  it("says so when the computer is in no network", async () => {
    const { respond } = network({ mode: "password", open: true, lan: [] });
    await openApp("/connect", { respond });
    expect(await screen.findByText("This computer is not in a network right now. As soon as it is, it goes on here.")).toBeTruthy();
  });

  it("offers no switch away from the computer it runs on, and says where it is", async () => {
    await open("/connect", keyServer(), { network: { open: true, here: false }, passwordRequired: true });
    expect(await screen.findByText("They can open it with the password. To change that, open Settings on the computer BenchLedger runs on.")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText(/^On the same Wi-Fi, point/u)).toBeTruthy();
  });
});

describe("what it may do", () => {
  it("is asked for every place an assistant is used from", async () => {
    const { user } = await open("/connect?app=claude");
    const isAsked = () => screen.findByRole("group", { name: "What may it do?" });
    await isAsked();
    await user.click(screen.getByRole("radio", { name: "On another computer, yours or somebody else's" }));
    await isAsked();
  });

  it("goes along from the phone to the computer", async () => {
    onPhone();
    const { user } = await open("/connect?app=codex");
    expect(screen.queryByRole("radio", { name: "On another computer, yours or somebody else's" })).toBeNull();
    await user.click(await screen.findByRole("radio", { name: "Only read" }));
    expect(screen.getByText("http://192.0.2.10:8792/connect?app=codex&may=read")).toBeTruthy();
  });

  it("starts with what was chosen on the phone", async () => {
    const { tokens } = await open("/connect?app=codex&may=read");
    await waitFor(() => expect(tokens).toMatchObject([{ client: "codex", scope: "read" }]));
  });

  it("says when it is asked for an assistant that signs in", async () => {
    await open("/connect?app=claude", keyServer(), { publicUrl: "https://bench.example", passwordRequired: true });
    expect(await screen.findByText("Read and change, or only read. You choose when it signs in.")).toBeTruthy();
  });
});

describe("getting onto a phone", () => {
  it("shows a code for the address the phone can reach", async () => {
    await open("/connect");
    expect(await screen.findByRole("img", { name: "Code that opens http://192.0.2.10:8792" })).toBeTruthy();
  });

  it("shows how to open up when only this computer can reach it", async () => {
    await open("/connect", keyServer(), { lanUrls: [], demo: true });
    expect(await screen.findByText("benchledger --host 0.0.0.0")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Code that opens/u })).toBeNull();
    expect(screen.getByText(/This is a sample workshop/u)).toBeTruthy();
  });

  it("leaves out the code on the phone itself, and hands the steps over to the computer", async () => {
    onPhone();
    const { user, tokens } = await open("/connect");
    expect(await screen.findByRole("heading", { name: "Keep it on your Home Screen" })).toBeTruthy();
    await pick(user, /^Codex/);
    expect(await screen.findByRole("heading", { name: "Do this on your computer" })).toBeTruthy();
    expect(screen.getByText("http://192.0.2.10:8792/connect?app=codex")).toBeTruthy();
    expect(tokens).toEqual([]);
  });
});

it("leaves a key alone on a phone, which could not use a new one", async () => {
  onPhone();
  const { tokens } = await open("/connect?app=codex&key=K-2", keyServer(token("K-2", { name: "Anna's Codex", client: "codex" })));
  await screen.findByRole("heading", { name: "Anna's Codex has a key, and has not used it yet" });
  expect(screen.queryByRole("button", { name: "Make a new key" })).toBeNull();
  expect(screen.getByText("http://192.0.2.10:8792/connect?app=codex&key=K-2")).toBeTruthy();
  expect(screen.getByText("Copy one command and paste it into a terminal.")).toBeTruthy();
  expect(tokens.map(({ id }) => id)).toEqual(["K-2"]);
});

describe("coming from a project to connect the first assistant", () => {
  it("ends with what to say about that project, and offers it first once the assistant is in", async () => {
    const { respond, tokens } = keyServer();
    const { user } = await openApp("/connect?for=P-1", { respond, seed: (ai) => ai("save_project", { name: "Bird house" }) });
    expect(await screen.findByText("Pick yours. What to say about Bird house is waiting at the end.")).toBeTruthy();
    await pick(user, /^Cursor/);
    await pick(user, /^All assistants$/);
    await pick(user, /^Claude Code/);
    expect(await screen.findByRole("heading", { name: "Then say this" })).toBeTruthy();
    const words = screen.getByText(/P-1/u).textContent;
    // It is a step like the others, and the last one.
    expect(screen.getByRole("heading", { name: "Then say this" }).closest("ol")!.lastElementChild!.textContent).toContain(words);
    await user.click(screen.getByRole("button", { name: "Copy the words" }));
    expect(await navigator.clipboard.readText()).toBe(words);

    tokens.find(({ client }) => client === "claude-code")!.lastUsedAt = new Date().toISOString();
    await screen.findByRole("heading", { level: 1, name: "Claude Code is connected" }, soon);
    await screen.findByRole("heading", { name: "Try saying" });
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Copy the words" })[0]!.parentElement!.textContent).toContain(words));
  });

  it("keeps the sentence in this tab for whoever walks there by the menu, until an assistant is in", async () => {
    const { respond, tokens } = keyServer();
    const { user } = await openApp("/", { respond, seed: (ai) => ai("save_project", { name: "Bird house" }) });
    keepWords("P-1");
    await user.click((await screen.findAllByRole("link", { name: "Connect an assistant" }))[0]!);
    expect(await screen.findByText("Pick yours. What to say about Bird house is waiting at the end.")).toBeTruthy();
    await pick(user, /^Codex/);
    expect((await screen.findByRole("heading", { name: "Then say this" })).closest("li")!.textContent).toMatch(/"?Bird house"? \(P-1\)/u);

    tokens[0]!.lastUsedAt = new Date().toISOString();
    await screen.findByRole("heading", { level: 1, name: "Codex is connected" }, soon);
    expect(await screen.findByText(/P-1/u)).toBeTruthy();
    expect(keptWords()).toBeNull();
  });
});

describe("what every assistant reads first", () => {
  it("is one press away, and in view", async () => {
    const { user } = await open("/connect");
    const shown = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    await pick(user, /^What every assistant reads first$/);
    const about = (await screen.findByRole("heading", { name: "About this workshop" })).closest("section");
    expect(shown.mock.contexts).toContain(about);
  });
});
