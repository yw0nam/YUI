/** The speaker's consent recording belongs to this upload and the server receiving it. */

import { useState } from "react";
import type { VoiceImportDetails } from "../../../../../io/voice/voices/voice-import-flow";
import { Button } from "../../../../../ui/controls/button/button";
import { t } from "../../../../../ui/i18n";

interface ConsentImportFormProps {
  seedName: string;
  onCommit(name: string, details: VoiceImportDetails): boolean;
  onCancel(): void;
  warnFor(name: string): string | null;
}

export function ConsentImportForm({
  seedName,
  onCommit,
  onCancel,
  warnFor,
}: ConsentImportFormProps) {
  const [name, setName] = useState(seedName);
  const [consent, setConsent] = useState("");
  const [refText, setRefText] = useState("");
  const warning = warnFor(name);
  return (
    <form
      className="yui-spk-import"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && consent.trim()) onCommit(name, { consent, refText });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <label>
        {t("speaker.name_aria")}
        <input
          className="yui-ep-input"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        {t("speaker.consent_id")}
        <input
          className="yui-ep-input"
          required
          autoComplete="off"
          value={consent}
          onChange={(e) => setConsent(e.target.value)}
        />
      </label>
      <label>
        {t("speaker.ref_text")}
        <input
          className="yui-ep-input"
          value={refText}
          onChange={(e) => setRefText(e.target.value)}
        />
      </label>
      {warning && <span className="yui-spk__overwrite-warn">{warning}</span>}
      <div className="yui-spk-import__actions">
        <Button variant="link" type="submit" disabled={!name.trim() || !consent.trim()}>
          {t("speaker.upload")}
        </Button>
        <Button variant="link" onClick={onCancel}>
          {t("speaker.cancel_import")}
        </Button>
      </div>
    </form>
  );
}
