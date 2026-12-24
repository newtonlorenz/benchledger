import { describe, expect, it } from "vitest";
import { isAllowedRedirect, matchesRedirect } from "./redirects.js";

describe("addresses an app may return to", () => {
  it.each([
    "https://app.example/callback", "https://app.example/callback?from=benchledger", "http://127.0.0.1:4312/callback", "http://[::1]:9/cb", "http://localhost/cb"
  ])("allows %s", (uri) => expect(isAllowedRedirect(uri)).toBe(true));

  it.each([
    "http://app.example/callback", "http://192.168.1.4/callback", "http://localhost.evil.example/cb", "http://127.0.0.1.evil.example/cb", "https://app.example/cb#here",
    "https://app.example/cb#", "https://maker@app.example/cb", "https://maker:pw@app.example/cb", "javascript:alert(1)", "data:text/html,hi", "myapp://callback", "//app.example/cb",
    "/callback", "https://app.example\\@evil.example/cb", " https://app.example/cb", "https://app.example/c b", `https://app.example/${"a".repeat(2000)}`, "", 5, null
  ])("refuses %j", (uri) => expect(isAllowedRedirect(uri)).toBe(false));
});

describe("comparing with what was registered", () => {
  it("wants the same text, letter by letter", () => {
    expect(matchesRedirect("https://app.example/cb", "https://app.example/cb")).toBe(true);
    for (const other of ["https://app.example/cb/", "https://app.example/CB", "https://app.example/cb?x=1", "https://app.example:444/cb", "https://sub.app.example/cb", "https://app.example/cb/../cb", "http://app.example/cb"]) {
      expect(matchesRedirect("https://app.example/cb", other), other).toBe(false);
    }
  });

  it("lets only the port differ for a program on this computer", () => {
    expect(matchesRedirect("http://127.0.0.1/cb", "http://127.0.0.1:50123/cb")).toBe(true);
    expect(matchesRedirect("http://localhost:1/cb", "http://localhost:2/cb")).toBe(true);
    for (const other of ["http://127.0.0.1:5/other", "http://localhost:5/cb", "http://127.0.0.1:5/cb?x=1", "https://127.0.0.1:5/cb"]) {
      expect(matchesRedirect("http://127.0.0.1/cb", other), other).toBe(false);
    }
  });
});
