import "../../src/styles.css";
import "./shared/theme";
import { askSent } from "./scene/ask";
import { browser } from "./scene/browser";
import { createChoice } from "./scene/choice";
import { createClose } from "./scene/close";
import { createHer } from "./scene/her";
import { createHermes } from "./scene/hermes";
import { drawHermes, hermesUndrawn, tryAgain } from "./scene/hermes-screen";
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
const close = createClose(her);
const terminal = createHermes(drawHermes, { retry: tryAgain });
const search = createSearch(browser);
const choice = createChoice({
  play: { offer: () => browser.offerPlay(), pressed: () => browser.playPressed() },
  quit: close.quit,
});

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
  say,
  askSent: () => {
    showSound();
    return askSent(close.relayout);
  },
  search,
  choice,
  quit: close.port,
  showTake: () => {
    showTake();
    close.relayout();
  },
});
