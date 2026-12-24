/** The pieces of the object as drawn: colour, edges, what is lit up, hidden, pulled apart or cut away. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LessDepth, LessEqualDepth, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, Plane, Vector3 } from "three";
import type { MeshPart } from "@benchledger/core/contract/mesh";
import { suggestExplosion } from "@benchledger/core/contract/explode";
import { boxOfPart } from "./entries.js";
import { crossesBox, hitDistance, spotsOf } from "./pick.js";
import type { Spot } from "./pick.js";
import { edgesOf, shade } from "./surface.js";
import { boxAround, isCutOff, middleOf, tipsOf } from "./views.js";
import type { Box, CutPlane, Extent, Vector } from "./views.js";

/** Past this many triangles, facets are too small to see, so smoothing and edges would only cost time. */
const DETAILED = 400_000;
const EDGE = "#0d1a15";
const LIGHT = "#ffd84a";

/** Solid is the thing itself. A ghost is see-through, and shows only where it reaches past what is solid. */
export type Look = "solid" | "ghost" | "gone";

interface Piece {
  part: MeshPart;
  box: Box;
  tips: Vector[];
  move: Vector;
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  /** Drawn unseen before a ghost, so that only its nearest skin shows and not everything behind it. */
  veil: Mesh<BufferGeometry, MeshBasicMaterial> | null;
  lines: LineSegments<BufferGeometry, LineBasicMaterial> | null;
  edges: Uint32Array | null;
  spots: PartSpot[] | null;
}

interface PartSpot extends Spot {
  part: string;
}

export class StageParts {
  readonly group = new Group();
  readonly box: Box;
  readonly #pieces = new Map<string, Piece>();
  readonly #middle: Vector;
  readonly #plane = new Plane(new Vector3(0, 0, -1), Infinity);
  #cut: CutPlane | null = null;
  #apart = 0;
  #turn = 0;
  #look: Look = "solid";

  /** `middle` is what it turns around, for a shape that has to stay on top of another one. */
  constructor(parts: readonly MeshPart[], middle?: Vector) {
    const triangles = parts.reduce((sum, part) => sum + part.indices.length / 3, 0);
    const boxed = parts.map((part) => ({ part, box: boxOfPart(part) }));
    const moves = suggestExplosion(boxed.map(({ part, box }) => ({ id: part.id, ...box })));
    for (const { part, box } of boxed) this.#pieces.set(part.id, { ...this.#build(part, triangles <= DETAILED), box, tips: tipsOf(part.positions), move: moves[part.id] ?? [0, 0, 0] });
    this.box = boxAround(boxed);
    this.#middle = middle ?? middleOf(this.box);
  }

  #build(part: MeshPart, detailed: boolean): Omit<Piece, "box" | "tips" | "move"> {
    const geometry = new BufferGeometry();
    if (detailed) {
      const { positions, normals } = shade(part);
      geometry.setAttribute("position", new BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new BufferAttribute(normals, 3));
    } else {
      geometry.setAttribute("position", new BufferAttribute(part.positions, 3));
      geometry.setIndex(new BufferAttribute(part.indices, 1));
    }
    const material = new MeshStandardMaterial({ color: part.color, roughness: 0.82, metalness: 0, side: DoubleSide, flatShading: !detailed, clippingPlanes: [this.#plane], polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    // Looking into a cut shows the inside of the far walls. Hatching them flat makes the cut read as solid, like a
    // section on a drawing. They come forward a little as well, over the outlines that belong to their other side.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
        #ifdef CUT_OPEN
          if (!gl_FrontFacing) outgoingLight = diffuseColor.rgb * (mod(gl_FragCoord.x + gl_FragCoord.y, 14.0) < 2.5 ? 0.38 : 0.72);
          gl_FragDepth = gl_FragCoord.z + (gl_FrontFacing ? 0.5 * fwidth(gl_FragCoord.z) : -0.9 * fwidth(gl_FragCoord.z) - 2e-6);
        #endif
        #include <opaque_fragment>`);
    };
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    // Copper and print are already lines; an outline around them would only be noise.
    const edges = detailed && (!part.pcb || part.pcb.kind === "board") ? edgesOf(part) : null;
    let lines: Piece["lines"] = null;
    if (edges?.length) {
      const outline = new BufferGeometry();
      outline.setAttribute("position", new BufferAttribute(part.positions, 3));
      outline.setIndex(new BufferAttribute(edges, 1));
      lines = new LineSegments(outline, new LineBasicMaterial({ color: EDGE, transparent: true, opacity: 0.6, clippingPlanes: [this.#plane] }));
      mesh.add(lines);
    }
    this.group.add(mesh);
    return { part, mesh, veil: null, lines, edges, spots: null };
  }

  // -------------------------------------------------------------- changes

  hide(hidden: ReadonlySet<string>): void {
    for (const [id, { mesh }] of this.#pieces) mesh.visible = !hidden.has(id);
  }

  light(chosen: readonly string[], pointed: readonly string[]): void {
    for (const [id, { part, mesh }] of this.#pieces) {
      const strength = chosen.includes(id) ? 0.55 : pointed.includes(id) ? 0.28 : 0;
      mesh.material.color.set(part.color).lerp(new Color(LIGHT), strength);
    }
  }

  spread(apart: number): void {
    this.#apart = apart;
    for (const { mesh, move } of this.#pieces.values()) mesh.position.set(move[0] * apart, move[1] * apart, move[2] * apart);
  }

  /** `turn` is 0 for face up and 1 for turned over, like a page. */
  turnOver(turn: number): void {
    this.#turn = turn;
    const angle = turn * Math.PI;
    const [x, , z] = this.#middle;
    this.group.rotation.y = angle;
    this.group.position.set(x - (Math.cos(angle) * x + Math.sin(angle) * z), 0, z - (Math.cos(angle) * z - Math.sin(angle) * x));
  }

  dress(look: Look, tint: string): void {
    this.group.visible = look !== "gone";
    if (look === this.#look && look !== "ghost") return;
    this.#look = look;
    const ghost = look === "ghost";
    for (const piece of this.#pieces.values()) {
      const { part, mesh, lines } = piece;
      mesh.castShadow = !ghost;
      mesh.renderOrder = ghost ? 2 : 0;
      // Something that was never a ghost keeps its colour, which may be the one of a picked part.
      if (ghost || piece.veil) mesh.material.color.set(ghost ? tint : part.color);
      // Pushed back further than the solid one, which wins wherever the two are the same.
      Object.assign(mesh.material, { transparent: ghost, opacity: ghost ? 0.5 : 1, polygonOffsetFactor: ghost ? 3 : 1, polygonOffsetUnits: ghost ? 8 : 1 });
      if (ghost && !piece.veil) {
        piece.veil = new Mesh(mesh.geometry, new MeshBasicMaterial({ colorWrite: false, transparent: true, side: DoubleSide, clippingPlanes: [this.#plane], polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 12 }));
        piece.veil.renderOrder = 1;
        mesh.add(piece.veil);
      }
      if (piece.veil) piece.veil.visible = ghost;
      if (!lines) continue;
      // Strictly nearer, so an edge both have in common stays the solid one's.
      lines.renderOrder = ghost ? 3 : 0;
      lines.material.color.set(ghost ? tint : EDGE);
      Object.assign(lines.material, { opacity: ghost ? 1 : 0.6, depthFunc: ghost ? LessDepth : LessEqualDepth });
    }
    this.#hatch();
  }

  /** Only something solid has an inside to show. */
  #hatch(): void {
    for (const { mesh } of this.#pieces.values()) {
      mesh.material.defines = { STANDARD: "", ...(this.#cut && this.#look === "solid" ? { CUT_OPEN: "" } : {}) };
      mesh.material.needsUpdate = true;
    }
  }

  cut(cut: CutPlane | null): void {
    const changed = Boolean(cut) !== Boolean(this.#cut);
    this.#cut = cut;
    if (changed) this.#hatch();
    this.#plane.normal.set(...(cut?.normal ?? [0, 0, -1]));
    // Far enough away to never touch anything, and still a number the graphics card accepts.
    this.#plane.constant = cut?.constant ?? 1e9;
  }

  // -------------------------------------------------------------- where things are

  /** From the file's own coordinates to where that spot is now, or back again. */
  placed([x, y, z]: Vector, part: string): Vector {
    const move = this.#pieces.get(part)?.move ?? [0, 0, 0];
    return this.#over([x + move[0] * this.#apart, y + move[1] * this.#apart, z + move[2] * this.#apart]);
  }

  #over([x, y, z]: Vector): Vector {
    return this.#turn > 0.5 ? [2 * this.#middle[0] - x, y, 2 * this.#middle[2] - z] : [x, y, z];
  }

  /** The box around what is showing, or around everything. */
  bounds(showing: boolean): Box {
    const pieces = [...this.#pieces.values()].filter((piece) => !showing || piece.mesh.visible);
    const { min, max } = boxAround(pieces.map(({ box, move }) => ({ box, move: move.map((side) => side * this.#apart) as Vector })));
    const [a, b] = [this.#over(min), this.#over(max)];
    return boxAround([{ box: { min: a, max: a } }, { box: { min: b, max: b } }]);
  }

  /** Everything that is showing, for a picture it just fits in. */
  extent(): Extent {
    return { box: this.bounds(true), tips: [...this.#pieces].flatMap(([id, { mesh, tips }]) => (mesh.visible ? tips.map((tip) => this.placed(tip, id)) : [])) };
  }

  hit(from: Vector, ray: Vector): { part: string; away: number; at: Vector } | null {
    let nearest: { part: string; away: number; at: Vector } | null = null;
    const turnedRay: Vector = this.#turn > 0.5 ? [-ray[0], ray[1], -ray[2]] : ray;
    const turnedFrom = this.#over(from);
    const accept = this.#cut && ((away: number): boolean => !isCutOff(this.#cut!, [from[0] + ray[0] * away, from[1] + ray[1] * away, from[2] + ray[2] * away]));
    for (const [id, { part, box, move, mesh }] of this.#pieces) {
      if (!mesh.visible) continue;
      const local = turnedFrom.map((value, axis) => value - move[axis]! * this.#apart) as Vector;
      if (!crossesBox(box, local, turnedRay)) continue;
      const away = hitDistance(part, local, turnedRay, accept ?? undefined);
      if (away !== null && (!nearest || away < nearest.away)) nearest = { part: id, away, at: local.map((value, axis) => value + turnedRay[axis]! * away) as Vector };
    }
    return nearest;
  }

  /** Corners and hole centres of everything showing. Worked out the first time somebody measures. */
  *spots(): Iterable<PartSpot> {
    for (const [id, piece] of this.#pieces) {
      if (!piece.mesh.visible) continue;
      piece.spots ??= spotsOf(piece.part.positions, piece.edges ?? edgesOf(piece.part)).map((spot) => ({ ...spot, part: id }));
      for (const spot of piece.spots) if (!this.#cut || !isCutOff(this.#cut, this.placed(spot.at, id))) yield spot;
    }
  }

  dispose(): void {
    for (const { mesh, veil, lines } of this.#pieces.values()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      veil?.material.dispose();
      lines?.geometry.dispose();
      lines?.material.dispose();
    }
  }
}
