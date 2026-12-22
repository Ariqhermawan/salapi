// A read a screen starts as it mounts, started once and applied once. React's Strict Mode (on in development) runs a
// mount effect, its cleanup and the effect again: a "started" ref alone made the second run return early while the
// first run's cleanup had already dropped the result, so the screen waited forever (Create's "Connecting your Salapi
// wallet…", 17 Dec 2026). Here the request is kept in the ref, and whichever effect run is still mounted applies it.

export type OncePerMount<T> = { promise: Promise<T>; applied: boolean };

/** Call from an effect and return its result as the cleanup. `start` runs once per ref; `apply` runs once, unmounted never. */
export function applyOncePerMount<T>(slot: { current: OncePerMount<T> | null }, start: () => Promise<T>,
  apply: (value: T) => void): () => void {
  if (slot.current?.applied) return () => {};
  const request = slot.current ??= { promise: start(), applied: false };
  let active = true;
  void request.promise.then(value => {
    if (!active || request.applied) return;
    request.applied = true;
    apply(value);
  });
  return () => { active = false; };
}
