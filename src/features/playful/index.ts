// The playful slice: what app/ and windows/ use.

export {
  type ControlReactionsDeps,
  createControlReactions,
} from "./dispatcher/control-reactions";
export {
  attitudeFromRelations,
  type ControlReactionKind,
  createPlayfulGate,
  evaluatePlayfulGate,
  type PlayfulGate,
  type PlayfulGateDeps,
  type PlayfulGateInput,
  type ResistibleAction,
} from "./dispatcher/playful-gate";
