/** Everything that can be added, in the words people think in: a menu on a desk, a sheet under the thumb on a phone. */
import { useState } from "react";
import type { ReactElement } from "react";
import { ArrowUpFromLine, FileUp, Boxes, FolderKanban, Layers, ListTodo, NotebookPen, Plus, Printer, Truck } from "lucide-react";
import { useLocation } from "wouter";
import { useOp } from "../api/hooks.js";
import { useFlow } from "../flows/index.js";
import { Dialog, Menu } from "../kit/index.js";
import css from "./add.module.css";

interface Addable {
  label: string;
  /** What belongs there, in a few words. */
  hint: string;
  icon: ReactElement;
  onSelect: () => void;
}

/** What the page is about, so that a photo taken there goes there. */
function useSubject(): { projectId?: string; itemId?: string; machineId?: string; runId?: string } {
  const [, area, thing = "", tab, open] = useLocation()[0].split("/");
  const { data } = useOp("workshop_overview", {});
  const project = area === "projects" ? data?.projects.find((row) => row.slug === thing) : undefined;
  if (project) return { projectId: project.id, ...(tab === "runs" && open ? { runId: open } : {}) };
  if (!/^I-\d+$/u.test(thing)) return {};
  return { itemId: thing, ...(area === "machines" ? { machineId: thing } : {}) };
}

function useAddable(): Addable[] {
  const flow = useFlow();
  const [, go] = useLocation();
  const { machineId, ...about } = useSubject();
  const { projectId, itemId, runId } = about;
  const project = projectId ? { projectId } : {};
  return [
    { label: "Something I own", hint: "Material, parts, screws, tools: one, or a whole list", icon: <Boxes />, onSelect: () => flow.open("stock") },
    { label: "Something I used", hint: "Glue, screws, filament: there is less of it now", icon: <ArrowUpFromLine />, onSelect: () => go("/stock?used") },
    { label: "Photo or file", hint: "A picture, a 3D model, a drawing", icon: <FileUp />, onSelect: () => flow.open("upload", runId ? { ...project, runId } : itemId ? { itemId } : project) },
    { label: "Note or lesson", hint: "Whatever you want to remember", icon: <NotebookPen />, onSelect: () => flow.open("note", about) },
    { label: "Something to do", hint: "For you, or for an assistant", icon: <ListTodo />, onSelect: () => flow.open("task", project) },
    { label: "Print or job", hint: "On the machine now, already done, or for later", icon: <Layers />, onSelect: () => flow.open("run", { ...project, ...(machineId ? { machineId } : {}) }) },
    { label: "Something I ordered", hint: "So you know what is on its way", icon: <Truck />, onSelect: () => flow.open("order") },
    { label: "Project", hint: "Something to make. A name is enough", icon: <FolderKanban />, onSelect: () => flow.open("project") },
    { label: "Machine", hint: "A printer, a mill, a soldering iron", icon: <Printer />, onSelect: () => flow.open("stock", { kind: "machine" }) }
  ];
}

export function AddMenu() {
  return <Menu label="Add something" look="main" icon={<Plus aria-hidden />} items={useAddable()}>Add</Menu>;
}

/** Sits in the bar at the bottom, so it is always in reach and never on top of anything. */
export function AddButton() {
  const [open, setOpen] = useState(false);
  const addable = useAddable();
  const close = (): void => setOpen(false);
  return (
    <>
      <button type="button" className={css.add} aria-haspopup="dialog" onClick={() => setOpen(true)}><Plus aria-hidden />Add</button>
      <Dialog open={open} onClose={close} title="What do you want to add?">
        <ul className={css.list}>
          {addable.map(({ label, hint, icon, onSelect }) => (
            <li key={label}>
              <button
                type="button" onClick={() => {
                  close();
                  onSelect();
                }}
              >
                {icon}
                <span><b>{label}</b><small>{hint}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}
