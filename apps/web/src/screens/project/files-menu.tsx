/** What you can do with a file, the same from the list and from the file itself. */
import { Download, ImageUp, ImageOff, NotebookPen, Pencil, Trash2 } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { fileUrl } from "../../api/client.js";
import { useAct } from "../../api/hooks.js";
import { Menu } from "../../kit/index.js";
import { canBeCover, titleOf } from "../../viewer/index.js";

export interface FileMenuProps {
  file: BenchFile;
  projectId: string;
  coverId: string | null;
  /** Turns the name into a field, where it stands. */
  onRename: (file: BenchFile) => void;
  onEdit: (file: BenchFile) => void;
  /** Called once it is gone, for whoever was showing it. */
  onRemoved?: () => void;
}

export function FileMenu({ file, projectId, coverId, onRename, onEdit, onRemoved }: FileMenuProps) {
  const title = titleOf(file);
  const cover = useAct("save_project", { said: (_, input) => (input.cover ? `${title} is the project's picture now` : "The project has no picture now") });
  const remove = useAct("remove", { said: `Removed ${title}`, onDone: () => onRemoved?.() });
  const isCover = coverId === file.id;
  return (
    <Menu
      label={`More for ${title}`}
      items={[
        { label: "Rename", icon: <Pencil />, onSelect: () => onRename(file) },
        { label: "Note and version", icon: <NotebookPen />, onSelect: () => onEdit(file) },
        canBeCover(file) && !isCover && { label: "Use as the project's picture", icon: <ImageUp />, onSelect: () => cover.mutate({ project: projectId, cover: file.id }) },
        isCover && { label: "Stop using as the project's picture", icon: <ImageOff />, onSelect: () => cover.mutate({ project: projectId, cover: null }) },
        { label: "Download", icon: <Download />, onSelect: () => download(file) },
        { label: "Remove", icon: <Trash2 />, danger: true, onSelect: () => remove.mutate({ id: file.id }) }
      ]}
    />
  );
}

function download(file: BenchFile): void {
  const link = document.createElement("a");
  link.href = fileUrl(file.id, "content");
  link.download = file.name;
  link.click();
}
