/** Keeps the screen on for as long as somebody is building. */
import { useEffect, useState } from "react";

/** False when this browser will let the screen go dark whatever we do. */
export function useAwake(): boolean {
  const [able, setAble] = useState("wakeLock" in navigator);
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let busy = false;
    let left = false;
    const hold = async (event?: Event): Promise<void> => {
      if (busy || left || document.visibilityState !== "visible" || lock?.released === false) return;
      busy = true;
      try {
        lock = await navigator.wakeLock.request("screen");
        if (left) void lock.release();
        else setAble(true);
      } catch {
        // Safari wants a press on the page first. A refusal after one is final: the battery is low, or the owner said no.
        if (event?.type === "click" && !left) setAble(false);
      }
      busy = false;
    };
    void hold();
    // The browser lets go whenever the page is hidden, so it is taken again on the way back.
    document.addEventListener("visibilitychange", hold);
    document.addEventListener("click", hold);
    return () => {
      left = true;
      document.removeEventListener("visibilitychange", hold);
      document.removeEventListener("click", hold);
      void lock?.release();
    };
  }, []);
  return able;
}
