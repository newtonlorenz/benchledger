/** What a file is called on the screen, and under which name it is kept. */
import type { BenchFile } from "@benchledger/core/contract";
import { say } from "../kit/index.js";

/** ".stl", ".jpg", and ".gcode.3mf" in one piece. */
const ENDING = /\.[a-z0-9]{1,9}(?:\.3mf)?$/iu;
export const endingOf = (name: string): string => ENDING.exec(name)?.[0] ?? "";
export const stemOf = (name: string): string => name.replace(ENDING, "");

/** IMG_4022, PXL_20261223_101112, "Photo 2026-12-23 09.05.07", "WhatsApp Image 2026-12-23 at 10.11.12": a camera or a phone chose these. */
const BY_A_CAMERA = /^(?:(?:img|dsc[fn]?|pxl|mvimg|gopr|photo|image|picture|screen ?shot|whatsapp (?:image|photo)|signal|received|clipboard|unnamed)(?![a-z])|p\d{5})?(?:[\d\s_.,:()~-]|at|[ap]m|wa|mp|e(?=\d)|hdr|edited|copy)*$/iu;
const BY_A_MACHINE = /^[0-9a-f]{8}-[0-9a-f-]{20,}$/iu;

type Named = Pick<BenchFile, "name" | "kind" | "note" | "createdAt">;

/** Does the name of this picture say what it shows? */
export function saysNothing(name: string): boolean {
  const stem = stemOf(name);
  return BY_A_CAMERA.test(stem) || BY_A_MACHINE.test(stem);
}

const ASKED = /^(?:(?:please|can you|could you) )*(?:(?:(?:take|send|add|make|get|share|upload|show) )?(?:me )?(?:(?:a|an|one|another|some) )?(?:[\w-]+ )?(?:photos?|pictures?) (?:of|showing) |photograph )/iu;

/** What a photo that was asked for shows. "Take a photo of the wiring before the lid goes on" asks for "The wiring before the lid goes on". */
export function shownIn(request: string): string {
  const subject = request.replace(ASKED, "").replace(/[?.!]+$/u, "").trim();
  return subject.charAt(0).toUpperCase() + subject.slice(1);
}

/** The words somebody chose for a picture: its name, or else the first sentence of its note. */
function wordsOf({ name, note }: Named): string {
  if (saysNothing(name)) return note?.trim().split(/(?<=[.!?])\s|\n/u)[0]?.replace(/\.$/u, "") ?? "";
  // A name without a space is one a computer put together. In words somebody typed, a hyphen belongs there.
  const stem = stemOf(name).trim();
  const words = stem.replaceAll(/\s/u.test(stem) ? /[\s_]+/gu : /[_-]+/gu, " ").trim();
  // "v3 so far" stays as it is: versions are written small.
  return /^\p{Ll}(?!\d)/u.test(words) ? words.charAt(0).toUpperCase() + words.slice(1) : words;
}

/** A picture is called what it shows. Everything else is known by the name of its file. */
export function titleOf(file: Named): string {
  if (file.kind !== "image") return file.name;
  return wordsOf(file) || `${/^screen/iu.test(file.name) ? "Screenshot" : "Photo"}, ${say.day(file.createdAt)}`;
}

/** What stands in the field when somebody wants to name it. */
export const nameToEdit = (file: Named): string => (file.kind === "image" ? wordsOf(file) : stemOf(file.name));

/** The ending stays, because without it the file would no longer open in anything. */
export function keepEnding(typed: string, before: string): string {
  const [name, ending] = [typed.trim(), endingOf(before)];
  return !name || name.toLowerCase().endsWith(ending.toLowerCase()) ? name : `${name}${ending}`;
}
