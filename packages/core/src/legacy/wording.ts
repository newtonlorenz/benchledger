/** Turns old field values into short plain sentences for notes. */
import { say } from "../rules/units.js";

const LONG_TEXT = 20_000;

type Part = string | null | undefined | false;

const present = (part: Part): part is string => typeof part === "string" && part.trim() !== "";

/** Joins what is there with blank lines. Null when nothing is. */
export function paragraphs(...parts: Part[]): string | null {
  return joined(parts, "\n\n");
}

export function lines(...parts: Part[]): string | null {
  return joined(parts, "\n");
}

function joined(parts: readonly Part[], separator: string): string | null {
  const kept = parts.filter(present).map((part) => part.trim());
  return kept.length === 0 ? null : clip(kept.join(separator), LONG_TEXT);
}

export function bullets(entries: readonly string[]): string | null {
  return entries.length === 0 ? null : entries.map((entry) => `- ${entry.replaceAll("\n", "\n  ")}`).join("\n");
}

export function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 3).trimEnd()}...`;
}

/** Adds a full stop unless the sentence already ends. */
export function sentence(value: string): string {
  return /[.!?:]$/u.test(value.trim()) ? value.trim() : `${value.trim()}.`;
}

export function capital(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** "current_or_load" reads as "current or load". */
export function plain(value: string): string {
  return value.replace(/[_-]+/gu, " ").trim();
}

/** "1 Oct 2026". */
export function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** The old BenchLedger kept every price in hundredths. */
export function price(minor: number): number {
  return Math.round(minor) / 100;
}

export function money(minor: number, currency: string | null): string {
  return [price(minor).toFixed(2), currency].filter(present).join(" ");
}

export function count(amount: number, one: string, many = `${one}s`): string {
  return `${amount} ${amount === 1 ? one : many}`;
}

export { say as amount };
