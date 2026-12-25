import "../../src/styles.css";
import "./shared/theme";
import { askSent } from "./scene/ask";
import { browser } from "./scene/browser";
import { createChoice } from "./scene/choice";
import { createHer } from "./scene/her";
import { createHermes } from "./scene/hermes";
import { drawHermes, hermesUndrawn, tryAgain } from "./scene/hermes-screen";
import { layout } from "./scene/layout";
import { createQuit } from "./scene/quit";
import { createSearch } from "./scene/search";
import { showTake } from "./scene/take";
import "./shared/pause";
import { runStory } from "./story";
import { say, showSound } from "./voice";

const her = (() => {
  try {
    return createHer();
  } catch {
    return null;
  }
})();
const terminal = createHermes(drawHermes, { retry: tryAgain });
const search = createSearch(browser);
const quit = her ? createQuit({ renderer: her.renderer, box: her.box }) : null;
let close = false;
const relayout = () => {
  const info = her?.layoutInfo() ?? null;
  layout(info ? { ...info, where: close ? "close" : info.where } : null);
};
const choice = createChoice({
  play: { offer: () => browser.offerPlay(), pressed: () => browser.playPressed() },
  quit: quit ?? { offer() {}, withdraw() {}, pressed: () => new Promise<void>(() => {}) },
});
const quitPort = {
  async take() {
    if (!quit) return;
    close = true;
    await quit.take();
    relayout();
  },
  lookUp() {
    quit?.lookUp();
  },
  async giveBack() {
    if (!quit) return;
    await quit.giveBack();
    close = false;
    relayout();
  },
};

addEventListener("resize", () => {
  if (close) {
    quit?.resized();
    relayout();
    return;
  }
  her?.resized();
  relayout();
});
relayout();

void runStory({
  terminal: {
    ask: () => terminal.ask(),
    progress: (share) => terminal.progress(share),
    answered: () => terminal.answered(),
    failed: () => terminal.failed(),
    undrawn: hermesUndrawn,
  },
  her: her && {
    load: (onProgress) => her.load(onProgress),
    enter: () => her.enter(),
    climb: () => her.climb(),
    comeDown: () => her.comeDown(),
    act: (cue) => her.act(cue),
  },
  say: (id, onPhrase) => {
    relayout();
    return say(id, (n) => {
      onPhrase?.(n);
      relayout();
    });
  },
  askSent: () => {
    showSound();
    return askSent(relayout);
  },
  search,
  choice,
  quit: quitPort,
  showTake: () => {
    showTake();
    relayout();
  },
});
