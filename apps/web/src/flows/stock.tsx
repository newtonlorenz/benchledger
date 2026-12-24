/** Adding stock from anywhere: a list of many things, or one with its details. Also edits one that exists. */
import { useState } from "react";
import { Choice, Dialog } from "../kit/index.js";
import type { FlowComponent } from "./index.js";
import { useStockForm } from "./stock-form.js";
import { useStockList } from "./stock-list.js";
import type { Line } from "./stock-parse.js";
import css from "./stock.module.css";

type Mode = "list" | "one";
const MODES: { value: Mode; label: string }[] = [{ value: "list", label: "Many at once" }, { value: "one", label: "One, with details" }];

const StockFlow: FlowComponent<"stock"> = ({ item, name, kind, onClose }) => {
  const [mode, setMode] = useState<Mode>(item || kind ? "one" : "list");
  const list = useStockList({ name, onClose });
  const [taken, setTaken] = useState<Line | null>(null);
  const form = useStockForm({ item, name: kind ? name : undefined, kind, onSaved: () => taken && list.drop(taken), onClose });
  const way = mode === "list" ? list : form;
  return (
    <Dialog open onClose={onClose} title={item ? `Edit ${item.name}` : kind ? "Add a machine" : "Add stock"} size="wide" actions={way.actions} onSubmit={way.onSubmit} keepOpen={way.keepOpen}>
      <div className={css.flow}>
        {!item && !kind && (
          <Choice
            label="How to add it"
            hideLabel
            value={mode}
            options={MODES}
            onChange={(next) => {
              if (next === "one" && list.first && form.start(list.first)) setTaken(list.first);
              setMode(next);
            }}
          />
        )}
        {way.content}
      </div>
    </Dialog>
  );
};
export default StockFlow;
