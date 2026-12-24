/** The things you can add from anywhere. Any screen opens one with useFlow(). */
import { Suspense, createContext, lazy, useCallback, useContext, useMemo, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import type { Item, Note, Order, Outcome, Run, Task } from "@benchledger/core/contract";
import { Boundary, Dialog, Problem } from "../kit/index.js";

/** What each flow can be opened with. Everything is optional: a flow must work from nothing. */
export interface FlowProps {
  project: { name?: string };
  stock: { item?: Item; name?: string; kind?: "machine" };
  note: { note?: Note; projectId?: string; itemId?: string; runId?: string; type?: Note["type"] };
  task: { task?: Task; projectId?: string };
  order: { order?: Order; lines?: { needId?: string; itemId?: string; name: string; quantity: number; unit: string }[]; supplier?: string };
  run: { run?: Run; /** Make this one once more. */ like?: Run; projectId?: string; machineId?: string; fileId?: string; /** Ask only how it came out. */ finish?: boolean; /** Pressed already, before the form opened. */ outcome?: Outcome };
  upload: { projectId?: string; versionId?: string; itemId?: string; runId?: string; files?: File[]; /** The button that led here said file, so the files of this device open at once. */ want?: "file" };
  version: { projectId?: string };
}
export type FlowName = keyof FlowProps;
export type FlowComponent<N extends FlowName> = ComponentType<FlowProps[N] & { onClose: () => void }>;

const FLOWS: { [N in FlowName]: React.LazyExoticComponent<FlowComponent<N>> } = {
  project: lazy(() => import("./project.js")),
  stock: lazy(() => import("./stock.js")),
  note: lazy(() => import("./note.js")),
  task: lazy(() => import("./task.js")),
  order: lazy(() => import("./order.js")),
  run: lazy(() => import("./run.js")),
  upload: lazy(() => import("./upload.js")),
  version: lazy(() => import("./version.js"))
};

interface FlowApi {
  open<N extends FlowName>(name: N, props?: FlowProps[N]): void;
}
const FlowContext = createContext<FlowApi>({ open: () => undefined });
export const useFlow = (): FlowApi => useContext(FlowContext);

export function FlowProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{ name: FlowName; props: object; key: number } | null>(null);
  const close = useCallback(() => setCurrent(null), []);
  const api = useMemo<FlowApi>(() => ({ open: (name, props = {}) => setCurrent({ name, props, key: Date.now() }) }), []);
  const Flow = current ? (FLOWS[current.name] as ComponentType<{ onClose: () => void }>) : null;
  return (
    <FlowContext value={api}>
      {children}
      {Flow && current && (
        // A form that breaks takes down itself, never the page behind it.
        <Boundary key={current.key} fallback={(error) => <Dialog open title="This form broke" onClose={close}><Problem error={error} /></Dialog>}>
          <Suspense fallback={null}><Flow {...current.props} onClose={close} /></Suspense>
        </Boundary>
      )}
    </FlowContext>
  );
}
