// The YUI account: where its socket listens and the key a client must present, read from `channels.yui`.
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";

export const DEFAULT_ACCOUNT_ID = "default";
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 18647;

export type YuiAccount = {
  accountId: string;
  enabled: boolean;
  configured: boolean;
  host: string;
  port: number;
  key: string;
};

type YuiSection = { host?: unknown; port?: unknown; key?: unknown };

function section(cfg: OpenClawConfig): YuiSection | undefined {
  return (cfg.channels as Record<string, YuiSection | undefined> | undefined)?.yui;
}

export function resolveAccount(cfg: OpenClawConfig, accountId?: string | null): YuiAccount {
  const yui = section(cfg);
  return {
    accountId: accountId ?? DEFAULT_ACCOUNT_ID,
    enabled: true,
    configured: yui !== undefined,
    host: typeof yui?.host === "string" && yui.host ? yui.host : DEFAULT_HOST,
    port: typeof yui?.port === "number" ? yui.port : DEFAULT_PORT,
    key: typeof yui?.key === "string" ? yui.key : "",
  };
}

/** Status-safe facts only: whether a key is set, never the key. */
export function inspectAccount(cfg: OpenClawConfig, accountId?: string | null) {
  const { enabled, configured, host, port, key } = resolveAccount(cfg, accountId);
  return { accountId: accountId ?? DEFAULT_ACCOUNT_ID, enabled, configured, host, port, keyStatus: key ? "set" : "unset" };
}

/** A host only this machine can reach, where a missing key exposes nothing. */
function isLoopback(host: string): boolean {
  return host === "localhost" || host === "::1" || /^127(\.\d{1,3}){3}$/.test(host);
}

/** Why the account must not serve, or undefined: a host beyond loopback needs a key. */
export function refusal(account: YuiAccount): string | undefined {
  if (!account.key && !isLoopback(account.host)) return `yui: refusing to serve ${account.host} without channels.yui.key`;
  return undefined;
}
