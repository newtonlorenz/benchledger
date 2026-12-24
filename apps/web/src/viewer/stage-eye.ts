/** The eye looking at the object: turning, sliding, zooming, and moving to a standard view. */
import { PerspectiveCamera, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { cornersOf, middleOf, minus, sizeOf, standFor, towardEye } from "./views.js";
import type { Box, Extent, Vector, ViewName } from "./views.js";

const FOV = 32;
const TWEEN_MS = 180;

interface Pose {
  target: Vector;
  /** From the target to the eye. */
  toward: Vector;
  distance: number;
}

export class StageEye {
  readonly camera = new PerspectiveCamera(FOV, 1, 1, 1000);
  readonly #controls: OrbitControls;
  readonly #size: number;
  readonly #still = window.matchMedia("(prefers-reduced-motion: reduce)");
  #moving = 0;
  /** Somebody turned, slid or zoomed it, so where it looks from is a choice. */
  #chosen = false;
  /** Jumps to the end of the movement that is under way. */
  #finish: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, size: number, onChange: () => void) {
    this.#size = size;
    this.camera.up.set(0, 0, 1);
    this.camera.near = size / 400;
    this.camera.far = size * 40;
    this.#controls = new OrbitControls(this.camera, canvas);
    this.#controls.zoomToCursor = true;
    this.#controls.minDistance = size / 200;
    this.#controls.maxDistance = size * 12;
    this.#controls.addEventListener("change", onChange);
    this.#controls.addEventListener("start", () => this.#choose());
  }
  #choose(): void {
    this.#settle();
    this.#chosen = true;
  }

  /** Turns to a standard view and fits all of `extent`. */
  look(view: ViewName, extent: Extent, atOnce = false): void {
    this.#chosen = !atOnce;
    this.#goTo(towardEye(view, sizeOf(extent.box)), extent, atOnce);
  }

  /** Fits it without turning. */
  fit(extent: Extent): void {
    this.#settle();
    this.#goTo(this.#pose().toward, extent, false);
  }

  /** Fits it, seen from where `from` says. Whoever chose a place to look at stays there. */
  show(extent: Extent, from: (toward: Vector) => Vector): void {
    this.#settle();
    if (!this.#chosen) this.#goTo(from(this.#pose().toward), extent, false);
  }

  /** Steps back as the object grows, so pulling it apart never pushes it out of view. */
  follow(before: Box, after: Box): void {
    const pose = this.#pose();
    const shift = minus(middleOf(after), middleOf(before));
    this.#stand({
      ...pose, target: pose.target.map((value, axis) => value + shift[axis]!) as Vector,
      distance: (pose.distance * this.#toSee(after, pose.toward)) / this.#toSee(before, pose.toward)
    });
  }

  /** A narrower picture sees less to the sides, so the eye steps back by as much. */
  frame(aspect: number, extent: Extent): void {
    this.#settle();
    const pose = this.#pose();
    const before = this.#toSee(extent.box, pose.toward);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (this.#chosen) this.#stand({ ...pose, distance: (pose.distance * this.#toSee(extent.box, pose.toward)) / before });
    else this.#goTo(pose.toward, extent, true);
  }

  turn(across: number, up: number): void {
    this.#choose();
    this.#controls.rotateLeft(across);
    this.#controls.rotateUp(up);
  }
  slide(across: number, up: number): void {
    this.#choose();
    this.#controls.pan(across, up);
  }
  zoom(by: number): void {
    this.#choose();
    const pose = this.#pose();
    this.#stand({ ...pose, distance: Math.min(this.#controls.maxDistance, Math.max(this.#controls.minDistance, pose.distance / by)) });
  }

  /** Where a point is in the picture, from 0 to 1 across and down. Null when it is behind the eye. */
  project(at: Vector): { x: number; y: number; away: number } | null {
    const spot = new Vector3(...at);
    const away = spot.distanceTo(this.camera.position);
    spot.project(this.camera);
    return spot.z > 1 ? null : { x: (spot.x + 1) / 2, y: (1 - spot.y) / 2, away };
  }

  /** The line of sight through a place in the picture. */
  through(x: number, y: number): { from: Vector; ray: Vector } {
    const spot = new Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(this.camera);
    return { from: this.camera.position.toArray() as Vector, ray: spot.sub(this.camera.position).normalize().toArray() as Vector };
  }

  /** Runs `step` from 0 to 1 in under a fifth of a second, or straight to 1 for people who prefer no motion. */
  animate(step: (share: number) => void): void {
    this.#settle();
    if (this.#still.matches) return step(1);
    this.#finish = () => step(1);
    const begin = performance.now();
    const next = (now: number): void => {
      const share = Math.min(1, Math.max(0, (now - begin) / TWEEN_MS));
      step(1 - (1 - share) ** 3);
      if (share < 1) this.#moving = requestAnimationFrame(next);
      else this.#finish = null;
    };
    this.#moving = requestAnimationFrame(next);
  }

  /** Whatever comes next starts from where the last movement was going, never from halfway. */
  #settle(): void {
    cancelAnimationFrame(this.#moving);
    const finish = this.#finish;
    this.#finish = null;
    finish?.();
  }

  dispose(): void {
    cancelAnimationFrame(this.#moving);
    this.#controls.dispose();
  }

  #toSee(box: Box, toward: Vector): number {
    return standFor({ box, tips: cornersOf(box) }, toward, FOV, this.camera.aspect).distance;
  }

  #goTo(toward: Vector, extent: Extent, atOnce: boolean): void {
    const next: Pose = { toward, ...standFor(extent, toward, FOV, this.camera.aspect) };
    this.#settle();
    const last = this.#pose();
    if (atOnce) return this.#stand(next);
    const mix = (a: number, b: number, share: number): number => a + (b - a) * share;
    this.animate((share) => {
      const between = last.toward.map((value, axis) => mix(value, toward[axis]!, share)) as Vector;
      const length = Math.hypot(...between);
      this.#stand({
        target: last.target.map((value, axis) => mix(value, next.target[axis]!, share)) as Vector,
        // Halfway between opposite views there is no direction left, so those simply switch.
        toward: share === 1 || length < 0.05 ? toward : (between.map((value) => value / length) as Vector),
        distance: mix(last.distance, next.distance, share)
      });
    });
  }

  /** From the object to the eye. */
  get toward(): Vector {
    return this.#pose().toward;
  }

  #pose(): Pose {
    const target = this.#controls.target.toArray() as Vector;
    const away = minus(this.camera.position.toArray() as Vector, target);
    const distance = Math.hypot(...away) || 1;
    return { target, toward: away.map((value) => value / distance) as Vector, distance };
  }

  #stand({ target, toward, distance }: Pose): void {
    this.#controls.maxDistance = Math.max(distance, this.#size * 12);
    this.camera.position.set(...(target.map((value, axis) => value + toward[axis]! * distance) as Vector));
    this.#controls.target.set(...target);
    this.#controls.update();
  }
}
