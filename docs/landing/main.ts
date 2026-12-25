import "../../src/styles.css";
import "./shared/theme";
import { askSent } from "./scene/ask";
import { createGuide } from "./scene/guide";
import { createHer } from "./scene/her";
import { layout } from "./scene/layout";
import "./shared/pause";
import { showTake } from "./scene/take";
import { onTerminalMoved, placeTerminal, slideTerminal } from "./scene/terminal";
import { terminal } from "./scene/transcript";
import { work } from "./scene/work";
import { runStory } from "./story";
import { say, showSound } from "./voice";

placeTerminal();
layout();
const her = (() => {
  try {
    return createHer();
  } catch {
    return null;
  }
})();
if (her) {
  onTerminalMoved(() => {
    her.terminalMoved();
    layout();
  });
  addEventListener("resize", () => {
    placeTerminal();
    her.resized();
    layout();
  });
}

void runStory({
  terminal,
  her: her && {
    load: her.load,
    enter: her.enter,
    seated: her.seated,
    work: () => work(her.renderer),
    say: (line) => {
      her.smile();
      return say(line);
    },
  },
  guide: her ? createGuide({ waist: her.waist, seat: her.seat, slideTerminal }) : { show() {} },
  ask: {
    sent: (line) => {
      showSound();
      return askSent(line);
    },
  },
  take: { show: showTake },
});
