/** Fetches the geometry of one file, with progress for the large ones. */
import { useEffect, useState } from "react";
import { decodeMesh } from "@benchledger/core/contract/mesh";
import type { MeshDocument } from "@benchledger/core/contract/mesh";
import { fileUrl } from "../api/client.js";

export interface Loading {
  mesh: MeshDocument | null;
  /** From 0 to 1, or null when the size is not known. */
  share: number | null;
  failed: boolean;
}

const BEGIN: Loading = { mesh: null, share: null, failed: false };

/** Without a file there is nothing to fetch. */
export function useMesh(fileId: string | null): Loading {
  const [{ of, ...state }, setState] = useState<Loading & { of: string | null }>({ of: fileId, ...BEGIN });
  useEffect(() => {
    if (!fileId) return undefined;
    const stop = new AbortController();
    setState({ of: fileId, ...BEGIN });
    // Not kept with the other answers: those are fetched again after every change, and this can be tens of megabytes.
    readWithProgress(fileUrl(fileId, "mesh"), stop.signal, (share) => setState((last) => ({ ...last, share })))
      .then((bytes) => setState({ of: fileId, mesh: decodeMesh(bytes), share: 1, failed: false }))
      .catch(() => stop.signal.aborted || setState({ of: fileId, ...BEGIN, failed: true }));
    return () => stop.abort();
  }, [fileId]);
  // What is in hand may still be the file before.
  return of === fileId ? state : BEGIN;
}

async function readWithProgress(address: string, signal: AbortSignal, onShare: (share: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(address, { credentials: "same-origin", signal });
  if (!response.ok) throw new Error(`No geometry (${response.status})`);
  const total = Number(response.headers.get("content-length"));
  if (!response.body || !total) return response.arrayBuffer();
  const chunks: BlobPart[] = [];
  let got = 0;
  for (const reader = response.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onShare(Math.min(1, got / total));
  }
  return new Blob(chunks).arrayBuffer();
}
