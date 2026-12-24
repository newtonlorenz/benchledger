/** Renames a file where its name stands. Enter keeps it, Escape leaves it as it was. */
import { useState } from "react";
import type { BenchFile } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { TextField } from "../../kit/index.js";
import { endingOf, keepEnding, nameToEdit } from "../../viewer/index.js";

export function NameField({ file, onDone }: { file: BenchFile; onDone: () => void }) {
  const before = nameToEdit(file);
  const [name, setName] = useState(before);
  // The new name stands where the old one stood, which says enough.
  const save = useAct("save_file", { onDone });
  const keep = (): void => {
    if (save.isPending) return;
    if (!name.trim() || name.trim() === before) onDone();
    else save.mutate({ file: file.id, name: keepEnding(name, file.name) });
  };
  const picture = file.kind === "image";
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        keep();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        // Only the field closes, not the file around it.
        event.preventDefault();
        event.stopPropagation();
        onDone();
      }}
    >
      <TextField
        label={picture ? "What does it show?" : "Name"} hideLabel={!picture} value={name} maxLength={150} autoFocus enterKeyHint="done"
        {...(picture ? {} : { after: endingOf(file.name) })}
        onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} onBlur={keep}
      />
    </form>
  );
}
