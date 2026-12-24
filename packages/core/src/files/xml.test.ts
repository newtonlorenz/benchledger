import { describe, expect, it } from "vitest";
import { scanXml } from "./xml.js";

const encode = (value: string): Uint8Array => new TextEncoder().encode(value);

/** The events as short strings, reading attribute `v` where there is one. */
function events(source: string | Uint8Array): string[] {
  const seen: string[] = [];
  scanXml(typeof source === "string" ? encode(source) : source, {
    open: (name, attributes) => seen.push(`<${name}${attributes.get("v") === null ? "" : ` ${attributes.get("v")}`}`),
    text: (value) => seen.push(value.trim()),
    close: (name) => seen.push(`/${name}`)
  });
  return seen;
}

describe("scanXml", () => {
  it("reads elements, attributes and text, and drops prefixes", () => {
    expect(events(`<?xml version="1.0"?><!-- note --><m:a><p:b p:v='x > y'/> hi <c v = "2" ></c><![CDATA[<raw>]]></m:a>\n`)).toEqual(["<a", "<b x > y", "/b", "hi", "<c 2", "/c", "<raw>", "/a"]);
  });

  it("decodes the five standard entities and character numbers", () => {
    expect(events(`<a v="&lt;&gt;&amp;&quot;&apos;&#233;&#x1F9F0;">&amp;lt;</a>`)).toEqual(["<a <>&\"'\u00e9\u{1f9f0}", "&lt;", "/a"]);
  });

  it("accepts a byte order mark and UTF-16", () => {
    expect(events("\ufeff<a/>")).toEqual(["<a", "/a"]);
    expect(events(new Uint8Array(Buffer.from("\ufeff<a v='\u706f'/>", "utf16le")))).toEqual(["<a \u706f", "/a"]);
  });

  it.each([
    ["a document type", `<!DOCTYPE a><a/>`],
    ["an outside file", `<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>`],
    ["nested entities", `<!DOCTYPE a [<!ENTITY l "ha"><!ENTITY l2 "&l;&l;&l;">]><a>&l2;</a>`],
    ["a document type inside", `<a><!DOCTYPE b><b/></a>`]
  ])("refuses %s", (_, source) => {
    expect(() => events(source)).toThrow(expect.objectContaining({ code: "unsupported" }) as Error);
  });

  it.each([
    ["an unknown entity", "<a>&nbsp;</a>"], ["a loose ampersand", "<a v='fish & chips'/>"], ["character zero", "<a>&#0;</a>"], ["a number too large", "<a>&#x110000;</a>"],
    ["crossed tags", "<a><b></a></b>"], ["a missing end", "<a><b></b>"], ["an extra end", "<a/></a>"], ["two roots", "<a/><b/>"], ["nothing", ""], ["only text", "hello"],
    ["text after the end", "<a/>hello"], ["a cut-off tag", "<a v='1"], ["a cut-off name", "<a"], ["a bare attribute", "<a v>"], ["an unquoted attribute", "<a v=1/>"], ["an open comment", "<a><!-- </a>"],
    ["endless nesting", "<a>".repeat(1000)], ["endless attributes", `<a ${Array.from({ length: 500 }, (_, index) => `a${index}="1"`).join(" ")}/>`]
  ])("refuses %s", (_, source) => {
    expect(() => events(source)).toThrow(expect.objectContaining({ code: "invalid" }) as Error);
  });

  it("reads a large mesh quickly", () => {
    const vertices = `<vertex x="1.5" y="-2.25" z="30"/>`.repeat(300_000);
    let total = 0;
    scanXml(encode(`<mesh>${vertices}</mesh>`), { open: (_, attributes) => { total += Number(attributes.get("z")); } });
    expect(total).toBe(9_000_000);
  });
});
