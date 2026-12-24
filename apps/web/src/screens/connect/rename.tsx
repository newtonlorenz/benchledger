/** Another name for an assistant, typed where its name stands. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { TextField, useToast } from "../../kit/index.js";
import { rename } from "./keys.js";
import type { Token } from "./keys.js";
import css from "./list.module.css";

interface RenameFieldProps {
  token: Token;
  /** `byKeyboard` when the person did not go anywhere else, so the focus is ours to place. */
  onDone: (byKeyboard: boolean) => void;
}

/** Enter keeps the name, and so does leaving the field. Escape leaves it as it was. */
export function RenameField({ token, onDone }: RenameFieldProps) {
  const [name, setName] = useState(token.name);
  const give = useRename();
  const saving = useRef(false);
  const keep = async (byKeyboard: boolean): Promise<void> => {
    if (saving.current) return;
    const wanted = name.trim();
    if (!wanted || wanted === token.name) return onDone(byKeyboard);
    saving.current = true;
    const kept = await give(token, wanted);
    saving.current = false;
    if (kept) onDone(byKeyboard);
  };
  return (
    <form
      className={css.rename}
      onSubmit={(event) => { event.preventDefault(); void keep(true); }}
      onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) onDone(true); }}
    >
      <TextField
        label={`New name for ${token.name}`} hint="What it wrote before keeps the old name." value={name} maxLength={80} autoFocus enterKeyHint="done"
        onChange={(event) => setName(event.target.value)} onFocus={(event) => event.target.select()} onBlur={() => void keep(false)}
      />
    </form>
  );
}

/** Gives the name, says so, and offers the way back. False when it did not work. */
function useRename(): (token: Token, name: string) => Promise<boolean> {
  const client = useQueryClient();
  const toast = useToast();
  return async function give(token, name) {
    try {
      const renamed = await rename(token.id, name);
      client.setQueryData<Token[]>(["tokens"], (all) => all?.map((one) => (one.id === renamed.id ? renamed : one)));
      toast.show(`${token.name} is now called ${renamed.name}.`, { next: { label: "Undo", onSelect: () => void give(renamed, token.name) } });
      return true;
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
      return false;
    } finally {
      void client.invalidateQueries({ queryKey: ["tokens"] });
    }
  };
}
