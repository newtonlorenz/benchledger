/** Where people arrive: the mat, with a sheet of paper on it. Used before anybody is in. */
import { useEffect } from "react";
import type { ReactNode } from "react";
import { Mat, Tape } from "../../kit/index.js";
import { Drawing } from "./drawing.js";
import css from "./stage.module.css";

export function Stage({ title, step, label, children }: { /** For the browser tab. */ title: string; step: 0 | 1 | 2; /** What the label on the mat says. */ label: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | BenchLedger`;
  }, [title]);
  return (
    <Mat scale={32} className={css.mat}>
      <main className={css.arrival}>
        <div className={css.made} data-step={step}>
          <Drawing step={step} />
          <Tape size="large">{label}</Tape>
        </div>
        <div className={css.sheet}>{children}</div>
      </main>
    </Mat>
  );
}
