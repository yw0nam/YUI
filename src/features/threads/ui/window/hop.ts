/** The Threads panel's hop when a Thread reaction raises the window: a lift inside its transparent inset, a dip, and a settle. */

import { prefersReducedMotion } from "../../../../ambient/liveliness/tier1";
import { THREADS_PANEL_INSET_PX } from "../../../../io/window/geometry/threads-position";
import { cancelBounce, run } from "./grow";

const HOP_MS = 480;

export async function hop(panel: HTMLElement): Promise<void> {
  if (prefersReducedMotion() || typeof panel.animate !== "function") {
    cancelBounce(panel, { recover: false });
    return;
  }
  // A jelly still running would fight the hop; the hop starts from where it left the panel and
  // replays that matrix about the jelly's own origin, which clears once the hop settles.
  const sampled = cancelBounce(panel, { recover: false, keepOrigin: true });
  const handle = run(
    panel,
    [
      { transform: sampled ?? "translateY(0px)" },
      { transform: `translateY(-${THREADS_PANEL_INSET_PX}px)`, offset: 0.35 },
      { transform: "translateY(3px)", offset: 0.7 },
      { transform: "translateY(0px)" },
    ],
    HOP_MS,
    "ease-out",
  );
  await handle.done;
  // The end frame is the panel at rest; cancelling drops the held fill.
  handle.cancel();
  panel.style.transformOrigin = "";
}
