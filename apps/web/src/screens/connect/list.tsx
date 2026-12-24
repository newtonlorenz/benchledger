/** Who can get in now, and the way to stop them. */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Button, Panel, Problem, Waiting, When, Who, cx, useToast } from "../../kit/index.js";
import { appById, stepsFor } from "./apps.js";
import { isConnected, revoke, useTokens } from "./keys.js";
import type { Scope, Token } from "./keys.js";
import { RenameField } from "./rename.js";
import css from "./list.module.css";

const FIRST = 8;

export function ConnectedList() {
  const { data: tokens, error, refetch } = useTokens();
  // The first line of the page says already that there is none.
  if (tokens?.length === 0) return null;
  return (
    <Panel title="Who can get in" count={tokens?.length} flush>
      {tokens ? <AssistantRows tokens={tokens} flush /> : error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={2} />}
    </Panel>
  );
}

/** Everything that has a key or signed in, used last first. A key that nothing has used gets in as well, so it is here too. */
export function AssistantRows({ tokens, flush = false }: { tokens: readonly Token[]; /** The rows run to the edges of the panel. */ flush?: boolean }) {
  const [all, setAll] = useState(false);
  const rows = [...tokens].sort((a, b) => Number(isConnected(b)) - Number(isConnected(a)) || (b.lastUsedAt ?? b.createdAt).localeCompare(a.lastUsedAt ?? a.createdAt));
  const shown = all || rows.length <= FIRST + 2 ? rows : rows.slice(0, FIRST);
  return (
    <div className={cx(!flush && css.inset)}>
      <ul>{shown.map((token) => <Row key={token.id} token={token} twin={rows.some((other) => other !== token && other.name === token.name)} />)}</ul>
      {shown.length < rows.length && <div className={css.more}><Button look="quiet" onClick={() => setAll(true)}>Show {rows.length - shown.length} more</Button></div>}
    </div>
  );
}

/** What it may do, in the words it was asked in. */
export const may = (scope: Scope): string => (scope === "write" ? "May read and change." : "May only read.");

/** Takes the key away and says so. */
function useRevoke(token: Token): { busy: boolean; take: () => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const take = async (): Promise<void> => {
    setBusy(true);
    try {
      await revoke(token.id);
      toast.show(`${token.name} can no longer open this workshop.`);
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ["tokens"] });
    }
  };
  return { busy, take };
}

function Row({ token, twin }: { token: Token; /** Another one has the same name, such as Claude Code on two computers. */ twin: boolean }) {
  const [doing, setDoing] = useState<"renaming" | "removing" | null>(null);
  const { busy, take } = useRevoke(token);
  const remove = useRef<HTMLButtonElement>(null);
  const rename = useRef<HTMLButtonElement>(null);
  // The button comes back in the next frame, and the keyboard should be on it.
  const backTo = (button: typeof remove): void => void requestAnimationFrame(() => button.current?.focus());
  const keep = (): void => {
    setDoing(null);
    backTo(remove);
  };
  const named = (byKeyboard: boolean): void => {
    setDoing(null);
    if (byKeyboard) backTo(rename);
  };
  if (doing === "renaming") return <li className={css.row}><RenameField token={token} onDone={named} /></li>;
  return (
    <li className={css.row}>
      <div className={css.who}>
        <Who actor={{ kind: "agent", name: token.name }} whole />
        <p>
          {may(token.scope)} {token.lastUsedAt ? <>Last used <When at={token.lastUsedAt} />{twin && <>, made <When at={token.createdAt} /></>}.</>
            : isConnected(token) ? <>Signed in <When at={token.createdAt} />.</>
            : <>Not used yet, made <When at={token.createdAt} />. <Link href={stepsFor(appById(token.client)?.id ?? "other", { key: token.id })} aria-label={`Continue with ${token.name}`}>Continue</Link></>}
        </p>
      </div>
      {doing === "removing" ? (
        <div className={css.ask} role="group" aria-label={`Remove ${token.name}`} onKeyDown={(event) => event.key === "Escape" && keep()}>
          <p>{isConnected(token) ? `${token.name} stops working here at once. This cannot be undone, but you can connect it again. What it wrote stays.` : `The key of ${token.name} stops working at once, also for somebody you sent it to. You can make a new one.`}</p>
          <Button look="danger" busy={busy} onClick={() => void take()}>Remove {token.name}</Button>
          <Button autoFocus onClick={keep}>Keep it</Button>
        </div>
      ) : (
        <div className={css.two}>
          <Button ref={rename} look="quiet" aria-label={`Rename ${token.name}`} onClick={() => setDoing("renaming")}>Rename</Button>
          <Button ref={remove} look="quiet" aria-label={`Remove ${token.name}`} onClick={() => setDoing("removing")}>Remove</Button>
        </div>
      )}
    </li>
  );
}
