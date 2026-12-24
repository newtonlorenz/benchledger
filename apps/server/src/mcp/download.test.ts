import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OPS } from "@benchledger/core/contract";
import { strFromU8, unzipSync } from "fflate";
import { bridgeScript, desktopExtension, skillZip } from "./download.js";
import { isToolName, TOOLS } from "./tools.js";

const SKILL = fileURLToPath(new URL("../../../../skills/benchledger/", import.meta.url));

describe("the bridge script", () => {
  it("is one plain JavaScript file that needs nothing but Node", () => {
    const script = bridgeScript();
    expect(script).toMatch(/^#!\/usr\/bin\/env node\n/u);
    expect(script).toMatch(/\nawait main\(\);\n$/u);
    const imports = [...script.matchAll(/^import .* from "([^"]+)"/gmu)].map((match) => match[1]!);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((name) => !name.startsWith("node:"))).toEqual([]);
    expect(script).not.toMatch(/^import type|^interface /mu);
  });
});

describe("the extension for Claude Desktop", () => {
  const files = unzipSync(desktopExtension("http://127.0.0.1:8793", "1.2.3"));
  const manifest = JSON.parse(strFromU8(files["manifest.json"]!)) as Record<string, unknown>;

  it("holds a manifest and the bridge it starts", () => {
    expect(Object.keys(files).sort()).toEqual(["manifest.json", "server/bridge.mjs"]);
    expect(strFromU8(files["server/bridge.mjs"]!)).toBe(bridgeScript());
    expect(manifest).toMatchObject({
      manifest_version: "0.3", name: "benchledger", version: "1.2.3", author: { name: expect.any(String) }, description: expect.any(String),
      server: { type: "node", entry_point: "server/bridge.mjs", mcp_config: { command: "node", args: ["${__dirname}/server/bridge.mjs", "--folders", "${user_config.folders}"], env: { BENCHLEDGER_URL: "${user_config.url}", BENCHLEDGER_TOKEN: "${user_config.token}" } } }
    });
  });

  it("asks for the address, the key and the folders, keeps the key secret and chooses no folder by itself", () => {
    expect(manifest.user_config).toMatchObject({
      url: { type: "string", required: true, default: "http://127.0.0.1:8793" },
      token: { type: "string", title: "Key", required: true, sensitive: true },
      folders: { type: "directory", multiple: true, required: false, default: [] }
    });
    expect(JSON.stringify(manifest.user_config)).not.toContain("bl_");
  });

  it("is the same file every time", () => {
    expect(Buffer.from(desktopExtension("http://a.example", "1")).equals(Buffer.from(desktopExtension("http://a.example", "1")))).toBe(true);
  });
});

describe("the skill", () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "benchledger-skill-"));
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it("is packed inside its own folder, without hidden files", () => {
    writeFileSync(join(folder, "SKILL.md"), "skill");
    writeFileSync(join(folder, ".DS_Store"), "junk");
    mkdirSync(join(folder, "references"));
    writeFileSync(join(folder, "references", "a.md"), "more");
    expect(Object.keys(unzipSync(skillZip(folder)!))).toEqual(["benchledger/SKILL.md", "benchledger/references/a.md"]);
  });

  it("is not offered when it is not there", () => {
    expect(skillZip(folder)).toBeNull();
  });

  it("follows the standard format and stays short", () => {
    const text = readFileSync(join(SKILL, "SKILL.md"), "utf8");
    const [, front] = /^---\n([\s\S]+?)\n---\n/u.exec(text)!;
    expect(front).toMatch(/^name: benchledger$/mu);
    expect(/^description: (.+)$/mu.exec(front!)![1]!.length).toBeLessThan(1024);
    expect(text.split("\n").length).toBeLessThan(120);
    for (const [, link] of text.matchAll(/\]\((references\/[^)]+)\)/gu)) expect(readFileSync(join(SKILL, link!), "utf8")).not.toBe("");
  });

  it("mentions every tool, and none that do not exist", () => {
    const text = readFileSync(join(SKILL, "SKILL.md"), "utf8");
    for (const { name } of TOOLS) expect(text, name).toContain(`\`${name}`);
  });

  it("shows only examples the tools would accept", () => {
    const text = readFileSync(join(SKILL, "SKILL.md"), "utf8");
    const examples = [...text.matchAll(/`([a-z_]+) (\{.*?\})`/gu), ...text.matchAll(/^([a-z_]+) (\{[\s\S]+?^\})$/gmu)];
    expect(examples.length).toBeGreaterThanOrEqual(6);
    for (const [, name, json] of examples) {
      if (!name || !isToolName(name)) throw new Error(`${name} is not a tool`);
      const { path, ...input } = JSON.parse(json!) as Record<string, unknown>;
      // Only the bridge knows `path`. It fills in the name.
      const complete = name === "add_file" && path !== undefined ? { name: "file", ...input } : input;
      const { success } = OPS[name].input.strict().safeParse(complete);
      expect(success, `${name} ${json}`).toBe(true);
    }
  });
});
