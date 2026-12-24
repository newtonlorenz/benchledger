/** A model or a circuit board on the mat, to turn, take apart, cut open and measure. */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { BenchFile } from "@benchledger/core/contract";
import type { MeshDocument } from "@benchledger/core/contract/mesh";
import { Info } from "lucide-react";
import { IconButton, Thumb, cx } from "../kit/index.js";
import css from "./shape.module.css";
import { laidOver, wholeBox } from "./compare.js";
import type { Versions } from "./compare.js";
import { boxOfPart, componentAt, entriesOf, isBoard } from "./entries.js";
import type { Entry } from "./entries.js";
import { mm, sizeWords } from "./facts.js";
import { NoShape } from "./no-shape.js";
import { PartList } from "./part-list.js";
import { Pins } from "./pins.js";
import { START, change, hiddenParts } from "./shape-state.js";
import type { ShapeState } from "./shape-state.js";
import { Stage } from "./stage.js";
import type { Mark, StageColours } from "./stage.js";
import { ToolCard, Tools } from "./tools.js";
import { useMesh } from "./use-mesh.js";
import { facing, sizeOf } from "./views.js";
import type { ViewName } from "./views.js";

export default function ShapeView({ file, versions = null }: { file: BenchFile; versions?: Versions | null | undefined }) {
  const { mesh, share, failed } = useMesh(file.id);
  const [trouble, setTrouble] = useState<"no3d" | "lost" | null>(null);
  const [attempt, setAttempt] = useState(0);
  if (failed) return <NoShape file={file}>The 3D view could not be loaded, so here is a picture of it.</NoShape>;
  if (trouble === "no3d") return <NoShape file={file}>This browser cannot draw in 3D, so here is a picture of it.</NoShape>;
  if (trouble === "lost") {
    const again = (): void => {
      setTrouble(null);
      setAttempt(attempt + 1);
    };
    return <NoShape file={file} onRetry={again}>Your device stopped the 3D view, usually to save memory.</NoShape>;
  }
  if (!mesh) {
    return (
      <div className={cx(css.shape, css.loading)} role="status" aria-label="Loading the 3D view">
        <Thumb file={file} />
        <progress max={1} aria-label="Loading" {...(share === null ? {} : { value: share })} />
      </div>
    );
  }
  return <OnTheMat key={`${file.id}-${attempt}`} file={file} mesh={mesh} versions={versions} onTrouble={setTrouble} />;
}

const HELP = "Arrow keys turn it. Shift and arrow keys slide it. Plus and minus zoom, 0 fits it. Enter picks what is in the middle.";
/** Wide enough for the list to sit beside the object without squeezing it. */
const ROOMY = 832;

function OnTheMat({ file, mesh, versions, onTrouble }: { file: BenchFile; mesh: MeshDocument; versions: Versions | null; onTrouble: (trouble: "no3d" | "lost") => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [state, move] = useReducer(change, null, (): ShapeState => {
    const roomy = window.innerWidth >= ROOMY;
    return { ...START, roomy, list: roomy && mesh.parts.length > 1 };
  });
  const [aim, setAim] = useState<Mark | null>(null);
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const board = isBoard(mesh.parts);
  const entries = useMemo(() => entriesOf(mesh.parts, new Map(mesh.parts.map((part) => [part.id, boxOfPart(part)]))), [mesh]);
  const entryOf = useMemo(() => new Map(entries.flatMap((entry) => entry.parts.map((part) => [part, entry] as const))), [entries]);

  // The stage lives outside React, so its events reach the latest state through here.
  const heard = useRef<{ tap(mark: Mark | null): void; point(mark: Mark | null): void }>({ tap: () => undefined, point: () => undefined });
  const entryAt = (mark: Mark | null): Entry | null => {
    if (!mark) return null;
    const entry = entryOf.get(mark.part) ?? null;
    // The bare board and its copper are the background a component sits on.
    return board && !entry?.id.startsWith("component-") ? componentAt(entries, mark.at, state.flipped ? "bottom" : "top") : entry;
  };
  heard.current = {
    tap: (mark) => {
      if (state.tool === "measure") return mark ? move({ do: "mark", mark }) : undefined;
      if (entries.length > 1) move({ do: "choose", entry: entryAt(mark) });
    },
    point: (mark) => {
      setAim(state.tool === "measure" ? mark : null);
      if (entries.length > 1) move({ do: "point", id: state.tool === "measure" ? null : (entryAt(mark)?.id ?? null) });
    }
  };

  useEffect(() => {
    let made: Stage;
    let gone: number | undefined;
    try {
      made = new Stage(host.current!, mesh.parts, matColours(host.current!), {
        onTap: (mark) => heard.current.tap(mark),
        onPoint: (mark) => heard.current.point(mark),
        onDraw: redraw,
        // Coming back by itself takes a moment. Only say something when it does not.
        onLost: (lost) => {
          window.clearTimeout(gone);
          if (lost) gone = window.setTimeout(() => onTrouble("lost"), 3000);
        }
      });
    } catch {
      return onTrouble("no3d");
    }
    setStage(made);
    const recolour = (): void => made.colour(matColours(host.current!));
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const theme = new MutationObserver(recolour);
    dark.addEventListener("change", recolour);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      window.clearTimeout(gone);
      dark.removeEventListener("change", recolour);
      theme.disconnect();
      made.dispose();
    };
  }, [mesh, onTrouble]);

  const hidden = useMemo(() => hiddenParts(mesh.parts, entries, state.hidden, state.copper), [mesh, entries, state.hidden, state.copper]);
  const partsOf = useCallback((id: string | null): readonly string[] => entries.find((entry) => entry.id === id)?.parts ?? [], [entries]);
  const chosen = useMemo(() => partsOf(state.chosen), [partsOf, state.chosen]);
  const pointed = useMemo(() => partsOf(state.pointed), [partsOf, state.pointed]);
  const refit = useRef(false);
  useEffect(() => {
    stage?.show({ hidden, chosen, pointed, apart: state.apart, cut: state.cut, flipped: state.flipped, blend: state.blend });
    if (refit.current) stage?.fit();
    refit.current = false;
  }, [stage, hidden, chosen, pointed, state.apart, state.cut, state.flipped, state.blend]);
  const older = useMesh(state.against);
  const over = useMemo(() => older.mesh && laidOver(older.mesh, mesh), [older.mesh, mesh]);
  useEffect(() => {
    stage?.compare(over?.parts ?? null);
  }, [stage, over]);
  useEffect(() => {
    if (stage) stage.measuring = state.tool === "measure";
    setAim(null);
  }, [stage, state.tool]);

  const onKey = (event: React.KeyboardEvent): void => {
    if (event.key === "Escape" && state.tool) {
      // Closes the tool, not the dialog around it.
      event.preventDefault();
      event.stopPropagation();
      return move({ do: "closeTool" });
    }
    if (event.target !== host.current || !stage || event.ctrlKey || event.metaKey || event.altKey) return;
    if (steer(stage, event)) event.preventDefault();
    else if (event.key === "Enter") heard.current.tap(stage.touch());
  };

  const looking = entries.find((entry) => entry.id === (state.pointed ?? state.chosen)) ?? null;
  const against = over && versions?.earlier.find((one) => one.file.id === state.against);
  const picked = entries.find((entry) => entry.id === state.chosen) ?? null;
  const captionOf = (entry: Entry | null): ReactNode =>
    entry ? <><b>{!entry.id.startsWith("component-") && <i style={{ background: entry.color }} aria-hidden />}{entry.name}</b> {captionFor(entry, board)}</>
      : against && state.blend === "both" ? <><b>{versions!.own}</b> is solid, <b><i className={css.ghost} aria-hidden />{against.label}</b> is see-through</>
      : sizeWords(sizeOf(wholeBox(against && state.blend === "before" ? older.mesh! : mesh)));
  return (
    <div className={css.shape} data-list={state.list || undefined} data-measuring={state.tool === "measure" || undefined} onKeyDown={onKey}>
      <div className={css.mat}>
        {/* A picture that is also a control: it needs its own keys, so it is announced as an application. */}
        <div ref={host} className={css.canvas} role="application" tabIndex={0} aria-label={`3D view of ${file.name}`} aria-description={HELP} />
        {stage && <Pins stage={stage} marks={state.marks} aim={aim} entry={picked && !state.hidden.has(picked.id) ? picked : null} />}
        <div className={css.caption}>
          {/* Passing over the parts changes this at every step, so only what is picked is read out. */}
          <p aria-hidden>{captionOf(looking)}</p>
          <p aria-live="polite" className="visually-hidden">{captionOf(picked)}</p>
          {mesh.warnings.length > 0 && <IconButton label="Good to know about this file" aria-pressed={state.tool === "about"} onClick={() => move({ do: "tool", tool: "about" })}><Info /></IconButton>}
        </div>
      </div>
      <ToolCard file={file} mesh={mesh} state={state} move={move} versions={versions} before={{ ...older, moved: over?.moved ?? false }} />
      <Tools
        state={state} move={move} board={board} count={entries.length} versions={versions}
        facing={() => (stage ? facing(stage.toward) : undefined)} onView={(view: ViewName) => stage?.look(view)} onFit={() => stage?.fit()}
      />
      {state.list && (
        <PartList
          entries={entries} state={state} move={move} board={board}
          onOnly={(id) => {
            refit.current = true;
            move({ do: "only", id, all: entries });
          }}
          onAll={() => {
            refit.current = true;
            move({ do: "showAll" });
          }}
        />
      )}
    </div>
  );
}

function captionFor(entry: Entry, board: boolean): string {
  if (board && entry.id.startsWith("component-")) return [entry.detail, entry.side === "bottom" ? "on the back" : null].filter(Boolean).join(", ");
  return board ? mm(sizeOf(entry.box)[2]) : sizeWords(sizeOf(entry.box));
}

/** Turning, sliding and zooming with keys. True when the key meant something. */
function steer(stage: Stage, { key, shiftKey }: Pick<React.KeyboardEvent, "key" | "shiftKey">): boolean {
  const way = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[key];
  if (way && shiftKey) stage.slide(way[0] * 40, way[1] * 40);
  else if (way) stage.turn((way[0] * Math.PI) / 12, (way[1] * Math.PI) / 12);
  else if (key === "+" || key === "=") stage.zoom(1.25);
  else if (key === "-") stage.zoom(0.8);
  else if (key === "0") stage.fit();
  else return false;
  return true;
}

/** The mat's colours as the page has them now. A probe is needed because the tokens depend on light or dark. */
function matColours(near: HTMLElement): StageColours {
  const probe = document.createElement("i");
  near.append(probe);
  const read = (token: string): string => {
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  };
  const colours = { mat: read("--mat"), ink: read("--mat-ink"), ghost: read("--coming-fill") };
  probe.remove();
  return colours;
}
