/** A bounded reader for KiCad's nested bracket format. It never opens the files that a board mentions. */
import { refuse, refuseSize } from "./limits.js";

export type Value = string | Expression;
export type Expression = Value[];
export type Point = [x: number, y: number];

const MAX_TOKENS = 4_000_000;
const MAX_DEPTH = 48;
const MAX_TOKEN_LENGTH = 4_096;
const MAX_COORDINATE_MM = 100_000;

const OPEN = 0x28;
const CLOSE = 0x29;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;

function damaged(): never {
  refuse("This KiCad board is incomplete or damaged. Save it again in KiCad.");
}

export function parseBoardSource(text: string): Expression {
  let at = 0;
  let tokens = 0;

  const skipSpace = (): void => {
    while (at < text.length && isSpace(text.charCodeAt(at))) at += 1;
  };

  const readQuoted = (): string => {
    at += 1;
    let result = "";
    let start = at;
    for (;;) {
      if (at >= text.length) damaged();
      const code = text.charCodeAt(at);
      if (code === QUOTE || code === BACKSLASH) {
        result += text.slice(start, at);
        at += 1;
        if (code === QUOTE) return result;
        if (at >= text.length) damaged();
        start = at;
      }
      at += 1;
      if (result.length + at - start > MAX_TOKEN_LENGTH) refuseSize("This KiCad board contains an oversized piece of text. Remove it and save the board again.");
    }
  };

  const readWord = (): string => {
    const start = at;
    while (at < text.length && !isSpace(text.charCodeAt(at)) && text.charCodeAt(at) !== OPEN && text.charCodeAt(at) !== CLOSE) at += 1;
    if (at === start || at - start > MAX_TOKEN_LENGTH) damaged();
    return text.slice(start, at);
  };

  const readValue = (depth: number): Value => {
    skipSpace();
    tokens += 1;
    if (tokens > MAX_TOKENS || depth > MAX_DEPTH) refuseSize("This KiCad board is too large or too deeply nested to show. Export it as STEP or GLB instead.");
    const code = text.charCodeAt(at);
    if (code === QUOTE) return readQuoted();
    if (code !== OPEN) return readWord();
    at += 1;
    const values: Expression = [];
    for (;;) {
      skipSpace();
      if (at >= text.length) damaged();
      if (text.charCodeAt(at) === CLOSE) {
        at += 1;
        return values;
      }
      values.push(readValue(depth + 1));
    }
  };

  const root = readValue(0);
  skipSpace();
  if (at !== text.length || !Array.isArray(root) || root[0] !== "kicad_pcb") damaged();
  return root;
}

function isSpace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d) || code === 0xa0 || code === 0xfeff;
}

/** Every `(key ...)` directly inside an expression. */
export function childrenOf(expression: Expression, key: string): Expression[] {
  return expression.filter((value): value is Expression => Array.isArray(value) && value[0] === key);
}

/** The first `(key ...)`, or an empty expression. */
export function childOf(expression: Expression, key: string): Expression {
  return expression.find((value): value is Expression => Array.isArray(value) && value[0] === key) ?? [];
}

export function textOf(value: Value | undefined): string {
  return typeof value === "string" ? value : "";
}

export function layerOf(expression: Expression): string {
  return textOf(childOf(expression, "layer")[1]);
}

export function numberOf(value: Value | undefined, fallback?: number): number {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(value)) refuse("This KiCad board has a size or position that is not a number. Save it again in KiCad.");
  const number = Number(value);
  if (Math.abs(number) > MAX_COORDINATE_MM) refuseSize("This KiCad board has parts more than 100 metres away. Move them onto the board and save it again.");
  return number;
}

export function pointOf(expression: Expression): Point {
  return [numberOf(expression[1]), numberOf(expression[2])];
}
