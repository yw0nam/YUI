// The playful slice: what app/ and windows/ use.

export {
  type ControlReactionsDeps,
  createControlReactions,
} from "./dispatcher/control-reactions";
export {
  type ControlReactionKind,
  createPlayfulGate,
  evaluatePlayfulEtiquette,
  evaluatePlayfulGate,
  type PlayfulEtiquetteInput,
  type PlayfulGate,
  type PlayfulGateDeps,
  type PlayfulGateInput,
  type ResistibleAction,
} from "./dispatcher/playful-gate";
export {
  createResistedReaction,
  type ResistedReaction,
  type ResistedReactionDeps,
} from "./dispatcher/resisted-reaction";
export { type PlayfulWiring, type WirePlayfulDeps, wirePlayful } from "./wire/wire-playful";
