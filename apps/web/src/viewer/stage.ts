/** The 3D picture itself. It draws only when something changed, and gives everything back when it is put away. */
import { AmbientLight, DirectionalLight, HemisphereLight, Scene, VSMShadowMap, WebGLRenderer } from "three";
import type { MeshPart } from "@benchledger/core/contract/mesh";
import { nearestSpot } from "./pick.js";
import type { Spot } from "./pick.js";
import { StageEye } from "./stage-eye.js";
import { StageMat } from "./stage-mat.js";
import type { MatColours } from "./stage-mat.js";
import { StageParts } from "./stage-parts.js";
import { boxAround, cutPlane, matUnder, middleOf, sizeOf, towardChange } from "./views.js";
import type { CutFrom, Extent, Vector, ViewName } from "./views.js";

/** A measured spot, in the file's own coordinates, so it stays on its part when things move. */
export interface Mark extends Omit<Spot, "kind"> {
  part: string;
  kind: Spot["kind"] | "surface";
}

/** Everything the picture depends on. */
export interface StageState {
  hidden: ReadonlySet<string>;
  chosen: readonly string[];
  pointed: readonly string[];
  /** 0 is together, 1 is fully apart. */
  apart: number;
  cut: { from: CutFrom; share: number } | null;
  flipped: boolean;
  /** With an earlier version laid over it: that one alone, both, or only this one. */
  blend: Blend;
}
export type Blend = "before" | "both" | "after";
export type StageColours = MatColours & { ghost: string };

interface StageEvents {
  /** The pointer rests on something, or on nothing. */
  onPoint(mark: Mark | null): void;
  onTap(mark: Mark | null): void;
  /** The picture was redrawn, so anything pinned to it has to move along. */
  onDraw(): void;
  /** The graphics card took the picture away, or gave it back. */
  onLost(lost: boolean): void;
}

/** How close to a corner, in pixels, counts as meaning that corner. */
const REACH = { mouse: 14, touch: 26 };
/** A press that travels further than this was a drag. */
const STEADY = 6;

export class Stage {
  /** While measuring, pointing snaps to corners and the middles of holes. */
  measuring = false;
  readonly #host: HTMLElement;
  readonly #events: StageEvents;
  readonly #renderer: WebGLRenderer;
  readonly #scene = new Scene();
  readonly #parts: StageParts;
  readonly #mat: StageMat;
  readonly #eye: StageEye;
  readonly #sun = new DirectionalLight(0xffffff, 0.7);
  readonly #resize: ResizeObserver;
  #before: StageParts | null = null;
  #ghost: string;
  #state: StageState = { hidden: new Set(), chosen: [], pointed: [], apart: 0, cut: null, flipped: false, blend: "both" };
  #drawing = 0;
  #pointing = 0;
  #down: { x: number; y: number; id: number } | null = null;

  /** Throws when the browser cannot draw in 3D. */
  constructor(host: HTMLElement, parts: readonly MeshPart[], colours: StageColours, events: StageEvents) {
    this.#host = host;
    this.#ghost = colours.ghost;
    this.#events = events;
    const canvas = document.createElement("canvas");
    // Asked for here because the renderer would also write its own complaint to the console.
    const context = canvas.getContext("webgl2", { antialias: true, alpha: true, powerPreference: "low-power" });
    if (!context) throw new Error("No 3D in this browser");
    this.#renderer = new WebGLRenderer({ canvas, context });
    this.#renderer.localClippingEnabled = true;
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = VSMShadowMap;
    this.#renderer.shadowMap.autoUpdate = false;
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);

    this.#parts = new StageParts(parts);
    this.#parts.cut(null);
    this.#mat = new StageMat(matUnder(this.#parts.box), colours);
    this.#eye = new StageEye(canvas, Math.hypot(...sizeOf(this.#parts.box)), () => this.#draw());
    this.#scene.add(this.#parts.group, this.#mat.group, this.#eye.camera);
    this.#light();

    canvas.addEventListener("pointerdown", this.#onDown);
    canvas.addEventListener("pointerup", this.#onUp);
    canvas.addEventListener("pointercancel", this.#onLeave);
    canvas.addEventListener("pointermove", this.#onMove);
    canvas.addEventListener("pointerleave", this.#onLeave);
    canvas.addEventListener("webglcontextlost", this.#onGone);
    canvas.addEventListener("webglcontextrestored", this.#onBack);
    this.#resize = new ResizeObserver(() => this.#fill());
    this.#resize.observe(host);
    this.#settle();
    this.#fill();
    this.look("corner", true);
  }

  /** One light from straight above gives the contact shadow; the others follow the eye, so no side is ever black. */
  #light(): void {
    const reach = Math.hypot(...sizeOf(this.#parts.box)) * 2 + 1;
    const [x, y, z] = middleOf(this.#parts.box);
    this.#sun.position.set(x, y, z + reach);
    this.#sun.target.position.set(x, y, z);
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(1024, 1024);
    this.#sun.shadow.radius = 9;
    this.#sun.shadow.blurSamples = 16;
    Object.assign(this.#sun.shadow.camera, { left: -reach / 2, right: reach / 2, top: reach / 2, bottom: -reach / 2, near: reach / 100, far: reach * 3 });
    const key = new DirectionalLight(0xffffff, 1.7);
    key.position.set(-0.7, 0.9, 1);
    key.target = this.#eye.camera;
    this.#eye.camera.add(key);
    this.#scene.add(this.#sun, this.#sun.target, new HemisphereLight(0xffffff, 0x9fb0a6, 0.9), new AmbientLight(0xffffff, 0.25));
  }

  show(next: StageState): void {
    const last = this.#state;
    this.#state = next;
    if (next.hidden !== last.hidden) this.#parts.hide(next.hidden);
    if (next.chosen !== last.chosen || next.pointed !== last.pointed) this.#parts.light(next.chosen, next.pointed);
    if (next.apart !== last.apart) {
      const before = this.#parts.bounds(false);
      this.#parts.spread(next.apart);
      this.#eye.follow(before, this.#parts.bounds(false));
    }
    if (next.flipped !== last.flipped) {
      this.#eye.animate((share) => {
        for (const parts of [this.#parts, this.#before]) parts?.turnOver(next.flipped ? share : 1 - share);
        this.#settle();
        this.#draw();
      });
    }
    this.#slice();
    if (next.hidden !== last.hidden || next.apart !== last.apart) this.#settle();
    if (next.blend !== last.blend) this.#dress();
    this.#draw();
  }

  #slice(): void {
    const { cut } = this.#state;
    const plane = cut && cut.share > 0 ? cutPlane(cut.from, cut.share, this.#parts.bounds(true)) : null;
    for (const parts of [this.#parts, this.#before]) parts?.cut(plane);
  }

  /** Lays an earlier version of the shape over this one. Null takes it away again. */
  compare(before: readonly MeshPart[] | null): void {
    if (!before && !this.#before) return;
    if (this.#before) this.#scene.remove(this.#before.group);
    this.#before?.dispose();
    this.#before = before && new StageParts(before, middleOf(this.#parts.box));
    if (this.#before) {
      this.#before.turnOver(this.#state.flipped ? 1 : 0);
      this.#scene.add(this.#before.group);
    }
    this.#slice();
    this.#dress();
    this.#settle();
    if (this.#before) this.#eye.show(this.#showing(), (toward) => towardChange(this.#before!.bounds(true), this.#parts.bounds(true), toward));
    this.#draw();
  }

  #dress(): void {
    const { blend } = this.#state;
    this.#parts.dress(this.#before && blend === "before" ? "gone" : "solid", this.#ghost);
    this.#before?.dress(blend === "before" ? "solid" : blend === "both" ? "ghost" : "gone", this.#ghost);
    this.#renderer.shadowMap.needsUpdate = true;
  }

  /** Both versions, whichever one is on show, so switching between them never moves the picture. */
  #showing(): Extent {
    const both = [this.#parts, this.#before].flatMap((parts) => parts?.extent() ?? []);
    return { box: boxAround(both), tips: both.flatMap(({ tips }) => tips) };
  }

  colour(colours: StageColours): void {
    this.#mat.colour(colours);
    this.#ghost = colours.ghost;
    this.#dress();
    this.#draw();
  }

  look(view: ViewName, atOnce = false): void {
    this.#eye.look(view, this.#showing(), atOnce);
  }
  fit(): void {
    this.#eye.fit(this.#showing());
  }
  turn(across: number, up: number): void {
    this.#eye.turn(across, up);
  }
  slide(across: number, up: number): void {
    this.#eye.slide(across, up);
  }
  zoom(by: number): void {
    this.#eye.zoom(by);
  }

  /** The mat drops to the lowest piece, and the shadow is drawn again. */
  #settle(): void {
    this.#mat.lower(Math.min(...[this.#parts, this.#before].map((parts) => parts?.bounds(false).min[2] ?? Infinity)));
    this.#renderer.shadowMap.needsUpdate = true;
  }

  // -------------------------------------------------------------- pointing

  /** From the object to whoever looks at it. */
  get toward(): Vector {
    return this.#eye.toward;
  }

  /** Where a spot in the file is now, in pixels from the top left. Null when it is behind the eye. */
  onScreen({ at, part }: Pick<Mark, "at" | "part">): { x: number; y: number; away: number } | null {
    const spot = this.#eye.project(this.#parts.placed(at, part));
    return spot && { x: spot.x * this.#host.clientWidth, y: spot.y * this.#host.clientHeight, away: spot.away };
  }

  /** What is at a place on the screen. Without one, what is in the middle, for people using the keyboard. */
  touch(finger = { x: this.#host.clientWidth / 2, y: this.#host.clientHeight / 2 }, reach = REACH.mouse): Mark | null {
    // Only this version can be picked and measured, so not while the other one is shown alone.
    if (this.#before && this.#state.blend === "before") return null;
    const { from, ray } = this.#eye.through(finger.x / this.#host.clientWidth, finger.y / this.#host.clientHeight);
    const hit = this.#parts.hit(from, ray);
    const surface: Mark | null = hit && { part: hit.part, at: hit.at, kind: "surface" };
    if (!this.measuring) return surface;
    const slack = Math.hypot(...sizeOf(this.#parts.box)) * 0.01;
    return nearestSpot(this.#parts.spots(), (spot) => this.onScreen(spot), finger, reach, hit?.away ?? Infinity, slack) ?? surface;
  }

  #place(event: PointerEvent): { x: number; y: number } {
    const box = this.#host.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  readonly #onDown = (event: PointerEvent): void => {
    // A second finger means pinching, not pointing.
    this.#down = this.#down || event.button !== 0 ? null : { ...this.#place(event), id: event.pointerId };
  };
  readonly #onUp = (event: PointerEvent): void => {
    const [down, up] = [this.#down, this.#place(event)];
    this.#down = null;
    if (!down || down.id !== event.pointerId || Math.hypot(up.x - down.x, up.y - down.y) > STEADY) return;
    this.#events.onTap(this.touch(up, event.pointerType === "mouse" ? REACH.mouse : REACH.touch));
  };
  readonly #onMove = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse" || event.buttons) return;
    const finger = this.#place(event);
    cancelAnimationFrame(this.#pointing);
    this.#pointing = requestAnimationFrame(() => this.#events.onPoint(this.touch(finger)));
  };
  readonly #onLeave = (): void => {
    this.#down = null;
    cancelAnimationFrame(this.#pointing);
    this.#events.onPoint(null);
  };

  // -------------------------------------------------------------- drawing

  #draw(): void {
    this.#drawing ||= requestAnimationFrame(this.#paint);
  }
  readonly #paint = (): void => {
    cancelAnimationFrame(this.#drawing);
    this.#drawing = 0;
    this.#renderer.render(this.#scene, this.#eye.camera);
    this.#events.onDraw();
  };

  #fill(): void {
    const { clientWidth: width, clientHeight: height } = this.#host;
    if (!width || !height) return;
    // Phones report three or more, which costs a lot and shows nothing.
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.#renderer.setSize(width, height);
    this.#eye.frame(width / height, this.#showing());
    // Resizing wipes the picture, and waiting for the next frame would show as a flash.
    this.#paint();
  }

  readonly #onGone = (event: Event): void => {
    // Without this the browser never gives the picture back.
    event.preventDefault();
    this.#events.onLost(true);
  };
  readonly #onBack = (): void => {
    this.#renderer.shadowMap.needsUpdate = true;
    this.#events.onLost(false);
    this.#draw();
  };

  dispose(): void {
    cancelAnimationFrame(this.#drawing);
    cancelAnimationFrame(this.#pointing);
    const canvas = this.#renderer.domElement;
    canvas.removeEventListener("webglcontextlost", this.#onGone);
    this.#resize.disconnect();
    this.#eye.dispose();
    this.#parts.dispose();
    this.#before?.dispose();
    this.#mat.dispose();
    this.#sun.dispose();
    this.#renderer.dispose();
    // Browsers allow only a handful of these at once, so do not wait for the garbage collector.
    if (!this.#renderer.getContext().isContextLost()) this.#renderer.forceContextLoss();
    canvas.remove();
  }
}
