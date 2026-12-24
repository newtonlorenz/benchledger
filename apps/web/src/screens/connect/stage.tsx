/** The mat beside the steps: a plug and a socket that come together when the assistant gets in. */
import { Mat, Tape, Who, cx } from "../../kit/index.js";
import css from "./stage.module.css";

export function Stage({ name, workshop, connected, hint }: { name: string; workshop: string; connected: boolean; hint: string }) {
  return (
    <Mat scale={24} className={cx(css.stage, connected && css.joined)}>
      <div className={css.ends}>
        <Who actor={{ kind: "agent", name }} />
        <Tape>{workshop}</Tape>
      </div>
      <Cable />
      <div className={css.said}>
        {connected ? <h2>{hint}</h2> : <><h2>Waiting for {name}</h2><p>{hint}</p></>}
      </div>
    </Mat>
  );
}

/** Chalk, like everything on the mat that is not made yet: dashed while waiting, solid once it is real. */
function Cable() {
  return (
    <svg className={css.cable} viewBox="0 0 320 96" fill="none" aria-hidden>
      <g className={css.plug}>
        <path d="M-60 48H64" />
        <path className={css.solid} d="M64 38h14v-8h38a4 4 0 0 1 4 4v28a4 4 0 0 1-4 4H78v-8H64z" />
        <path className={css.solid} d="M120 41h18v4h-18zM120 53h18v4h-18z" />
      </g>
      <path className={css.gap} d="M146 48h26" />
      <g className={css.socket}>
        <path d="M256 48h124" />
        <path className={css.solid} d="M256 38h-14v-12h-54a4 4 0 0 0-4 4v36a4 4 0 0 0 4 4h54V58h14z" />
        <path d="M184 41h16M184 45h16M184 53h16M184 57h16" />
      </g>
    </svg>
  );
}
