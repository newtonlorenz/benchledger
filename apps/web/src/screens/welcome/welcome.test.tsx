import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ServerStatus } from "../../api/status.js";
import { openApp } from "../../testing/app.js";

const refused = (message: string, status: number): Response => new Response(JSON.stringify({ ok: false, error: { code: "unauthorized", message } }), { status });
const inside: Partial<ServerStatus> = { name: "BenchLedger", version: "1.0.0", demo: false, passwordRequired: false, minPasswordLength: 10, publicUrl: null, lanUrls: [], access: { mode: "open", signedIn: true, needsSetupCode: false } };

afterEach(() => localStorage.clear());

describe("the first minutes", () => {
  const setup = (status: Partial<ServerStatus> = {}, bodies: unknown[] = []) => ({
    status: { access: { mode: "setup" as const, signedIn: false, needsSetupCode: true }, ...status },
    respond: (path: string, init: RequestInit): unknown => {
      if (path !== "/api/setup") return undefined;
      const body = JSON.parse(String(init.body)) as { code: string };
      if (body.code !== "ABCD-EFGH") return refused("That setup code is not right.", 401);
      bodies.push(body);
      return { ok: true, result: { ...inside, ...status } };
    }
  });

  it("opens the door with the code, takes the names, and goes straight to the Bench", async () => {
    const bodies: unknown[] = [];
    const { ai, user } = await openApp("/stock", setup({}, bodies));
    const go = await screen.findByRole("button", { name: "Continue" });
    await user.click(go);
    expect(screen.getByText("Type the setup code first.")).toBeTruthy();
    const code = screen.getByLabelText("Setup code");
    await user.type(code, "WRONG");
    await user.click(go);
    expect(screen.getByRole("alert").textContent).toMatch(/^Choose who can open it/u);
    await user.click(screen.getByRole("radio", { name: /Anyone on my network/u }));
    await user.click(go);
    expect(await screen.findByText("That setup code is not right.")).toBeTruthy();
    await user.clear(code);
    await user.type(code, "ABCD-EFGH{Enter}");

    await user.type(await screen.findByLabelText("Workshop name"), "The shed");
    await user.type(screen.getByLabelText("Your name"), "Anna");
    await user.selectOptions(screen.getByLabelText("Currency"), "NOK");
    await user.click(screen.getByRole("button", { name: "Open my workshop" }));
    expect(await screen.findByRole("heading", { name: "Your workshop is empty" })).toBeTruthy();
    expect(window.location.pathname).toBe("/");
    expect(await ai("get_settings", {})).toMatchObject({ name: "The shed", currency: "NOK" });
    expect(localStorage.getItem("benchledger-name")).toBe("Anna");
    expect(bodies).toEqual([{ code: "ABCD-EFGH", mode: "open" }]);
  });

  it("insists on a password when the workshop is on the internet, and lets the rest wait", async () => {
    const bodies: unknown[] = [];
    const { user, sent } = await openApp("/", setup({ passwordRequired: true }, bodies));
    await user.type(await screen.findByLabelText("Setup code"), "ABCD-EFGH");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("Others can reach this workshop, so it needs a password.")).toBeTruthy();
    await user.type(screen.getByLabelText("Password"), "short{Enter}");
    expect(screen.getByText("That is 5 characters. It needs at least 10.")).toBeTruthy();
    await user.type(screen.getByLabelText("Password"), " but longer{Enter}");
    await user.click(await screen.findByRole("button", { name: "Skip this" }));
    expect(await screen.findByRole("heading", { name: "Your workshop is empty" })).toBeTruthy();
    expect(bodies).toEqual([{ code: "ABCD-EFGH", mode: "password", password: "short but longer" }]);
    expect(sent.some(([op]) => op === "save_settings")).toBe(false);
  });

  it("keeps everything on the page when saving fails", async () => {
    const { respond, status } = setup();
    let full = true;
    const { user } = await openApp("/", { status, respond: (path, init) => (full && path === "/api/ops/save_settings" ? refused("The disk is full.", 507) : respond(path, init)) });
    await user.type(await screen.findByLabelText("Setup code"), "ABCD-EFGH");
    await user.click(screen.getByRole("radio", { name: /Anyone on my network/u }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText("Workshop name"), "The shed{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    full = false;
    await user.click(screen.getByRole("button", { name: "Open my workshop" }));
    expect(await screen.findByRole("heading", { name: "Your workshop is empty" })).toBeTruthy();
  });

  it("goes on where it was when a workshop in use is opened to the network, and leaves its currency alone", async () => {
    const { ai, user, sent } = await openApp("/connect?app=codex&where=away", { ...setup(), seed: (run) => run("save_settings", { name: "The shed", currency: "NOK" }) });
    await user.type(await screen.findByLabelText("Setup code"), "ABCD-EFGH");
    await user.click(screen.getByRole("radio", { name: /Anyone on my network/u }));
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Connect Codex" })).toBeTruthy();
    expect(window.location.search).toBe("?app=codex&where=away");
    expect(sent.some(([op]) => op === "save_settings")).toBe(false);
    expect(await ai("get_settings", {})).toMatchObject({ name: "The shed", currency: "NOK" });
  });

  it("does not ask for a name in the sample workshop", async () => {
    const { user } = await openApp("/", {
      status: { demo: true, access: { mode: "setup", signedIn: false, needsSetupCode: false } },
      respond: (path) => (path === "/api/setup" ? { ok: true, result: { ...inside, demo: true } } : undefined)
    });
    await user.click(await screen.findByRole("radio", { name: /Anyone on my network/u }));
    expect(screen.queryByLabelText("Setup code")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Your workshop is empty" })).toBeTruthy();
  });
});

describe("signing in", () => {
  const locked = { status: { access: { mode: "password" as const, signedIn: false, needsSetupCode: false } } };
  const door = (path: string, init: RequestInit): unknown => {
    if (path !== "/api/session") return undefined;
    const { password } = JSON.parse(String(init.body)) as { password: string };
    if (password === "too often") return refused("Too many tries. Wait 15 minutes.", 429);
    return password === "correct horse battery" ? { ok: true, result: { ...inside, access: { mode: "password", signedIn: true, needsSetupCode: false } } } : refused("That password is not right. Try again.", 401);
  };

  it("says what is wrong, keeps the address, and remembers whose door it is", async () => {
    const { user } = await openApp("/settings", { ...locked, respond: door, seed: (run) => run("save_settings", { name: "The shed" }) });
    expect(await screen.findByText("localhost:3000")).toBeTruthy();
    const field = screen.getByLabelText<HTMLInputElement>("Password");
    expect([field.autocomplete, field.name]).toEqual(["current-password", "current-password"]);
    await user.keyboard("{Enter}");
    expect(screen.getByText("Type your password.")).toBeTruthy();
    await user.type(field, "a guess{Enter}");
    expect(await screen.findByText("That password is not right. Try again.")).toBeTruthy();
    // The wrong one is selected, so typing replaces it.
    await user.keyboard("too often{Enter}");
    expect(await screen.findByText("Too many tries. Wait 15 minutes.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "correct horse battery{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeTruthy();
    expect(window.location.pathname).toBe("/settings");
    await waitFor(() => expect(localStorage.getItem("benchledger-workshop")).toBe("The shed"));
  });

  it("greets a known device by name, and explains itself to somebody who comes from an app", async () => {
    localStorage.setItem("benchledger-workshop", "The shed");
    await openApp("/?next=/oauth/authorize", { status: { ...locked.status, demo: true } });
    expect(await screen.findByText("The shed")).toBeTruthy();
    expect(screen.getByText(/Then choose what the app may do/u)).toBeTruthy();
  });
});
