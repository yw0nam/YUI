/** The character file row: Import and Export, then the export panel and what the last action left. */

import { useState, useSyncExternalStore } from "react";
import type { Logger } from "../../../../../logger";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";
import { presetEntry } from "./card-entry";
import type { CardIo, CardIoPorts, CardLine } from "./card-io";
import { PresetExportPanel, type PresetExportPanelProps } from "./preset-export-panel";

interface CardFileRowProps {
  io: CardIo;
  /** Whether this window's card import runs, and its changes. */
  importBusy: CardIoPorts["importBusy"];
  /** The name the card goes out under. */
  cardLabel: string;
  vrmSelection: PresetExportPanelProps["vrmSelection"];
  speakerSelection: PresetExportPanelProps["speakerSelection"];
  inspectPresetVrm: CardIoPorts["inspectPresetVrm"];
  log: Logger;
}

export function CardFileRow({
  io,
  importBusy,
  cardLabel,
  vrmSelection,
  speakerSelection,
  inspectPresetVrm,
  log,
}: CardFileRowProps) {
  const [line, setLine] = useState<CardLine | null>(null);
  const [exporting, setExporting] = useState(false);
  const busy = useSyncExternalStore(importBusy.subscribe, importBusy.isBusy);

  /** Runs one file action and shows what it left; a dismissed picker leaves the line before it. */
  async function run(action: () => Promise<CardLine | null>): Promise<boolean> {
    const next = await action();
    if (next) setLine(next);
    return next !== null && !next.error;
  }

  return (
    <Row className="yui-card-file" label={t("card.file")}>
      <Button
        size="sm"
        className="yui-card-import"
        disabled={busy}
        onClick={() => void run(io.importPreset)}
      >
        {t("card.import")}
      </Button>
      <Button
        size="sm"
        className="yui-card-export"
        aria-expanded={exporting}
        onClick={() => setExporting((open) => !open)}
      >
        {t("card.export")}
      </Button>
      {exporting ? (
        <PresetExportPanel
          vrmSelection={vrmSelection}
          speakerSelection={speakerSelection}
          entry={presetEntry()}
          cardLabel={cardLabel}
          inspectPresetVrm={inspectPresetVrm}
          onExport={(parts) => run(() => io.exportPreset(parts))}
          onExportPng={() => run(io.exportPng)}
          onClose={() => setExporting(false)}
          log={log}
        />
      ) : null}
      <p
        className={line?.error ? "yui-card-file__line is-error" : "yui-card-file__line"}
        role="status"
        hidden={line === null}
      >
        {line?.text}
      </p>
    </Row>
  );
}
