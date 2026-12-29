/** The letters slice: the Letters window, its bridge and the pet window wiring. */

export { pushLetterThrown } from "./dispatcher/letter-thrown";
export {
  createLettersBridge,
  type LettersBridge,
  type LettersEnter,
  type LettersOp,
} from "./io/bridge/letters-bridge";
export { createLettersWindowController, lettersWindowLabel } from "./io/window/letters-window";
export { createLetterMark } from "./ui/mark/letter-mark";
export { markPlace } from "./ui/mark/mark-place";
export { lettersRectBesidePet } from "./wire/window/letters-placement";
export { wirePetLetters } from "./wire/window/wire-pet-letters";
