/** The workshop's name, kept on this device so that the sign-in page can say whose door this is. */
const KEY = "benchledger-workshop";

export const rememberName = (name: string): void => localStorage.setItem(KEY, name);

/** The server only gives its name to people who are in, so somebody new sees the address instead. */
export const knownName = (): string => localStorage.getItem(KEY) ?? window.location.host;
