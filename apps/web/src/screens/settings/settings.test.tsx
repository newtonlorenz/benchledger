import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServerStatus } from "../../api/status.js";
import { openApp } from "../../testing/app.js";
import { STARTERS, withLine } from "./about.js";

const withPassword: Partial<ServerStatus> = { access: { mode: "password", signedIn: true, needsSetupCode: false } };
const panel = async (name: string): Promise<HTMLElement> => (await screen.findByRole("heading", { level: 2, name })).closest("section")!;

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("settings", () => {
  it("saves the name when the field is left, says so, and takes it back", async () => {
    const { ai, user } = await openApp("/settings", { seed: (run) => run("save_settings", { name: "The shed" }) });
    const workshop = await panel("The workshop");
    const name = within(workshop).getByLabelText("Workshop name");
    await user.clear(name);
    await user.type(name, "The attic{Enter}");
    expect(await within(workshop).findByText("Saved")).toBeTruthy();
    expect((await ai("get_settings", {})).name).toBe("The attic");

    await user.click(within(workshop).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await ai("get_settings", {})).name).toBe("The shed"));
    await waitFor(() => expect((name as HTMLInputElement).value).toBe("The shed"));
  });

  it("keeps the old name while the field is empty", async () => {
    const { user, sent } = await openApp("/settings", { seed: (run) => run("save_settings", { name: "The shed" }) });
    const name = await screen.findByLabelText("Workshop name");
    await user.clear(name);
    await user.tab();
    expect(screen.getByText("It needs a name. Until then it is still The shed.")).toBeTruthy();
    expect(sent.some(([op]) => op === "save_settings")).toBe(false);
    await user.type(name, "S");
    expect(screen.queryByText(/It needs a name/u)).toBeNull();
  });

  it("saves the currency and the stock rule at once", async () => {
    const { ai, user } = await openApp("/settings");
    const currency = await screen.findByLabelText("Currency");
    expect(screen.getByText("Used for new prices. Prices you already have stay as they are.")).toBeTruthy();
    await user.selectOptions(currency, "SEK");
    await user.click(screen.getByRole("switch", { name: /Take material out of stock/u }));
    await waitFor(async () => expect(await ai("get_settings", {})).toMatchObject({ currency: "SEK", autoUseMaterial: false }));
  });

  it("starts the note to assistants from a ready line, and saves while the person is still thinking", async () => {
    const { ai, user } = await openApp("/settings");
    await user.click(await screen.findByRole("button", { name: "Units" }));
    const about = screen.getByLabelText<HTMLTextAreaElement>("About this workshop");
    await waitFor(() => expect(document.activeElement).toBe(about));
    await user.type(about, " No inches. ");
    await waitFor(async () => expect((await ai("get_settings", {})).about).toBe(`${STARTERS[0].line} No inches.`), { timeout: 4000 });
    // The space at the end is still there, because the sentence may go on.
    expect(about.value).toBe(`${STARTERS[0].line} No inches. `);
    expect(screen.queryByRole("button", { name: "Units" })).toBeNull();
  });

  it("keeps what was typed when saving fails, and tries again", async () => {
    let full = true;
    const { ai, user } = await openApp("/settings", {
      respond: (path) => (full && path === "/api/ops/save_settings" ? new Response(JSON.stringify({ ok: false, error: { code: "internal", message: "The disk is full." } }), { status: 507 }) : undefined)
    });
    const about = await panel("About this workshop");
    const field = within(about).getByLabelText<HTMLTextAreaElement>("About this workshop");
    await user.type(field, "Metric only");
    await user.tab();
    expect(await within(about).findByText("Not saved")).toBeTruthy();
    expect(field.value).toBe("Metric only");
    full = false;
    await user.click(within(about).getByRole("button", { name: "Try again" }));
    await waitFor(async () => expect((await ai("get_settings", {})).about).toBe("Metric only"));
  });

  it("saves the last words when the page is left in the middle of them", async () => {
    const { ai, user } = await openApp("/settings");
    const field = await screen.findByLabelText("About this workshop");
    await user.type(field, "Metric");
    window.history.pushState(null, "", "/stock");
    await waitFor(async () => expect((await ai("get_settings", {})).about).toBe("Metric"));
  });

  it("remembers the appearance on this device, lists who can get in, and links to everything else", async () => {
    const { user } = await openApp("/settings", { status: { demo: true }, respond: (path) => (path === "/api/tokens" ? { ok: true, result: { tokens: ["Codex", "Claude", "Cursor"].map((name) => ({ id: name, name, scope: name === "Claude" ? "read" : "write", createdAt: "2026-12-01T09:00:00Z", lastUsedAt: name === "Claude" ? null : "2026-12-02T09:00:00Z" })) } } : undefined) });
    await user.click(await screen.findByRole("radio", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    const gettingIn = within(await panel("Who can get in"));
    expect(await gettingIn.findByText("Codex")).toBeTruthy();
    // Its key was made, and works, but nothing has used it.
    expect(gettingIn.getByText(/^May only read\. Not used yet/u).closest("li")!.textContent).toMatch(/^Claude/u);
    for (const name of ["Codex", "Claude", "Cursor"]) for (const what of ["Rename", "Remove"]) expect(gettingIn.getByRole("button", { name: `${what} ${name}` })).toBeTruthy();
    expect(gettingIn.getByRole("link", { name: "Connect an assistant" }).getAttribute("href")).toBe("/connect");
    expect(screen.getByText(/This is a sample workshop/u)).toBeTruthy();
  });

  it("downloads a backup, says where it went, and how it is put back", async () => {
    const { user } = await openApp("/settings");
    const backup = within(await panel("Backup"));
    const download = backup.getByRole("link", { name: "Download a backup" });
    expect(download.getAttribute("href")).toBe("/api/export");
    download.addEventListener("click", (event) => event.preventDefault());
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 25, 0, 30) });
    await user.click(download);
    vi.useRealTimers();
    // The day on this clock, and the day of the press. The server may be somewhere else, and the page may be open since yesterday.
    expect(download.getAttribute("href")).toBe("/api/export?day=2026-12-25");
    expect(backup.getByRole("status").textContent).toMatch(/Look in your downloads/u);
    expect(backup.getByText(/^Putting it back is done outside the app\./u)).toBeTruthy();
    expect(backup.getByRole("link", { name: "How to do that" }).getAttribute("href")).toMatch(/self-hosting\.md#backups$/u);
  });

  it("keeps a name on this device and signs changes with it", async () => {
    const signed: (string | null)[] = [];
    const { user } = await openApp("/settings", {
      respond: (path, init) => {
        if (path === "/api/ops/save_settings") signed.push(new Headers(init.headers).get("X-BenchLedger-Name"));
        return undefined;
      }
    });
    const name = await screen.findByLabelText<HTMLInputElement>("Your name on this device");
    await user.type(name, "Zoë B ");
    expect(name.value).toBe("Zoë B ");
    await user.selectOptions(screen.getByLabelText("Currency"), "SEK");
    await user.clear(name);
    await user.selectOptions(screen.getByLabelText("Currency"), "EUR");
    await waitFor(() => expect(signed).toEqual(["Zo%C3%AB%20B", null]));
  });

  it("adds a line below what is there", () => {
    expect(withLine("", "Units: metric.")).toBe("Units: metric.");
    expect(withLine("A shed. \n\n", "Units: metric.")).toBe("A shed.\nUnits: metric.");
  });
});

describe("who can get in", () => {
  /** Answers like the server, which knows one password. */
  const door = (bodies: unknown[] = []) => (path: string, init: RequestInit): unknown => {
    if (path !== "/api/access") return undefined;
    const body = JSON.parse(String(init.body)) as { mode: "open" | "password"; currentPassword?: string };
    if (body.currentPassword !== undefined && body.currentPassword !== "the old one") return new Response(JSON.stringify({ ok: false, error: { code: "unauthorized", message: "Your current password is not right. Try again." } }), { status: 401 });
    bodies.push(body);
    return { ok: true, result: { ...withPassword, name: "BenchLedger", version: "1.0.0", minPasswordLength: 10, access: { mode: body.mode, signedIn: true, needsSetupCode: false } } };
  };

  it("puts a password on an open workshop, once it is long enough", async () => {
    const bodies: unknown[] = [];
    const { user } = await openApp("/settings", { respond: door(bodies) });
    await user.click(await screen.findByRole("button", { name: "Use a password" }));
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText<HTMLInputElement>("New password");
    expect(document.activeElement).toBe(field);
    await user.click(within(dialog).getByRole("button", { name: "Save password" }));
    expect(within(dialog).getByText("Choose a password of at least 10 characters.")).toBeTruthy();
    await user.type(field, "short{Enter}");
    expect(within(dialog).getByText("That is 5 characters. It needs at least 10.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Show password" }));
    expect(field.type).toBe("text");
    await user.type(field, " but longer{Enter}");
    expect(await screen.findByText("Only somebody with the password.")).toBeTruthy();
    expect(bodies).toEqual([{ mode: "password", password: "short but longer" }]);
  });

  it("asks for the password in use before changing it, and points at the one that is wrong", async () => {
    const bodies: unknown[] = [];
    const { user } = await openApp("/settings", { status: withPassword, respond: door(bodies) });
    await user.click(await screen.findByRole("button", { name: "Change the password" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("New password"), "the new one{Enter}");
    expect(within(dialog).getByText("Type the password you use now.")).toBeTruthy();
    const now = within(dialog).getByLabelText("Password now");
    expect(document.activeElement).toBe(now);
    await user.type(now, "a guess{Enter}");
    expect(await within(dialog).findByText("Your current password is not right. Try again.")).toBeTruthy();
    await user.clear(now);
    await user.type(now, "the old one{Enter}");
    expect(await screen.findByText("Password changed.")).toBeTruthy();
    expect(bodies).toEqual([{ mode: "password", password: "the new one", currentPassword: "the old one" }]);
    expect(within(dialog).queryByRole("switch")).toBeNull();
  });

  it("says that assistants can still get in after a new password, and offers to end that too", async () => {
    const bodies: { disconnectAll?: boolean }[] = [];
    const { user } = await openApp("/settings", {
      status: withPassword,
      respond: (path, init) => {
        if (path === "/api/tokens") return { ok: true, result: { tokens: ["Codex", "Claude"].map((name) => ({ id: name, name, lastUsedAt: "2026-12-02T09:00:00Z" })) } };
        const answer = door(bodies)(path, init) as { result: object } | undefined;
        return answer && { ...answer, result: { ...answer.result, stillConnected: bodies.at(-1)!.disconnectAll ? 0 : 2 } };
      }
    });
    const change = async (all: boolean): Promise<void> => {
      await user.click(await screen.findByRole("button", { name: "Change the password" }));
      await user.type(await screen.findByLabelText("Password now"), "the old one");
      await user.type(screen.getByLabelText("New password"), "the new one");
      if (all) await user.click(await screen.findByRole("switch", { name: "Disconnect all assistants too" }));
      await user.click(screen.getByRole("button", { name: "Save password" }));
    };
    await change(false);
    expect(await screen.findByText("Password changed. Your assistants can still get in.")).toBeTruthy();
    await change(true);
    expect(await screen.findByText("Password changed. All assistants are disconnected.")).toBeTruthy();
    expect(bodies.map(({ disconnectAll }) => disconnectAll)).toEqual([undefined, true]);
  });

  it("opens it again, but not when strangers could reach it", async () => {
    const { user } = await openApp("/settings", { status: withPassword, respond: door() });
    await user.click(await screen.findByRole("button", { name: "Stop using a password" }));
    await user.type(await screen.findByLabelText("Password now"), "the old one{Enter}");
    expect(await screen.findByText("Anyone who can reach it. There is no password.")).toBeTruthy();
  });

  it("lets the phone in with one switch and a password, shows the code right there, and keeps the password as long as that is on", async () => {
    let state: { mode: "open" | "password"; open: boolean } = { mode: "open", open: false };
    const now = (): object => ({ name: "BenchLedger", version: "1.0.0", demo: false, minPasswordLength: 10, publicUrl: null, access: { mode: state.mode, signedIn: true, needsSetupCode: false }, passwordRequired: state.open, network: { open: state.open, here: true }, lanUrls: state.open ? ["http://192.0.2.10:8792"] : [] });
    const { user } = await openApp("/settings", {
      respond: (path, init) => {
        if (path === "/api/network") state = { mode: "password", open: (JSON.parse(String(init.body)) as { open: boolean }).open };
        return path === "/api/network" ? { ok: true, result: now() } : path === "/api/status" ? now() : undefined;
      }
    });
    expect(await screen.findByText("Anyone at this computer. There is no password.")).toBeTruthy();
    const theSwitch = (): HTMLElement => screen.getByRole("switch", { name: "Let your phone and other computers in" });
    await user.click(theSwitch());
    await user.type(await screen.findByLabelText("New password"), "three quiet spools{Enter}");
    expect((await screen.findByText("Open it on your phone")).closest("details")!.open).toBe(true);
    expect(screen.getByRole("img", { name: "Code that opens http://192.0.2.10:8792" })).toBeTruthy();
    expect(screen.getByText("Only somebody with the password. It is needed as long as others can get in.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop using a password" })).toBeNull();

    await user.click(theSwitch());
    await user.click(await screen.findByRole("button", { name: "Stop using a password" }));
    expect(await screen.findByText("Then anyone at this computer can open the workshop and change things in it.")).toBeTruthy();
  });

  it("leads to the steps where the app cannot do it by itself", async () => {
    await openApp("/settings", { status: { lanUrls: [], network: null, openUp: { docker: true, command: "docker compose up -d" } } });
    expect(await screen.findByText("Only this computer can open it.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Let them in" }).getAttribute("href")).toBe("/connect#other-devices");
  });

  it("has no way to open a workshop that is on the internet", async () => {
    await openApp("/settings", { status: { ...withPassword, passwordRequired: true } });
    expect(await screen.findByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Stop using a password" })).toBeNull();
  });

  it("signs out to the door", async () => {
    const { user } = await openApp("/settings", {
      status: withPassword,
      respond: (path, init) => (path === "/api/session" && init.method === "DELETE" ? { ok: true, result: { minPasswordLength: 10, access: { mode: "password", signedIn: false, needsSetupCode: false } } } : undefined)
    });
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Sign in" })).toBeTruthy();
  });
});
