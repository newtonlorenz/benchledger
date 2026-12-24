/** Three ways in, the most useful first. In a new workshop they are the page. Later, what is left of them is a small panel. */
import { useState } from "react";
import { Link } from "wouter";
import { Cable, FolderKanban, PackagePlus, X } from "lucide-react";
import type { WorkshopOverview } from "@benchledger/core/contract";
import { useFlow } from "../../flows/index.js";
import { Button, ButtonLink, IconButton, Panel } from "../../kit/index.js";
import { isConnected, useTokens } from "../connect/keys.js";
import css from "./first-steps.module.css";

export function FirstSteps() {
  const flow = useFlow();
  return (
    <ol className={css.first}>
      <li>
        <PackagePlus aria-hidden />
        <h2>Add what you own</h2>
        <p>Your printer or other machine, filament, screws, tools. Type or paste a list. Counting can wait.</p>
        <div><Button look="main" onClick={() => flow.open("stock")}>Add what you own</Button><Button onClick={() => flow.open("stock", { kind: "machine" })}>Add a machine</Button></div>
      </li>
      <li>
        <FolderKanban aria-hidden />
        <h2>Start a project</h2>
        <p>Something you want to make or repair. A name is enough to begin.</p>
        <Button onClick={() => flow.open("project")}>Start a project</Button>
      </li>
      <li>
        <Cable aria-hidden />
        <h2>Connect an assistant</h2>
        <p>BenchLedger works on its own. If you use Claude, ChatGPT or another assistant, it can look things up and write them down here for you.</p>
        <ButtonLink href="/connect">Connect an assistant</ButtonLink>
      </li>
    </ol>
  );
}

const CLOSED = "benchledger-first-steps-closed";

/** Stays until everything in it is done, or until somebody closes it on this device. The first project has a panel of its own already. */
export function StepsLeft({ overview, alone }: { overview: WorkshopOverview; /** No assistant has ever written anything here. */ alone: boolean }) {
  const [closed, setClosed] = useState(() => localStorage.getItem(CLOSED) !== null);
  // Somebody with only a printer in here has not begun yet.
  const nothing = overview.counts.items <= overview.machines.length;
  if (closed || !(nothing || alone)) return null;
  return (
    <Left
      nothing={nothing} alone={alone}
      onClose={() => {
        localStorage.setItem(CLOSED, "yes");
        setClosed(true);
      }}
    />
  );
}

function Left({ nothing, alone, onClose }: { nothing: boolean; alone: boolean; onClose: () => void }) {
  const flow = useFlow();
  const { data: tokens } = useTokens();
  const connect = alone && tokens !== undefined && !tokens.some(isConnected);
  if (!nothing && !connect) return null;
  return (
    <Panel title="First steps" action={<IconButton label="Close the first steps" onClick={onClose}><X /></IconButton>}>
      <ul className={css.left}>
        {nothing && <li><button type="button" onClick={() => flow.open("stock")}><PackagePlus aria-hidden /><span><b>Add what you own</b><small>Filament, screws, tools. Type or paste a list</small></span></button></li>}
        {connect && <li><Link href="/connect"><Cable aria-hidden /><span><b>Connect an assistant</b><small>Claude, ChatGPT or another, if you use one</small></span></Link></li>}
      </ul>
    </Panel>
  );
}
