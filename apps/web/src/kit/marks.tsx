/** The small marks that carry meaning: tape labels, codes, states, people, colours. */
import type { ReactNode } from "react";
import { AlertTriangle, Bot, Check, CircleDashed, CircleHelp, Hammer, HelpCircle, ShoppingCart, Truck, X } from "lucide-react";
import type { Actor, NeedState, Outcome, PartCounts, StockStatus, Verdict, VersionBrief } from "@benchledger/core/contract";
import { isMe, useMe } from "../api/me.js";
import { cx } from "./cx.js";
import css from "./marks.module.css";
import { NEED, OUTCOME, STOCK, VERDICT, ago, fullDate, plural } from "./words.js";

/** A strip of label tape: where something lives. Looks like the label you can print for it. */
export function Tape({ children, size = "normal" }: { children: ReactNode; size?: "small" | "normal" | "large" }) {
  return <span className={cx(css.tape, size === "small" && css.tapeSmall, size === "large" && css.tapeLarge)}>{children}</span>;
}

/** A code such as I-12: what to say to an assistant, or write on a label. */
export const Code = ({ children }: { children: string }) => <span className={css.code}>{children}</span>;

/** A time in words, with the exact one on hover. */
export const When = ({ at }: { at: string }) => <time dateTime={at} title={fullDate(at)}>{ago(at)}</time>;

const TONE = { good: css.good, fair: css.fair, bad: css.bad, coming: css.coming, you: css.you, make: css.make, plain: css.muted };

function Mark({ tone, icon, children, quiet }: { tone: keyof typeof TONE; icon: ReactNode; children: ReactNode; quiet?: boolean }) {
  return <span className={cx(css.mark, TONE[tone])}>{icon}<span className={quiet ? "visually-hidden" : undefined}>{children}</span></span>;
}

const VERDICTS: Record<Verdict, [keyof typeof TONE, ReactNode]> = { works: ["good", <Check key="i" />], needs_work: ["fair", <AlertTriangle key="i" />], failed: ["bad", <X key="i" />], untested: ["plain", <CircleDashed key="i" />] };
export const VerdictMark = ({ verdict, quiet }: { verdict: Verdict; quiet?: boolean }) => <Mark tone={VERDICTS[verdict][0]} icon={VERDICTS[verdict][1]} {...(quiet ? { quiet } : {})}>{VERDICT[verdict]}</Mark>;

const OUTCOMES: Record<Outcome, [keyof typeof TONE, ReactNode]> = { good: ["good", <Check key="i" />], usable: ["fair", <AlertTriangle key="i" />], failed: ["bad", <X key="i" />] };
export const OutcomeMark = ({ outcome, quiet }: { outcome: Outcome; quiet?: boolean }) => <Mark tone={OUTCOMES[outcome][0]} icon={OUTCOMES[outcome][1]} {...(quiet ? { quiet } : {})}>{OUTCOME[outcome]}</Mark>;

const NEEDS: Record<NeedState, [keyof typeof TONE, ReactNode]> = { have: ["good", <Check key="i" />], check: ["fair", <HelpCircle key="i" />], ordered: ["coming", <Truck key="i" />], make: ["make", <Hammer key="i" />], buy: ["plain", <ShoppingCart key="i" />], decide: ["you", <CircleHelp key="i" />] };
export const NeedMark = ({ state, quiet }: { state: NeedState; quiet?: boolean }) => <Mark tone={NEEDS[state][0]} icon={NEEDS[state][1]} {...(quiet ? { quiet } : {})}>{NEED[state]}</Mark>;

const STOCKS: Record<StockStatus, [keyof typeof TONE, ReactNode]> = { in_stock: ["good", <Check key="i" />], low: ["fair", <AlertTriangle key="i" />], out: ["bad", <X key="i" />], on_order: ["coming", <Truck key="i" />], wanted: ["plain", <ShoppingCart key="i" />], unknown: ["plain", <CircleDashed key="i" />] };
export const StockMark = ({ status, quiet }: { status: StockStatus; quiet?: boolean }) => <Mark tone={STOCKS[status][0]} icon={STOCKS[status][1]} {...(quiet ? { quiet } : {})}>{STOCK[status]}</Mark>;

/** The attempts so far, oldest first, joined like laps on a track. The spine of every project. */
export function Laps({ versions, currentId, shownId, size = "small", onPick }: { versions: readonly VersionBrief[]; /** The version the project is at. */ currentId: string | null; /** The version being looked at, which may be an older one. */ shownId?: string | undefined; size?: "small" | "large"; onPick?: (id: string) => void }) {
  // Old laps fold away: what matters is where the project is now.
  const shown = size === "small" ? versions.slice(-4) : versions;
  const hidden = versions.length - shown.length;
  return (
    <ol className={cx(css.laps, size === "large" && css.lapsLarge)} aria-label="Versions">
      {hidden > 0 && <li className={css.more}>+{hidden}</li>}
      {shown.map((version) => {
        const inner = (
          <>
            <i className={cx(css.lap, css[`lap_${version.verdict}`])} aria-hidden>{version.verdict === "works" ? <Check /> : version.verdict === "failed" ? <X /> : version.verdict === "needs_work" ? <span /> : null}</i>
            <span className={css.name}>{version.label}</span>
            <span className="visually-hidden">{VERDICT[version.verdict]}{version.id === currentId ? ", current" : ""}</span>
          </>
        );
        const title = `${version.label}: ${VERDICT[version.verdict]}`;
        return (
          <li key={version.id} className={cx(version.id === currentId && css.current, version.id === shownId && css.shown)}>
            {onPick ? <button type="button" onClick={() => onPick(version.id)} title={title} aria-current={version.id === shownId || undefined}>{inner}</button> : <span title={title}>{inner}</span>}
          </li>
        );
      })}
    </ol>
  );
}

const ORDER: readonly NeedState[] = ["have", "make", "check", "ordered", "decide", "buy"];

/** How ready the parts are, as one bar. */
export function PartsBar({ parts, label = true }: { parts: PartCounts; label?: boolean }) {
  if (parts.total === 0) return null;
  const said = ORDER.filter((state) => parts[state]).map((state) => `${parts[state]} ${NEED[state].toLowerCase()}`).join(", ");
  const missing = [parts.buy && `${parts.buy} to buy`, parts.decide && `${parts.decide} to decide`, parts.make && `${parts.make} to make`, parts.check && `${parts.check} to check`, parts.ordered && `${parts.ordered} on the way`].filter(Boolean);
  return (
    <div className={css.parts}>
      <div className={css.bar} role="img" aria-label={`${plural(parts.total, "part")}: ${said}`}>
        {ORDER.map((state) => parts[state] > 0 && <i key={state} className={css[`part_${state}`]} style={{ flexGrow: parts[state] }} />)}
      </div>
      {label && <p aria-hidden>{missing.length ? <><b>{parts.have} of {parts.total}</b> {parts.total === 1 ? "part" : "parts"} ready, {missing.length > 2 ? `${parts.total - parts.have} still open` : missing.join(", ")}</> : parts.total === 1 ? "The one part is ready" : `All ${parts.total} parts ready`}</p>}
    </div>
  );
}

/** A filament or paint colour, as the thing itself: a spool seen from the side. */
export function Spool({ color, size = 28, empty }: { color: string | null; size?: number; empty?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={css.spool}>
      <circle cx="16" cy="16" r="15" fill={empty ? "none" : (color ?? "var(--line-strong)")} stroke="var(--ink)" strokeOpacity={empty ? 0.35 : 0.22} strokeDasharray={empty ? "3 3" : undefined} />
      {!empty && <circle cx="16" cy="16" r="11.5" fill="none" stroke="#fff" strokeOpacity="0.16" />}
      {!empty && <circle cx="16" cy="16" r="8.5" fill="none" stroke="#000" strokeOpacity="0.13" />}
      <circle cx="16" cy="16" r="5" fill="var(--panel)" stroke="var(--ink)" strokeOpacity="0.22" />
    </svg>
  );
}

const HUES: Record<string, number> = { "claude": 28, "codex": 200, "chatgpt": 165, "cursor": 265, "gemini": 230, "copilot": 300 };

/** Each assistant keeps a pale colour of its own, so a feed can be read at a glance. */
export function hueOf(name: string): number {
  const known = Object.entries(HUES).find(([key]) => name.toLowerCase().includes(key));
  if (known) return known[1];
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + letter.charCodeAt(0)) % 360;
  return hash;
}

/** Who did it: you, somebody else here, or one of your assistants. A very long name is cut, unless `whole` says that all of it matters. */
export function Who({ actor, size = "normal", whole }: { actor: Actor; size?: "small" | "normal"; whole?: boolean }) {
  const person = actor.kind === "person";
  const name = isMe(actor, useMe()) ? "You" : actor.name;
  return (
    <span
      className={cx(css.who, person && css.person, size === "small" && css.whoSmall, whole && css.whole)} title={whole ? undefined : name}
      style={person ? undefined : { "--hue": hueOf(actor.name) } as React.CSSProperties}
    >
      {actor.kind === "agent" && <Bot aria-hidden />}
      <span>{name}</span>
    </span>
  );
}
