/** The edited character's card as the rows read it, and how an edit writes it. */

import type { Card, PersonaConfig } from "../../../../../config/validators/persona/types";
import type { createAgentSettings } from "../../../../../settings/backend/agent-settings";
import { cardBase, currentCard } from "./card-entry";

/** A card field the user writes as text. */
export type CardTextField =
  | "description"
  | "personality"
  | "scenario"
  | "first_mes"
  | "mes_example"
  | "system_prompt"
  | "post_history_instructions";

export interface CardEdit {
  /** The user's own card, else the default card of the UI language. */
  card: Card;
  /** The user has a card of their own, so there is something to reset. */
  own: boolean;
  /** WebSocket chat is on: the agent brings its own personality and no field of the card is used. */
  locked: boolean;
  update(patch: Partial<Card>): void;
}

export function cardEdit(deps: {
  agentSettings: Pick<ReturnType<typeof createAgentSettings>, "current" | "updateCard">;
  getPersona?: () => PersonaConfig | undefined;
  isWebSocketMode(): boolean;
}): CardEdit {
  const { agentSettings, getPersona } = deps;
  return {
    card: currentCard(agentSettings, getPersona),
    own: agentSettings.current().card !== null,
    locked: deps.isWebSocketMode(),
    update: (patch) => agentSettings.updateCard(patch, cardBase(getPersona)),
  };
}
