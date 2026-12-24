/** Adds parts one after another, as fast as they can be typed. A pasted list opens the reader instead. */
import { useRef, useState } from "react";
import { ClipboardPaste, Plus } from "lucide-react";
import type { ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { Button, TextField, say } from "../../kit/index.js";
import { readLines } from "./parts-read.js";
import type { ReadPart } from "./parts-read.js";
import css from "./parts.module.css";

export function lineFor(part: ReadPart) {
  return {
    name: part.name, quantity: part.quantity, unit: part.unit, ...(part.spec ? { spec: part.spec } : {}), ...(part.optional ? { optional: true } : {}),
    ...(part.offer ? { offers: [{ supplier: part.offer.supplier, url: part.offer.url, price: part.offer.price }] } : {})
  };
}

export function AddPart({ project, onPaste }: { project: ProjectDetail; onPaste: (text: string) => void }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // One part follows another, so the button stays what it was until somebody leaves the field.
  const [another, setAnother] = useState(false);
  const save = useAct("save_project", {
    said: ({ needs: [need, ...others], notes }) => {
      if (others.length) return [`Added ${say.plural(others.length + 1, "part")}.`, ...notes].join(" ");
      // The same name again changes the line that is there.
      const before = project.needs.find((one) => one.id === need!.id);
      const state = project.stage === "done" ? "" : `, ${say.NEED[need!.state].toLowerCase()}`;
      return [`${need!.name}: ${before ? "now " : ""}${say.amount(need!.quantity, need!.unit)}${state}.`, ...notes].join(" ");
    },
    onDone: () => {
      setText("");
      setAnother(true);
      field.current?.focus();
    }
  });
  const { parts } = readLines(text);
  return (
    <form
      className={css.add} onBlur={() => setAnother(false)}
      onSubmit={(event) => {
        event.preventDefault();
        if (parts.length && !save.isPending) save.mutate({ project: project.id, parts: parts.map(lineFor) });
      }}
    >
      <TextField
        ref={field} label="Add a part" hideLabel placeholder="Add a part: 8x nuts" autoFocus={project.needs.length === 0} value={text} maxLength={400} enterKeyHint="done" onChange={(event) => setText(event.target.value)}
        onPaste={(event) => {
          const pasted = event.clipboardData.getData("text/plain");
          if (!/\S\s*\n\s*\S/u.test(pasted)) return;
          event.preventDefault();
          onPaste(pasted);
        }}
      />
      {/* Two ways in, one button: the box is either being typed in or it is not. A press on it leaves the cursor, and the keyboard of a phone, where they are. */}
      {text || another ? <Button type="submit" icon={<Plus />} busy={save.isPending} disabled={parts.length === 0} onMouseDown={(event) => event.preventDefault()}>Add</Button> : <Button icon={<ClipboardPaste />} onClick={() => onPaste("")}>Paste a list</Button>}
    </form>
  );
}
