/** Where a command writes and reads, so commands can be tested without a terminal. */
import { createInterface } from "node:readline";

export interface Io {
  /** Results. A script can rely on what is written here. */
  out(text: string): void;
  /** Progress and explanations. */
  note(text: string): void;
  /** Asks for something without showing what is typed. Reads one line when there is no terminal. */
  askSecret(question: string): Promise<string>;
}

/** Something the person can put right. Shown without a stack trace. */
export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

export const terminal: Io = {
  out: (text) => process.stdout.write(`${text}\n`),
  note: (text) => process.stderr.write(`${text}\n`),
  askSecret
};

let pipedLines: AsyncIterator<string> | undefined;

async function askSecret(question: string): Promise<string> {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) {
    // One reader for all questions, or the first would swallow the answers to the rest.
    pipedLines ??= createInterface({ input: stdin })[Symbol.asyncIterator]();
    const { value, done } = await pipedLines.next();
    return done ? "" : value;
  }
  stderr.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  try {
    return await new Promise<string>((resolve, reject) => {
      let typed = "";
      const onData = (chunk: string): void => {
        for (const key of chunk) {
          if (key === "\r" || key === "\n") {
            stdin.off("data", onData);
            resolve(typed);
            return;
          }
          if (key === "\u0003") {
            stdin.off("data", onData);
            reject(new CliError("Stopped. Nothing was changed."));
            return;
          }
          if (key === "\u007f" || key === "\b") typed = [...typed].slice(0, -1).join("");
          else if (key >= " ") typed += key;
        }
      };
      stdin.on("data", onData);
      stdin.resume();
    });
  } finally {
    stdin.setRawMode(false);
    stdin.pause();
    stderr.write("\n");
  }
}
