import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openApp } from "../../testing/app.js";

const connected = (...names: string[]) => (path: string) => (path === "/api/tokens" ? { ok: true, result: { tokens: names.map((name) => ({ id: "K-1", name, client: "codex", scope: "write", via: "token", createdAt: "2026-01-01T00:00:00.000Z", lastUsedAt: "2026-01-02T00:00:00.000Z", expiresAt: null })) } } : undefined);
const ways = (): string[] => within(screen.getByRole("region", { name: "Getting started" })).getAllByRole("heading").map((heading) => heading.textContent!);

describe("a project that is only a name", () => {
  it("starts by hand when no assistant is connected, and takes the project along to where one is", async () => {
    const { ai, user } = await openApp("/projects/hook", { seed: (run) => run("save_project", { name: "Hook" }), respond: connected() });
    await screen.findByRole("button", { name: "Write down the goal" });
    await waitFor(() => expect(ways()).toEqual(["Write down what you know", "Or plan it with an assistant"]));
    await user.click(screen.getByRole("button", { name: "Write down the goal" }));
    await user.type(within(await screen.findByRole("dialog")).getByLabelText("Goal"), "Holds two coats");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await ai("get_project", { project: "hook" })).goal).toBe("Holds two coats"));
    await user.click(screen.getByRole("button", { name: "Copy for an assistant" }));
    await user.click(await screen.findByRole("button", { name: "Connect one" }));
    expect(window.location.pathname + window.location.search).toBe("/connect?for=P-1");
  });

  it("starts with the assistant when there is one", async () => {
    await openApp("/projects/hook", { seed: (run) => run("save_project", { name: "Hook" }), respond: connected("Codex") });
    await screen.findByRole("button", { name: "Write down the goal" });
    await waitFor(() => expect(ways()).toEqual(["Plan it with an assistant", "Or start by hand"]));
  });
});
