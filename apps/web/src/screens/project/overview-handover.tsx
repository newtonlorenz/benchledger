/** Passing a project to an assistant: one press copies a sentence that works in any of them. */
import { useState } from "react";
import type { ReactNode } from "react";
import { Bot } from "lucide-react";
import type { ProjectDetail } from "@benchledger/core/contract";
import { Button, Dialog, TextArea, copyText, useToast } from "../../kit/index.js";
import { keepWords } from "../connect/kept-words.js";
import { isConnected, useTokens } from "../connect/keys.js";
import { handover } from "./overview-state.js";

export const COPY = "Copy for an assistant";

/** Setting one up from here ends with the sentence for this project. */
const connectFor = (project: ProjectDetail): string => `/connect?for=${project.id}`;

/** True once it is known that no assistant is connected here. */
export function useAlone(): boolean {
  const { data: tokens } = useTokens();
  return tokens !== undefined && !tokens.some(isConnected);
}

/** What to press, and what has to be on the page for a browser that does not let it copy. */
export function useHandOver(project: ProjectDetail): { copy: () => void; byHand: ReactNode } {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const nobody = useAlone();
  const text = handover(project);
  const press = async (): Promise<void> => {
    keepWords(project.id);
    if (!(await copyText(text))) return setOpen(true);
    toast.show(`Copied: ${text}${nobody ? " No assistant is connected right now." : ""}`, { next: nobody ? { label: "Connect one", href: connectFor(project) } : null });
  };
  return {
    copy: () => void press(),
    byHand: (
      <Dialog open={open} onClose={() => setOpen(false)} title={COPY} intro="Copy this and paste it to any connected assistant.">
        <TextArea label="What to say" hideLabel value={text} readOnly rows={3} autoFocus onFocus={(event) => event.currentTarget.select()} />
      </Dialog>
    )
  };
}

export function HandOver({ project, look = "plain" }: { project: ProjectDetail; look?: "main" | "plain" }) {
  const { copy, byHand } = useHandOver(project);
  return <><Button look={look} icon={<Bot aria-hidden />} onClick={copy}>{COPY}</Button>{byHand}</>;
}
