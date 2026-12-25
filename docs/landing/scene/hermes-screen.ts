import type { HermesState } from "./hermes";

export function drawHermes(state: HermesState): void {
  void state;
}

export function tryAgain(): Promise<void> {
  return new Promise(() => {});
}

export function takeHermesDown(): Promise<void> {
  return Promise.resolve();
}

export function hermesUndrawn(): void {
  document
    .getElementById("term")
    ?.replaceChildren(
      "She could not be drawn. This browser has WebGL turned off. Meet her on github.com/yw0nam/YUI",
    );
}
