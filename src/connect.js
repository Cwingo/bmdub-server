import { setTimeout as delay } from "node:timers/promises";

// The driver reconnects after an established connection drops. Mongoose requires
// us to retry the first connection if Atlas is still starting.
export async function connectInitially({ connect, signal, report, wait = delay }) {
  let backoff = 2000;
  while (!signal.aborted) {
    try {
      await connect();
      return;
    } catch {
      if (signal.aborted) return;
      report(`Database unavailable. Retrying in ${backoff / 1000} seconds. Check Atlas access if this persists.`);
      try {
        await wait(backoff, undefined, { signal });
      } catch (err) {
        if (!signal.aborted) throw err;
      }
      backoff = Math.min(backoff * 2, 30000);
    }
  }
}
