export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Randomised so the account does not send on a machine-perfect interval. */
export function jitteredDelay(minMs: number, maxMs: number): number {
  if (maxMs <= minMs) return minMs;
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

/**
 * Sleeps in short steps so a long FloodWait can still be interrupted by a pause.
 * Returns false if it aborted early.
 */
export async function interruptibleSleep(
  ms: number,
  shouldAbort: () => boolean,
  pollMs = 1000,
): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (shouldAbort()) return false;
    await sleep(Math.min(pollMs, deadline - Date.now()));
  }
  return true;
}
