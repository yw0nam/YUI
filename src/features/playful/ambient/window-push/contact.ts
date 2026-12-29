/** The contact frame: whether the user has the window, and the slide it starts when they do not. */

import type { PushTargetWindow } from "./find-target";
import { type SlideResult, slideWindow } from "./slide";

export interface ContactOutcome {
  /** Why the window stayed at contact, or null when it may move. */
  stillReason: string | null;
  /** The slide once started, or null. */
  slide: Promise<SlideResult> | null;
}

/** Why the window stays at contact, or null when she may slide it: the user has it. */
async function contactBlock(
  target: PushTargetWindow,
  idle: boolean,
  primaryButtonDown: () => Promise<boolean>,
): Promise<string | null> {
  const [focused, fullscreen, button] = await Promise.all([
    idle ? target.isFocused() : Promise.resolve(false),
    target.isFullscreen(),
    primaryButtonDown(),
  ]);
  if (focused) return "focused";
  if (fullscreen) return "fullscreen";
  if (button) return "button";
  return null;
}

export async function contactAt(args: {
  target: PushTargetWindow;
  idle: boolean;
  primaryButtonDown(): Promise<boolean>;
  /** The x the slide ends at, as a travel from the window's real starting x. */
  travel: number;
  now(): number;
  abort: AbortController;
  onTick(cb: () => void): () => void;
}): Promise<ContactOutcome> {
  const { target, idle, primaryButtonDown, travel, now, abort, onTick } = args;
  const { signal } = abort;
  if (signal.aborted) return { stillReason: null, slide: null };
  let blocked: string | null;
  try {
    blocked = await contactBlock(target, idle, primaryButtonDown);
  } catch {
    // The target closed before the contact.
    abort.abort("target_gone");
    return { stillReason: null, slide: null };
  }
  if (blocked !== null) return { stillReason: blocked, slide: null };
  if (signal.aborted) return { stillReason: null, slide: null };
  return {
    stillReason: null,
    slide: slideWindow({
      window: target,
      travel,
      now,
      buttonDown: primaryButtonDown,
      signal,
      onTick,
    }),
  };
}
