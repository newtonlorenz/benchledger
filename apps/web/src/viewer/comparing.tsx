/** What changed between two versions of a shape: which one to see, and how much bigger or smaller it became. */
import type { BenchFile } from "@benchledger/core/contract";
import type { MeshDocument } from "@benchledger/core/contract/mesh";
import css from "./comparing.module.css";
import { differences, wholeBox } from "./compare.js";
import type { Versions } from "./compare.js";
import type { Move } from "./shape-state.js";
import type { Blend } from "./stage.js";
import type { Loading } from "./use-mesh.js";
import { Versus } from "./versus.js";

interface ComparingProps {
  file: BenchFile;
  mesh: MeshDocument;
  versions: Versions;
  against: string;
  blend: Blend;
  before: Loading & { moved: boolean };
  move: (move: Move) => void;
}

export function Comparing({ file, mesh, versions, against, blend, before, move }: ComparingProps) {
  const { file: old, label } = versions.earlier.find((one) => one.file.id === against)!;
  const same = old.sha256 === file.sha256;
  return (
    <div className={css.comparing}>
      <Versus versions={versions} against={against} blend={blend} onAgainst={(id) => move({ do: "compare", against: id })} onBlend={(next) => move({ do: "blend", blend: next })} />
      {before.failed ? <p role="alert">The shape of {label} could not be loaded.</p>
        : same ? <p role="status">Nothing changed. This is the same file as in {label}.</p>
        : before.mesh ? <Sizes own={versions.own} label={label} rows={differences({ box: wholeBox(before.mesh), volume: old.meta.model?.volumeCm3 }, { box: wholeBox(mesh), volume: file.meta.model?.volumeCm3 })} />
        : <progress max={1} aria-label={`Loading ${label}`} {...(before.share === null ? {} : { value: before.share })} />}
      {before.moved && <p>The two files put it in different places, so {label} is moved on top of {versions.own}.</p>}
    </div>
  );
}

/** One above the other, like a sum on paper, with the difference underneath. Nothing to add up takes one line. */
function Sizes({ own, label, rows }: { own: string; label: string; rows: ReturnType<typeof differences> }) {
  if (rows.every((row) => row.change === null)) return <p>The size is the same: {rows.slice(0, 3).map((row) => row.after).join(" × ")} mm.</p>;
  return (
    <table className={css.sizes}>
      <thead><tr><td />{rows.map((row) => <th key={row.label} scope="col">{row.label}</th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">{label}</th>{rows.map((row) => <td key={row.label}>{row.before}</td>)}</tr>
        <tr><th scope="row">{own}</th>{rows.map((row) => <td key={row.label}>{row.after}</td>)}</tr>
        <tr><th scope="row">Difference</th>{rows.map((row) => <td key={row.label}>{row.change ? <b>{row.change}</b> : "same"}</td>)}</tr>
      </tbody>
    </table>
  );
}
