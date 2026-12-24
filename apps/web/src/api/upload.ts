/** Sends files with progress. */
import type { BenchFile } from "@benchledger/core/contract";
import { ApiError } from "./client.js";
import { signature } from "./me.js";

export interface UploadPlace {
  project?: string;
  /** Null when the file counts for every version. */
  version?: string | null;
  item?: string;
  run?: string;
  note?: string;
  cover?: boolean;
  /** One more picture, never a new edition of one with the same name. */
  another?: boolean;
}

export function upload(file: File, place: UploadPlace, onProgress?: (share: number) => void): Promise<BenchFile> {
  const query = new URLSearchParams({ name: file.name });
  for (const [key, value] of Object.entries(place)) if (value || value === null) query.set(key, value === true ? "1" : (value ?? ""));
  return new Promise((resolve, reject) => {
    // fetch cannot report upload progress yet.
    const request = new XMLHttpRequest();
    request.open("PUT", `/api/files?${query}`);
    for (const [name, value] of Object.entries({ "X-BenchLedger": "1", ...signature() })) request.setRequestHeader(name, value);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.upload.onprogress = (event) => event.lengthComputable && onProgress?.(event.loaded / event.total);
    request.onerror = () => reject(new ApiError(`${file.name} was not sent. Check your connection and try again.`, "offline", 0));
    request.onload = () => {
      const body = answerIn(request.responseText);
      if (request.status < 300 && body?.result) resolve(body.result);
      else reject(new ApiError(body?.error?.message ?? (request.status === 413 ? `${file.name} is too big to send this way.` : `${file.name} was not saved. Try again.`), body?.error?.code ?? "internal", request.status));
    };
    request.send(file);
  });
}

/** A photo is always one more picture. Phones call every one of them image.jpg, and the second must not take the place of the first. */
export const uploadPhoto = (file: File, place: UploadPlace, onProgress?: (share: number) => void): Promise<BenchFile> => upload(file, { ...place, another: true }, onProgress);

/** Something between here and the workshop may answer with a page of its own. That is no answer. */
function answerIn(text: string): { result?: BenchFile; error?: { code: string; message: string } } | null {
  try {
    return JSON.parse(text) as ReturnType<typeof answerIn>;
  } catch {
    return null;
  }
}
