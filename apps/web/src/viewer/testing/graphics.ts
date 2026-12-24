/** Stands in for the graphics card, so everything around it can be tested for real. Import it before anything draws. */
import { vi } from "vitest";

export const FRAME = { width: 800, height: 600 };

export const card = { pictures: 0, given: 0, working: true };

export class FakeRenderer {
  shadowMap = {};
  localClippingEnabled = false;
  domElement: HTMLCanvasElement;
  constructor({ canvas }: { canvas: HTMLCanvasElement }) {
    this.domElement = canvas;
    card.given += 1;
  }
  /** Drawing is also what settles where everything is, and pointing goes by what was last drawn. */
  render(scene: { updateMatrixWorld(): void }): void {
    scene.updateMatrixWorld();
    card.pictures += 1;
  }
  setPixelRatio(): void {}
  setSize(): void {}
  dispose(): void {
    card.given -= 1;
  }
  getContext(): { isContextLost(): boolean } {
    return { isContextLost: () => false };
  }
  forceContextLoss(): void {}
}

/** The parts of a browser that jsdom leaves out: sizes, pointers that are held on to, menus, and 3D itself. */
export function giveGraphics(): void {
  Object.assign(card, { pictures: 0, given: 0, working: true });
  vi.stubGlobal("ResizeObserver", class { observe(): void {} disconnect(): void {} });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(FRAME.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(FRAME.height);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((kind: string) => (kind === "webgl2" && card.working ? {} : null)) as never);
  Object.assign(HTMLElement.prototype, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, scrollIntoView: () => undefined, hidePopover: () => undefined });
}
