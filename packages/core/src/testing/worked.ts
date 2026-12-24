/** How long this process has been working, in milliseconds. A clock would also count the time a busy computer gives to others. */
export function worked(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}
