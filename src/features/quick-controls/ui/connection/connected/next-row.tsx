/** What to do right after a connect: give her a voice, or talk to her; gone at the next open. */

import { useLayoutEffect, useRef } from "react";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";

export interface NextRowProps {
  /** Selects the Voice tab. */
  openVoice?: () => void;
  /** Shows her window with the input open. */
  onTalk?: () => void;
}

export function NextRow({ openVoice, onTalk }: NextRowProps) {
  const talk = useRef<HTMLButtonElement>(null);
  // The field that connected is gone, and focus with it.
  useLayoutEffect(() => {
    if (document.activeElement === document.body) talk.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Row label={t("start.next_title")}>
      <span className="yui-connected__next">
        <Button size="sm" onClick={openVoice}>
          {t("start.give_voice")}
        </Button>
        <Button ref={talk} variant="primary" size="sm" onClick={onTalk}>
          {t("start.talk")}
        </Button>
      </span>
    </Row>
  );
}
