/** Shows any file well. 3D code is only downloaded when something 3D is opened. */
import { Suspense, lazy, useState } from "react";
import type { BenchFile } from "@benchledger/core/contract";
import { useOp } from "../api/hooks.js";
import { Choice, Waiting } from "../kit/index.js";
import type { Versions } from "./compare.js";
import css from "./index.module.css";
import { wayToShow } from "./facts.js";
import { Job } from "./job.js";
import { Paper } from "./paper.js";
import { Picture } from "./picture.js";
import { Pictures } from "./pictures.js";
import { Plain } from "./plain.js";
import { Text } from "./text.js";

const Shape = lazy(() => import("./shape.js"));

export type { Versions } from "./compare.js";
export { canBeCover, factsOf, isObject, wayToShow } from "./facts.js";
export { endingOf, keepEnding, nameToEdit, saysNothing, stemOf, titleOf } from "./names.js";

export interface FileViewProps {
  file: BenchFile;
  /** The same thing in earlier versions, to lay beside or over this one. */
  versions?: Versions | null;
  /** Lets a swipe or an arrow key move on to the file beside this one. */
  onStep?: (by: 1 | -1) => void;
}

/** Fills the height it is given, or takes a sensible one of its own. */
export function FileView({ file, versions = null, onStep }: FileViewProps) {
  switch (wayToShow(file)) {
    case "shape":
      return <Suspense fallback={<Waiting rows={1} height="24rem" />}><Shape key={file.id} file={file} versions={versions} /></Suspense>;
    case "job":
      return <Sliced key={file.id} file={file} versions={versions} />;
    case "picture":
      return <Pictures key={file.id} file={file} versions={versions} onStep={onStep} />;
    case "drawing":
      return <Drawing key={file.id} file={file} onStep={onStep} />;
    case "paper":
      return <Paper key={file.id} file={file} />;
    case "text":
      return <Text key={file.id} file={file} />;
    case "none":
      return <Plain file={file} />;
  }
}

/** A sliced file is a job first, but the shape on the plate and the lines of the program are worth a look too. */
function Sliced({ file, versions }: { file: BenchFile; versions: Versions | null }) {
  const [way, setWay] = useState<"job" | "shape" | "code">("job");
  const other = file.viewable ? ({ value: "shape", label: "Shape" } as const) : file.kind === "gcode" ? ({ value: "code", label: "Code" } as const) : null;
  if (!other) return <Job file={file} slice={file.meta.slice!} />;
  return (
    <div className={css.ways}>
      <Choice label="Show" hideLabel value={way} onChange={setWay} options={[{ value: "job", label: "Job" }, other]} />
      {way === "job" ? <Job file={file} slice={file.meta.slice!} /> : way === "code" ? <Text file={file} /> : <Suspense fallback={<Waiting rows={1} height="24rem" />}><Shape file={file} versions={versions} /></Suspense>}
    </div>
  );
}

/** SVG drawings are never served as web pages, so the source is read and shown as a picture, where nothing in it can run. */
function Drawing({ file, onStep }: { file: BenchFile; onStep: FileViewProps["onStep"] }) {
  const { data, error } = useOp("read_file", { file: file.id, maxChars: 200_000, image: false });
  const [broken, setBroken] = useState(false);
  if (!data && !error) return <Waiting rows={1} height="24rem" />;
  if (!data?.text || data.truncated || broken) return <Plain file={file} />;
  return <Picture paper src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.text)}`} alt={file.note ?? file.name} onStep={onStep} onBroken={() => setBroken(true)} />;
}
