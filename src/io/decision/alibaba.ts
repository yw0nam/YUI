/** Alibaba Cloud's decision model adapter: noul questions with the state object. */

import { joinUrl } from "../../config/server-url";
import {
  type DecisionConnection,
  type DecisionFailure,
  DecisionProviderAdapter,
  type DecisionRequestInput,
  imageBase64,
} from "./decision-provider-adapter";

const PATH = "/compatible-mode/v1/systemone";
const MODEL = "decision-model";
const ADDRESS_SUFFIX = ".maas.aliyuncs.com";

const MAX_QUESTIONS = 16;

/** Whether an Alibaba Cloud decision-model address is https on a host under .maas.aliyuncs.com. */
export function isValidDecisionAddress(address: string): boolean {
  try {
    const url = new URL(address);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.hostname.endsWith(ADDRESS_SUFFIX) &&
      url.hostname.length > ADDRESS_SUFFIX.length
    );
  } catch {
    return false;
  }
}

export class AlibabaDecisionAdapter extends DecisionProviderAdapter {
  readonly maxQuestions = MAX_QUESTIONS;
  readonly imagePerQuestion = true;

  accepts(connection: DecisionConnection): boolean {
    return connection.address !== undefined && isValidDecisionAddress(connection.address);
  }

  request(connection: DecisionConnection, input: DecisionRequestInput) {
    return {
      url: joinUrl(new URL(connection.address ?? "").origin, PATH),
      headers: {
        Authorization: `Bearer ${connection.key}`,
        "Content-Type": "application/json",
      },
      body: {
        model: MODEL,
        state: input.state,
        ...(input.image === undefined ? {} : { image: { data_base64: imageBase64(input.image) } }),
        questions: this.requestQuestions(input.questions),
      },
    };
  }

  failure(status: number, bodyText: string): DecisionFailure {
    if (status === 401) return { kind: "refused" };
    if (status === 429 && bodyText.includes("insufficient_quota")) return { kind: "used_up" };
    return { kind: "unreachable" };
  }

  protected inputTokens(body: Record<string, unknown>): number {
    const usage = body.usage as { input_tokens?: unknown } | undefined;
    return typeof usage?.input_tokens === "number" ? usage.input_tokens : 0;
  }
}
