/** Files that arrive by being dropped on the window or pasted. The screen opened last takes them. */
import { useEffect, useRef, useState } from "react";

const takers: object[] = [];

/** Hands over dropped and pasted files. Returns true while something is being dragged over the page. */
export function useIncomingFiles(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
    const me = {};
    takers.push(me);
    let calm: number | undefined;
    const mine = (event: DragEvent): boolean => takers.at(-1) === me && Boolean(event.dataTransfer?.types.includes("Files"));
    const onDragOver = (event: DragEvent): void => {
      if (!mine(event)) return;
      // Without this the browser would open the file and leave the app.
      event.preventDefault();
      setOver(true);
      // Leaving is reported differently by every browser. Not hearing anything for a moment is reliable.
      window.clearTimeout(calm);
      calm = window.setTimeout(() => setOver(false), 500);
    };
    const onDrop = (event: DragEvent): void => {
      if (!mine(event)) return;
      event.preventDefault();
      setOver(false);
      hand([...(event.dataTransfer?.items ?? [])].filter((item) => !item.webkitGetAsEntry?.()?.isDirectory).flatMap((item) => item.getAsFile() ?? []));
    };
    const onPaste = (event: ClipboardEvent): void => {
      if (takers.at(-1) !== me || !event.clipboardData?.files.length) return;
      event.preventDefault();
      hand([...event.clipboardData.files]);
    };
    const hand = (files: File[]): void => void (files.length > 0 && latest.current(files));
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      takers.splice(takers.indexOf(me), 1);
      window.clearTimeout(calm);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);
  return over;
}

const two = (value: number): string => String(value).padStart(2, "0");

/**
 * Phones call every photo image.jpg and screenshots arrive as image.png. The same name again means a new
 * edition of the same file, so these get a name of their own.
 */
export function withOwnName(file: File, now: Date, taken: ReadonlySet<string>): File {
  const generic = /^(?:image|photo|blob|unnamed)?(?:\.(\w+))?$/iu.exec(file.name);
  if (!generic) return file;
  const ending = generic[1] ?? file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "bin";
  const base = `Photo ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  let name = `${base}.${ending}`;
  for (let count = 2; taken.has(name); count += 1) name = `${base} ${count}.${ending}`;
  return new File([file], name, { type: file.type, lastModified: file.lastModified });
}
