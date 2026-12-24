/** The first minutes of a new workshop: whose is it, and what is it called. */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { run } from "../../api/client.js";
import type { ServerStatus } from "../../api/status.js";
import { Door } from "./door.js";
import { MakeItYours } from "./make-it-yours.js";
import { Stage } from "./stage.js";

const HOUR = 3_600_000;

/** False for one that was only started in a new way, so that other computers can open it. */
async function isNew(): Promise<boolean> {
  try {
    return (await run("list_activity", { limit: 1 })).result.activity.length === 0;
  } catch {
    return true;
  }
}

export default function Welcome({ status }: { status: ServerStatus }) {
  /** What the server said once the door was open. */
  const [inside, setInside] = useState<ServerStatus | null>(null);
  const [name, setName] = useState("");
  const client = useQueryClient();
  const [, navigate] = useLocation();

  const enter = async (next: ServerStatus): Promise<void> => {
    // The rest of the app appears as soon as it hears that setup is done. It is told at the end,
    // so until then the old answer counts as fresh and is not asked for again.
    client.setQueryData(["status"], status, { updatedAt: Date.now() + HOUR });
    // A workshop that is in use has its name and currency. Whoever opened it goes on where they were.
    if (next.demo || !(await isNew())) client.setQueryData(["status"], next);
    else setInside(next);
  };
  const leave = (next: ServerStatus): void => {
    navigate("/", { replace: true });
    client.setQueryData(["status"], next);
  };

  if (!inside) return <Stage title="Welcome" step={0} label="Your workshop"><Door status={status} onOpen={(next) => void enter(next)} /></Stage>;
  return <Stage title="Make it yours" step={1} label={name.trim() || "Your workshop"}><MakeItYours name={name} onName={setName} onDone={() => leave(inside)} /></Stage>;
}
