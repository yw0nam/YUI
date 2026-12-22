/**
 * Chat type row — a select whose popup carries the long option names and whose closed trigger
 * shows the short one, and a description line under the row.
 */

import { clsx } from "clsx";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CHAT_APIS, type ChatApi } from "../../../../../contract";
import { Select } from "../../../../../ui/controls/select";
import { t } from "../../../../../ui/i18n";
import { SelectRow } from "../../sections/endpoint-fields/select-row";
import "./chat-type.css";

/** The type's short name: the closed trigger's text and the section's summary hint. */
export const chatTypeName = (api: ChatApi): string => t(`svc.chat_name_${api}`);

export function ChatTypeRow({ api, onPick }: { api: ChatApi; onPick(api: ChatApi): void }) {
  const desc = t(`svc.chat_desc_${api}`);
  const descRef = useRef<HTMLParagraphElement>(null);
  const [swapping, setSwapping] = useState(false);
  const shown = useRef(desc);

  // A changed description fades in; the first one does not.
  useLayoutEffect(() => {
    if (shown.current === desc) return;
    shown.current = desc;
    setSwapping(true);
  }, [desc]);

  useEffect(() => {
    const el = descRef.current;
    if (!el) return;
    const settle = () => setSwapping(false);
    el.addEventListener("animationend", settle);
    return () => el.removeEventListener("animationend", settle);
  }, []);

  return (
    <SelectRow id="yui-svc-chat-type" labelKey="svc.type_label">
      <Select<ChatApi>
        id="yui-svc-chat-type"
        className="yui-chat-type"
        aria-label={t("svc.chat_aria")}
        value={api}
        items={CHAT_APIS.map((a) => ({ value: a, label: t(`svc.chat_option_${a}`) }))}
        valueLabel={chatTypeName}
        onValueChange={onPick}
      />
      <p
        className={clsx("yui-chat-type__desc", swapping && "is-swapping")}
        aria-live="polite"
        ref={descRef}
      >
        {desc}
      </p>
    </SelectRow>
  );
}
