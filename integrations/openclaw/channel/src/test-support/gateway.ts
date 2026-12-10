// A fake of the OpenClaw SDK's gateway boundary: a GatewayClient that answers questions, and the approval resolve core runs before settling.
export type RecordedCall = { method: string; params: Record<string, unknown> };
export type QuestionDelivery = {
  questionId: string;
  deliveryId: string;
  finalize: (statusLine: string) => void | Promise<void>;
};
type FakeQuestion = {
  questionId: string;
  options?: { label: string; value?: string }[];
  multiSelect?: boolean;
  isOther?: boolean;
  allowEmpty?: boolean;
};
type FakeRecord = { id: string; questions: FakeQuestion[]; status: string };

/** Core's requirePendingEntry and validateAnswers against the record table: the conditions of node_modules/openclaw/dist/question-manager-CBRMNu1H.mjs. */
function refuseResolve(params: Record<string, unknown>): string | undefined {
  const id = String(params.id);
  const record = questionGateway.records.get(id) as FakeRecord | undefined;
  if (!record || typeof record !== "object") return `question '${id}' was not found`;
  if (record.status !== "pending") return `question '${id}' is already ${record.status}`;
  if ("cancel" in params) return undefined;
  const byQuestionId = new Map(record.questions.map((question) => [question.questionId, question]));
  const answers = (params.answers as { answers?: Record<string, string[]> } | undefined)?.answers ?? {};
  const first = Object.keys(answers).find((key) => !byQuestionId.has(key));
  if (first !== undefined) return `question '${first}' is not part of this request`;
  for (const question of record.questions) {
    const entry = Object.hasOwn(answers, question.questionId) ? answers[question.questionId] : undefined;
    if (!entry || entry.length === 0) {
      if (question.allowEmpty) continue;
      return `question '${question.questionId}' requires an answer`;
    }
    if (entry.some((value) => !value.trim())) return `question '${question.questionId}' contains an empty answer`;
    if (!question.multiSelect && entry.length > 1) {
      return `question '${question.questionId}' does not allow multiple answers`;
    }
    const known = (question.options ?? []).map((option) => option.value ?? option.label);
    if (known.length > 0 && !question.isOther && entry.some((value) => !known.includes(value))) {
      return `question '${question.questionId}' contains an unknown option`;
    }
  }
  return undefined;
}

export const questionGateway = {
  records: new Map<string, unknown>(),
  calls: [] as RecordedCall[],
  deliveries: [] as QuestionDelivery[],
  /** The test's effect inside `question.resolve`, awaited before the call returns. */
  onResolve: undefined as undefined | ((params: Record<string, unknown>) => unknown),
  /** When set, `question.get` waits for it before answering. */
  holdGet: undefined as undefined | Promise<unknown>,
  /** When set, registering a delivery finalizes the record at once, as the SDK does for a terminal one. */
  finalizeOnRegister: false,
  clients: [] as FakeGatewayClient[],
  refuseResolve,
  reset(): void {
    this.records.clear();
    this.calls.length = 0;
    this.deliveries.length = 0;
    this.onResolve = undefined;
    this.holdGet = undefined;
    this.finalizeOnRegister = false;
    this.clients.length = 0;
  },
  /** Ends a question record, as the SDK does for a registered channel delivery. */
  deliver(questionId: string, statusLine: string): void {
    const delivery = this.deliveries.find((d) => d.questionId === questionId);
    if (delivery) void delivery.finalize(statusLine);
  },
};

type ApprovalAuthorize = (params: Record<string, unknown>) => Promise<{ authorized: boolean }>;

/** The Gateway's approval.resolve as core runs it: authorize the reviewer, then settle the record. */
export const approvalGateway = {
  calls: [] as Record<string, unknown>[],
  applied: true,
  fail: false,
  /** The pending requests the asks opened, as core's approval registry holds them. */
  pending: new Map<string, Record<string, any>>(),
  /** The channel capability's actor authorization, configured by the YUI harness. */
  authorize: undefined as ApprovalAuthorize | undefined,
  reset(): void {
    this.calls.length = 0;
    this.applied = true;
    this.fail = false;
    this.pending.clear();
  },
  async resolve(params: Record<string, any>): Promise<{ applied: boolean; approval: unknown }> {
    if (!this.authorize) throw new Error("yui: no approval capability configured");
    const request = this.pending.get(String(params.approvalId));
    // Core passes the request to authorization only for a plugin approval.
    const authorized = await this.authorize({
      cfg: params.cfg,
      accountId: params.accountId,
      senderId: params.senderId,
      action: "approve",
      approvalKind: params.approvalKind,
      ...(params.approvalKind === "plugin" && request ? { request } : {}),
    });
    if (!authorized.authorized) throw new Error(`approval not found`);
    this.calls.push(params);
    if (this.fail) throw new Error("gateway went away");
    return { applied: this.applied, approval: {} };
  },
};

export class FakeGatewayClient {
  stopped = false;
  constructor(public readonly options: Record<string, unknown>) {
    questionGateway.clients.push(this);
  }
  start(): void {
    (this.options.onHelloOk as ((hello: FakeGatewayClient) => void) | undefined)?.(this);
  }
  stop(): void {}
  async stopAndWait(): Promise<void> {
    this.stopped = true;
  }
  async request(method: string, params: Record<string, unknown>): Promise<unknown> {
    questionGateway.calls.push({ method, params });
    if (method === "question.get") {
      if (questionGateway.holdGet) await questionGateway.holdGet;
      const record = questionGateway.records.get(String(params.id));
      if (record === undefined) throw new Error(`question ${String(params.id)} was not found`);
      if (record instanceof Error) throw record;
      return { question: record };
    }
    if (method === "question.resolve") {
      const refusal = questionGateway.refuseResolve(params);
      if (refusal) throw new Error(refusal);
      if (questionGateway.onResolve) await questionGateway.onResolve(params);
      return true;
    }
    throw new Error(`unexpected gateway method ${method}`);
  }
}
