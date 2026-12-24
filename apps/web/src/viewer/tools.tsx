/** The row of tools under the object, and the strip between them with what the open tool needs. */
import { useMemo } from "react";
import { Boxes, FlipHorizontal2, GitCompare, Maximize, Rotate3d, Ruler, Scissors, Ungroup, X } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import type { MeshDocument, MeshPart } from "@benchledger/core/contract/mesh";
import { Button, Choice, IconButton, Menu } from "../kit/index.js";
import css from "./tools.module.css";
import { Comparing } from "./comparing.js";
import type { Versions } from "./compare.js";
import { mm } from "./facts.js";
import { Keep, factFrom } from "./keep.js";
import { isHole, measure } from "./pick.js";
import type { Move, ShapeState } from "./shape-state.js";
import { Slider } from "./slider.js";
import type { Mark } from "./stage.js";
import type { Loading } from "./use-mesh.js";
import { VIEWS, cutPlane } from "./views.js";
import type { ViewName, facing } from "./views.js";

interface ToolsProps {
  state: ShapeState;
  move: (move: Move) => void;
  board: boolean;
  count: number;
  versions: Versions | null;
  /** From where somebody looks at it now. */
  facing: () => ReturnType<typeof facing> | undefined;
  onView: (view: ViewName) => void;
  onFit: () => void;
}

export function Tools({ state, move, board, count, versions, facing: look, onView, onFit }: ToolsProps) {
  const latest = versions?.earlier[0];
  const views = (Object.keys(VIEWS) as ViewName[]).map((view) => ({ label: VIEWS[view], onSelect: () => onView(view) }));
  return (
    <div className={css.tools} role="group" aria-label="Look closer">
      <Menu label="Look from" look="quiet" icon={<Rotate3d />} items={[...views, { label: "Fit it in the picture", icon: <Maximize />, onSelect: onFit }]}>Look from</Menu>
      {board && <Button look="quiet" icon={<FlipHorizontal2 />} aria-pressed={state.flipped} onClick={() => move({ do: "flip" })}>Turn over</Button>}
      <Button look="quiet" icon={<Ruler />} aria-pressed={state.tool === "measure"} onClick={() => move({ do: "tool", tool: "measure" })}>Measure</Button>
      {!board && <Button look="quiet" icon={<Scissors />} aria-pressed={state.tool === "cut"} data-on={state.cut.share > 0 || undefined} onClick={() => move({ do: "tool", tool: "cut", facing: look() })}>Cut open</Button>}
      {!board && count > 1 && <Button look="quiet" icon={<Ungroup />} aria-pressed={state.tool === "apart"} data-on={state.apart > 0 || undefined} onClick={() => move({ do: "tool", tool: "apart" })}>Take apart</Button>}
      {latest && (
        <Button look="quiet" icon={<GitCompare />} aria-pressed={state.tool === "compare"} data-on={state.against !== null || undefined} onClick={() => move(state.tool === "compare" ? { do: "closeTool" } : { do: "compare", against: state.against ?? latest.file.id })}>
          Compare <span className={css.with}>with {latest.label}</span>
        </Button>
      )}
      {count > 1 && <Button look="quiet" icon={<Boxes />} aria-pressed={state.list} onClick={() => move({ do: "list" })}>Parts</Button>}
    </div>
  );
}

interface ToolCardProps {
  file: BenchFile;
  mesh: MeshDocument;
  state: ShapeState;
  move: (move: Move) => void;
  versions: Versions | null;
  /** The earlier shape, on its way or here. */
  before: Loading & { moved: boolean };
}

export function ToolCard({ file, mesh, state, move, versions, before }: ToolCardProps) {
  if (!state.tool) return null;
  return (
    <div className={css.card}>
      <div className={css.cardBody}>
        {state.tool === "measure" && <Measuring file={file} mesh={mesh} marks={state.marks} onClear={() => move({ do: "clearMarks" })} />}
        {state.tool === "cut" && <Cutting state={state} move={move} mesh={mesh} />}
        {state.tool === "apart" && <Slider label="Pull apart" value={state.apart} said={state.apart === 0 ? "Together" : state.apart === 1 ? "All the way" : `${Math.round(state.apart * 100)}%`} onChange={(apart) => move({ do: "apart", apart })} />}
        {state.tool === "about" && <ul className={css.about}>{mesh.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        {state.tool === "compare" && versions && state.against && <Comparing file={file} mesh={mesh} versions={versions} against={state.against} blend={state.blend} before={before} move={move} />}
      </div>
      <IconButton label={state.tool === "compare" ? "Stop comparing" : "Close"} onClick={() => move({ do: "closeTool" })}><X /></IconButton>
    </div>
  );
}

function Measuring({ file, mesh, marks, onClear }: { file: BenchFile; mesh: MeshDocument; marks: readonly Mark[]; onClear: () => void }) {
  const [a, b] = marks;
  const partOf = (id: string): MeshPart | undefined => mesh.parts.find((part) => part.id === id);
  const hole = useMemo(() => {
    const part = a?.across && mesh.parts.find(({ id }) => id === a.part);
    return part ? isHole(part, a) : false;
  }, [a, mesh]);
  const fact = factFrom(marks, file.name, (id) => partOf(id)?.name);
  const result = a && b && measure(a.at, b.at);
  return (
    // As tall as it will ever get from the start, so the object stays where it is while somebody aims at it.
    <div className={css.result}>
      <div role="status">
        {!a && "Press two points. It catches on corners and the middle of holes."}
        {a && !b && a.across && `This ${hole ? "hole" : "circle"} is ${mm(a.across)} wide. Press a second point to measure a distance.`}
        {a && !b && !a.across && "Press a second point."}
        {result && <strong>{mm(result.distance)}</strong>}
        {result && <dl>{(["X", "Y", "Z"] as const).map((axis, n) => <div key={axis}><dt>{axis}</dt><dd>{mm(result.along[n]!)}</dd></div>)}</dl>}
      </div>
      {a && (
        <div>
          {fact && <Keep key={`${fact.title} ${fact.value} ${fact.body}`} file={file} fact={fact} />}
          <Button look="quiet" onClick={onClear}>Clear</Button>
        </div>
      )}
    </div>
  );
}

function Cutting({ state: { cut }, move, mesh }: { state: ShapeState; move: (move: Move) => void; mesh: MeshDocument }) {
  const { at } = cutPlane(cut.from, cut.share, mesh);
  return (
    <>
      <Choice label="Cut from the" hideLabel value={cut.from} onChange={(from) => move({ do: "cut", cut: { from } })} options={(["top", ...cut.sides] as const).map((value) => ({ value, label: VIEWS[value] }))} />
      <Slider label="Cut away" value={cut.share} said={cut.share === 0 ? "Whole" : cut.from === "top" ? `${mm(at)} up` : `${mm(at)} in`} onChange={(share) => move({ do: "cut", cut: { share } })} />
    </>
  );
}
