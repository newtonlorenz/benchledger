import { describe, expect, it } from "vitest";
import { addressesOf, onlyThisComputer } from "./address.js";

const alone = { publicUrl: null, passwordRequired: false, lanUrls: [] };

describe("which address to hand out", () => {
  it.each(["http://localhost:8792", "http://127.0.0.1:8792", "http://[::1]:8792", "http://bench.localhost"])("knows that %s is this computer only", (address) => {
    expect(onlyThisComputer(address)).toBe(true);
  });

  it("has nothing for other devices when only this computer can open it", () => {
    expect(addressesOf(alone, "http://localhost:8792")).toEqual({ here: "http://localhost:8792", elsewhere: [], web: null });
  });

  it("keeps this computer and the rest of the network apart", () => {
    const status = { ...alone, lanUrls: ["http://192.0.2.10:8792", "http://192.0.2.11:8792"] };
    expect(addressesOf(status, "http://127.0.0.1:8792")).toMatchObject({ here: "http://127.0.0.1:8792", elsewhere: status.lanUrls });
  });

  it("uses the address in the browser everywhere when other devices can use it too", () => {
    expect(addressesOf({ ...alone, lanUrls: ["http://192.0.2.10:8792"] }, "http://workshop.example:8792")).toEqual({ here: "http://workshop.example:8792", elsewhere: ["http://workshop.example:8792"], web: null });
  });

  it("offers the public address to the web only when it is https and has a password", () => {
    const open = { publicUrl: "https://bench.example", passwordRequired: true };
    expect(addressesOf(open, "http://localhost:8792")).toMatchObject({ web: "https://bench.example", elsewhere: ["https://bench.example"] });
    expect(addressesOf({ ...open, passwordRequired: false }, "http://localhost:8792").web).toBeNull();
    expect(addressesOf({ ...open, publicUrl: "http://bench.example" }, "http://localhost:8792").web).toBeNull();
  });
});
