/** One label, and the sheets they are printed on. The same drawing is on screen and on paper. */
import type { CSSProperties } from "react";
import { cx } from "../../kit/index.js";
import { addressOf } from "./label-address.js";
import type { Labelled } from "./label-address.js";
import { codeFor } from "./label-code.js";
import { fitText, holdSizes, perPage, positionOf } from "./label-layouts.js";
import type { Layout } from "./label-layouts.js";
import css from "./label.module.css";

const PADDING = 1.6;
const GAP = 1.2;

/** Where things go on a label of this size. Without a code, the name has all of it. */
export function measures(layout: Layout, coded: boolean): { code: number; textWidth: number; textHeight: number } {
  const { w, h } = layout.label;
  // A square code as tall as the label, but never so wide that no room is left for the name.
  const code = coded ? Math.min(h - 1, w * 0.42) : 0;
  return { code, textWidth: w - PADDING - (coded ? code + GAP : PADDING), textHeight: h - 2 * PADDING };
}

const mm = (value: number): string => `calc(${Math.round(value * 1000) / 1000} * var(--mm))`;

/** The address the codes begin with. Null prints labels without a code. */
type Base = string | null;

function Label({ what, layout, base }: { what: Labelled; layout: Layout; base: Base }) {
  const { code, textWidth, textHeight } = measures(layout, base !== null);
  const drawn = base === null ? null : codeFor(addressOf(what, base), code);
  const small = Math.min(3.2, Math.max(1.9, layout.label.h * 0.095));
  const place = what.kind === "item" ? what.place : null;
  // On a narrow tape the code and the place share one line.
  const last = what.kind === "item" ? what.id : drawn && "Scan for contents";
  const under = (last ? small * 1.25 : 0) + (place && textHeight > 14 ? small * 1.9 : 0);
  const name = fitText(holdSizes(what.name), textWidth, textHeight - under, what.kind === "place" ? layout.label.h * 0.34 : layout.label.h * 0.2);
  return (
    <div className={css.label} style={{ gap: mm(GAP), paddingRight: mm(PADDING), paddingLeft: drawn ? 0 : mm(PADDING) }}>
      {drawn && <svg viewBox={`0 0 ${drawn.size} ${drawn.size}`} shapeRendering="crispEdges" aria-hidden style={{ width: mm(code), height: mm(code) }}><path d={drawn.path} /></svg>}
      <div className={css.text}>
        <strong style={{ fontSize: mm(name.size), WebkitLineClamp: name.lines }}>{holdSizes(what.name)}</strong>
        {last && (
          <span className={css.under} data-stacked={textHeight > 14 || undefined} style={{ fontSize: mm(small), gap: mm(0.8) }}>
            {place && <span className={css.place}>{place}</span>}
            <span>{last}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function Sheet({ sheet, layout, base, name }: { sheet: readonly { slot: number; label: Labelled }[]; layout: Layout; base: Base; name: string }) {
  const stickers = perPage(layout) > 1;
  const at = (slot: number): CSSProperties => {
    const { x, y } = positionOf(layout, slot);
    return { left: mm(x), top: mm(y), width: mm(layout.label.w), height: mm(layout.label.h) };
  };
  const free = stickers ? Array.from({ length: perPage(layout) }, (_, slot) => slot).filter((slot) => !sheet.some((one) => one.slot === slot)) : [];
  return (
    <li className={cx(css.frame, !stickers && css.single)} style={{ "--page-w": layout.page.w, "--page-h": layout.page.h } as CSSProperties} aria-label={name}>
      <div className={css.sheet} data-cut={layout.cut}>
        {free.map((slot) => <div key={slot} className={css.free} style={at(slot)} />)}
        {sheet.map(({ slot, label }) => <div key={slot} className={css.slot} style={at(slot)}><Label what={label} layout={layout} base={base} /></div>)}
      </div>
    </li>
  );
}
