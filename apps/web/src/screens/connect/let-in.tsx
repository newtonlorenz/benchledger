/** Letting other computers in: one switch where the server can do it by itself, and steps for the computer it runs on where it cannot. */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { send } from "../../api/client.js";
import { useStatus } from "../../api/status.js";
import type { ServerStatus } from "../../api/status.js";
import { Toggle, useToast } from "../../kit/index.js";
import { AccessDialog } from "../settings/access.js";
import { SELF_HOSTING } from "./apps.js";
import { Copyable } from "./copyable.js";
import { Step, Steps } from "./steps.js";

type OpenUp = NonNullable<ServerStatus["openUp"]>;

/** Good enough when the server does not say how it was started. */
const USUAL: OpenUp = { docker: false, command: "benchledger --host 0.0.0.0" };
const LOOK_EVERY_MS = 3000;

/** For places where nobody else can get in yet. As soon as somebody can, the page around it has an address to show. */
export function LetIn({ status }: { status: ServerStatus }) {
  const { refetch } = useStatus();
  // Something outside this page has to happen first: a start with other settings, or the Wi-Fi coming back.
  const waits = !status.network || status.network.open;
  useEffect(() => {
    if (!waits) return;
    const timer = window.setInterval(() => void refetch(), LOOK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [refetch, waits]);
  if (!status.network) return <BySteps how={status.openUp ?? USUAL} />;
  return (
    <>
      <LetInSwitch status={status} network={status.network} />
      {status.network.open && <p>This computer is not in a network right now. As soon as it is, it goes on here.</p>}
    </>
  );
}

export function LetInSwitch({ status, network: { open, here } }: { status: ServerStatus; network: NonNullable<ServerStatus["network"]> }) {
  const [choosing, setChoosing] = useState(false);
  const client = useQueryClient();
  const toast = useToast();
  const turn = async (on: boolean): Promise<void> => {
    if (on && status.access.mode !== "password") return setChoosing(true);
    try {
      const { result } = await send<ServerStatus>("/api/network", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ open: on }) });
      client.setQueryData(["status"], result);
      if (!on) toast.show("Only this computer can open it now. Everybody else is signed out.");
    } catch (error) {
      toast.show((error as Error).message, { tone: "bad" });
      void client.invalidateQueries({ queryKey: ["status"] });
    }
  };
  if (!here) return <p>They can open it with the password. To change that, open Settings on the computer BenchLedger runs on.</p>;
  return (
    <>
      <Toggle label="Let your phone and other computers in" hint={open ? "They need the password, and have to be in your network." : "Only this computer can open it now. Others will need a password, and have to be in your network."} checked={open} onChange={(on) => void turn(on)} />
      {choosing && <AccessDialog change="letIn" status={status} onClose={() => setChoosing(false)} />}
    </>
  );
}

/** It is away for a moment while it starts again, and comes back with an address for others. */
function BySteps({ how: { command, docker } }: { how: OpenUp }) {
  if (docker) {
    return (
      <>
        <p>You have to do this once, on the computer BenchLedger runs on.</p>
        <Steps>
          <Step title="Run this in the BenchLedger folder"><Copyable text={command} what="the command" /></Step>
          <Step title="Open this page at the address of that computer"><p>Such as <kbd>http://192.168.1.20:{window.location.port || "8792"}</kbd> instead of localhost. In Docker, BenchLedger cannot find out the address by itself.</p></Step>
        </Steps>
      </>
    );
  }
  return (
    <>
      <p>Right now only this computer can open your workshop. You have to do this once, on the computer BenchLedger runs on.</p>
      <Steps>
        <Step title="Stop BenchLedger"><p>Go to the window you started it in and press Ctrl and C.</p></Step>
        <Step title="Start it again with this"><Copyable text={command} what="the command" /></Step>
        <Step title="Come back to this page"><p>It goes on by itself. It may ask for a code once. You find the code in the window where you started it.</p></Step>
      </Steps>
    </>
  );
}

/** An address at home ends at the front door. */
export function FartherAway() {
  return <p>Is it somewhere else, not in your network? Then your workshop has to be on the internet. <a href={`${SELF_HOSTING}#reach-it-from-outside`} target="_blank" rel="noreferrer">How to do that</a></p>;
}
