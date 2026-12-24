/** A small build on the mat: case, board, lid and screws. It comes together as the workshop does. */
import css from "./drawing.module.css";

type Point = readonly [x: number, y: number, z: number];

/** Millimetres to paper, seen from the front corner. */
const at = ([x, y, z]: Point): string => `${((x - y) * 0.866).toFixed(1)},${((x + y) * 0.5 - z).toFixed(1)}`;
const shape = (...points: Point[]): string => `M${points.map(at).join("L")}Z`;

interface Block {
  x?: number;
  y?: number;
  z?: number;
  w: number;
  d: number;
  h: number;
}
const top = ({ x = 0, y = 0, z = 0, w, d, h }: Block): string => shape([x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]);

function Box(block: Block) {
  const { x = 0, y = 0, z = 0, w, d, h } = block;
  return (
    <>
      <path className={css.side} d={shape([x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h])} />
      <path className={css.side} d={shape([x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h])} />
      <path d={top(block)} />
    </>
  );
}

/** A circle lying flat. */
function Round({ x, y, z, r, className }: { x: number; y: number; z: number; r: number; className?: string | undefined }) {
  return <ellipse className={className} cx={(x - y) * 0.866} cy={(x + y) * 0.5 - z} rx={r * 1.22} ry={r * 0.71} />;
}

const CORNERS = [[7, 7], [113, 7], [7, 73], [113, 73]] as const;
/** The opening of the case, inside its walls. */
const RIM = { x: 3, y: 3, w: 114, d: 74, h: 26 };

export function Drawing({ step }: { /** 0 is apart, 2 is finished. */ step: 0 | 1 | 2 }) {
  return (
    <svg className={css.drawing} data-step={step} viewBox="-86 -150 206 262" fill="none" aria-hidden>
      <g>
        <path d={top({ w: 120, d: 80, h: 26 })} />
        <path className={css.side} d={top(RIM)} />
        <path className={css.fine} d={`M${at([3, 3, 26])}L${at([3, 3, 8])}L${at([30, 3, 8])}M${at([3, 3, 8])}L${at([3, 28, 8])}`} />
        {CORNERS.map(([x, y]) => <Round key={`${x}-${y}`} x={x} y={y} z={26} r={2.6} />)}
      </g>
      <g className={css.axes}>{CORNERS.map(([x, y]) => <path key={`${x}-${y}`} d={`M${at([x, y, 26])}L${at([x, y, 150])}`} />)}</g>
      <g className={css.board}>
        <Box x={13} y={6} z={14} w={94} d={68} h={2} />
        <Box x={22} y={22} z={16} w={30} d={24} h={4} />
        <Box x={64} y={14} z={16} w={12} d={12} h={3} />
        <Box x={64} y={36} z={16} w={18} d={9} h={3} />
        <Box x={94} y={32} z={16} w={14} d={18} h={7} />
        <Round x={30} y={60} z={16} r={4} />
        <Round x={44} y={60} z={16} r={4} />
        <path className={css.fine} d={`M${at([52, 28, 16])}L${at([64, 28, 16])}M${at([52, 34, 16])}L${at([58, 34, 16])}L${at([58, 40, 16])}L${at([64, 40, 16])}M${at([82, 40, 16])}L${at([94, 40, 16])}M${at([76, 20, 16])}L${at([88, 20, 16])}L${at([88, 34, 16])}L${at([94, 34, 16])}`} />
      </g>
      {/* The front walls come after the board, so that it goes into the case and not through it. */}
      <g>
        <path className={css.rim} d={shape([0, 80, 26], [120, 80, 26], [120, 0, 26], [117, 3, 26], [117, 77, 26], [3, 77, 26])} />
        <path className={css.line} d={`M${at([3, 77, 26])}L${at([117, 77, 26])}L${at([117, 3, 26])}`} />
        <path className={css.side} d={shape([0, 80, 0], [120, 80, 0], [120, 80, 26], [0, 80, 26])} />
        <path className={css.side} d={shape([120, 0, 0], [120, 80, 0], [120, 80, 26], [120, 0, 26])} />
        <path d={shape([120, 34, 8], [120, 50, 8], [120, 50, 15], [120, 34, 15])} />
      </g>
      <g className={css.lid}>
        <Box z={26} w={120} d={80} h={5} />
        <path className={css.side} d={top({ x: 20, y: 18, z: 26, w: 50, d: 44, h: 5 })} />
        <path className={css.fine} d={`M${at([26, 46, 31])}L${at([36, 34, 31])}L${at([46, 40, 31])}L${at([62, 26, 31])}`} />
        <Round className={css.side} x={96} y={24} z={31} r={10} />
        <Round x={96} y={24} z={36} r={8} />
        <path className={css.fine} d={`M${at([96, 24, 36])}L${at([102, 18, 36])}`} />
        {CORNERS.map(([x, y]) => <Round key={`${x}-${y}`} className={css.side} x={x} y={y} z={31} r={2.4} />)}
      </g>
      <g className={css.screws}>
        {CORNERS.map(([x, y]) => (
          <g key={`${x}-${y}`}>
            <path className={css.shaft} d={`M${at([x, y, 31])}L${at([x, y, 20])}`} />
            <Round x={x} y={y} z={32} r={3.4} />
          </g>
        ))}
      </g>
    </svg>
  );
}
