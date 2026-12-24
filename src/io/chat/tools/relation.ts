/** rate_relation: the backend moves this character's relation toward the user or another open preset. */

import { createLogger } from "../../../logger";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { targetLabels } from "../../../settings/relations/relation-targets";
import {
  DELTAS,
  type RelationsStore,
  SET_BY_USER,
  WHY_LENGTH,
} from "../../../settings/relations/relations-store";
import type { ClientTool } from "./client-tools";

const log = createLogger("relation");

const DESCRIPTION =
  "After thanks, kindness, an insult or a rejection, move how you feel about them. " +
  "One small step, warmer or colder, toward the user or another character, once per target per reply.";

/** Turns whose rated targets are kept, so overlapping WebSocket turns stay apart. */
const TURNS_KEPT = 8;

export function createRateRelationTool(deps: {
  store: Pick<RelationsStore, "rate">;
  /** The other open presets, read when a call runs. */
  targets: () => PresetEntry[];
  now?: () => number;
  /** The Relations switch, read when a call runs. */
  enabled?: () => boolean;
}): ClientTool {
  const now = deps.now ?? Date.now;
  const enabled = deps.enabled ?? (() => true);
  const rated = new Map<string, Set<string>>();

  /** Label to target id; the bare `user` is always the human. */
  const labels = (): Map<string, string> =>
    new Map([["user", "user"], ...targetLabels(deps.targets())]);

  return {
    name: "rate_relation",
    definition: {
      type: "function" as const,
      function: {
        name: "rate_relation",
        description: DESCRIPTION,
        parameters: {
          type: "object" as const,
          properties: {
            toward: {
              type: "string",
              description: "user, or a name from the open characters: line.",
            },
            delta: {
              type: "integer",
              enum: [...DELTAS],
              description: "above 0 is warmer, below 0 is colder",
            },
            why: {
              type: "string",
              maxLength: WHY_LENGTH,
              description: "the reason, shown to the user in the settings",
            },
          },
          additionalProperties: false as const,
          required: ["toward", "delta", "why"],
        },
      },
    },
    execute: async (args, _signal, call) => {
      if (!enabled()) return "error: relations are off";
      const { toward, delta, why } = args;
      const id = typeof toward === "string" ? labels().get(toward) : undefined;
      if (id === undefined) return "error: unknown target";
      if (typeof delta !== "number" || !DELTAS.includes(delta)) return "error: invalid field delta";
      if (typeof why !== "string") return "error: invalid field why";
      if (why.trim() === SET_BY_USER) return "error: reserved reason";
      const key = call?.turnId ?? "";
      const turn = rated.get(key) ?? new Set<string>();
      if (turn.has(id)) return `ignored: already rated ${toward} this turn`;
      const { attitude, applied, clamped } = deps.store.rate(id, delta, why, now());
      turn.add(id);
      rated.delete(key);
      rated.set(key, turn);
      if (rated.size > TURNS_KEPT) rated.delete(rated.keys().next().value as string);
      log.info("relation_rated", {
        target: id,
        delta: Math.sign(delta) * applied,
        attitude,
        clamped,
      });
      return clamped ? `clamped: ${attitude}` : attitude;
    },
    waitMs: 2000,
    switch: { id: "relations", on: enabled },
    panel: "none",
  };
}
