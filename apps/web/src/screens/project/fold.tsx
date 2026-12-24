/** Something that matters less, folded into one line. The browser's own search opens it when the words are in there. */
import { useState } from "react";
import type { ReactNode } from "react";
import css from "./fold.module.css";

export function Fold({ title, open = false, children }: { title: ReactNode; /** Starts open: the address names something in it. */ open?: boolean; /** Left out until it is opened when it is a function, for what has to be fetched first. */ children: ReactNode | (() => ReactNode) }) {
  const [opened, setOpened] = useState(open);
  return (
    <details className={css.fold} open={open} onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary>{title}</summary>
      {typeof children === "function" ? opened && children() : children}
    </details>
  );
}
