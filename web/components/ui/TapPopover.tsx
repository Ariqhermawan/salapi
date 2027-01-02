"use client";

import * as Popover from "@radix-ui/react-popover";
import { useState, type ComponentPropsWithRef, type ReactNode } from "react";
import { flushSync } from "react-dom";

/**
 * A menu button and its popover (`children`: the Popover.Portal). Until its first tap it is the plain button alone. Radix's
 * own button and closed menu set state as they mount, and React then finishes everything a new screen starts after its first
 * picture (its reads, its measurements) and draws once more before anyone sees that picture: Home and Donate waited for a menu
 * nobody had opened (2 Jan 2027).
 */
export default function TapPopover({ open, onOpenChange, button: { ref, ...button }, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; button: ComponentPropsWithRef<"button">; children: ReactNode;
}) {
  const [used, setUsed] = useState(false);
  // The first tap puts Radix's button in the plain one's place, focused as that one was, and then opens as every later tap does.
  if (!used) return <button type="button" aria-haspopup="dialog" aria-expanded={false} data-state="closed" {...button}
    onClick={() => { flushSync(() => setUsed(true)); onOpenChange(true); }} />;
  return <Popover.Root open={open} onOpenChange={onOpenChange}><Popover.Trigger ref={ref} autoFocus {...button} />{children}</Popover.Root>;
}
