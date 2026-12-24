/** Keeps a measurement as a fact of the project, so the next part can be drawn to fit it. */
import { useState } from "react";
import { BookmarkPlus } from "lucide-react";
import type { BenchFile, Note, OpInput } from "@benchledger/core/contract";
import { useAct } from "../api/hooks.js";
import { useFlow } from "../flows/index.js";
import { Button } from "../kit/index.js";
import { fine } from "./facts.js";
import { measure } from "./pick.js";
import type { Mark } from "./stage.js";

type Fact = OpInput<"add_notes">["notes"][number];

/** What was measured, in words that still mean something in a month. Null until there is something to keep. */
export function factFrom(marks: readonly Mark[], fileName: string, nameOf: (part: string) => string | undefined): Pick<Fact, "title" | "value" | "body"> | null {
  const [a, b] = marks;
  // A number from a drawing is not one from a caliper. Parts get made to these.
  const honest = "Taken from the model, not measured on the real thing.";
  if (a && !b) return a.across ? { title: `Diameter in ${fileName}`, value: fine.format(a.across), body: honest } : null;
  if (!a || !b) return null;
  const { distance, along } = measure(a.at, b.at);
  const kinds = new Set([a.kind, b.kind]);
  const between = a.part !== b.part && nameOf(a.part) && nameOf(b.part) ? `${nameOf(a.part)} to ${nameOf(b.part)}`
    : kinds.has("surface") ? "Between two points" : kinds.size === 2 ? "Corner to the middle of a hole" : a.kind === "corner" ? "Corner to corner" : "Middle to middle of two holes";
  return { title: `${between} in ${fileName}`, value: fine.format(distance), body: `X ${fine.format(along[0])}, Y ${fine.format(along[1])}, Z ${fine.format(along[2])} mm. ${honest}` };
}

export function Keep({ file, fact }: { file: BenchFile; fact: Pick<Fact, "title" | "value" | "body"> }) {
  const flow = useFlow();
  const [kept, setKept] = useState<Note | null>(null);
  // Said here and not in a message: a message would lie on the numbers, and over an open file nobody can press it.
  const save = useAct("add_notes", { onDone: ({ saved }) => setKept(saved[0] ?? null) });
  const keep = (): void => save.mutate({ notes: [{ ...fact, type: "fact", unit: "mm", basis: "spec", ...(file.projectId ? { project: file.projectId, version: file.versionId } : { item: file.itemId }) }] });
  if (kept) return <><p role="status">Kept under Notes.</p><Button onClick={() => flow.open("note", { note: kept })}>Name it</Button></>;
  return <Button icon={<BookmarkPlus />} busy={save.isPending} onClick={keep}>Keep this measurement</Button>;
}
