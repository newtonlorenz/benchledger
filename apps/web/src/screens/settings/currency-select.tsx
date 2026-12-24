import { Select } from "../../kit/index.js";
import { COMMON, currencyName, otherCurrencies } from "./currencies.js";

export function CurrencySelect({ value, hint, onChange }: { value: string; hint?: string; onChange: (code: string) => void }) {
  return (
    <Select label="Currency" hint={hint} value={value} onChange={(event) => onChange(event.target.value)}>
      {COMMON.map((code) => <option key={code} value={code}>{currencyName(code)}</option>)}
      <optgroup label="All others">{otherCurrencies(value).map((code) => <option key={code} value={code}>{currencyName(code)}</option>)}</optgroup>
    </Select>
  );
}
