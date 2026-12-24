/** Shows the Markdown people and assistants write: headings, lists, emphasis, code, links. Never HTML. */
import { Fragment } from "react";
import type { ReactNode } from "react";
import css from "./markdown.module.css";

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)]+)|\b([IPVLGCTRNOF]-\d+)\b/gu;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const [all, code, strong, em, label, href, bare, ref] = match;
    const key = match.index;
    if (code) out.push(<code key={key}>{code.slice(1, -1)}</code>);
    else if (strong) out.push(<strong key={key}>{strong.slice(2, -2)}</strong>);
    else if (em) out.push(<em key={key}>{em.slice(1, -1)}</em>);
    else if (href || bare) out.push(<a key={key} href={href ?? bare} target="_blank" rel="noreferrer noopener">{label ?? bare}</a>);
    // Codes in a note lead to the thing itself.
    else if (ref) out.push(<a key={key} href={`/go/${ref}`} className={css.code}>{ref}</a>);
    last = match.index + all.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const lines = (text: string): ReactNode => text.split("\n").map((line, n) => <Fragment key={n}>{n > 0 && <br />}{inline(line)}</Fragment>);

export function Markdown({ children, className }: { children: string; className?: string }) {
  const blocks: ReactNode[] = [];
  const source = children.replaceAll("\r\n", "\n");
  // Code blocks first, so nothing inside them is read as Markdown.
  source.split(/(^```[^\n]*\n[\s\S]*?^```\s*$)/mu).forEach((chunk, part) => {
    if (chunk.startsWith("```")) {
      blocks.push(<pre key={part}><code>{chunk.replace(/^```[^\n]*\n/u, "").replace(/\n?```\s*$/u, "")}</code></pre>);
      return;
    }
    chunk.split(/\n{2,}|(?<=^#{1,4} [^\n]+)\n|\n(?=#{1,4} )/mu).forEach((block, n) => {
      const key = `${part}-${n}`;
      const text = block.trim();
      if (!text) return;
      const heading = /^(#{1,4}) (.+)$/u.exec(text);
      if (heading) return void blocks.push(<h4 key={key}>{inline(heading[2]!)}</h4>);
      const rows = text.split("\n");
      if (rows.every((row) => /^\s*([-*+]|\d+[.)]) /u.test(row) || /^\s{2,}\S/u.test(row))) {
        const items: string[] = [];
        for (const row of rows) {
          if (/^\s*([-*+]|\d+[.)]) /u.test(row)) items.push(row.replace(/^\s*([-*+]|\d+[.)]) /u, ""));
          else items[items.length - 1] += `\n${row.trim()}`;
        }
        const List = /^\s*\d/u.test(rows[0]!) ? "ol" : "ul";
        return void blocks.push(<List key={key}>{items.map((item, at) => <li key={at}>{lines(item.replace(/^\[[ x]\] /iu, ""))}</li>)}</List>);
      }
      if (rows.every((row) => row.startsWith(">"))) return void blocks.push(<blockquote key={key}>{lines(rows.map((row) => row.replace(/^> ?/u, "")).join("\n"))}</blockquote>);
      if (rows.length > 1 && rows.every((row) => row.trim().startsWith("|"))) {
        const cells = rows.filter((row) => !/^[\s|:-]+$/u.test(row)).map((row) => row.trim().replace(/^\||\|$/gu, "").split("|").map((cell) => cell.trim()));
        const [head, ...body] = cells;
        return void blocks.push(<div key={key} className={css.scroll}><table><thead><tr>{head!.map((cell, at) => <th key={at}>{inline(cell)}</th>)}</tr></thead><tbody>{body.map((row, at) => <tr key={at}>{row.map((cell, col) => <td key={col}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>);
      }
      blocks.push(<p key={key}>{lines(text)}</p>);
    });
  });
  return <div className={`${css.markdown} ${className ?? ""}`}>{blocks}</div>;
}
