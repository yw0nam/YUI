/** Signals from other programs: the switch row that opens Thread turns, the listener port and the URL in place. */

import { useState, useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import {
  type AgentNotifySettingsStore,
  ingressUrl,
} from "../../../../../settings/backend/agent-notify-settings";
import type { ThreadTurnsSettingsStore } from "../../../../../settings/threads/thread-turns-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Row } from "../../../../../ui/controls/row/row";
import { copyText } from "../../../../../ui/copy-text/copy-text";
import { t } from "../../../../../ui/i18n";
import { NumberRow } from "../../sections/number-row/number-row";
import { ThreadTurnsRow } from "./thread-turns-row";

export interface SignalsRowProps {
  log: Logger;
  /** External signals on/off and the listener port. */
  store: AgentNotifySettingsStore;
  threadTurns?: ThreadTurnsSettingsStore;
  boundId: string | null;
}

export function SignalsRow({ log, store, threadTurns, boundId }: SignalsRowProps) {
  const enabled = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  const port = useSyncExternalStore(store.subscribe, () => store.get().port);

  return (
    <DisclosureRow
      label={t("agentNotify.label")}
      switch={{
        checked: enabled,
        onCheckedChange: (next) => {
          store.setEnabled(next);
          log.info("agent_notify_toggle", { enabled: next });
        },
        className: "yui-agentnotify-switch",
      }}
    >
      {threadTurns ? <ThreadTurnsRow store={threadTurns} disabled={!enabled} /> : null}
      <PortRow store={store} port={port} />
      <UrlRow port={port} boundId={boundId} />
    </DisclosureRow>
  );
}

function PortRow({ store, port }: { store: AgentNotifySettingsStore; port: number }) {
  const [changed, setChanged] = useState(false);
  return (
    <NumberRow
      id="yui-agent-port"
      label={t("reactions.port_label")}
      hint={changed ? t("reactions.restart_hint") : undefined}
      min={1024}
      max={65535}
      value={port}
      commit={(typed) => {
        const next = Math.round(typed ?? 0);
        const before = store.get().port;
        store.setPort(next);
        if (store.get().port !== before) setChanged(true);
      }}
    />
  );
}

function UrlRow({ port, boundId }: { port: number; boundId: string | null }) {
  const url = ingressUrl(port, boundId);
  const [copied, setCopied] = useState<string | null>(null);
  const isCopied = copied === url;
  return (
    <Row label={t("reactions.url_label")}>
      <code id="yui-ingress-url" className="yui-quick__ingress-url">
        {url}
      </code>
      <Button
        variant="link"
        size="sm"
        className={isCopied ? "is-copied" : undefined}
        onClick={async () => {
          const ok = await copyText(url);
          setCopied(ok ? url : null);
        }}
      >
        {t(isCopied ? "reactions.url_copied" : "reactions.url_copy")}
      </Button>
    </Row>
  );
}
