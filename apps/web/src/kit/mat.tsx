/** The cutting mat: where the real object is shown. The one strong surface in the app. */
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Box, CircuitBoard, Code2, FileText, Image, Layers, PencilRuler, Route, Package } from "lucide-react";
import type { BenchFile, FileKind } from "@benchledger/core/contract";
import { fileUrl } from "../api/client.js";
import { useReads } from "../api/live.js";
import { cx } from "./cx.js";
import css from "./mat.module.css";

/** Green surface with a 10 mm grid. `scale` is how many CSS pixels one centimetre takes. */
export function Mat({ children, scale = 22, ruler, className, style }: { children?: ReactNode; scale?: number; /** Numbers along the edge, for large mats. */ ruler?: boolean; className?: string | undefined; style?: CSSProperties }) {
  return (
    <div className={cx(css.mat, ruler && css.ruled, className)} style={{ "--cm": `${scale}px`, ...style } as CSSProperties}>
      {ruler && <span className={css.numbers} aria-hidden>{Array.from({ length: 24 }, (_, n) => <i key={n} style={{ left: `${(n + 1) * 5 * scale}px` }}>{(n + 1) * 5}</i>)}</span>}
      {children}
    </div>
  );
}

export const KIND_ICON: Record<FileKind, typeof Box> = { model: Box, slice: Layers, gcode: Route, board: CircuitBoard, firmware: Code2, drawing: PencilRuler, image: Image, document: FileText, code: Code2, other: Package };

/**
 * A file's picture. Models and boards were rendered on a clear background, so they
 * sit on the mat as objects; photographs fill the frame.
 */
export function Thumb({ file, className }: { file: Pick<BenchFile, "id" | "name" | "kind" | "hasThumb" | "analysis">; className?: string }) {
  const [broken, setBroken] = useState(false);
  const Icon = KIND_ICON[file.kind];
  if (!file.hasThumb || broken) return <span className={cx(css.noThumb, className)}><Icon aria-hidden />{file.analysis === "pending" && <small>Reading the file</small>}</span>;
  return <img src={fileUrl(file.id, "thumb")} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className={cx(css.thumb, file.kind === "image" && css.photo, className)} />;
}

/** A picture by file code only, for covers and item photos where the file itself is not loaded. */
export function Cover({ id, name, className, fallback }: { id: string | null; name: string; className?: string; fallback?: ReactNode }) {
  // Asked for before the workshop had drawn it, a picture is not there. Once it has read the file, it is worth another try.
  const attempt = `${id} ${useReads(id)}`;
  const [broken, setBroken] = useState<string | null>(null);
  if (!id || broken === attempt) return <>{fallback ?? <Outline seed={name} />}</>;
  return (
    <img
      src={fileUrl(id, "thumb")} alt="" loading="lazy" decoding="async" onError={() => setBroken(attempt)} className={cx(css.thumb, className)}
      onLoad={(event) => {
        // Renders have a clear background and float on the mat; photographs are solid and fill it.
        const image = event.currentTarget;
        image.classList.toggle(css.photo!, isSolid(image));
      }}
    />
  );
}

function isSolid(image: HTMLImageElement): boolean {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(image, 0, 0, 8, 8);
    const { data } = context.getImageData(0, 0, 8, 8);
    return [3, 31, 227, 255].every((index) => data[index]! > 250);
  } catch {
    return false;
  }
}

/** Something not drawn yet: chalk marks where the object will go. The shape comes from the name, so each stays itself. */
function Outline({ seed }: { seed: string }) {
  let hash = 7;
  for (const letter of seed) hash = (hash * 33 + letter.charCodeAt(0)) % 9973;
  const w = 70 + (hash % 5) * 12;
  const h = 44 + (hash % 7) * 6;
  const x = (200 - w) / 2;
  const y = (130 - h) / 2;
  return (
    <svg className={css.outline} viewBox="0 0 200 130" aria-hidden fill="none">
      <rect x={x} y={y} width={w} height={h} rx={hash % 3 === 0 ? 14 : 3} strokeDasharray="5 4" />
      <path d={`M${x} ${y - 10}h${w}M${x} ${y - 14}v8M${x + w} ${y - 14}v8M${x - 10} ${y}v${h}M${x - 14} ${y}h8M${x - 14} ${y + h}h8`} strokeOpacity="0.55" />
      {hash % 2 ? <circle cx="100" cy="65" r={h / 5} strokeDasharray="5 4" /> : <path d={`M${x + 12} 65h${w - 24}`} strokeDasharray="5 4" />}
    </svg>
  );
}
