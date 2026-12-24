/** Something to paste somewhere else, with one button that copies it. */
import { useRef, useState } from "react";
import { CopyButton, cx } from "../../kit/index.js";
import css from "./copyable.module.css";

export interface CopyableProps {
  text: string;
  /** What this is, in words: "the command". Read aloud with the button. */
  what: string;
  /** Prose is shown as it would be said, code as code. */
  kind?: "code" | "words";
  /** The first thing to do on the screen. */
  main?: boolean;
  onCopied?: (() => void) | undefined;
}

export function Copyable({ text, what, kind = "code", main, onCopied }: CopyableProps) {
  const [refused, setRefused] = useState(false);
  const shown = useRef<HTMLElement>(null);
  return (
    <div className={cx(css.copyable, kind === "words" && css.words)} onCopy={onCopied}>
      {kind === "code" ? <pre><code ref={shown}>{text}</code></pre> : <p><span ref={shown}>{text}</span></p>}
      <CopyButton
        text={text} what={what} look={main ? "main" : "plain"}
        onCopied={() => {
          setRefused(false);
          onCopied?.();
        }}
        onRefused={() => {
          // The next best thing: select it, so that only the shortcut is left to press.
          if (shown.current) window.getSelection()?.selectAllChildren(shown.current);
          setRefused(true);
        }}
      />
      <span role="status" className={refused ? css.note : "visually-hidden"}>{refused ? "This browser does not let a page copy. It is selected, so copy it with the keyboard or the menu." : ""}</span>
    </div>
  );
}
