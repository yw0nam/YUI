// The loopback gateway client that reads and resolves OpenClaw question records, connected on first use.
import { type OpenClawConfig, resolveGatewayPort } from "openclaw/plugin-sdk/core";
import { GatewayClient, resolveGatewayAuth } from "openclaw/plugin-sdk/gateway-runtime";

export type QuestionOption = { label: string; description?: string; value?: string };
export type AskUserQuestion = {
  questionId: string;
  header: string;
  question: string;
  url?: string;
  options: QuestionOption[];
  multiSelect?: boolean;
  isOther?: boolean;
  isSecret?: boolean;
};
export type QuestionRecord = {
  id: string;
  questions: AskUserQuestion[];
  expiresAtMs: number;
  status: string;
};

export const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class QuestionClient {
  private client?: GatewayClient;
  private handshake?: Promise<GatewayClient>;
  private failHandshake?: (error: Error) => void;
  private closed = false;

  constructor(private readonly cfg: OpenClawConfig) {}

  /** The question record; a refused or failed call rejects and the caller decides what that means. */
  async get(id: string): Promise<QuestionRecord> {
    const client = await this.session();
    const result = (await client.request("question.get", { id })) as { question?: QuestionRecord };
    if (!result || typeof result.question !== "object" || result.question === null) {
      throw new Error(`question.get returned no record for ${id}`);
    }
    return result.question;
  }

  async resolve(id: string, answers: Record<string, string[]>, resolvedBy: string): Promise<void> {
    const client = await this.session();
    await client.request("question.resolve", { id, answers: { answers }, resolvedBy });
  }

  async cancel(id: string): Promise<void> {
    const client = await this.session();
    await client.request("question.resolve", { id, cancel: true });
  }

  async close(): Promise<void> {
    this.closed = true;
    const client = this.client;
    this.client = undefined;
    this.handshake = undefined;
    this.failHandshake?.(new Error("question client closed"));
    await client?.stopAndWait().catch(() => client?.stop());
  }

  /** The client once its first hello answered; later calls go straight to it and a failed request tells the truth. */
  private session(): Promise<GatewayClient> {
    if (this.closed) return Promise.reject(new Error("question client closed"));
    if (!this.client) this.connect();
    const handshake = this.handshake;
    if (handshake) return handshake;
    return Promise.resolve(this.client as GatewayClient);
  }

  /** One GatewayClient to this gateway, operator-scoped to the question methods, left to the SDK's own reconnect. */
  private connect(): void {
    const auth = resolveGatewayAuth({ authConfig: this.cfg.gateway?.auth });
    const tls = this.cfg.gateway?.tls?.enabled === true;
    const url = `${tls ? "wss" : "ws"}://127.0.0.1:${resolveGatewayPort(this.cfg)}`;
    let settle: (client: GatewayClient) => void = () => {};
    let fail: (error: Error) => void = () => {};
    this.handshake = new Promise((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    this.failHandshake = fail;
    const client = new GatewayClient({
      url,
      token: auth.token,
      password: auth.password,
      deviceIdentity: null,
      clientName: "gateway-client",
      mode: "backend",
      role: "operator",
      scopes: ["operator.questions"],
      clientDisplayName: "YUI",
      onHelloOk: () => settle(client),
      onConnectError: (error) => {
        this.handshake = undefined;
        fail(error instanceof Error ? error : new Error(message(error)));
      },
    });
    this.client = client;
    client.start();
  }
}
