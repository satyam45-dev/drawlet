// Wrong passwords per address: MAX_FAILURES within WINDOW_MS lock the address
// until the oldest of them ages out. Unknown addresses count the same, so the
// lock says nothing about which accounts exist.
// ponytail: in-memory and per process like lastMailAt; move to redis if there's more than one instance
export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60_000;
const TRACKED_MAX = 10_000;

const failures = new Map<string, number[]>();

function recent(email: string, now: number): number[] {
  const times = (failures.get(email) ?? []).filter((t) => t > now - WINDOW_MS);
  if (times.length) failures.set(email, times);
  else failures.delete(email);
  return times;
}

// milliseconds until the address may try again; 0 when it may try now
export function lockedFor(email: string, now = Date.now()): number {
  const times = recent(email, now);
  return times.length < MAX_FAILURES ? 0 : times[times.length - MAX_FAILURES]! + WINDOW_MS - now;
}

export function recordFailure(email: string, now = Date.now()): void {
  if (!failures.has(email) && failures.size >= TRACKED_MAX) {
    for (const e of [...failures.keys()]) recent(e, now);
    if (failures.size >= TRACKED_MAX) return; // still full: stop tracking new addresses rather than grow
  }
  failures.set(email, [...recent(email, now), now]);
}

export function clearFailures(email: string): void {
  failures.delete(email);
}
