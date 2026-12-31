/** Chat type row — a select whose popup carries the long option names and whose closed trigger shows the short one. */

import { CHAT_APIS, type ChatApi } from "../../../../../contract";
import { Select } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import { SelectRow } from "../../sections/endpoint-fields/select-row";

interface ChatTypeRowProps {
  api: ChatApi;
  onPick(api: ChatApi): void;
}

export function ChatTypeRow({ api, onPick }: ChatTypeRowProps) {
  return (
    <SelectRow id="yui-svc-chat-type" labelKey="svc.chat_type_label">
      <Select<ChatApi>
        id="yui-svc-chat-type"
        className="yui-chat-type"
        aria-label={t("svc.chat_aria")}
        value={api}
        items={CHAT_APIS.map((a) => ({ value: a, label: t(`svc.chat_option_${a}`) }))}
        valueLabel={(a) => t(`svc.chat_name_${a}`)}
        onValueChange={onPick}
      />
    </SelectRow>
  );
}
