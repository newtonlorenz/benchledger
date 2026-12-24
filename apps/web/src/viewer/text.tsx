/** Notes, code and tables, read here instead of downloaded. */
import { useState } from "react";
import { Download } from "lucide-react";
import type { BenchFile } from "@benchledger/core/contract";
import { fileUrl } from "../api/client.js";
import { useOp } from "../api/hooks.js";
import { Button, ButtonLink, Choice, Markdown, Problem, Waiting, cx, say } from "../kit/index.js";
import css from "./text.module.css";
import { readTable } from "./csv.js";
import { extensionOf } from "./facts.js";
import { Plain } from "./plain.js";

/** Plenty for a note or a sketch. Logs and long programs ask before showing more. */
const FIRST = 40_000;
const MOST = 200_000;

const NICE: Record<string, string> = { md: "Page", markdown: "Page", csv: "Table", tsv: "Table" };

export function Text({ file }: { file: BenchFile }) {
  const [limit, setLimit] = useState(FIRST);
  const [plain, setPlain] = useState(false);
  const { data, error, refetch, isFetching } = useOp("read_file", { file: file.id, maxChars: limit, image: false });
  if (!data) return <div className={css.text}>{error ? <Problem error={error} onRetry={() => void refetch()} /> : <Waiting rows={8} height="1.2rem" />}</div>;
  if (data.text === null) return <Plain file={file} />;
  const nice = NICE[extensionOf(file.name)];
  return (
    <div className={css.text}>
      {nice && <Choice label="Show it as" hideLabel className={css.way} value={plain ? "plain" : "nice"} onChange={(value) => setPlain(value === "plain")} options={[{ value: "nice", label: nice }, { value: "plain", label: "As typed" }]} />}
      {/* Focusable, so it can be scrolled with the keyboard. */}
      <div className={css.scroll} role="region" tabIndex={0} aria-label={`Contents of ${file.name}`}>
        {!data.text.trim() ? <p>This file is empty.</p> : !nice || plain ? <pre className={cx(file.kind === "document" && css.wrap)}>{data.text}</pre> : nice === "Table" ? <Table text={data.text} /> : <Markdown className={css.page}>{data.text}</Markdown>}
        {data.truncated && (
          <div className={css.more}>
            <p>{say.plural(data.text.split("\n").length, "line")} shown{file.meta.text ? ` of ${file.meta.text.lines}` : ""}.</p>
            {limit < MOST ? <Button busy={isFetching} onClick={() => setLimit(MOST)}>Show more</Button> : <ButtonLink href={fileUrl(file.id, "content")} download={file.name} icon={<Download />}>Download the rest</ButtonLink>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Rows past this are easier to read in a spreadsheet. */
const MOST_ROWS = 500;

function Table({ text }: { text: string }) {
  const [head = [], ...rows] = readTable(text);
  return (
    <>
      <table>
        <thead><tr>{head.map((cell, at) => <th key={at} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{rows.slice(0, MOST_ROWS).map((row, at) => <tr key={at}>{head.map((_, column) => <td key={column}>{row[column]}</td>)}</tr>)}</tbody>
      </table>
      {rows.length > MOST_ROWS && <p className={css.more}>{rows.length - MOST_ROWS} more rows. Download the file to see them.</p>}
    </>
  );
}
