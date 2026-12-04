// A fake of the OpenClaw SDK's gateway boundary: a GatewayClient that answers `question.get` and `question.resolve` from a table the test sets.
export type RecordedCall = { method: string; params: Record<string, unknown> };
export type QuestionDelivery = {
  questionId: string;
  deliveryId: string;
  finalize: (statusLine: string) => void | Promise<void>;
};

export const questionGateway = {
  records: new Map<string, unknown>(),
  calls: [] as RecordedCall[],
  deliveries: [] as QuestionDelivery[],
  /** The test's effect inside `question.resolve`, awaited before the call returns. */
  onResolve: undefined as undefined | ((params: Record<string, unknown>) => unknown),
  /** When set, `question.get` waits for it before answering. */
  holdGet: undefined as undefined | Promise<unknown>,
  reset(): void {
    this.records.clear();
    this.calls.length = 0;
    this.deliveries.length = 0;
    this.onResolve = undefined;
    this.holdGet = undefined;
  },
  /** Ends a question record, as the SDK does for a registered channel delivery. */
  deliver(questionId: string, statusLine: string): void {
    const delivery = this.deliveries.find((d) => d.questionId === questionId);
    if (delivery) void delivery.finalize(statusLine);
  },
};

export class FakeGatewayClient {
  constructor(public readonly options: Record<string, unknown>) {}
  start(): void {
    (this.options.onHelloOk as ((hello: FakeGatewayClient) => void) | undefined)?.(this);
  }
  stop(): void {}
  async stopAndWait(): Promise<void> {}
  get connected(): boolean {
    return true;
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
      if (questionGateway.onResolve) await questionGateway.onResolve(params);
      return true;
    }
    throw new Error(`unexpected gateway method ${method}`);
  }
}
