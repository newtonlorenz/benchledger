/** What is pinned to the object: measured points and the line between them, and a ring around small parts. */
import css from "./pins.module.css";
import type { Entry } from "./entries.js";
import { mm } from "./facts.js";
import { measure } from "./pick.js";
import type { Mark, Stage } from "./stage.js";
import { cornersOf } from "./views.js";

/** Parts that look at least this big, in pixels, are found without a ring. */
const EASY = 56;
const LEAST = 26;

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box around some points on the screen, never too small to notice. Null when it is too big to need one. */
export function ringAround(points: readonly { x: number; y: number }[], easy: number): Frame | null {
  if (points.length === 0) return null;
  const [left, right] = [Math.min(...points.map((point) => point.x)), Math.max(...points.map((point) => point.x))];
  const [top, bottom] = [Math.min(...points.map((point) => point.y)), Math.max(...points.map((point) => point.y))];
  if (Math.max(right - left, bottom - top) > easy) return null;
  const [width, height] = [Math.max(LEAST, right - left + 10), Math.max(LEAST, bottom - top + 10)];
  return { x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height };
}

export function Pins({ stage, marks, aim, entry }: { stage: Stage; marks: readonly Mark[]; aim: Mark | null; entry: Entry | null }) {
  const [a, b] = marks.map((mark) => stage.onScreen(mark));
  const aimed = aim && stage.onScreen(aim);
  // Components are thin outlines that look alike, so those are always worth a ring.
  const easy = entry?.id.startsWith("component-") ? Infinity : EASY;
  const ring = entry && ringAround(cornersOf(entry.box).flatMap((at) => stage.onScreen({ at, part: entry.parts[0]! }) ?? []), easy);
  return (
    <div className={css.pins} aria-hidden>
      <svg>
        {ring && <rect {...ring} rx={6} className={css.ring} />}
        {a && b && <><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={css.under} /><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={css.line} /></>}
        {[a, b].map((point, n) => point && <circle key={n} cx={point.x} cy={point.y} r={5} className={css.dot} />)}
        {aimed && (aim.kind === "surface" ? <circle cx={aimed.x} cy={aimed.y} r={3.5} className={css.aim} /> : <circle cx={aimed.x} cy={aimed.y} r={9} className={css.caught} />)}
      </svg>
      {a && b && <b className={css.length} style={{ left: (a.x + b.x) / 2, top: (a.y + b.y) / 2 }}>{mm(measure(marks[0]!.at, marks[1]!.at).distance)}</b>}
    </div>
  );
}
