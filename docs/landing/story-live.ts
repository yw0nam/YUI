import { readBody, startPeek } from "./character/body";
import { play } from "./character/motion";
import { marks, playTo, readCast } from "./session/cast";
import { say } from "./session/speech";
import { createStory } from "./story";

const story = createStory({
  playback: { marks, playTo, readCast },
  speech: { say },
  rendering: { readBody, startPeek, play },
  reload: () => location.reload(),
});

export const { currentPhase, startSession, startStory } = story;
