/** Answering what is still to decide about a part. A question that names two things gets a button for each. */
import { useState } from "react";
import { choicesIn } from "@benchledger/core/words";
import { Button, TextField } from "../../kit/index.js";

export interface DecideProps {
  /** What it is about: "Shade". */
  name: string;
  question: string | null;
  busy: boolean;
  /** The cursor starts in the field, if there is one. */
  focus?: boolean;
  /** Somebody asked to answer in words. */
  inWords?: boolean;
  onSave: (answer: string) => void;
  /** How the place this stands in lays out a field with its button, and a row of buttons. */
  looks: { form: string | undefined; buttons: string | undefined; field?: string | undefined };
}

export function Decide({ name, question, busy, focus = false, inWords = false, onSave, looks }: DecideProps) {
  const choices = question === null ? null : choicesIn(question);
  const [writing, setWriting] = useState(inWords);
  const [words, setWords] = useState("");
  const asked = question === null ? name : `${name}: ${question}`;
  if (choices && !writing) {
    return (
      <div className={looks.buttons} role="group" aria-label={asked} data-choices>
        {choices.map((choice) => <Button key={choice} busy={busy} onClick={() => onSave(choice)}>{choice}</Button>)}
        <Button look="quiet" onClick={() => setWriting(true)}>Something else</Button>
      </div>
    );
  }
  return (
    <form
      className={looks.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (words.trim() && !busy) onSave(words.trim());
      }}
    >
      <TextField label={asked} hideLabel placeholder="Your answer" value={words} onChange={(event) => setWords(event.target.value)} className={looks.field} autoFocus={focus || writing} />
      <Button type="submit" look={words.trim() ? "main" : "plain"} busy={busy} disabled={!words.trim()}>Save</Button>
    </form>
  );
}
