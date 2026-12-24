/** Page furniture: titles, panels, tabs, empty and waiting states. */
import { createContext, useContext, useEffect } from "react";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { ApiError } from "../api/client.js";
import { Button } from "./controls.js";
import { cx } from "./cx.js";
import css from "./layout.module.css";

/** How deep a heading is here, so that none is skipped for people who move from heading to heading. */
export const Level = createContext<2 | 3>(2);

/** Every screen starts with one of these. `line` is the most important fact on the screen, in words. */
export function Page({ title, line, actions, back, children, wide }: { title: string; line?: ReactNode; actions?: ReactNode; back?: { href: string; label: string }; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    document.title = `${title} | BenchLedger`;
  }, [title]);
  return (
    <div className={cx(css.page, wide && css.wide)}>
      <header className={css.top}>
        <div>
          {back && <Link href={back.href} className={css.back}>{back.label}</Link>}
          <h1>{title}</h1>
          {line && <p className={css.line}>{line}</p>}
        </div>
        {actions && <div className={css.topActions}>{actions}</div>}
      </header>
      {children}
    </div>
  );
}

/** A titled block. Flat, with one line around it. */
export function Panel({ title, count, action, children, flush, tone, className, id }: { title?: ReactNode; count?: number | undefined; action?: ReactNode; children: ReactNode; /** Rows run to the edges. */ flush?: boolean; tone?: "you"; className?: string | undefined; id?: string }) {
  return (
    <section className={cx(css.panel, flush && css.flush, tone === "you" && css.toneYou, className)} id={id}>
      {title && (
        <header className={css.panelHead}>
          <h2>{title}{count !== undefined && count > 0 && <span className={css.count}>{count}</span>}</h2>
          {action}
        </header>
      )}
      <Level value={title ? 3 : 2}>{children}</Level>
    </section>
  );
}

/** Links that switch part of a page. The address changes, so back works and a tab can be shared. */
export function Tabs({ label, tabs, current }: { label: string; tabs: readonly { href: string; label: string; count?: number | undefined; flag?: boolean | undefined }[]; current: string }) {
  return (
    <nav className={css.tabs} aria-label={label} data-tabs>
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} replace aria-current={tab.href === current ? "page" : undefined} className={css.tab}>
          {tab.label}
          {tab.count ? <span className={cx(css.count, tab.flag && css.countYou)}>{tab.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Says what belongs here and how to get the first one. Never just "no data". */
export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  const Title = `h${useContext(Level)}` as const;
  return (
    <div className={css.empty}>
      {icon}
      <Title>{title}</Title>
      {children && <p>{children}</p>}
      {action && <div>{action}</div>}
    </div>
  );
}

/** Grey shapes in the size of what is coming. */
export function Waiting({ rows = 4, height = "2.75rem" }: { rows?: number; height?: string }) {
  return <div className={css.waiting} role="status" aria-label="Loading">{Array.from({ length: rows }, (_, n) => <i key={n} style={{ height }} />)}</div>;
}

export function Problem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof ApiError ? error.message : "This part of the screen could not be shown.";
  const Title = `h${useContext(Level)}` as const;
  return (
    <div className={css.empty} role="alert">
      <Title>{error instanceof ApiError && error.code === "not_found" ? "Not here" : "That did not work"}</Title>
      <p>{message}</p>
      {onRetry && <div><Button onClick={onRetry}>Try again</Button></div>}
    </div>
  );
}

/** Label and value pairs. */
export function Facts({ rows }: { rows: readonly (readonly [label: string, value: ReactNode] | false | null | undefined)[] }) {
  const shown = rows.filter((row): row is readonly [string, ReactNode] => Boolean(row) && (row as readonly unknown[])[1] !== null && (row as readonly unknown[])[1] !== undefined && (row as readonly unknown[])[1] !== "");
  if (shown.length === 0) return null;
  return <dl className={css.facts}>{shown.map(([label, value], at) => <div key={`${label} ${at}`}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
