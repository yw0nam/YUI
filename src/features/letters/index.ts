/** The letters slice: the Letters window, its bridge and the pet window wiring. */
export {
  createLettersBridge,
  type LettersBridge,
  type LettersEnter,
  type LettersOp,
} from "./io/bridge/letters-bridge";
export { createLettersWindowController, lettersWindowLabel } from "./io/window/letters-window";
export { wirePetLetters } from "./wire/window/wire-pet-letters";
