/** A PDF in the browser's own reader, or a way to open it when that is not possible inside a page. */
import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { fileUrl } from "../api/client.js";
import { ButtonLink, Waiting } from "../kit/index.js";
import css from "./plain.module.css";
import { Plain } from "./plain.js";

export function Paper({ file }: { file: BenchFile }) {
  const address = `${fileUrl(file.id, "content")}?inline=1`;
  const framed = useFraming(address);
  if (framed === null) return <Waiting rows={1} height="24rem" />;
  if (framed) return <iframe className={css.paper} src={address} title={file.name} />;
  return <Plain file={file}><ButtonLink href={address} target="_blank" rel="noreferrer" icon={<ExternalLink />}>Open it</ButtonLink></Plain>;
}

/**
 * Whether the reader may be shown inside this page. Phones have none, and the server's rules can forbid it.
 * A frame does not tell when it was refused: it just shows a broken page, so this is asked first.
 */
function useFraming(address: string): boolean | null {
  const [framed, setFramed] = useState<boolean | null>(navigator.pdfViewerEnabled ? null : false);
  useEffect(() => {
    if (!navigator.pdfViewerEnabled) return;
    let current = true;
    const answer = (allowed: boolean): void => void (current && setFramed(allowed));
    fetch(address, { method: "HEAD" }).then(
      ({ ok, headers }) => answer(ok && headers.get("x-frame-options") !== "DENY" && !/frame-ancestors 'none'|\bsandbox\b/u.test(headers.get("content-security-policy") ?? "")),
      () => answer(false)
    );
    const onRefused = (event: SecurityPolicyViolationEvent): void => void (event.effectiveDirective === "frame-src" && answer(false));
    document.addEventListener("securitypolicyviolation", onRefused);
    return () => {
      current = false;
      document.removeEventListener("securitypolicyviolation", onRefused);
    };
  }, [address]);
  return framed;
}
