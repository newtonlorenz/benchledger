/** Print plans, build guides, saved print settings, inspections and close-outs. */
import type { Actor, NoteType, Specs } from "../contract/index.js";
import { tidy } from "../rules/units.js";
import type { Codes, Ready } from "./carry.js";
import { group, groups, isFields, number, text, texts } from "./fields.js";
import type { Fields } from "./fields.js";
import { newUnit } from "./read.js";
import type { OldCloseOut, OldItem, OldPayload, OldRecord, OldWorkshop } from "./read.js";
import { amount, bullets, clip, count, day, lines, paragraphs, sentence } from "./wording.js";

export const MIGRATION: Actor = { kind: "system", name: "Migration" };

export interface About {
  projectId: string | null;
  versionId: string | null;
  itemId?: string | null;
}

export function noteRow(codes: Codes, about: About, at: string, title: string, body: string | null, type: NoteType = "note", id = codes.next("notes")): Ready<"notes"> {
  return {
    id, type, title: clip(title, 200), body, value: null, unit: null, basis: null, projectId: about.projectId, versionId: about.versionId, itemId: about.itemId ?? null, runId: null,
    tags: [], supersededBy: null, author: MIGRATION, createdAt: at, updatedAt: at
  };
}

export class Making {
  readonly #old: OldWorkshop;
  readonly #codes: Codes;
  readonly #items: ReadonlyMap<string, OldItem>;

  constructor(old: OldWorkshop, codes: Codes) {
    this.#old = old;
    this.#codes = codes;
    this.#items = new Map(old.items.map((item) => [item.id, item]));
  }

  // -------------------------------------------------------------- print plans

  /** Plates that still have to be printed. The old app only ever planned them, so none of these is claimed to have run. */
  plannedRuns(plan: OldRecord, about: About): Ready<"runs">[] {
    const parts = groups(plan.content, "parts");
    return groups(plan.content, "plates").map((plate): Ready<"runs"> => {
      const copies = Math.max(1, Math.round(number(plate, "copies") ?? 1));
      const minutes = number(plate, "minutes");
      const files = new Set(groups(plate, "parts").map((use) => text(partOf(parts, use), "artifactId")));
      const setup = this.#old.setups.find((entry) => entry.id === text(plate, "buildConfigurationId"));
      return {
        id: this.#codes.next("runs"), projectId: about.projectId, versionId: about.versionId, title: clip(text(plate, "name") ?? "Print", 200), process: "print",
        machineId: this.#codes.find("item", text(plate, "printerItemId")), fileId: files.size === 1 ? this.#codes.find("file", [...files][0]) : null,
        status: "planned", copies, settings: setup ? settingsOf(setup.content) : {},
        materials: groups(plate, "materials").map((use) => {
          const item = this.#items.get(text(use, "itemId") ?? "");
          const role = text(use, "role");
          const name = `${item?.name ?? "Filament"}${role && role !== "model" ? ` (${role})` : ""}`;
          return { itemId: this.#codes.find("item", item?.id), name: clip(name, 200), amount: tidy((number(use, "grams") ?? 0) * copies), unit: "g" };
        }),
        estimateMinutes: minutes === null ? null : tidy(minutes * copies), minutes: null, startedAt: null, endedAt: null, outcome: null,
        note: lines(sentence(`On the plate: ${contents(plate, parts)}`), text(plate, "notes")), problems: [], photoIds: [], recipe: null, stockTaken: false,
        createdAt: plan.createdAt, updatedAt: plan.updatedAt
      };
    });
  }

  /** What runs cannot say: remarks on the whole plan, parts without a plate and, for a plan that is history, the plates themselves. */
  planNote(plan: OldRecord, about: About, withPlates: boolean): Ready<"notes"> | null {
    const { content } = plan;
    const parts = groups(content, "parts");
    const plates = groups(content, "plates");
    const placed = new Set(plates.flatMap((plate) => groups(plate, "parts").map((use) => text(use, "partId"))));
    const loose = parts.filter((part) => !placed.has(text(part, "id"))).map((part) => `${number(part, "quantity") ?? 1} x ${text(part, "name") ?? "part"}`);
    const body = paragraphs(
      text(content, "notes"),
      loose.length > 0 && `Not on a plate yet:\n${bullets(loose)!}`,
      withPlates && plates.length > 0 && `Plates:\n${bullets(plates.map((plate) => this.#describePlate(plate, parts)))!}`
    );
    return body === null ? null : noteRow(this.#codes, about, plan.updatedAt, `Print plan: ${text(content, "name") ?? "plan"}`, body);
  }

  #describePlate(plate: Fields, parts: readonly Fields[]): string {
    const copies = number(plate, "copies") ?? 1;
    const printer = this.#items.get(text(plate, "printerItemId") ?? "")?.name;
    const minutes = number(plate, "minutes");
    const materials = groups(plate, "materials").map((use) => `${amount(number(use, "grams") ?? 0, "g")} ${this.#items.get(text(use, "itemId") ?? "")?.name ?? "filament"}`);
    return [
      `${text(plate, "name") ?? "Plate"}: ${contents(plate, parts)}`, copies > 1 && count(copies, "copy", "copies"), printer && `on ${printer}`, materials.join(" and "),
      minutes !== null && `${minutes} min each`, text(plate, "notes")
    ].filter(Boolean).join(", ");
  }

  // -------------------------------------------------------------- build guides

  steps(guide: OldRecord, projectId: string, done: boolean): Ready<"steps">[] {
    const parts = groups(guide.content, "parts");
    return groups(guide.content, "steps").map((step, position): Ready<"steps"> => {
      const used = partsIn(step, parts);
      const sources = new Set(used.map((part) => text(part, "artifactId")));
      return {
        id: this.#codes.next("steps"), projectId, title: clip(text(step, "name") ?? `Step ${position + 1}`, 200), body: stepBody(step, used),
        fileId: sources.size === 1 ? this.#codes.find("file", [...sources][0]) : null,
        needIds: [...new Set(used.flatMap((part) => this.#need(text(part, "bomLineId"))))], minutes: null, done, position,
        createdAt: guide.createdAt, updatedAt: guide.updatedAt
      };
    });
  }

  guideNote(guide: OldRecord, about: About, withSteps: boolean): Ready<"notes"> | null {
    const parts = groups(guide.content, "parts");
    const steps = withSteps ? groups(guide.content, "steps").map((step, index) => `${index + 1}. ${text(step, "name") ?? "Step"}\n${stepBody(step, partsIn(step, parts)) ?? ""}`.trim()) : [];
    const body = paragraphs(text(guide.content, "notes"), ...steps);
    return body === null ? null : noteRow(this.#codes, about, guide.updatedAt, `Build guide: ${text(guide.content, "name") ?? "guide"}`, body);
  }

  #need(lineId: string | null): string[] {
    const id = this.#codes.find("line", lineId);
    return id?.startsWith("L-") ? [id] : [];
  }

  // -------------------------------------------------------------- settings, inspections, close-outs

  setup(entry: OldPayload, about: About): Ready<"notes"> {
    const { content } = entry;
    const printer = group(content, "printerItemSnapshot");
    const printerId = text(printer, "itemId");
    const printerName = this.#items.get(printerId ?? "")?.name ?? text(printer, "name") ?? text(printer, "exactModel") ?? "Unknown printer";
    const materials = groups(content, "filamentSelections").map((choice) => {
      const name = this.#items.get(text(choice, "itemId") ?? "")?.name ?? text(choice, "name") ?? text(choice, "physicalLabel") ?? "filament";
      const more = [text(choice, "materialFamily"), text(choice, "materialSubtype"), text(choice, "colourName"), text(choice, "role"), number(choice, "quantity") && amount(number(choice, "quantity")!, "g")];
      return `${name}${more.some(Boolean) ? ` (${more.filter(Boolean).join(", ")})` : ""}`;
    });
    const accessories = Array.isArray(content.accessories) ? content.accessories.map(describe).filter(Boolean) : [];
    const body = lines(
      `Printer: ${printerName}`, materials.length > 0 && `Material: ${materials.join(", ")}`,
      ...([["Hotend", "activeHotend"], ["Nozzle", "nozzle"], ["Plate", "plate"], ["Profile", "profile"], ["Slicer", "slicer"], ["Firmware", "firmware"], ["Calibration", "calibration"]] as const)
        .map(([label, key]) => describe(content[key]) && `${label}: ${describe(content[key])!}`),
      accessories.length > 0 && `Accessories: ${accessories.join(", ")}`,
      texts(content, "explicitUnknowns").length > 0 && `Not known: ${texts(content, "explicitUnknowns").join(", ")}`
    );
    const profile = describe(content.profile);
    const title = `Print settings: ${[printerName, materials[0]?.replace(/ \(.*$/u, ""), profile && `profile ${profile}`].filter(Boolean).join(", ")}`;
    return {
      ...noteRow(this.#codes, { ...about, itemId: this.#codes.find("item", printerId) }, entry.at, title, body, "fact", this.#codes.find("setup", entry.id)!),
      supersededBy: this.#codes.find("setup", this.#old.replacedSetups.get(entry.id))
    };
  }

  inspection(entry: OldPayload, about: About): Ready<"notes"> {
    const { content } = entry;
    const item = this.#items.get(entry.itemId ?? "")?.name ?? "an item";
    const settled = text(content, "result") !== "inconclusive";
    const quantity = number(content, "quantity");
    const conversion = group(content, "conversion");
    const [stock, need] = [group(conversion, "inventory"), group(conversion, "requirement")];
    const equal = number(stock, "quantity") && number(need, "quantity")
      ? `${amount(number(stock, "quantity")!, newUnit(text(stock, "unit")))} is ${amount(number(need, "quantity")!, newUnit(text(need, "unit")))}` : null;
    const kind = text(content, "kind");
    const result = !settled ? "could not be settled"
      : kind === "physical_quantity" ? (quantity === null ? "counted" : `counted ${amount(quantity, newUnit(text(content, "unit")))}`)
      : kind === "compatibility" ? "confirmed to fit" : (equal ?? "units checked");
    const seen = text(content, "observedAt");
    return noteRow(this.#codes, { ...about, itemId: this.#codes.find("item", entry.itemId) }, entry.at, `Checked ${item}: ${result}`,
      lines(text(content, "note"), !result.includes(equal ?? "\n") && equal, text(content, "source") && sentence(`Checked by: ${text(content, "source")!}`), seen && !Number.isNaN(Date.parse(seen)) && `On ${day(seen)}.`));
  }

  closeOut(entry: OldCloseOut, about: About, version: string | null, lineName: (id: string) => string): Ready<"notes"> {
    const { finished } = entry;
    const used = groups(entry.content, "lines").flatMap((line) => groups(line, "outcomes").map((outcome) => this.#describeOutcome(lineName(text(line, "bomLineId") ?? ""), outcome)));
    const title = finished ? `Closed out ${version ?? "the project"}: what was used` : `Unfinished close-out of ${version ?? "the project"}`;
    return noteRow(this.#codes, about, entry.at, title, paragraphs(!finished && "This was started and never confirmed, so it changed no stock.", bullets(used)));
  }

  #describeOutcome(line: string, outcome: Fields): string {
    const verbs: Record<string, string> = {
      consumed: "used up", returned: "put back", damaged_lost: "damaged or lost", usable_leftover: "left over and usable", reviewed_no_change: "checked, nothing changed",
      converted_asset: `turned into ${text(group(outcome, "convertedAsset"), "name") ?? "something else"}`
    };
    const kind = text(outcome, "kind") ?? "";
    const quantity = number(outcome, "quantity");
    const item = this.#items.get(text(outcome, "itemId") ?? "")?.name;
    return [
      `${line}: ${quantity ? `${amount(quantity, newUnit(text(outcome, "unit")))} ` : ""}${verbs[kind] ?? kind}`, item && item !== line && `from ${item}`, text(group(outcome, "evidence"), "note")
    ].filter(Boolean).join(", ");
  }
}

function partOf(parts: readonly Fields[], use: Fields): Fields {
  return parts.find((part) => text(part, "id") === text(use, "partId")) ?? {};
}

function contents(plate: Fields, parts: readonly Fields[]): string {
  return groups(plate, "parts").map((use) => `${number(use, "quantity") ?? 1} x ${text(partOf(parts, use), "name") ?? "part"}`).join(", ") || "nothing yet";
}

function partsIn(step: Fields, parts: readonly Fields[]): Fields[] {
  const ids = new Set(texts(step, "partIds"));
  return parts.filter((part) => ids.has(text(part, "id") ?? ""));
}

function stepBody(step: Fields, used: readonly Fields[]): string | null {
  const names = used.map((part) => {
    const more = [text(part, "material"), text(part, "notes")].filter(Boolean).join(", ");
    return `${text(part, "name") ?? "part"}${more ? ` (${more})` : ""}`;
  });
  return paragraphs(text(step, "notes"), names.length > 0 && `Parts: ${names.join(", ")}`);
}

/** The old app described nozzles, plates and slicers either in words or as a small record. */
function describe(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (!isFields(value)) return null;
  const diameter = number(value, "diameterMm");
  const quantity = number(value, "quantity");
  const words = [
    diameter && `${diameter} mm`, ...["name", "model", "version", "side", "type", "material", "nozzleMaterial", "surface", "state"].map((key) => text(value, key)), quantity && `x ${quantity}`
  ].filter(Boolean);
  return words.length ? words.join(" ") : null;
}

function settingsOf(content: Fields): Specs {
  const settings: Specs = {};
  const names = { nozzle: "nozzle", plate: "plate", activeHotend: "hotend", profile: "profile", slicer: "slicer" } as const;
  for (const [key, name] of Object.entries(names)) {
    const value = describe(content[key]);
    if (value) settings[name] = clip(value, 500);
  }
  return settings;
}
