/** What every assistant is told before it starts, with lines to begin from. */
import { useRef } from "react";
import { Plus } from "lucide-react";
import { Button, TextArea } from "../../kit/index.js";
import css from "./about.module.css";

/** Where a link to "/settings#about-this-workshop" leads. */
export const ABOUT = "about-this-workshop";

/** Each one is a whole line somebody could keep as it is. Added only when asked for, because an untrue rule is worse than none. */
export const STARTERS = [
  { label: "Units", line: "Units: metric. Lengths in mm, weights in g." },
  { label: "Materials", line: "Materials: PETG for parts that have to work, PLA for looks." },
  { label: "Joining", line: "Joining: M3 screws into heat-set inserts. No glue where it has to open again." },
  { label: "Printing", line: "Printing: turn the part so that it needs no supports, if at all possible." },
  { label: "Safety", line: "Safety: never start a machine or order anything. I check anything with mains voltage myself." },
  { label: "Answers", line: "Answers: keep them short, and ask before changing something that already fits." }
] as const;

export const withLine = (text: string, line: string): string => (text.trim() ? `${text.trimEnd()}\n${line}` : line);

export function AboutField({ value, onChange, onBlur }: { value: string; onChange: (value: string) => void; onBlur: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const left = STARTERS.filter((starter) => !value.toLowerCase().includes(`${starter.label.toLowerCase()}:`));
  const add = (line: string): void => {
    onChange(withLine(value, line));
    // Straight to the new line, ready to be made true.
    requestAnimationFrame(() => {
      const area = field.current;
      if (!area) return;
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
      area.scrollTop = area.scrollHeight;
    });
  };
  return (
    <div className={css.about}>
      <TextArea
        ref={field} label="About this workshop" hideLabel rows={7} maxLength={20_000} value={value} onChange={(event) => onChange(event.target.value)} onBlur={onBlur}
        placeholder={"What would you tell a new helper on their first day?\nUnits, machines and their quirks, what you like to use, what to be careful with."}
      />
      {left.length > 0 && (
        <div className={css.starters} role="group" aria-label="Lines to start from">
          <span>{value.trim() ? "Add" : "Start with"} a line about</span>
          {left.map((starter) => <Button key={starter.label} size="small" icon={<Plus aria-hidden />} title={starter.line} onClick={() => add(starter.line)}>{starter.label}</Button>)}
        </div>
      )}
    </div>
  );
}
