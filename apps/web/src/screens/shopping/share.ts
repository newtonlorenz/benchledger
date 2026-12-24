/** Getting the list out of the workshop, into another app on a phone. Elsewhere it is copied. */

/** Desktop browsers have a share sheet too, but there a copy is what people want. */
export const canShare = (): boolean => typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;

/** False when the person closed the sheet, which is not a problem worth mentioning. */
export async function shareText(title: string, text: string): Promise<boolean> {
  try {
    // The no-break spaces are for the screen, not for somebody's messages.
    await navigator.share({ title, text: text.replaceAll("\u00a0", " ") });
    return true;
  } catch (error) {
    if ((error as Error).name === "AbortError") return false;
    throw error;
  }
}
