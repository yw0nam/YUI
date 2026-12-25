import { $ } from "../shared/dom";

type PauseListener = (paused: boolean) => void;

let paused = false;
const listeners = new Set<PauseListener>();

function apply(): void {
  $("stage")?.toggleAttribute("data-paused", paused);
  $("pause")?.setAttribute("aria-pressed", String(paused));
  for (const listener of listeners) listener(paused);
}

export const isPaused = () => paused;

export function setPaused(next: boolean): void {
  if (paused === next) return;
  paused = next;
  apply();
}

export function onPause(listener: PauseListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

$("pause")?.addEventListener("click", () => setPaused(!paused));
$("ask")?.addEventListener("submit", () => setPaused(false));
