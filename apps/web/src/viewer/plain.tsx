/** A file that cannot be shown here: what it is, why not, and a way to get it. */
import { Download } from "lucide-react";
import type { ReactNode } from "react";
import type { BenchFile } from "@benchledger/core/contract";
import { fileUrl } from "../api/client.js";
import { ButtonLink, KIND_ICON, say } from "../kit/index.js";
import css from "./plain.module.css";
import { extensionOf } from "./facts.js";

/** Endings worth a word of explanation, because what to do with them is not obvious. */
const KNOWN: Record<string, string> = {
  f3d: "A Fusion design. Export it as STEP or STL to see it here.", f3z: "A Fusion design. Export it as STEP or STL to see it here.",
  fcstd: "A FreeCAD design. Export it as STEP or STL to see it here.", blend: "A Blender scene. Export it as STL or GLB to see it here.",
  sldprt: "A SolidWorks part. Export it as STEP to see it here.", skp: "A SketchUp model. Export it as STL to see it here.",
  kicad_sch: "A KiCad schematic. Export it as PDF to see it here.", dxf: "A flat drawing for a laser or CNC. Export it as SVG to see it here.",
  bin: "Ready to flash.", uf2: "Drag it onto the board in bootloader mode.", hex: "Ready to flash.", elf: "Made for a debugger. The BIN or UF2 is the one to flash.",
  pdf: "Open it to read it in a tab of its own.",
  zip: "An archive. Unpack it and add the files to see them here."
};

export function Plain({ file, children }: { file: BenchFile; children?: ReactNode }) {
  const Icon = KIND_ICON[file.kind];
  const reason = file.analysis === "pending" ? "Still reading this file. It will show up here by itself." : (file.meta.error ?? KNOWN[extensionOf(file.name)] ?? "There is no preview for this kind of file.");
  return (
    <div className={css.plain}>
      <Icon aria-hidden />
      <p><b>{say.FILE[file.kind]}, {say.fileSize(file.size)}</b></p>
      <p role="status">{reason}</p>
      {children}
      <ButtonLink href={fileUrl(file.id, "content")} download={file.name} icon={<Download />}>Download</ButtonLink>
    </div>
  );
}
