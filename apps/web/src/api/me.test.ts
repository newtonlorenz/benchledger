import { afterEach, expect, it } from "vitest";
import { isMe, readMe, saveMe, signature } from "./me.js";

afterEach(() => saveMe(""));

it("signs with a name of any alphabet, and with nothing while there is none", () => {
  expect(signature()).toEqual({});
  saveMe("  Zoë ");
  expect(readMe()).toBe("Zoë");
  expect(signature()).toEqual({ "X-BenchLedger-Name": "Zo%C3%AB" });
});

it("knows your own changes from those of others", () => {
  expect(isMe({ kind: "person", name: "You" }, "Zoë")).toBe(true);
  expect(isMe({ kind: "person", name: "Zoë" }, "Zoë")).toBe(true);
  expect(isMe({ kind: "person", name: "Mika" }, "Zoë")).toBe(false);
  expect(isMe({ kind: "agent", name: "Zoë" }, "Zoë")).toBe(false);
});
