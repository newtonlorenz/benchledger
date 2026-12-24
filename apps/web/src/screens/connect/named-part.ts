/** Brings the part of a page that the address names into view, as soon as that part is there. */
import { useEffect } from "react";

export function useNamedPart(id: string): void {
  useEffect(() => {
    if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id]);
}
