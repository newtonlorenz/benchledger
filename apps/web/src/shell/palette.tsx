/** Finds anything, or adds it. Opens with Cmd or Ctrl and K, or with a slash. */
import { useDeferredValue, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLocation } from "wouter";
import { ArrowDownUp, FileText, Hammer, ListTodo, MapPin, NotebookPen, PackagePlus, Search, ShoppingCart, Truck, Undo2, X } from "lucide-react";
import type { Item, ProjectSummary, SearchHit } from "@benchledger/core/contract";
import { useAct, useOp } from "../api/hooks.js";
import { useFlow } from "../flows/index.js";
import { Cover, IconButton, Mat, Tape, cx, say } from "../kit/index.js";
import { useModal } from "../kit/modal.js";
import { Picture } from "../screens/stock/picture.js";
import { focusOpened, readOpened } from "./opened.js";
import css from "./palette.module.css";

interface Option {
  key: string;
  /** The heading it stands under. */
  under?: string;
  picture: ReactNode;
  title: ReactNode;
  about?: string | null;
  onPick: () => void;
}

const ICON: Partial<Record<SearchHit["type"], typeof Hammer>> = { run: Hammer, note: NotebookPen, order: Truck, file: FileText, task: ListTodo };

export function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [hurry, setHurry] = useState(false);
  const query = useDeferredValue(text.trim());
  const search = useOp("search", { query: query || " ", limit: 20 }, { enabled: open && query !== "" });
  const settled = query === text.trim() && (query === "" || (search.isSuccess && !search.isPlaceholderData));
  const close = (): void => dialog.current?.close();
  const options = useOptions(open, query, search.data, close);
  const shown = options[at];

  useModal(dialog, open, () => setText(""));
  useEffect(() => {
    setAt(0);
    setHurry(false);
  }, [query]);
  useEffect(() => {
    dialog.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  // Enter was quicker than the answer. What was on screen then belonged to fewer letters.
  useEffect(() => {
    if (!hurry || !settled) return;
    setHurry(false);
    options[0]?.onPick();
  }, [hurry, settled, options]);

  const nothing = query !== "" && settled && !search.data?.results.length && !search.data?.places?.length;
  return (
    <dialog ref={dialog} className={css.palette} aria-label="Search" onClose={onClose} onPointerDown={(event) => event.target === dialog.current && close()}>
      <div className={css.field}>
        <Search aria-hidden />
        <input
          type="search" role="combobox" aria-label="Search everything" aria-expanded={options.length > 0} aria-controls="palette-hits" aria-activedescendant={shown ? `hit-${at}` : undefined}
          placeholder="A part, a project, a drawer" autoComplete="off" enterKeyHint="go" value={text} onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setAt((now) => (options.length ? (now + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length : 0));
            }
            if (event.key === "Enter" && settled) shown?.onPick();
            else if (event.key === "Enter") setHurry(true);
          }}
        />
        <IconButton label="Close search" className={css.close} onClick={close}><X /></IconButton>
      </div>
      {nothing && <p className={css.said} role="status">Nothing here is called "{query}".</p>}
      <div id="palette-hits" role="listbox" aria-label="Results" className={css.found}>
        {[...Map.groupBy(options, (option) => option.under)].map(([under, group]) => (
          <ul key={under ?? ""} role={under ? "group" : "none"} aria-label={under}>
            {under && <li role="none" className={css.said}>{under}</li>}
            {group.map((option) => {
              const n = options.indexOf(option);
              return (
                <li key={option.key} id={`hit-${n}`} data-at={n} role="option" aria-selected={n === at} className={cx(css.hit, n === at && css.active)} onPointerMove={() => setAt(n)} onClick={option.onPick}>
                  {option.picture}
                  <span><b>{option.title}</b>{option.about && <small>{option.about}</small>}</span>
                </li>
              );
            })}
          </ul>
        ))}
      </div>
      <p className={css.help}><ArrowDownUp aria-hidden />to move, Enter to open</p>
    </dialog>
  );
}

/** What can be picked: places first, then things, then the two ways to write down what is not here yet, and where to look for what was here. */
function useOptions(open: boolean, query: string, found: { results: SearchHit[]; places?: { name: string; count: number }[]; closest?: true } | undefined, close: () => void): Option[] {
  const [, navigate] = useLocation();
  const flow = useFlow();
  const overview = useOp("workshop_overview", {}, { enabled: open });
  const stock = useOp("find_stock", { limit: 5000 }, { enabled: open });
  const wish = useAct("save_stock", { said: ({ saved: [item] }) => `${item!.name} is on the shopping list`, next: ({ saved: [item] }) => ({ label: "Show", href: `/shopping?new=${item!.id}` }) });
  const projects = overview.data?.projects ?? [];
  const items = stock.data?.results[0]?.items ?? [];
  const go = (address: string): void => {
    close();
    navigate(address);
    focusOpened();
  };
  const ofItem = (item: Item, about?: string | null): Option => ({
    key: item.id, picture: <Picture item={item} />, title: item.name, onPick: () => go(`/${item.kind === "machine" ? "machines" : "stock"}/${item.id}`),
    about: about ?? (item.kind === "machine" ? "Machine" : item.status === "wanted" ? say.stock(item) : `${say.stock(item)}, ${item.location ?? "no place yet"}`)
  });
  const ofProject = (project: ProjectSummary): Option => ({
    key: project.id, picture: <ProjectPicture project={project} />, title: project.name, about: `Project, ${say.STAGE[project.stage].toLowerCase()}`, onPick: () => go(`/projects/${project.slug}`)
  });

  if (!query) {
    const opened = readOpened().flatMap((thing) => {
      const project = projects.find((row) => row.slug === thing);
      const item = items.find((row) => row.id === thing);
      return project ? [ofProject(project)] : item ? [ofItem(item)] : [];
    });
    const known = new Set(opened.map((option) => option.key));
    // Somebody new at this device has opened nothing yet, and is told so by the heading.
    const others = projects.filter((project) => !known.has(project.id)).map(ofProject);
    return [...opened.map((option) => ({ ...option, under: "Opened lately" })), ...others.map((option) => ({ ...option, under: "Projects" }))].slice(0, 7);
  }
  if (!found) return [];

  const places = (found.places ?? []).map(({ name, count }): Option => ({
    key: `place ${name}`, picture: <Icon of={MapPin} />, title: <Tape>{name}</Tape>, about: say.plural(count, "thing"), onPick: () => go(`/stock?place=${encodeURIComponent(name)}`)
  }));
  const words = query.toLowerCase().split(/\s+/u);
  const isCalled = ({ title }: SearchHit): boolean => words.every((word) => title.toLowerCase().includes(word));
  // A project comes before the files that carry its name.
  const first = (hit: SearchHit): number => Number(hit.type === "project" && isCalled(hit));
  const hits = [...found.results].sort((a, b) => first(b) - first(a)).map((hit): Option => {
    const project = projects.find((row) => row.id === (hit.type === "project" ? hit.id : hit.projectId));
    const item = hit.type === "item" ? items.find((row) => row.id === hit.id) : undefined;
    if (item) return ofItem(item, hit.about);
    if (hit.type === "project" && project) return ofProject(project);
    const own = ICON[hit.type];
    return { key: hit.id, picture: own || !project ? <Icon of={own ?? Hammer} /> : <ProjectPicture project={project} />, title: hit.title, about: hit.about, onPick: () => go(`/go/${hit.id}`) };
  });
  if (places.length > 0 || found.results.some(isCalled) || /^[a-z]-\d+$/iu.test(query)) return [...places, ...hits];
  return [
    ...(found.closest ? hits.map((hit) => ({ ...hit, under: "Nothing is called that. Is it one of these?" })) : hits),
    { key: "add", picture: <Icon of={PackagePlus} />, title: `Add "${query}" to stock`, onPick: () => { close(); flow.open("stock", { name: query }); } },
    { key: "buy", picture: <Icon of={ShoppingCart} />, title: `Put "${query}" on the shopping list`, onPick: () => { close(); wish.mutate({ items: [{ name: query, want: 1 }] }); } },
    { key: "changes", picture: <Icon of={Undo2} />, title: "Removed by mistake? Look in All changes", onPick: () => go("/activity") }
  ];
}

const Icon = ({ of: Shape }: { of: typeof Hammer }) => <span className={css.icon}><Shape aria-hidden /></span>;
const ProjectPicture = ({ project }: { project: ProjectSummary }) => <Mat scale={7} className={css.mat}><Cover id={project.coverId} name={project.name} /></Mat>;
