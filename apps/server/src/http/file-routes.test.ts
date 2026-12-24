import { request } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BenchFile } from "@benchledger/core";
import { listen } from "../mcp/testing/http.js";
import { openTestServer } from "../testing/server.js";
import type { TestServer } from "../testing/server.js";
import { contentDisposition, safeMediaType } from "./send-file.js";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
let clock = Date.parse("2026-12-24T09:00:00Z");
let server: TestServer;
beforeEach(async () => {
  clock = Date.parse("2026-12-24T09:00:00Z");
  server = await openTestServer({ maxUploadBytes: 1000 }, { now: () => new Date(clock) });
});
afterEach(() => server.close());

async function upload(name: string, body: string | Buffer, query = "", headers: Record<string, string> = {}): Promise<BenchFile> {
  const response = await server.send("PUT", `/api/files?name=${encodeURIComponent(name)}${query}`, { body, headers: { "content-type": "application/octet-stream", ...headers } });
  expect(response.statusCode, response.body).toBe(200);
  return response.json().result as BenchFile;
}

describe("uploading", () => {
  it("puts a file where it belongs, whatever type it claims to be", async () => {
    await server.send("POST", "/api/ops/save_project", { body: { name: "Lamp" } });
    const model = await upload("lid.stl", "solid lid", "&project=Lamp&note=First%20try");
    expect(model).toMatchObject({ name: "lid.stl", kind: "model", size: 9, projectId: "P-1", note: "First try", edition: 1, author: { kind: "person", name: "You" } });
    // Even JSON is stored as sent, not read as a request.
    expect(await upload("a.json", `{"a": 1}`, "", { "content-type": "application/json", ...server.token() })).toMatchObject({ size: 8, author: { kind: "agent", name: "Test agent" } });
    expect((await server.send("PUT", "/api/files?name=b.bin", { body: Buffer.from([1, 2]) })).json().result.size).toBe(2);
  });

  it("refuses files that are nameless, empty or too big", async () => {
    const send = (url: string, body: string | undefined) => server.send("PUT", url, { body, headers: { "content-type": "text/plain" } });
    expect((await send("/api/files", "x")).json().error).toMatchObject({ code: "invalid", message: expect.stringContaining("name=") });
    expect((await send("/api/files?name=a.txt", undefined)).json().error.message).toMatch(/empty/u);
    const large = await send("/api/files?name=a.txt", "x".repeat(1001));
    expect([large.statusCode, large.json().error.message]).toEqual([413, expect.stringContaining("1 KB")]);
    expect((await send("/api/files?name=a.txt&project=Nothing", "x")).statusCode).toBe(404);
    expect(server.bench.store.count("files")).toBe(0);
  });

  it("accepts a one-time link from add_file without signing in", async () => {
    const asked = await server.send("POST", "/api/ops/add_file", { body: { name: "lid.stl" }, headers: server.token() });
    const { url } = asked.json().result.upload as { url: string };
    expect(url).toMatch(/^http:\/\/localhost:8792\/u\/[A-Za-z0-9_-]{20,}$/u);
    const path = new URL(url).pathname;
    // Just what curl -T sends: no custom header, no cookie.
    const put = (body: string) => server.app.inject({ method: "PUT", url: path, headers: { host: "localhost:8792" }, payload: body });
    const stored = await put("solid lid");
    expect(stored.json()).toMatchObject({ ok: true, result: { name: "lid.stl", author: { kind: "agent", name: "Test agent" } } });
    expect((await put("solid other")).statusCode).toBe(409);
    expect((await server.send("PUT", "/u/made-up", { body: "x" })).statusCode).toBe(404);
    expect(server.bench.store.count("files")).toBe(1);
  });

  it("says why a large file was refused, and keeps nothing of it", async () => {
    const listening = await listen({ maxUploadBytes: 60_000_000 });
    const headers = { authorization: `Bearer ${listening.secret()}` };
    /** Sends 30 MB without saying so beforehand, over a real connection. */
    const send = (address: string): Promise<{ status: number | undefined; message: string }> => new Promise((done, fail) => {
      const sending = request(new URL(address, listening.origin), { method: "PUT", headers }, (response) => {
        let text = "";
        response.on("data", (chunk) => { text += String(chunk); });
        response.on("end", () => done({ status: response.statusCode, message: (JSON.parse(text) as { error?: { message: string } }).error?.message ?? "" }));
      });
      sending.on("error", fail);
      Readable.from(Array(30).fill(Buffer.alloc(1_000_000, 7))).pipe(sending);
    });
    try {
      expect(await send("/api/files?name=a.bin&project=Boat")).toMatchObject({ status: 404, message: expect.stringContaining("Boat") });
      expect(await listening.bench.files.usage()).toEqual({ bytes: 0, files: 0 });
      const { upload: link } = await listening.bench.run("add_file", { name: "a.bin" }, { actor: { kind: "agent", name: "Test agent" }, links: { page: String, download: String, upload: (id) => `/u/${id}` } }) as { upload: { url: string } };
      // One link takes one sender. The others are told, and their bytes are never stored.
      const answers = await Promise.all([1, 2, 3].map(() => send(link.url)));
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
      expect(answers.find(({ status }) => status === 409)?.message).toContain("being sent to this upload link right now");
      expect(await listening.bench.files.usage()).toEqual({ bytes: 30_000_000, files: 1 });
    } finally {
      await listening.close();
    }
  });
});

describe("an upload link", () => {
  it("answers with the code of the new file and what to do with it", async () => {
    await server.bench.run("save_project", { name: "Shelf" }, { actor: { kind: "agent", name: "Test agent" } });
    const { upload: link } = await server.bench.run("add_file", { project: "Shelf", name: "bracket.txt" }, { actor: { kind: "agent", name: "Test agent" }, links: { page: String, download: String, upload: (id) => `/u/${id}` } });
    const { result, message } = (await server.send("PUT", link!.url, { body: "x" })).json<{ result: { id: string }; message: string }>();
    expect(message).toBe(`Stored as ${result.id} bracket.txt on P-1. Use read_file with ${result.id} to see what is in it.`);
  });
});

describe("downloading", () => {
  it("never lets a stored file run", async () => {
    const attack = "<script>alert(1)</script>";
    for (const name of ["page.html", "drawing.svg", "script.js", "data.xml", "notes"]) {
      const { id } = await upload(name, attack);
      const { headers } = await server.send("GET", `/api/files/${id}/content?inline=1`);
      expect(headers["content-type"], name).toMatch(name === "notes" ? /^(application\/octet-stream|text\/plain; charset=utf-8)$/u : /^application\/octet-stream$/u);
      expect(headers["content-disposition"], name).toMatch(/^attachment;/u);
      expect(headers["content-security-policy"]).toMatch(/default-src 'none'.*sandbox/u);
      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect((await server.send("GET", `/api/files/${id}/image`)).statusCode).toBe(415);
    }
  });

  it("shows pictures, and PDFs when asked, inside a sandbox", async () => {
    const picture = await upload("photo.png", PNG);
    const shown = await server.send("GET", `/api/files/${picture.id}/image`);
    expect(shown.headers).toMatchObject({ "content-type": "image/png", "content-security-policy": expect.stringContaining("sandbox"), "content-disposition": expect.stringMatching(/^inline/u) });
    expect(shown.rawPayload).toEqual(PNG);
    const paper = await upload("sheet.pdf", "%PDF-1.7");
    expect((await server.send("GET", `/api/files/${paper.id}/content`)).headers["content-disposition"]).toMatch(/^attachment/u);
    expect((await server.send("GET", `/api/files/${paper.id}/content?inline=1`)).headers).toMatchObject({ "content-type": "application/pdf", "content-disposition": expect.stringMatching(/^inline/u), "content-security-policy": expect.stringContaining("sandbox") });
  });

  it("sends parts of a file and spares what the browser already has", async () => {
    const { id, sha256 } = await upload("log.txt", "0123456789");
    const get = (headers: Record<string, string>, method: "GET" | "HEAD" = "GET") => server.send(method, `/api/files/${id}/content`, { headers });
    const whole = await get({});
    expect(whole.headers).toMatchObject({ "accept-ranges": "bytes", "content-length": "10", etag: `"${sha256}"` });
    for (const [range, body, header] of [["bytes=2-4", "234", "bytes 2-4/10"], ["bytes=7-", "789", "bytes 7-9/10"], ["bytes=-3", "789", "bytes 7-9/10"], ["bytes=0-99", "0123456789", "bytes 0-9/10"], ["bytes=-99", "0123456789", "bytes 0-9/10"]] as const) {
      const part = await get({ range });
      expect([part.statusCode, part.body, part.headers["content-range"], part.headers["content-length"]], range).toEqual([206, body, header, String(body.length)]);
    }
    for (const range of ["bytes=5-2", "bytes=-", "bytes=a-b", "lines=1-2", "bytes=0-1,3-4"]) expect([(await get({ range })).statusCode, (await get({ range })).body], range).toEqual([200, "0123456789"]);
    for (const range of ["bytes=10-", "bytes=99-100", "bytes=-0"]) {
      const outside = await get({ range });
      expect([outside.statusCode, outside.headers["content-range"]], range).toEqual([416, "bytes */10"]);
    }
    expect((await get({ range: "bytes=0-1", "if-range": `"${sha256}"` })).statusCode).toBe(206);
    expect((await get({ range: "bytes=0-1", "if-range": `"older"` })).statusCode).toBe(200);
    const unchanged = await get({ "if-none-match": `"x", W/"${sha256}"` });
    expect([unchanged.statusCode, unchanged.body]).toEqual([304, ""]);
    const head = await get({}, "HEAD");
    expect([head.statusCode, head.body, head.headers["content-length"]]).toEqual([200, "", "10"]);
  });

  it("keeps awkward names readable and harmless", () => {
    expect(contentDisposition("attachment", `lid "v2"\r\nX-Evil: 1.stl`)).toBe(`attachment; filename="lid _v2_X-Evil_ 1.stl"; filename*=UTF-8''lid%20%22v2%22%0D%0AX-Evil%3A%201.stl`);
    expect(contentDisposition("inline", "皿(1)'*.png")).toBe(`inline; filename="_(1)_.png"; filename*=UTF-8''%E7%9A%BF%281%29%27%2A.png`);
    expect(() => contentDisposition("attachment", "broken \ud800.stl")).not.toThrow();
  });

  it("names only media types that cannot run", () => {
    expect(["image/png", "Model/STL", "text/plain; charset=latin1", "application/pdf"].map(safeMediaType)).toEqual(["image/png", "model/stl", "text/plain; charset=utf-8", "application/pdf"]);
    expect(["text/html", "image/svg+xml", "application/javascript", "application/xhtml+xml", "image/png\r\nx-evil: 1", ""].map(safeMediaType)).toEqual(Array(6).fill("application/octet-stream"));
  });
});

describe("previews", () => {
  it("are sent once they have been made", async () => {
    const { id, sha256 } = await upload("lid.stl", "solid lid");
    expect((await server.send("GET", `/api/files/${id}/thumb`)).statusCode).toBe(404);
    // Asked for while the file is being read, a picture is not missing, only not there yet.
    const reading = vi.spyOn(server.bench.analysis, "isReading").mockReturnValue(true);
    const early = await server.send("GET", `/api/files/${id}/thumb`);
    expect([early.statusCode, early.body, early.headers["cache-control"]]).toEqual([204, "", "no-store"]);
    await server.bench.files.writeDerived(sha256, "thumb.webp", Buffer.from("RIFF"));
    expect((await server.send("GET", `/api/files/${id}/thumb`)).statusCode).toBe(200);
    reading.mockRestore();
    await server.bench.files.writeDerived(sha256, "view.png", Buffer.from([0xff, 0xd8, 0xff]));
    await server.bench.files.writeDerived(sha256, "mesh.bin", Buffer.from("BLM1"));
    const types = await Promise.all(["thumb", "view", "mesh"].map(async (what) => (await server.send("GET", `/api/files/${id}/${what}`)).headers["content-type"]));
    expect(types).toEqual(["image/webp", "image/jpeg", "application/octet-stream"]);
    expect((await server.send("GET", "/api/files/F-99/thumb")).statusCode).toBe(404);
    expect((await server.send("GET", "/api/files/..%2f..%2fsession.key/content")).statusCode).toBe(404);
  });
});

describe("download links for assistants", () => {
  it("work without signing in, for a quarter of an hour", async () => {
    server = (await server.close(), await openTestServer({ publicBaseUrl: "https://bench.example", publicIsOnInternet: true }));
    const file = await server.bench.addFile(Buffer.from("hello"), { name: "a.txt" }, { kind: "person", name: "You" });
    const read = await server.send("POST", "/api/ops/read_file", { body: { file: file.id }, headers: server.token("read") });
    const link = new URL(read.json().result.downloadUrl as string);
    expect(link.origin).toBe("https://bench.example");
    const get = (path: string) => server.app.inject({ method: "GET", url: path, headers: { host: "bench.example" } });
    const sent = await get(link.pathname);
    expect([sent.statusCode, sent.body, sent.headers["content-disposition"]]).toEqual([200, "hello", expect.stringMatching(/^attachment/u)]);
    expect((await get(`/api/files/${file.id}/content`)).statusCode).toBe(401);

    const [, id, expiry, signature] = /^\/d\/(F-\d+)\.([0-9a-z]+)\.(.+)$/u.exec(link.pathname)!;
    for (const forged of [`F-2.${expiry}.${signature}`, `${id}.zzzzzzzzz.${signature}`, `${id}.${expiry}`, `${id}.${expiry}.x`, "x"]) expect((await get(`/d/${forged}`)).statusCode, forged).toBe(404);
    const minutes = (Number.parseInt(expiry!, 36) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
  });
});
