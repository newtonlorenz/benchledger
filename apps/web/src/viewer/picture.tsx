/** A picture to look at closely: fit, zoom, slide, and on to the next one. */
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as Press } from "react";
import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton, cx } from "../kit/index.js";
import css from "./picture.module.css";
import { FITTED, fitted, held, zoomed } from "./zoom.js";
import type { Size, Zoom } from "./zoom.js";

interface PictureProps {
  /** Shown at once. */
  src: string;
  /** Every pixel of it, fetched after the small one and swapped in. */
  full?: string | undefined;
  alt: string;
  /** Drawings are black lines on nothing, so they need paper behind them. */
  paper?: boolean;
  /** Swiping, or the arrow keys, while the whole picture is in view. */
  onStep?: ((by: 1 | -1) => void) | undefined;
  onBroken: () => void;
}

/** A sideways flick at least this long, in pixels, means the next picture. */
const FLICK = 60;

export function Picture({ src, full, alt, paper, onStep, onBroken }: PictureProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(src);
  const [own, setOwn] = useState<Size | null>(null);
  const [zoom, setZoom] = useState<Zoom>(FITTED);
  const room = useRoom(frame);
  const size = own && room ? fitted(own, room) : null;
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const begin = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!full || !own || shown === full) return;
    const big = new Image();
    big.onload = () => setShown(full);
    big.src = full;
    return () => {
      big.onload = null;
    };
  }, [full, own, shown]);

  const by = (factor: number, at = { x: 0, y: 0 }): void => {
    if (size && room) setZoom((last) => zoomed(last, factor, at, size, room));
  };
  const slide = (x: number, y: number): void => {
    if (size && room) setZoom((last) => held({ ...last, x: last.x + x, y: last.y + y }, size, room));
  };
  const spot = (event: { clientX: number; clientY: number }): { x: number; y: number } => {
    const box = frame.current!.getBoundingClientRect();
    return { x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2 };
  };

  // React attaches wheel listeners as passive, which cannot stop the page from scrolling along.
  const turnWheel = useRef<(event: WheelEvent) => void>(() => undefined);
  turnWheel.current = (event) => {
    event.preventDefault();
    by(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), spot(event));
  };
  useEffect(() => {
    const element = frame.current!;
    const onWheel = (event: WheelEvent): void => turnWheel.current(event);
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);

  const onDown = (event: Press): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    fingers.current.set(event.pointerId, spot(event));
    begin.current = fingers.current.size === 1 ? spot(event) : null;
  };
  const onMove = (event: Press): void => {
    const last = fingers.current.get(event.pointerId);
    if (!last) return;
    const now = spot(event);
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    fingers.current.set(event.pointerId, now);
    if (!other) return slide(now.x - last.x, now.y - last.y);
    const apart = (point: { x: number; y: number }): number => Math.hypot(point.x - other.x, point.y - other.y) || 1;
    by(apart(now) / apart(last), { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
  };
  const onUp = (event: Press): void => {
    const [from, to] = [begin.current, spot(event)];
    fingers.current.delete(event.pointerId);
    begin.current = null;
    const across = from ? to.x - from.x : 0;
    if (from && zoom.scale === 1 && event.pointerType !== "mouse" && Math.abs(across) > FLICK && Math.abs(across) > 2 * Math.abs(to.y - from.y)) onStep?.(across < 0 ? 1 : -1);
  };
  const onKey = (event: React.KeyboardEvent): void => {
    const way = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[event.key];
    if (way && zoom.scale > 1) slide(way[0] * 60, way[1] * 60);
    else if (way?.[0]) onStep?.(way[0] === 1 ? -1 : 1);
    else if (event.key === "+" || event.key === "=") by(1.5);
    else if (event.key === "-") by(1 / 1.5);
    else if (event.key === "0") setZoom(FITTED);
    else return;
    event.preventDefault();
  };

  return (
    <div className={cx(css.picture, paper && css.paper)}>
      <div
        ref={frame} className={css.frame} data-zoomed={zoom.scale > 1 || undefined} role="group" tabIndex={0} aria-label={alt}
        aria-description={onStep ? "Plus and minus zoom. Left and right arrows show the next picture." : "Plus and minus zoom, arrow keys slide it."}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
        onDoubleClick={(event) => (zoom.scale > 1 ? setZoom(FITTED) : by(3, spot(event)))}
      >
        <img
          src={shown} alt={alt} draggable={false} onError={onBroken}
          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => setOwn((last) => last ?? { width: width || 1, height: height || 1 })}
          style={size ? { width: size.width, height: size.height, transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` } : undefined}
        />
      </div>
      <div className={css.tools}>
        <IconButton label="Zoom out" disabled={zoom.scale === 1} onClick={() => by(1 / 1.5)}><ZoomOut /></IconButton>
        <IconButton label="Fit" disabled={zoom.scale === 1} onClick={() => setZoom(FITTED)}><Maximize /></IconButton>
        <IconButton label="Zoom in" onClick={() => by(1.5)}><ZoomIn /></IconButton>
      </div>
    </div>
  );
}

/** The size of the frame, kept up to date. */
function useRoom(frame: React.RefObject<HTMLDivElement | null>): Size | null {
  const [room, setRoom] = useState<Size | null>(null);
  useEffect(() => {
    const element = frame.current!;
    const read = (): void => setRoom({ width: element.clientWidth, height: element.clientHeight });
    const watch = new ResizeObserver(read);
    watch.observe(element);
    read();
    return () => watch.disconnect();
  }, [frame]);
  return room;
}
