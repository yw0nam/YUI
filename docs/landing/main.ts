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
import { say } from "./voice";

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
  terminal: { ...terminal, undrawn: hermesUndrawn },
  her,
  say,
  askSent,
  search,
  choice,
  quit: close.port,
  showTake,
});
