/**
 * A small event reader for XML from untrusted files.
 *
 * It knows elements, attributes and text. Document types are refused, which
 * rules out custom entities, external files and expansion attacks. Prefixes
 * are dropped: `p:path` arrives as `path`.
 */
import { BenchError } from "../contract/index.js";

/** One element's attributes. Reused between elements, so read what you need straight away. */
export class XmlAttributes {
  #names: string[] = [];
  #values: string[] = [];

  get(name: string): string | null {
    const index = this.#names.indexOf(name);
    return index < 0 ? null : decodeText(this.#values[index]!);
  }

  /** Internal to scanXml. */
  add(name: string, value: string): void {
    this.#names.push(name);
    this.#values.push(value);
  }

  clear(): void {
    this.#names.length = 0;
    this.#values.length = 0;
  }

  get size(): number {
    return this.#names.length;
  }
}

export interface XmlHandler {
  open?(name: string, attributes: XmlAttributes): void;
  close?(name: string): void;
  text?(value: string): void;
}

const MAX_DEPTH = 64;
const MAX_ATTRIBUTES = 64;
const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };

const broken = (): BenchError => new BenchError("invalid", "Part of this file is not written correctly, so it could not be read.");

export function scanXml(bytes: Uint8Array, handler: XmlHandler): void {
  const source = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8").decode(bytes);
  const attributes = new XmlAttributes();
  const path: string[] = [];
  let at = 0;
  let elements = 0;

  while (at < source.length) {
    const tag = source.indexOf("<", at);
    const text = source.slice(at, tag < 0 ? source.length : tag);
    if (path.length > 0) {
      if (handler.text && text.trim()) handler.text(decodeText(text));
    } else if (text.trim()) throw broken();
    if (tag < 0) break;

    if (source.startsWith("<!--", tag)) at = after(source, "-->", tag + 4);
    else if (source.startsWith("<?", tag)) at = after(source, "?>", tag + 2);
    else if (source.startsWith("<![CDATA[", tag)) {
      at = after(source, "]]>", tag + 9);
      handler.text?.(source.slice(tag + 9, at - 3));
    } else if (source.startsWith("<!", tag)) {
      throw new BenchError("unsupported", "This file uses a document type, which BenchLedger does not read for safety. Export it again.");
    } else if (source.startsWith("</", tag)) {
      at = after(source, ">", tag + 2);
      const name = localName(source.slice(tag + 2, at - 1).trim());
      if (path.pop() !== name) throw broken();
      handler.close?.(name);
    } else {
      elements += 1;
      if (path.length === 0 && elements > 1) throw broken();
      const nameEnd = wordEnd(source, tag + 1);
      const name = localName(source.slice(tag + 1, nameEnd));
      attributes.clear();
      const end = readAttributes(source, nameEnd, attributes);
      const isEmpty = source.charCodeAt(end - 2) === SLASH;
      path.push(name);
      if (path.length > MAX_DEPTH) throw broken();
      handler.open?.(name, attributes);
      if (isEmpty) {
        path.pop();
        handler.close?.(name);
      }
      at = end;
    }
  }
  if (path.length > 0 || elements === 0) throw broken();
}

const SLASH = 47;
const EQUALS = 61;
const CLOSE = 62;

const isSpace = (code: number): boolean => code === 32 || (code >= 9 && code <= 13);

function wordEnd(source: string, from: number): number {
  let at = from;
  for (; at < source.length; at += 1) {
    const code = source.charCodeAt(at);
    if (isSpace(code) || code === SLASH || code === CLOSE || code === EQUALS) break;
  }
  if (at === from || at === source.length) throw broken();
  return at;
}

/** Reads up to and including the closing ">" and returns the position after it. */
function readAttributes(source: string, from: number, into: XmlAttributes): number {
  let at = from;
  for (;;) {
    while (isSpace(source.charCodeAt(at))) at += 1;
    const code = source.charCodeAt(at);
    if (code === CLOSE) return at + 1;
    if (code === SLASH && source.charCodeAt(at + 1) === CLOSE) return at + 2;
    const nameEnd = wordEnd(source, at);
    const name = localName(source.slice(at, nameEnd));
    at = nameEnd;
    while (isSpace(source.charCodeAt(at))) at += 1;
    if (source.charCodeAt(at) !== EQUALS) throw broken();
    at += 1;
    while (isSpace(source.charCodeAt(at))) at += 1;
    const quote = source[at];
    if (quote !== "\"" && quote !== "'") throw broken();
    const end = source.indexOf(quote, at + 1);
    if (end < 0 || into.size >= MAX_ATTRIBUTES) throw broken();
    into.add(name, source.slice(at + 1, end));
    at = end + 1;
  }
}

function after(source: string, marker: string, from: number): number {
  const found = source.indexOf(marker, from);
  if (found < 0) throw broken();
  return found + marker.length;
}

function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(colon + 1);
}

function decodeText(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(/&([^;&]{0,12})(;?)/gu, (_, name: string, end: string) => {
    if (end !== ";") throw broken();
    const known = Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : undefined;
    if (known !== undefined) return known;
    const number = /^#(?:x([0-9a-f]{1,6})|(\d{1,7}))$/iu.exec(name);
    const code = number ? Number.parseInt(number[1] ?? number[2]!, number[1] ? 16 : 10) : -1;
    if (code <= 0 || code > 0x10ffff) throw broken();
    return String.fromCodePoint(code);
  });
}
