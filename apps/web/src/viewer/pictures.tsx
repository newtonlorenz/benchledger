/** A photo or render, on its own or beside the same thing in an earlier version. */
import { useState } from "react";
import { GitCompare, X } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { fileUrl } from "../api/client.js";
import { Button, IconButton } from "../kit/index.js";
import type { Versions } from "./compare.js";
import { titleOf } from "./names.js";
import { Picture } from "./picture.js";
import css from "./pictures.module.css";
import { Plain } from "./plain.js";
import type { Blend } from "./stage.js";
import { Versus } from "./versus.js";

type Step = ((by: 1 | -1) => void) | undefined;

export function Pictures({ file, versions, onStep }: { file: BenchFile; versions: Versions | null; onStep: Step }) {
  const [against, setAgainst] = useState<string | null>(null);
  const [blend, setBlend] = useState<Blend>("both");
  if (!versions) return <Photo file={file} onStep={onStep} />;
  const latest = versions.earlier[0]!;
  const before = versions.earlier.find((one) => one.file.id === against);
  return (
    <div className={css.pictures}>
      {before && blend === "both" ? (
        <div className={css.pair}>
          {[before, { file, label: versions.own }].map((one) => <figure key={one.file.id}><Photo file={one.file} onStep={undefined} /><figcaption>{one.label}</figcaption></figure>)}
        </div>
      ) : before && blend === "before" ? <Photo key={before.file.id} file={before.file} onStep={undefined} /> : <Photo key={file.id} file={file} onStep={onStep} />}
      <div className={css.bar}>
        {before ? (
          <>
            <Versus versions={versions} against={before.file.id} blend={blend} onAgainst={setAgainst} onBlend={setBlend} />
            <IconButton label="Stop comparing" onClick={() => { setAgainst(null); setBlend("both"); }}><X /></IconButton>
          </>
        ) : <Button look="quiet" icon={<GitCompare />} onClick={() => setAgainst(latest.file.id)}>Compare with {latest.label}</Button>}
      </div>
    </div>
  );
}

const SHOWN_BY_BROWSERS = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);

function Photo({ file, onStep }: { file: BenchFile; onStep: Step }) {
  const original = SHOWN_BY_BROWSERS.has(file.mediaType) ? fileUrl(file.id, "image") : undefined;
  // The smaller copy arrives first. A picture that has only just been added has none yet.
  const [from, setFrom] = useState<"view" | "image" | "none">(file.hasThumb ? "view" : original ? "image" : "none");
  if (from === "none") return <Plain file={file} />;
  return <Picture src={from === "view" ? fileUrl(file.id, "view") : original!} full={original} alt={file.note ?? titleOf(file)} onStep={onStep} onBroken={() => setFrom(from === "view" && original ? "image" : "none")} />;
}
