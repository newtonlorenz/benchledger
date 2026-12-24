/** The parts list. Answers: can I build this now, and what is stopping me? */
import { useRef, useState } from "react";
import { useSearchParams } from "wouter";
import { PackageCheck, Truck } from "lucide-react";
import type { Need, ProjectDetail } from "@benchledger/core/contract";
import { useAct } from "../../api/hooks.js";
import { useFlow } from "../../flows/index.js";
import { Button, Choice, Empty, Panel, PartsBar } from "../../kit/index.js";
import { bestOffer } from "../shopping/purchases.js";
import { AddPart } from "./parts-add.js";
import { useOpenInAddress } from "./parts-address.js";
import { EditPart } from "./parts-edit.js";
import { usePartHelp } from "./parts-help.js";
import { PasteParts } from "./parts-paste.js";
import { PickFromStock } from "./parts-picker.js";
import { Round } from "./parts-round.js";
import { PartRow } from "./parts-row.js";
import { AT_HAND, TO_SETTLE, byJob, canSetAside, isSetAside, verdictOf } from "./parts-sense.js";
import type { Job } from "./parts-sense.js";
import { TabPage } from "./tab.js";
import type { ProjectTab } from "./tab.js";
import css from "./parts.module.css";

const TITLE: Record<Job, string> = { decide: "To decide", buy: "To buy", make: "To make", check: "Check first", ordered: "On its way", ready: "Ready", tools: "Tools" };
const FIRST_ROWS = 30;

const PartsTab: ProjectTab = ({ project, open }) => {
  const base = `/projects/${project.slug}/parts`;
  const address = useOpenInAddress(base);
  const [query, setQuery] = useSearchParams();
  const pasted = useRef("");
  const paste = (text: string): void => {
    pasted.current = text;
    address.open("paste");
  };
  // Nothing is left to settle in a finished project, or to fetch. What was never on record as bought is not "ready" either.
  const over = project.stage === "done";
  const byPlace = !over && query.get("by") === "place";
  const named = project.needs.find((need) => need.id === open?.toUpperCase());
  const empty = project.needs.length === 0;
  return (
    <TabPage
      project={project} title={over ? "Parts in it" : "Parts"} line={!empty && (over ? "The project is finished." : verdictOf(project.needs, project.orders))}
      actions={!empty && !over && (
        <Choice
          label="Show parts by" hideLabel value={byPlace ? "place" : "job"} options={[{ value: "job", label: "What to do" }, { value: "place", label: "Where it is" }]}
          onChange={(by) => setQuery(by === "place" ? { by } : {}, { replace: true })}
        />
      )}
    >
      {empty ? (
        <Panel>
          <Empty title="No parts yet">
            Write down what this needs, and BenchLedger looks each part up in your stock. Your assistant can make the list too.
          </Empty>
        </Panel>
      ) : (
        !over && <PartsBar parts={project.parts} label={false} />
      )}
      {/* In the same place with parts and without, so that the first one does not take the cursor away. */}
      <AddPart project={project} onPaste={paste} />
      {!empty && (byPlace ? <Round project={project} /> : <Jobs key={open} project={project} base={base} named={address.openedHere ? null : (named?.id ?? null)} onOpen={address.open} />)}
      {open === "paste" && <PasteParts project={project} text={pasted.current} onClose={address.close} />}
      {named && address.openedHere && <EditPart key={`edit ${named.id}`} project={project} need={named} onClose={address.close} />}
    </TabPage>
  );
};
export default PartsTab;

/** What has to be done on the left, what is at hand beside it. */
function Jobs({ project, base, named, onOpen }: { project: ProjectDetail; base: string; /** The one the address points at. */ named: string | null; onOpen: (id: string) => void }) {
  const flow = useFlow();
  const [picking, setPicking] = useState<Need | null>(null);
  const help = usePartHelp(project, setPicking);
  const groups = byJob(project.needs);
  const missing = groups.get("buy")!;
  const over = project.stage === "done";
  const free = over ? [] : groups.get("ready")!.filter((need) => canSetAside(need) && !isSetAside(need));
  const ordered = (): void => {
    const shops = new Set(missing.map((need) => bestOffer(need.offers, need.short)?.offer.supplier));
    const [shop] = shops;
    flow.open("order", {
      lines: missing.map((need) => ({ needId: need.id, ...(need.itemId ? { itemId: need.itemId } : {}), name: need.name, quantity: need.short, unit: need.unit })),
      ...(shops.size === 1 && shop ? { supplier: shop } : {})
    });
  };
  const action: Partial<Record<Job, React.ReactNode>> = {
    buy: project.stage === "idea" ? <ToShopping project={project} /> : <Button look="quiet" icon={<Truck />} onClick={ordered}>{missing.length === 1 ? "I ordered this" : "I ordered these"}</Button>,
    ready: free.length > 1 && <Button look="quiet" icon={<PackageCheck />} busy={help.busy === "all"} onClick={() => help.hold(free, true)}>Reserve all</Button>
  };
  const panels = (jobs: readonly Job[]): React.ReactNode[] =>
    jobs.filter((job) => groups.get(job)!.length > 0).map((job) => (
      <Group key={job} title={over && job === "ready" ? null : TITLE[job]} needs={groups.get(job)!} named={named} action={action[job]} {...(job === "decide" ? { tone: "you" as const } : {})}>
        {(need) => <PartRow key={need.id} need={need} help={help} project={project} href={`${base}/${need.id}`} marked={need.id === named} onEdit={() => onOpen(need.id)} onFind={() => setPicking(need)} />}
      </Group>
    ));
  const [todo, done] = [panels(TO_SETTLE), panels(AT_HAND)];
  return (
    <div className={todo.length && done.length ? css.columns : css.column}>
      {todo.length > 0 && <div className={css.column}>{todo}</div>}
      {done.length > 0 && <div className={css.column}>{done}</div>}
      {picking && <PickFromStock name={picking.name} onPick={(item) => help.use(picking, item)} onClose={() => setPicking(null)} />}
    </div>
  );
}

/** The shopping list leaves ideas alone, so nobody is sent to the shop for something that may never be built. */
function ToShopping({ project }: { project: ProjectDetail }) {
  const save = useAct("save_project", { said: ({ project: saved }) => `What ${saved.name} needs is on the shopping list now`, next: { label: "Show", href: "/shopping" } });
  return <Button look="quiet" busy={save.isPending} onClick={() => save.mutate({ project: project.id, stage: "source" })}>Put on the shopping list</Button>;
}

function Group({ title, tone, needs, named, action, children }: { title: string | null; tone?: "you"; needs: readonly Need[]; named: string | null; action: React.ReactNode; children: (need: Need) => React.ReactNode }) {
  const [all, setAll] = useState(() => needs.slice(FIRST_ROWS).some((need) => need.id === named));
  const shown = all ? needs : needs.slice(0, FIRST_ROWS);
  return (
    <Panel title={title} count={needs.length} action={action} flush className={css.group} {...(tone ? { tone } : {})}>
      {title === null && <h2 className="visually-hidden">Parts</h2>}
      <ul>{shown.map(children)}</ul>
      {shown.length < needs.length && <div className={css.more}><Button look="quiet" onClick={() => setAll(true)}>Show {needs.length - shown.length} more</Button></div>}
    </Panel>
  );
}
