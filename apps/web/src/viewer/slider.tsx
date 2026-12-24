/** A slider that says its value in words. */
import { useId } from "react";
import css from "./slider.module.css";

export function Slider({ label, value, said, onChange }: { label: string; /** From 0 to 1. */ value: number; /** "38 mm up". */ said: string; onChange: (value: number) => void }) {
  const id = useId();
  return (
    <div className={css.slider}>
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{said}</output>
      <input id={id} type="range" min={0} max={100} step={0.5} value={value * 100} aria-valuetext={said} onChange={(event) => onChange(Number(event.target.value) / 100)} />
    </div>
  );
}
