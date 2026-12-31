/** What a card import could not bring, shown once after the reload into the new character. */

import { useState } from "react";
import { t } from "../../../../../ui/i18n";
import { takeImportNotice } from "./card-io";
import "./card-rows.css";

export function ImportNotice() {
  // The key goes on the first read, so the line shows for this mount only.
  const [shown] = useState(takeImportNotice);
  return shown ? (
    <p className="yui-card-notice" role="status">
      {t("card.import_voice_notice")}
    </p>
  ) : null;
}
