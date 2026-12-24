/** What a person has done to the object on the mat: hidden, picked, pulled apart, cut, measured. */
import type { MeshPart } from "@benchledger/core/contract/mesh";
import type { Entry } from "./entries.js";
import type { Blend, Mark } from "./stage.js";
import type { CutFrom } from "./views.js";

export type Tool = "measure" | "cut" | "apart" | "about" | "compare";

export interface ShapeState {
  /** Room for the list and a tool at the same time. On a phone one makes way for the other. */
  roomy: boolean;
  tool: Tool | null;
  /** The list of parts beside the object. */
  list: boolean;
  /** Rows of the list, by their own ids. */
  hidden: ReadonlySet<string>;
  chosen: string | null;
  pointed: string | null;
  apart: number;
  /** `sides` are the two that could be seen when it was cut open. */
  cut: { from: CutFrom; share: number; sides: readonly [CutFrom, CutFrom] };
  flipped: boolean;
  copper: boolean;
  marks: readonly Mark[];
  /** The earlier file that is laid over this one, by its id. */
  against: string | null;
  blend: Blend;
}

export const START: ShapeState = { roomy: true, tool: null, list: false, hidden: new Set(), chosen: null, pointed: null, apart: 0, cut: { from: "front", share: 0, sides: ["front", "right"] }, flipped: false, copper: true, marks: [], against: null, blend: "both" };

export type Move =
  /** What it is cut open from, when that is the tool. */
  | { do: "tool"; tool: Tool; facing?: Pick<ShapeState["cut"], "from" | "sides"> | undefined }
  | { do: "closeTool" }
  | { do: "list" }
  /** Choosing the same row again lets go of it. Boards turn over by themselves to show what was chosen. */
  | { do: "choose"; entry: Entry | null }
  | { do: "point"; id: string | null }
  | { do: "toggle"; id: string }
  | { do: "only"; id: string; all: readonly Entry[] }
  | { do: "showAll" }
  | { do: "apart"; apart: number }
  | { do: "cut"; cut: Partial<ShapeState["cut"]> }
  | { do: "flip" }
  | { do: "copper" }
  | { do: "mark"; mark: Mark }
  | { do: "clearMarks" }
  | { do: "compare"; against: string }
  | { do: "blend"; blend: Blend };

export function change(state: ShapeState, move: Move): ShapeState {
  switch (move.do) {
    case "tool":
      // A second press takes the cut away again. Closing the card leaves it, to look around inside.
      if (state.tool === move.tool) return { ...state, tool: null, cut: move.tool === "cut" ? { ...state.cut, share: 0 } : state.cut };
      // Something has to happen at once, and half open is what people came to see.
      if (move.tool === "cut" && state.cut.share === 0) return change({ ...state, tool: "cut", list: state.list && state.roomy }, { do: "cut", cut: { ...move.facing, share: 0.5 } });
      // Only the version on show can be measured, so it has to be there.
      return { ...state, tool: move.tool, list: state.list && state.roomy, blend: move.tool === "measure" && state.blend === "before" ? "both" : state.blend };
    case "closeTool":
      // A cut stays after its card is closed. Two shapes on top of each other are only worth it while comparing.
      return { ...state, tool: null, ...(state.tool === "compare" ? { against: null, blend: "both" } : {}) };
    case "list":
      return { ...state, list: !state.list, tool: state.roomy ? state.tool : null };
    case "choose": {
      const { entry } = move;
      if (!entry || entry.id === state.chosen) return { ...state, chosen: null };
      const hidden = new Set(state.hidden);
      hidden.delete(entry.id);
      return { ...state, chosen: entry.id, hidden, flipped: entry.side === "bottom" ? true : entry.side === "top" ? false : state.flipped };
    }
    case "point":
      return state.pointed === move.id ? state : { ...state, pointed: move.id };
    case "toggle": {
      const hidden = new Set(state.hidden);
      if (!hidden.delete(move.id)) hidden.add(move.id);
      return { ...state, hidden, chosen: hidden.has(move.id) && state.chosen === move.id ? null : state.chosen };
    }
    case "only":
      return { ...state, hidden: new Set(move.all.map((entry) => entry.id).filter((id) => id !== move.id)), chosen: move.id };
    case "showAll":
      return { ...state, hidden: new Set() };
    // A cut or an earlier version laid over pieces that float apart shows nothing true, so one puts the other back.
    case "apart":
      return { ...state, apart: move.apart, cut: move.apart > 0 ? { ...state.cut, share: 0 } : state.cut, against: move.apart > 0 ? null : state.against };
    case "cut": {
      const cut = { ...state.cut, ...move.cut };
      return { ...state, cut, apart: cut.share > 0 ? 0 : state.apart };
    }
    case "flip":
      return { ...state, flipped: !state.flipped };
    case "copper":
      return { ...state, copper: !state.copper };
    case "mark":
      // A third point begins the next measurement.
      return { ...state, marks: state.marks.length === 1 ? [state.marks[0]!, move.mark] : [move.mark] };
    case "clearMarks":
      return { ...state, marks: [] };
    case "compare":
      return { ...state, tool: "compare", against: move.against, apart: 0, list: state.list && state.roomy };
    case "blend":
      return { ...state, blend: move.blend };
  }
}

/** Which pieces of the drawing are hidden, given the rows that are. */
export function hiddenParts(parts: readonly MeshPart[], entries: readonly Entry[], hidden: ReadonlySet<string>, copper: boolean): ReadonlySet<string> {
  const out = new Set(entries.filter((entry) => hidden.has(entry.id)).flatMap((entry) => entry.parts));
  if (!copper) for (const part of parts) if (part.pcb?.kind === "copper") out.add(part.id);
  return out;
}
