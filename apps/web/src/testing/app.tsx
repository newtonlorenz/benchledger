/**
 * Runs the real app against a real workshop, without a server or a browser.
 * Requests go straight to a Bench in memory, so a test checks what a person would
 * see and what was actually saved.
 */
import { cleanup, configure, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, vi } from "vitest";
import { Bench, BenchError } from "@benchledger/core";
import type { Actor, BenchFile, OpInput, OpName, OpOutput } from "@benchledger/core";
import { App } from "../app.js";
import { queryClient } from "../api/hooks.js";
import type { ServerStatus } from "../api/status.js";
import { ToastProvider } from "../kit/index.js";

const YOU: Actor = { kind: "person", name: "You" };
const CLAUDE: Actor = { kind: "agent", name: "Claude Code" };

export interface TestApp {
  bench: Bench;
  user: ReturnType<typeof userEvent.setup>;
  /** Runs an operation as an assistant, as if it happened elsewhere. */
  ai<N extends OpName>(op: N, input: OpInput<N>): Promise<OpOutput<N>>;
  /** Every request the screen made, newest last: ["save_stock", { items: [...] }]. */
  sent: [op: string, input: unknown][];
}

interface AppOptions {
  /** Fills the workshop before the screen opens. */
  seed?: (ai: TestApp["ai"], bench: Bench) => Promise<unknown>;
  status?: Partial<ServerStatus>;
  /** Answers other addresses, such as /api/tokens. Return undefined to fall through. */
  respond?: (path: string, init: RequestInit) => unknown;
}

// The first screen of a file is loaded on demand, which takes longer than a second on a busy machine.
configure({ asyncUtilTimeout: 5000 });

let closing: (() => Promise<void>) | undefined;
afterEach(async () => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  await closing?.();
  closing = undefined;
});

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const failure = (error: unknown): [body: unknown, status: number] => {
  const known = error instanceof BenchError;
  return [{ ok: false, error: known ? error.toBody() : { code: "internal", message: (error as Error).message } }, known && error.code === "not_found" ? 404 : known ? 400 : 500];
};

/** Opens `path` in the app. Queries from Testing Library then find what is on screen. */
export async function openApp(path: string, options: AppOptions = {}): Promise<TestApp> {
  fillGapsInJsdom();
  const bench = await Bench.open({ analyse: false });
  closing = () => bench.close();
  const ai: TestApp["ai"] = (op, input) => bench.run(op, input, { actor: CLAUDE });
  await options.seed?.(ai, bench);
  const sent: TestApp["sent"] = [];
  const status: ServerStatus = { name: "BenchLedger", version: "1.0.0", demo: false, access: { mode: "open", signedIn: true, needsSetupCode: false }, passwordRequired: false, minPasswordLength: 10, publicUrl: null, lanUrls: ["http://192.0.2.10:8792"], maxUploadBytes: 200_000_000, ...options.status };

  vi.stubGlobal("fetch", async (address: string | URL, init: RequestInit = {}) => {
    const { pathname } = new URL(String(address), "http://localhost");
    const special = options.respond?.(pathname, init);
    if (special !== undefined) return special instanceof Response ? special : json(special);
    if (pathname === "/api/status") return json(status);
    const op = /^\/api\/ops\/(\w+)$/u.exec(pathname)?.[1] as OpName | undefined;
    if (!op) return json({ ok: false, error: { code: "not_found", message: `Nothing at ${pathname}` } }, 404);
    const input = JSON.parse(String(init.body ?? "{}")) as OpInput<OpName>;
    sent.push([op, input]);
    let activity: string | null = null;
    try {
      return json({ ok: true, result: await bench.run(op, input, { actor: YOU, recorded: (id) => void (activity = id) }), activity });
    } catch (error) {
      return json(...failure(error));
    }
  });
  vi.stubGlobal("XMLHttpRequest", uploader(bench));
  vi.stubGlobal("EventSource", class { static CLOSED = 2; readyState = 1; addEventListener(): void {} close(): void {} });

  window.history.replaceState(null, "", path);
  render(<QueryClientProvider client={queryClient}><ToastProvider><App /></ToastProvider></QueryClientProvider>);
  return { bench, ai, sent, user: userEvent.setup() };
}

/** Opens a menu and picks something in it, as a person would. */
export async function pick({ user }: Pick<TestApp, "user">, menu: string | RegExp, item: string | RegExp): Promise<void> {
  const button = await screen.findByRole("button", { name: menu });
  await user.click(button);
  const list = within(document.getElementById(button.getAttribute("popovertarget")!)!);
  await user.click(list.queryByRole("menuitem", { name: item }) ?? list.getByRole("menuitemradio", { name: item }));
}

/** Stands in for the upload request, which fetch cannot do with progress. */
function uploader(bench: Bench) {
  return class {
    upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
    status = 0;
    responseText = "";
    onload?: () => void;
    onerror?: () => void;
    #query = new URLSearchParams();
    open(_method: string, address: string): void {
      this.#query = new URL(address, "http://localhost").searchParams;
    }
    setRequestHeader(): void {}
    abort(): void {}
    async send(file: File): Promise<void> {
      try {
        const place = Object.fromEntries(this.#query) as { name: string; version?: string };
        // An empty version means that the file counts for all of them, as on the server.
        const version = place.version === "" ? { version: null } : {};
        const saved: BenchFile = await bench.addFile(new Uint8Array(await file.arrayBuffer()), { ...place, ...version, cover: this.#query.get("cover") === "1" }, YOU);
        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 });
        [this.responseText, this.status] = [JSON.stringify({ ok: true, result: saved }), 200];
      } catch (error) {
        const [body, status] = failure(error);
        [this.responseText, this.status] = [JSON.stringify(body), status];
      }
      this.onload?.();
    }
  };
}

/** Small parts of the platform jsdom does not have yet. */
export function fillGapsInJsdom(): void {
  const dialog = HTMLDialogElement.prototype as Partial<HTMLDialogElement>;
  dialog.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  dialog.close ??= function (this: HTMLDialogElement) {
    if (!this.hasAttribute("open")) return;
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  const element = HTMLElement.prototype as Partial<HTMLElement>;
  // Menus and messages are popovers, which count as hidden until opened. A press elsewhere closes a menu.
  element.showPopover ??= function (this: HTMLElement) {
    // As strict as a browser, because this takes a page down.
    if (!this.isConnected) throw new DOMException("Invalid on disconnected popover elements.", "InvalidStateError");
    this.style.display = "block";
  };
  element.hidePopover ??= function (this: HTMLElement) {
    this.style.display = "none";
  };
  document.addEventListener("click", pressPopovers, true);
  element.scrollIntoView = (() => Promise.resolve()) as unknown as typeof element.scrollIntoView; // As current browsers answer.
  window.scrollTo = (() => undefined) as typeof window.scrollTo;
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  window.ResizeObserver ??= class { observe(): void {} unobserve(): void {} disconnect(): void {} };
  // Labels set the size of the paper with a style sheet of their own.
  document.adoptedStyleSheets ??= [];
  vi.stubGlobal("CSSStyleSheet", class { text = ""; replaceSync(text: string): void { this.text = text; } });
  vi.stubGlobal("CSS", { supports: () => true, escape: (value: string) => value });
}

/** Listens before the app does, because menus keep their clicks to themselves. */
function pressPopovers(event: Event): void {
  const pressed = event.target as Element;
  const button = pressed.closest?.("[popovertarget]");
  const menu = button && document.getElementById(button.getAttribute("popovertarget")!);
  const open = menu?.style.display === "block";
  for (const other of document.querySelectorAll<HTMLElement>("[popover=auto]")) if (!other.contains(pressed)) other.hidePopover();
  if (menu && !open) menu.showPopover();
}
