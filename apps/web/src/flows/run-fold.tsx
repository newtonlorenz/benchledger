/** A part of a dialog that can stay shut. What is inside is said on the outside, so there is no need to look. */
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import css from "./run.module.css";

export function Fold({ title, said, open, children }: { title: string; said?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className={css.fold} {...(open ? { open } : {})}>
      <summary><b>{title}</b>{said && <span>{said}</span>}<ChevronDown aria-hidden /></summary>
      <div>{children}</div>
    </details>
  );
}
