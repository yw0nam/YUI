/** The company that picks the moment, and its address and key. */

import { useRef } from "react";
import { DECISION_PROVIDERS } from "../../../../../settings/noticing/decision-key-settings";
import { Segment } from "../../../../../ui/controls/segment/segment";
import { t } from "../../../../../ui/i18n";
import { AddressRow, type AddressRowHandle } from "./address-row";
import { DecisionKeyRow } from "./decision-key-row";
import { PROVIDER_INFO } from "./providers";
import type { DecisionConnectionView } from "./use-decision-connection";

interface ConnectionFieldsProps {
  connection: DecisionConnectionView;
  /** False where the row that holds the fields has their name already. */
  named: boolean;
}

export function ConnectionFields({ connection, named }: ConnectionFieldsProps) {
  const address = useRef<AddressRowHandle>(null);
  const { provider } = connection;
  const { needsAddress } = PROVIDER_INFO[provider];
  return (
    <div className="yui-noticing__fields">
      <div className="yui-stack yui-noticing__who">
        {named ? <span className="yui-row__label">{t("noticing.who_label")}</span> : null}
        <Segment
          options={DECISION_PROVIDERS.map((value) => ({
            value,
            label: PROVIDER_INFO[value].company,
          }))}
          value={provider}
          label={t("noticing.who_label")}
          onValueChange={connection.pickProvider}
        />
        <span className="yui-row__sub">{t(`noticing.${provider}.who_sub`)}</span>
      </div>
      {needsAddress ? (
        <AddressRow
          address={connection.address}
          busy={connection.state === "checking"}
          onSave={connection.saveAddress}
          handle={address}
        />
      ) : null}
      <DecisionKeyRow
        key={provider}
        connection={connection}
        confirmAddress={() => !needsAddress || address.current?.confirm() === true}
      />
    </div>
  );
}
