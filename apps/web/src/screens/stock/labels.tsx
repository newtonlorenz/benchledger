/** Printing labels for things and places. What is shown is what is printed. */
import { useEffect, useMemo, useState } from "react";
import { Printer, TriangleAlert } from "lucide-react";
import { Link, useSearchParams } from "wouter";
import { useStatus } from "../../api/status.js";
import { recall, remember, useRemembered } from "../../flows/stock-remember.js";
import { readNumber } from "../../flows/stock-units.js";
import { Button, Page, Problem, Select, TextField, Toggle, Waiting, say } from "../../kit/index.js";
import { OTHER_DEVICES } from "../connect/phone.js";
import { addressOf, cleanAddress, isLocal } from "./label-address.js";
import type { Labelled } from "./label-address.js";
import { codeFor } from "./label-code.js";
import { LAYOUTS, perPage, sheetsOf } from "./label-layouts.js";
import type { Layout } from "./label-layouts.js";
import { LabelPicker } from "./label-picker.js";
import { Sheet, measures } from "./label.js";
import { useStock } from "./use-stock.js";
import css from "./labels.module.css";

const GROUPS: Layout["group"][] = ["Label printer", "A4 sheets", "Letter sheets"];
const OTHER = "other";

/** Tells the printer the paper size. The address bar cannot, and a style element is not allowed here. */
function usePaper({ page }: Layout): void {
  useEffect(() => {
    const paper = new CSSStyleSheet();
    paper.replaceSync(`@page { size: ${page.w}mm ${page.h}mm; margin: 0; }`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, paper];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== paper);
    };
  }, [page.w, page.h]);
}

/** The address the codes open, and what to choose when this page's own would only work here. */
function useBase() {
  const status = useStatus();
  const here = location.origin;
  const local = isLocal(here);
  const known = [...new Set([status.data?.publicUrl, ...(status.data?.lanUrls ?? [])].flatMap((url) => (url && !isLocal(url) ? (cleanAddress(url) ?? []) : [])))];
  const [picked, setPicked] = useState<string | null>(() => recall("address"));
  const [typed, setTyped] = useState(() => recall("address") ?? "");
  const choice = picked !== null && known.includes(picked) ? picked : picked !== null || known.length === 0 ? OTHER : known[0]!;
  const own = cleanAddress(typed);
  const reachable = choice === OTHER ? (own && !isLocal(own) ? own : null) : choice;
  const pick = (next: string): void => {
    setPicked(next);
    if (next !== OTHER) remember("address", next);
  };
  const type = (next: string): void => {
    setTyped(next);
    const address = cleanAddress(next);
    if (address) remember("address", address);
  };
  return { local, known, choice, typed, base: local ? (reachable ?? here) : here, reachable: !local || reachable !== null, /** An address has been found or chosen, so codes are worth printing. */ settled: !local || picked !== null || known.length > 0, pick, type };
}

export default function Labels() {
  const [params, setParams] = useSearchParams();
  const { items, places, loaded, error, retry } = useStock();
  const [size, setSize] = useRemembered("label", LAYOUTS.map((layout) => layout.id), "50x30");
  const [code, setCode] = useState(() => recall("code"));
  const [skip, setSkip] = useState("");
  const layout = LAYOUTS.find((one) => one.id === size)!;
  const address = useBase();
  usePaper(layout);

  const chosen = useMemo((): Labelled[] => {
    const ids = (params.get("items") ?? "").split(",");
    return [
      ...params.getAll("places").map((name) => ({ kind: "place", name }) as const),
      ...ids.flatMap((id) => { const item = items.find((one) => one.id === id); return item ? [{ kind: "item", id, name: item.name, place: item.location } as const] : []; })
    ];
  }, [params, items]);
  const choose = (next: readonly Labelled[]): void => {
    const wanted = new URLSearchParams();
    for (const one of next) if (one.kind === "place") wanted.append("places", one.name);
    const ids = next.flatMap((one) => (one.kind === "item" ? one.id : []));
    if (ids.length) wanted.set("items", ids.join(","));
    setParams(wanted, { replace: true });
  };

  const used = Math.min(perPage(layout) - 1, Math.max(0, Math.floor(readNumber(skip, "pcs") ?? 0)));
  const sheets = sheetsOf(chosen, layout, used);
  // Codes that no phone can open are not printed unless somebody asks for them.
  const base = (code ? code === "yes" : address.settled) ? address.base : null;
  const risky = base !== null && chosen.some((one) => codeFor(addressOf(one, base), measures(layout, true).code).risky);
  const printed = chosen.length === 0 ? "Print" : `Print ${say.plural(chosen.length, "label")}`;
  return (
    <main className={css.labels}>
      <Page wide title="Labels" back={{ href: "/stock", label: "Stock" }} actions={<Button look="main" icon={<Printer aria-hidden />} disabled={chosen.length === 0} onClick={() => window.print()}>{printed}</Button>}>
        <div className={css.desk}>
          <div className={css.choices}>
            {error && !loaded ? <Problem error={error} onRetry={retry} /> : !loaded ? <Waiting rows={3} /> : <LabelPicker chosen={chosen} items={items} places={places} onChange={choose} />}
            <Select label="Size" value={size} onChange={(event) => setSize(event.target.value)}>
              {GROUPS.map((group) => (
                <optgroup key={group} label={group}>{LAYOUTS.filter((one) => one.group === group).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</optgroup>
              ))}
            </Select>
            {perPage(layout) > 1 && !layout.cut && <TextField label="Stickers already used" inputMode="numeric" value={skip} onChange={(event) => setSkip(event.target.value)} placeholder="None" hint="Counted from the top left of the first sheet." problem={skip.trim() && readNumber(skip, "pcs") === null ? "Use a number" : null} />}
            <Toggle label="A code to scan" hint="Point your phone at the label and it opens here." checked={base !== null} onChange={(on) => {
              const next = on ? "yes" : "no";
              setCode(next);
              remember("code", next);
            }} />
            {base !== null && address.local && chosen.length > 0 && <PhoneAddress {...address} />}
            {risky && <p className={css.warning}><TriangleAlert aria-hidden /><span>The code may be too fine to scan at this size. Choose a larger label.</span></p>}
            {chosen.length > 0 && <p className={css.quiet}>Print at 100% or “actual size”, without margins. The yellow stays on the screen: paper gets black on white.</p>}
          </div>
          <section className={css.preview} aria-label="What will be printed">
            {chosen.length === 0 ? (
              <p style={{ aspectRatio: layout.label.w / layout.label.h }}>Tap a place or find a thing. This is where you see its label.</p>
            ) : (
              <ol data-single={perPage(layout) === 1 || undefined}>
                {sheets.map((sheet, n) => sheet && <Sheet key={n} sheet={sheet} layout={layout} base={base} name={perPage(layout) === 1 ? sheet[0]!.label.name : `Sheet ${n + 1} of ${sheets.length}`} />)}
              </ol>
            )}
          </section>
        </div>
      </Page>
    </main>
  );
}

function PhoneAddress({ known, choice, typed, reachable, pick, type }: ReturnType<typeof useBase>) {
  return (
    <div className={css.address}>
      <p className={css.warning}>
        <TriangleAlert aria-hidden />
        <span>{reachable ? "You opened BenchLedger at an address that only works on this computer. The codes use another one, so your phone can open them." : "The codes would only open on this computer."}</span>
      </p>
      {known.length > 0 && (
        <Select label="The codes open" value={choice} onChange={(event) => pick(event.target.value)} hint={choice === OTHER ? null : "Labels last for years. Pick an address that stays the same."}>
          {known.map((url) => <option key={url} value={url}>{url.replace(/^http:\/\//u, "")}</option>)}
          <option value={OTHER}>Another address</option>
        </Select>
      )}
      {choice === OTHER && (
        <div>
          <TextField label="The address you type on your phone to open BenchLedger" type="url" inputMode="url" value={typed} onChange={(event) => type(event.target.value)} placeholder="http://192.168.1.20:8792" problem={typed.trim() && !reachable ? "Your phone cannot open that." : null} />
          <details>
            <summary>How do I find this?</summary>
            <p>Open BenchLedger on your phone. The address is at the top of the browser. <Link href={`/connect#${OTHER_DEVICES}`}>It is not on my phone yet</Link></p>
          </details>
        </div>
      )}
    </div>
  );
}
