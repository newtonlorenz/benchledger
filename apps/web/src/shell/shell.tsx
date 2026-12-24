import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useLocation } from "wouter";
import { X } from "lucide-react";
import { IconButton } from "../kit/index.js";
import { useRememberOpened } from "./opened.js";
import { PhoneBar, Sidebar, TabBar } from "./nav.js";
import { Palette } from "./palette.js";
import css from "./shell.module.css";

export function Shell({ demo, children }: { /** Nothing written here lasts, so say so. */ demo: boolean; children: ReactNode }) {
  const [searching, setSearching] = useState(false);
  const [location] = useLocation();
  useRememberOpened();
  // These two say it themselves, next to what it matters for.
  const sample = demo && location !== "/connect" && location !== "/settings";
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const typing = event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable]");
      if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") || (event.key === "/" && !typing)) {
        event.preventDefault();
        // Adding something from the search would throw away a form that is open and half filled in.
        if (!document.querySelector("dialog[open]")) setSearching(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className={css.shell}>
      <a href="#main" className={css.skip}>Skip to content</a>
      <Sidebar sample={sample} onSearch={() => setSearching(true)} />
      <PhoneBar sample={sample} onSearch={() => setSearching(true)} />
      <main id="main" tabIndex={-1} className={css.main}>{children}</main>
      <TabBar />
      <Palette open={searching} onClose={() => setSearching(false)} />
    </div>
  );
}

/** A job that wants the whole screen and nothing to touch by accident. One button leads out. */
export function Alone({ leave, href, children }: { leave: string; href: string; children: ReactNode }) {
  const [, go] = useLocation();
  return (
    <main id="main" className={css.alone}>
      <IconButton label={leave} className={css.leave} onClick={() => go(href)}><X /></IconButton>
      {children}
    </main>
  );
}
