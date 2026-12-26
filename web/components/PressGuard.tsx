"use client";

// Every button that sends what a review showed lies in one of these (lint: salapi/unguarded-confirm). In a file of its own, so
// a cause page does not download the wallet's parts for it.
import { useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent, type MouseEvent, type RefObject, type SyntheticEvent } from "react";

/** From when a press counts on something that was just shown: time to see that another button is under the finger now. */
const READY_MS = 700;
/**
 * A button that approves often lies where the last one was, so a second or impatient tap would approve what nobody has read.
 * On the element that holds it, only a press that began READY_MS after this `step` was shown does anything; one too soon
 * starts that wait again. `close` is a button a finger may use at once: closing approves nothing.
 * `data-ready` on the element says it (nothing is drawn differently, so nothing renders again), and the time of the press
 * itself is compared too: a page that hangs hears of an early tap late.
 */
export function usePressGuard(node: RefObject<HTMLElement | null>, on: boolean, step: string, close?: RefObject<HTMLElement | null>) {
  /** Whether the press going on began in time; null between presses. */
  const press = useRef<boolean | null>(null), timer = useRef(0), since = useRef(0);
  const wait = (open: boolean) => {
    window.clearTimeout(timer.current);
    node.current?.removeAttribute("data-ready");
    since.current = performance.now();
    if (open) timer.current = window.setTimeout(() => node.current?.setAttribute("data-ready", ""), READY_MS);
  };
  // A timer may run a hair early. A press that seems to be over 10 s old comes from a browser whose event clock is off.
  const ready = (event: SyntheticEvent) => !!node.current?.hasAttribute("data-ready")
    && (event.timeStamp - since.current > READY_MS - 50 || performance.now() - event.timeStamp > 10_000);
  const begin = (event: SyntheticEvent) => { press.current = ready(event); if (!press.current) wait(on); };
  useLayoutEffect(() => {
    if (press.current !== null) press.current = on ? false : null;
    wait(on);
    return () => wait(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only what is shown starts the wait
  }, [on, step]);
  return {
    onPointerDownCapture: begin,
    onPointerCancelCapture: () => { press.current = null; },
    // A key held down since before this was shown repeats in it.
    onKeyDownCapture: (event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { if (event.repeat) press.current ??= false; else begin(event); } },
    onClickCapture: (event: MouseEvent) => {
      // A screen reader clicks without a press.
      const counts = press.current ?? ready(event);
      press.current = null;
      if (counts || event.detail > 0 && close?.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/** The same guard for a screen's own panel. `on` is false while a sheet lies over it: a sheet that slides away lets the next
 *  tap through, and one more tap on its last button would approve what is under it. */
export function Guarded({ on = true, step = "", ...div }: { on?: boolean; step?: string } & ComponentProps<"div">) {
  const node = useRef<HTMLDivElement>(null);
  return <div {...div} {...usePressGuard(node, on, step)} ref={node} />;
}
