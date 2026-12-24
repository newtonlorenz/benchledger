/** Everything made for a project: models, boards, plates, pictures and papers. */
import { useState } from "react";
import { useLocation, useSearchParams } from "wouter";
import { ChevronDown, Files, Upload } from "lucide-react";
import type { BenchFile, ProjectDetail } from "@benchledger/core/contract";
import { useFlow } from "../../flows/index.js";
import { useIncomingFiles } from "../../flows/upload-incoming.js";
import { PickButtons, onTouch } from "../../flows/upload-pick.js";
import { Button, Empty, Panel, TextField, say } from "../../kit/index.js";
import { EditFile } from "./files-edit.js";
import { groupsOf, inOrder, stacksOf } from "./files-groups.js";
import type { Group } from "./files-groups.js";
import { FileGroup } from "./files-list.js";
import type { ListContext } from "./files-list.js";
import { OpenFile } from "./files-open.js";
import css from "./files.module.css";
import { TabPage } from "./tab.js";
import type { ProjectTab } from "./tab.js";

/** Fewer than this can be taken in at a glance. */
const WORTH_SEARCHING = 20;

const FilesTab: ProjectTab = ({ project, open }) => {
  const flow = useFlow();
  const [, go] = useLocation();
  const [params, setParams] = useSearchParams();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editing, setEditing] = useState<BenchFile | null>(null);
  const take = (files: File[]): void => flow.open("upload", { projectId: project.id, files });
  const over = useIncomingFiles(take);

  const find = params.get("find") ?? "";
  const search = params.size > 0 ? `?${params}` : "";
  const base = `/projects/${project.slug}/files`;
  const file = open ? project.files.find((one) => one.id === open) : undefined;
  const context: ListContext = { projectId: project.id, coverId: project.coverId, renaming, onRename: ({ id }) => setRenaming(id), onRenamed: () => setRenaming(null), onEdit: setEditing, hrefOf: (one) => `${base}/${one.id}${search}` };
  const groups = groupsOf(project, find.trim());
  const total = stacksOf(project.files).length;
  // Closing leads back to where the file was opened from: the list, the overview, a step or the search. Stepping replaces the address, so that is one step back.
  const close = (): void => ("navigation" in window && window.navigation.canGoBack ? window.history.back() : go(`${base}${search}`, { replace: true }));

  return (
    <TabPage
      project={project} title="Files"
      line={find.trim() ? <span role="status">{inOrder(groups).length} of {say.plural(total, "file")}</span> : undefined}
      actions={total > 0 && (
        <>
          {(total > WORTH_SEARCHING || find) && (
            <TextField
              label="Find a file" hideLabel type="search" placeholder="Find a file" className={css.find} value={find}
              onChange={(event) => setParams(event.target.value ? { find: event.target.value } : {}, { replace: true })}
            />
          )}
          <PickButtons look="plain" onFiles={take} />
        </>
      )}
    >
      {open && !file && <p className={css.missing} role="status">{open} is not one of this project's files. It may have been removed.</p>}
      {total === 0 && (
        <Panel>
          <Empty icon={<Files aria-hidden />} title="No files yet" action={<PickButtons look="main" onFiles={take} />}>
            Photos, 3D models, circuit boards, sliced plates and papers.{onTouch() ? "" : " Drop them anywhere on this page."}
          </Empty>
        </Panel>
      )}
      {total > 0 && groups.length === 0 && <Panel><Empty title={`Nothing called "${find.trim()}"`} action={<Button onClick={() => setParams({}, { replace: true })}>Show all files</Button>}>Names, notes, kinds and sizes are searched.</Empty></Panel>}
      {/* An open file has its own field for the name, in front of the list. */}
      {groups.map((group, at) => <Section key={group.key} group={group} project={project} context={file ? { ...context, renaming: null } : context} unfold={at === 0 || find !== ""} />)}
      {over && <div className={css.drop} aria-hidden><p><Upload />Drop to add to {project.name}</p></div>}
      {file && <OpenFile file={file} project={project} beside={inOrder(groups)} context={context} onOpen={(next) => go(context.hrefOf(next), { replace: true })} onClose={close} />}
      {editing && <EditFile key={editing.id} file={editing} project={project} onClose={() => setEditing(null)} />}
    </TabPage>
  );
};
export default FilesTab;

function Section({ group, project, context, unfold }: { group: Group; project: ProjectDetail; context: ListContext; unfold: boolean }) {
  const count = group.objects.length + group.papers.length;
  const version = project.allVersions.find((one) => one.id === group.key);
  if (group.past) {
    return (
      <details className={css.past} open={unfold}>
        <summary><ChevronDown aria-hidden /><h2>{group.title}</h2><span>{say.plural(count, "file")}{version?.changes ? `. ${version.changes}` : ""}</span></summary>
        <FileGroup group={group} context={context} />
      </details>
    );
  }
  return (
    <section className={css.group}>
      <FileGroup group={group} context={context}>
        <h2 className={css.title}>{group.title}{version && <span>Current version</span>}</h2>
      </FileGroup>
    </section>
  );
}
