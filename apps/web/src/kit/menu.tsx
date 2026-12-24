/** A short list of actions behind one button. */
import { useId, useRef } from "react";
import type { ReactElement, ReactNode } from "react";
import { Check, MoreHorizontal } from "lucide-react";
import { cx } from "./cx.js";
import { Button, IconButton } from "./controls.js";
import css from "./menu.module.css";

export interface MenuItem {
  label: string;
  icon?: ReactElement;
  onSelect: () => void;
  /** For picking one of a few: true for the one that holds now, false for the others. It gets a tick in place of an icon. */
  current?: boolean;
  danger?: boolean;
  disabled?: boolean;
}

export function Menu({ label, items, children, look, size, icon }: { label: string; items: readonly (MenuItem | false | null | undefined)[]; /** Text of the button. Left out, it is three dots. */ children?: ReactNode; look?: "main" | "plain" | "quiet"; size?: "small" | "normal"; icon?: ReactNode }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const anchor = `--menu-${id.replace(/[^a-z0-9]/giu, "")}`;
  const shown = items.filter((item): item is MenuItem => Boolean(item));

  const place = (button: HTMLElement): void => {
    const menu = list.current;
    // Browsers with anchor positioning place it in CSS.
    if (!menu || CSS.supports("anchor-name: --a")) return;
    const box = button.getBoundingClientRect();
    const height = shown.length * 44 + 16;
    menu.style.top = `${box.bottom + height > innerHeight ? Math.max(8, box.top - height - 4) : box.bottom + 4}px`;
    menu.style.left = `${Math.max(8, Math.min(box.right - 220, innerWidth - 228))}px`;
  };
  const move = (step: number): void => {
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons.at((at + step + buttons.length) % buttons.length)?.focus();
  };

  const trigger = {
    popoverTarget: id,
    style: { anchorName: anchor } as React.CSSProperties,
    "aria-haspopup": "menu" as const,
    onClick: (event: React.MouseEvent<HTMLElement>) => {
      event.stopPropagation();
      place(event.currentTarget);
    }
  };
  return (
    <>
      {children ? <Button {...trigger} look={look ?? "plain"} size={size ?? "normal"} icon={icon} aria-label={label}>{children}</Button> : <IconButton {...trigger} label={label} {...(size === "small" ? { size } : {})} look={look ?? "quiet"}>{icon ?? <MoreHorizontal />}</IconButton>}
      <div
        ref={list} id={id} popover="auto" role="menu" aria-label={label} className={css.menu} style={{ positionAnchor: anchor } as React.CSSProperties}
        onToggle={(event) => event.newState === "open" && list.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus()}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            move(event.key === "ArrowDown" ? 1 : -1);
          }
          if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].at(event.key === "Home" ? 0 : -1)?.focus();
          }
          if (event.key === "Tab") list.current?.hidePopover();
        }}
      >
        {shown.map((item) => (
          <button
            key={item.label} type="button" {...(item.current === undefined ? { role: "menuitem" } : { role: "menuitemradio", "aria-checked": item.current })} disabled={item.disabled} className={cx(css.item, item.danger && css.danger)}
            onClick={(event) => {
              event.stopPropagation();
              list.current?.hidePopover();
              item.onSelect();
            }}
          >
            {item.current === undefined ? item.icon : <i className={css.tick}>{item.current && <Check aria-hidden />}</i>}
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
