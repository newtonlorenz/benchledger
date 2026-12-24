/** The cutting mat under the object: true millimetres, a ruler along two edges, and the shadow where the object touches it. */
import { CanvasTexture, Color, Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, ShadowMaterial, SRGBColorSpace, Vector2 } from "three";
import type { Material, Texture } from "three";
import type { MatSize } from "./views.js";

const VERTEX = `
uniform vec2 size;
uniform float band;
varying vec2 place;
void main() {
  place = uv * (size + 2.0 * band) - band;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/* Lines are drawn by the pixel, so they stay sharp up close and fade instead of shimmering far away. */
const FRAGMENT = `
uniform vec2 size;
uniform float band;
uniform float every;
uniform vec3 base;
uniform vec3 ink;
varying vec2 place;

float near(float at, float wide, float thick) {
  return (1.0 - smoothstep(thick - 0.5, thick + 0.5, abs(at) / wide)) * (1.0 - smoothstep(0.12, 0.4, wide));
}
float lines(vec2 at, float gap, float thick) {
  vec2 cell = at / gap;
  vec2 wide = fwidth(cell);
  vec2 off = fract(cell + 0.5) - 0.5;
  return max(near(off.x, wide.x, thick), near(off.y, wide.y, thick));
}
float ticks(float along, float outward) {
  float mark = 0.0;
  if (outward < every * 0.14) mark = max(mark, near(fract(along / every * 10.0 + 0.5) - 0.5, fwidth(along / every * 10.0), 0.6));
  if (outward < every * 0.24) mark = max(mark, near(fract(along / every + 0.5) - 0.5, fwidth(along / every), 0.8));
  return mark;
}
void main() {
  vec2 middle = size * 0.5;
  vec2 beyond = abs(place - middle) - middle;
  float round = band * 0.5;
  vec2 corner = abs(place - middle) - (middle + band - round);
  float outside = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - round;
  float cover = 1.0 - smoothstep(-fwidth(outside), 0.0, outside);
  float mark = 0.0;
  vec2 edge = beyond / fwidth(place);
  if (beyond.x <= 0.0 && beyond.y <= 0.0) mark = max(0.13 * lines(place, every, 0.6), 0.36 * lines(place, every * 5.0, 0.8));
  else if (beyond.x <= 0.0 && place.y < 0.0) mark = 0.55 * ticks(place.x, -place.y);
  else if (beyond.y <= 0.0 && place.x < 0.0) mark = 0.55 * ticks(place.y, -place.x);
  gl_FragColor = vec4(mix(base, ink, mark), cover);
  #include <colorspace_fragment>
}`;

export interface MatColours {
  mat: string;
  ink: string;
}

export class StageMat {
  readonly group = new Group();
  readonly #size: MatSize;
  readonly #surface: ShaderMaterial;
  readonly #kept: { dispose(): void }[] = [];

  constructor(size: MatSize, colours: MatColours) {
    this.#size = size;
    const { width, depth, step } = size;
    const band = step;
    this.#surface = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true,
      uniforms: { size: { value: new Vector2(width, depth) }, band: { value: band }, every: { value: step }, base: { value: new Color() }, ink: { value: new Color() } }
    });
    this.#lay(this.#surface, width + band * 2, depth + band * 2, width / 2, depth / 2, 0);
    this.#lay(this.#numbers(width, band, "across"), width, band, width / 2, -band / 2, 0.02 * step);
    this.#lay(this.#numbers(depth, band, "up"), band, depth, -band / 2, depth / 2, 0.02 * step);
    const shadow = this.#lay(new ShadowMaterial({ opacity: 0.34 }), width + band * 2, depth + band * 2, width / 2, depth / 2, 0.01 * step);
    shadow.receiveShadow = true;
    this.group.position.set(size.x, size.y, 0);
    this.colour(colours);
  }

  colour({ mat, ink }: MatColours): void {
    (this.#surface.uniforms.base!.value as Color).set(mat);
    (this.#surface.uniforms.ink!.value as Color).set(ink);
  }

  /** Lies just below the lowest thing on it, so neither flickers through the other. */
  lower(z: number): void {
    this.group.position.z = z - this.#size.step * 0.03;
  }

  dispose(): void {
    for (const kept of this.#kept) kept.dispose();
  }

  #lay(material: Material, width: number, depth: number, x: number, y: number, z: number): Mesh {
    const sheet = new Mesh(new PlaneGeometry(width, depth), material);
    sheet.position.set(x, y, z);
    sheet.renderOrder = this.group.children.length - 10;
    material.depthWrite = false;
    this.#kept.push(sheet.geometry, material);
    this.group.add(sheet);
    return sheet;
  }

  /** The numbers along one edge, written once at a size that stays readable up close. */
  #numbers(length: number, band: number, way: "across" | "up"): MeshBasicMaterial {
    const heavy = this.#size.step * 5;
    const scale = Math.min(4096 / length, 96 / band);
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = way === "across" ? [Math.round(length * scale), Math.round(band * scale)] : [Math.round(band * scale), Math.round(length * scale)];
    const pen = canvas.getContext("2d");
    if (pen) {
      pen.fillStyle = "#f1ecc9";
      pen.globalAlpha = 0.85;
      pen.font = `600 ${Math.round(band * scale * 0.4)}px "Atkinson Hyperlegible Next Variable", sans-serif`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      for (let at = heavy; at < length; at += heavy) {
        if (way === "across") pen.fillText(String(at), at * scale, band * scale * 0.58);
        else pen.fillText(String(at), band * scale * 0.4, canvas.height - at * scale);
      }
    }
    const texture: Texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    this.#kept.push(texture);
    return new MeshBasicMaterial({ map: texture, transparent: true });
  }
}
