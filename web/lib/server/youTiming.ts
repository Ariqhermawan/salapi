import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/*
 * TEMPORARY (17 Dec 2026): how long each step of You's read takes in Production, logged as ONE line of step names and
 * milliseconds since the Server Action started (no account, wallet, cause id or amount), to find what keeps You's
 * first visit ~1.3 s. Read with `vercel logs --query you-timing`. Remove with the fix.
 */

const steps = new AsyncLocalStorage<(step: string, value?: number) => void>();
const bootAt = Date.now();
let runs = 0;

/** Marks `step` once, for the You read this call runs inside; nothing elsewhere (the public organizer page shares readers). */
export function youStep(step: string, value?: number): void { steps.getStore()?.(step, value); }

/** Runs `read` (You's overview: an object of promises) with steps on, and logs them once every part has settled. */
export function timeYouRead<T extends Record<string, Promise<unknown>>>(read: () => T): T {
  const start = performance.now();
  const marks: Record<string, number> = {};
  const instance = { region: process.env.VERCEL_REGION ?? null, warmForS: Math.round((Date.now() - bootAt) / 1000), run: ++runs };
  return steps.run((step, value) => { marks[step] ??= value ?? Math.round(performance.now() - start); }, () => {
    const parts = read();
    void Promise.allSettled(Object.entries(parts).map(([name, part]) => part.then(() => youStep(name), () => youStep(`${name}-failed`))))
      .then(() => console.info(`you-timing ${JSON.stringify({ ...instance, ...marks })}`));
    return parts;
  });
}
