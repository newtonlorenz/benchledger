/** The frame every page of a project shares: a tab on a desk, a page of its own on a phone. */
import { useSyncExternalStore } from "react";
import type { ComponentType, ReactNode } from "react";
import { Link } from "wouter";
import type { ProjectDetail, Run } from "@benchledger/core/contract";
import { Page } from "../../kit/index.js";
import css from "./tab.module.css";

/** What every page of a project gets. `open` is the code in the address: /projects/lamp/runs/R-3. */
export interface TabProps {
  project: ProjectDetail;
  open: string | null;
}
export type ProjectTab = ComponentType<TabProps>;

interface TabPageProps {
  project: ProjectDetail;
  /** "Parts". On a phone this is the title of the page. On a desk the tab already says it. */
  title: string;
  /** The finding, in one sentence: "9 of 14 parts are ready, 1 to buy." */
  line?: ReactNode;
  /** The buttons that belong to the whole page. */
  actions?: ReactNode;
  /** For something opened from a list, such as one print. Left out, the way back is the project. */
  back?: { href: string; label: string };
  children: ReactNode;
}

export function TabPage({ project, title, line, actions, back, children }: TabPageProps) {
  if (usePhone()) return <Page title={title} line={line} actions={actions} back={back ?? { href: `/projects/${project.slug}`, label: project.name }}>{children}</Page>;
  return (
    <div className={css.tab}>
      {/* The tab shows it already, but a screen reader finds its way by headings. */}
      {!back && <h2 className="visually-hidden">{title}</h2>}
      {(back || line || actions) && (
        <header className={css.head}>
          <div>
            {back && <><Link href={back.href} className={css.back}>{back.label}</Link><h2>{title}</h2></>}
            {line && <p>{line}</p>}
          </div>
          {actions && <div className={css.actions}>{actions}</div>}
        </header>
      )}
      {children}
    </div>
  );
}

const NARROW = "(width < 52rem)";
const watch = (changed: () => void): (() => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
/** True where the app has a bar at the bottom instead of a sidebar. */
export const usePhone = (): boolean => useSyncExternalStore(watch, () => window.matchMedia(NARROW).matches);

/** What a project calls its runs: "Prints", until something else was made. */
export const runsTitle = (runs: readonly Pick<Run, "process">[]): string => (runs.length > 0 && runs.every((run) => run.process === "print") ? "Prints" : "Prints and jobs");
