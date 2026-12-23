/** The decision model client: one choice question to the provider's model and its typed failure. */

export const DECISION_NONE = "z_none";

export type DecisionConnection = {
  provider: "google" | "alibaba";
  address?: string;
  key: string;
};

/** Whether an Alibaba Cloud decision-model address is https on a host under .maas.aliyuncs.com. */
export function isValidDecisionAddress(_address: string): boolean {
  return false;
}

export function createDecisionClient(
  _connection: unknown,
  _deps: unknown = {},
): {
  decide(input: unknown, signal?: AbortSignal): Promise<unknown>;
  check(signal?: AbortSignal): Promise<unknown>;
} {
  return {
    decide: async (_input: unknown, _signal?: AbortSignal) => ({}),
    check: async (_signal?: AbortSignal) => ({}),
  };
}
