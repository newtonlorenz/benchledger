/** The ways to hand over files. Dropping and pasting work anywhere on the page. */
import { useEffect, useRef } from "react";
import { Camera, FilePlus2 } from "lucide-react";
import { Button } from "../kit/index.js";

/** A desk has no camera worth pointing at a workpiece, and a phone has nothing to drop. */
export const onTouch = (): boolean => window.matchMedia("(pointer: coarse)").matches;

interface PickButtonsProps {
  look: "main" | "plain";
  /** Some are there already. */
  more?: boolean;
  /** Whoever pressed "Add the file" gets to the files of this device at once, and is not offered the camera first. */
  file?: boolean;
  onFiles: (files: File[]) => void;
}

export function PickButtons({ look, more, file = false, onFiles }: PickButtonsProps) {
  const chooser = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const touch = onTouch();
  const opened = useRef(false);
  useEffect(() => {
    if (!file || opened.current) return;
    opened.current = true;
    // Browsers allow this only right after a press. When they do not, the button does it.
    chooser.current?.click();
  }, [file]);
  const take = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const files = [...(event.target.files ?? [])];
    // So that choosing the same file again counts as a change.
    event.target.value = "";
    if (files.length > 0) onFiles(files);
  };
  const photo = touch && <Button look={file ? "plain" : look} icon={<Camera />} onClick={() => camera.current?.click()}>{more ? "Another photo" : "Take a photo"}</Button>;
  return (
    <>
      {!file && photo}
      <Button look={touch && !file ? "plain" : look} icon={<FilePlus2 />} onClick={() => chooser.current?.click()}>{touch ? "Add a file" : more ? "Add more" : "Add files"}</Button>
      {file && photo}
      <input ref={chooser} type="file" multiple hidden aria-label="Files to add" onChange={take} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Photo to add" onChange={take} />
    </>
  );
}
