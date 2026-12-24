/** When an order comes. Shops say "Monday", so that is how it is chosen. */
import { useState } from "react";
import { Select, TextField, say } from "../kit/index.js";
import { dayOf } from "./order-dates.js";

const ANOTHER = "another";
const AHEAD = [0, 1, 2, 3, 4, 5, 6];
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short" });

/** "Today", "Tomorrow" and then "Monday 28 Dec". */
function daysAhead(now: Date): [day: string, said: string][] {
  return AHEAD.map((days) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return [dayOf(date), ["Today", "Tomorrow"][days] ?? weekday.format(date)];
  });
}

export function Arrives({ value, onChange }: { value: string; onChange: (event: { target: { value: string } }) => void }) {
  const [other, setOther] = useState(false);
  if (other) return <TextField label="Arrives" type="date" autoFocus value={value} onChange={onChange} />;
  const days = daysAhead(new Date());
  return (
    <Select label="Arrives" value={value} onChange={(event) => (event.target.value === ANOTHER ? setOther(true) : onChange(event))}>
      <option value="">No date yet</option>
      {value && !days.some(([day]) => day === value) && <option value={value}>{say.day(value)}</option>}
      {days.map(([day, said]) => <option key={day} value={day}>{said}</option>)}
      <option value={ANOTHER}>Another day</option>
    </Select>
  );
}
