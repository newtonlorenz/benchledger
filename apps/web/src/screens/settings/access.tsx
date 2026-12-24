/** Who can open the workshop, and changing that. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, send } from "../../api/client.js";
import type { ServerStatus } from "../../api/status.js";
import { Button, Dialog, Toggle, useToast } from "../../kit/index.js";
import { useTokens } from "../connect/keys.js";
import { Owner, PasswordField } from "./password-field.js";
import css from "./settings.module.css";

type Change = "choose" | "change" | "remove" | "letIn";

export function PasswordRow({ status }: { status: ServerStatus }) {
  const [change, setChange] = useState<Change | null>(null);
  const client = useQueryClient();
  const toast = useToast();
  const signOut = async (): Promise<void> => {
    try {
      const { result } = await send<ServerStatus>("/api/session", { method: "DELETE" });
      client.setQueryData(["status"], result);
      // Nothing of the workshop stays behind in this browser.
      client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== "status" });
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    }
  };
  const open = status.access.mode === "open";
  const alone = status.network?.open === false;
  // Why there is no button to stop using it.
  const needed = status.network?.open ? " It is needed as long as others can get in." : "";
  return (
    <li>
      <div>
        <h3>People</h3>
        <p>{open ? `Anyone ${alone ? "at this computer" : "who can reach it"}. There is no password.` : `Only somebody with the password.${needed}`}</p>
      </div>
      <div className={css.go}>
        {open ? <Button onClick={() => setChange("choose")}>Use a password</Button> : (
          <>
            <Button onClick={() => setChange("change")}>Change the password</Button>
            {!status.passwordRequired && <Button look="quiet" onClick={() => setChange("remove")}>Stop using a password</Button>}
            <Button look="quiet" onClick={() => void signOut()}>Sign out</Button>
          </>
        )}
      </div>
      {change && <AccessDialog change={change} status={status} onClose={() => setChange(null)} />}
    </li>
  );
}

interface Words {
  title: string;
  intro: string;
  button: string;
  /** Left out where the page itself shows what changed. */
  done?: string;
}
const WORDS: Record<Change, Words> = {
  choose: { title: "Use a password", intro: "Every phone and computer has to sign in once.", button: "Save password", done: "This workshop has a password now." },
  change: { title: "Change the password", intro: "Every other phone and computer has to sign in again.", button: "Save password", done: "Password changed." },
  remove: { title: "Stop using a password", intro: "Then anyone on your network can open the workshop and change things in it.", button: "Open it to my network", done: "Anyone on your network can open this workshop now." },
  letIn: { title: "Let your phone and other computers in", intro: "So that nobody else on your network gets in, they need a password. Choose one first. Assistants do not need it. They get in with a key of their own.", button: "Let them in" }
};
/** Nobody else can reach it, so nobody else gets in without the password. */
const REMOVE_ALONE: Words = { title: "Stop using a password", intro: "Then anyone at this computer can open the workshop and change things in it.", button: "Stop using a password", done: "This workshop has no password now." };

export function AccessDialog({ change, status, onClose }: { change: Change; status: ServerStatus; onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [problem, setProblem] = useState<{ at: "current" | "next"; says: string } | null>(null);
  const [disconnectAll, setDisconnectAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasKeys = Boolean(useTokens().data?.length);
  const currentField = useRef<HTMLInputElement>(null);
  const nextField = useRef<HTMLInputElement>(null);
  const client = useQueryClient();
  const toast = useToast();
  const words = change === "remove" && status.network?.open === false ? REMOVE_ALONE : WORDS[change];
  const asksCurrent = change === "change" || change === "remove";
  const asksNext = change !== "remove";

  const refuse = (at: "current" | "next", says: string): void => {
    setProblem({ at, says });
    (at === "current" ? currentField : nextField).current?.focus();
  };
  const submit = async (): Promise<void> => {
    if (busy) return;
    if (asksCurrent && !current) return refuse("current", "Type the password you use now.");
    if (asksNext && next.length < status.minPasswordLength) return refuse("next", tooShort(next, status.minPasswordLength));
    setBusy(true);
    try {
      const body = change === "letIn" ? { open: true, password: next } : { mode: asksNext ? "password" : "open", ...(asksNext ? { password: next } : {}), ...(disconnectAll ? { disconnectAll } : {}), ...(asksCurrent ? { currentPassword: current } : {}) };
      const { result } = await send<ServerStatus & { stillConnected?: number }>(change === "letIn" ? "/api/network" : "/api/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      client.setQueryData(["status"], result);
      void client.invalidateQueries({ queryKey: ["tokens"] });
      // A new password does not stop an assistant, so nobody should think it did.
      const assistants = disconnectAll ? " All assistants are disconnected." : asksNext && result!.stillConnected ? " Your assistants can still get in." : "";
      if (words.done) toast.show(words.done + assistants);
      onClose();
    } catch (error) {
      const aboutCurrent = asksCurrent && error instanceof ApiError && (error.status === 401 || error.status === 429);
      refuse(aboutCurrent || !asksNext ? "current" : "next", (error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={words.title} intro={words.intro} onSubmit={() => void submit()} actions={<><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={busy}>{words.button}</Button></>}>
      <Owner />
      {asksCurrent && <PasswordField ref={currentField} label="Password now" kind="current" value={current} onChange={(value) => { setCurrent(value); setProblem(null); }} problem={problem?.at === "current" ? problem.says : null} autoFocus />}
      {asksNext && <PasswordField ref={nextField} label="New password" kind="new" value={next} onChange={(value) => { setNext(value); setProblem(null); }} problem={problem?.at === "next" ? problem.says : null} hint={passwordHint(status.minPasswordLength)} autoFocus={!asksCurrent} />}
      {asksNext && change !== "letIn" && hasKeys && <Toggle label="Disconnect all assistants too" hint="They have keys of their own and do not need the password. Do this when somebody else may have had the old one." checked={disconnectAll} onChange={setDisconnectAll} />}
    </Dialog>
  );
}

export const passwordHint = (min: number): string => `At least ${min} characters. Three or four words make a good one.`;
export const tooShort = (password: string, min: number): string => (password ? `That is ${password.length} characters. It needs at least ${min}.` : `Choose a password of at least ${min} characters.`);
