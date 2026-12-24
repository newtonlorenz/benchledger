/** What can be done with a note, the same for a row of words and a row of the table. */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Globe, Pencil, Trash2 } from "lucide-react";
import type { Note } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { Menu } from "../../kit/index.js";

export function NoteMenu({ note }: { note: Note }) {
  const flow = useFlow();
  const remove = useAct("remove", { said: (output) => output.summary });
  // A lesson that is true beyond this project.
  const share = useAct("add_notes", { said: "Kept for the whole workshop" });
  return (
    <Menu
      label={`More for ${note.title}`} size="small"
      items={[
        { label: "Edit", icon: <Pencil />, onSelect: () => flow.open("note", { note }) },
        note.type === "lesson" && note.projectId !== null && { label: "Keep for the whole workshop", icon: <Globe />, onSelect: () => share.mutate({ notes: [{ id: note.id, project: null }] }) },
        { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: note.id }) }
      ]}
    />
  );
}

/** Brings the note an address asks for into view, once. */
export function useShown<T extends HTMLElement>(open: boolean): RefObject<T | null> {
  const place = useRef<T>(null);
  useEffect(() => {
    if (open) place.current?.scrollIntoView({ block: "center" });
  }, [open]);
  return place;
}
