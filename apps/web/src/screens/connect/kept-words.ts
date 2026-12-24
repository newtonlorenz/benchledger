/**
 * Whoever presses "Copy for an assistant" and then sets one up copies other things on the way, and the sentence is gone.
 * So this tab remembers which project it was about, and the sentence waits at the end, whichever way somebody gets there.
 */
const KEY = "benchledger-for-an-assistant";

export const keepWords = (project: string): void => sessionStorage.setItem(KEY, project);
export const keptWords = (): string | null => sessionStorage.getItem(KEY);
export const dropWords = (): void => sessionStorage.removeItem(KEY);
