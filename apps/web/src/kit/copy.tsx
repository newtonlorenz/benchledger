/** Taking text out of the workshop: one button that copies, says so, and is honest when it cannot. */
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "./controls.js";
import { useToast } from "./toast.js";

/** False when this browser does not let a page copy. */
export async function copyText(text: string): Promise<boolean> {
  // No-break spaces keep a number and its unit together on screen. Elsewhere they only get in the way.
  const plain = text.replaceAll("\u00a0", " ");
  try {
    await navigator.clipboard.writeText(plain);
    return true;
  } catch {
    // A phone reaches the workshop over plain http, where browsers leave out the clipboard.
    return copyOldWay(plain);
  }
}

function copyOldWay(text: string): boolean {
  const before = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
  field.style.cssText = "position:fixed;top:0;opacity:0";
  // Outside an open dialog nothing can be selected.
  (before?.closest("dialog[open]") ?? document.body).append(field);
  field.focus({ preventScroll: true });
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    before?.focus({ preventScroll: true });
  }
}

interface CopyButtonProps {
  text: string;
  /** What is copied, read aloud with the button: "the command". */
  what: string;
  children?: string;
  look?: "main" | "plain" | "quiet";
  size?: "small" | "normal";
  onCopied?: (() => void) | undefined;
  /** What to do when it did not work. Left out, a message asks to select the text by hand. */
  onRefused?: () => void;
}

export function CopyButton({ text, what, children = "Copy", look = "plain", size = "normal", onCopied, onRefused }: CopyButtonProps) {
  // Counts, so that pressing again starts the time anew.
  const [copied, setCopied] = useState(0);
  const toast = useToast();
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(0), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async (): Promise<void> => {
    if (await copyText(text)) {
      setCopied((times) => times + 1);
      onCopied?.();
      return;
    }
    setCopied(0);
    if (onRefused) onRefused();
    else toast.show("This browser did not allow copying. Select the text and copy it yourself.", { tone: "bad" });
  };
  return (
    <>
      <Button look={copied && look === "main" ? "plain" : look} size={size} icon={copied ? <Check aria-hidden /> : <Copy aria-hidden />} aria-label={`${children} ${what}`} onClick={() => void copy()}>{copied ? "Copied" : children}</Button>
      <span role="status" className="visually-hidden">{copied ? `Copied ${what}` : ""}</span>
    </>
  );
}
