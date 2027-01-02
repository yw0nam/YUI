import "../../src/features/artifacts/ui/window/artifact-window.css";
import "../../src/features/artifacts/ui/report/artifact-report.css";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useMemo } from "react";
import type { ArtifactPayload } from "../../src/features/artifacts/io/artifact-types";
import {
  ArtifactSheet,
  type ArtifactWindowDraw,
} from "../../src/features/artifacts/ui/window/artifact-sheet";
import { getLocale } from "../../src/ui/i18n";
import { createDrawStore } from "../../src/ui/react-root/draw-store";

const SHOWN_AT = new Date(2027, 0, 2, 14, 25).getTime();

function ArtifactSheetHarness({
  payload,
  tall = false,
}: {
  payload: ArtifactPayload;
  tall?: boolean;
}) {
  const locale = getLocale();
  const store = useMemo(
    () =>
      createDrawStore<ArtifactWindowDraw>({
        payload,
        side: "right",
        entered: true,
        closing: false,
        instant: true,
        updating: false,
        copyState: "idle",
        announcement: "",
        locale,
      }),
    [payload, locale],
  );

  return (
    <div className="sb-yui-artifact-frame" data-tall={tall ? "true" : undefined}>
      <ArtifactSheet
        store={store}
        startDragging={() => {}}
        onCopy={() => {
          store.set({ copyState: "copied", announcement: "Copied" });
        }}
        onClose={() => {}}
        onPresented={() => {}}
        onOpenLink={() => {}}
      />
    </div>
  );
}

const meta: Meta = {
  title: "Artifacts/ArtifactSheet",
  parameters: {
    surface: "floating",
  },
};

export default meta;
type Story = StoryObj;

export const MarkdownDocument: Story = {
  render: () => (
    <ArtifactSheetHarness
      payload={{
        id: "release-notes",
        title: "Hearthlight UI Review Notes",
        kind: "markdown",
        name: "Haneul",
        shownAt: SHOWN_AT,
        updated: true,
        version: 2,
        generation: 1,
        links: [{ id: "l0", url: "https://github.com/yw0nam/YUI" }],
        content: [
          "Summary of checks before shipping the **Artifact sheet**:",
          "",
          "- Keep prose capped at `68ch` for calm scanning.",
          "- Preserve the `8px` shadow margin so `--yui-float` never clips.",
          "- External links render as safe buttons: [YUI repository](https://github.com/yw0nam/YUI).",
          "",
          "| Surface | Theme | Status |",
          "| --- | --- | --- |",
          "| Artifact sheet | Dawn & Hearth | Ready |",
          "| Letters card | Dawn & Hearth | Ready |",
          "| Preset export | Settings panel | Ready |",
        ].join("\n"),
      }}
    />
  ),
};

export const SqlCode: Story = {
  render: () => (
    <ArtifactSheetHarness
      payload={{
        id: "daily-turns-sql",
        title: "Recent Spoken Turns by Preset",
        kind: "code",
        language: "sql",
        name: "Haneul",
        shownAt: SHOWN_AT,
        updated: false,
        version: 1,
        generation: 1,
        links: [],
        content: [
          "-- Summarize completed spoken turns over the last 7 days",
          "SELECT",
          "  preset_id,",
          "  COUNT(*) AS total_turns,",
          "  SUM(CASE WHEN spoke_text THEN 1 ELSE 0 END) AS spoken_turns,",
          "  ROUND(AVG(duration_ms), 1) AS avg_ms",
          "FROM turn_events",
          "WHERE created_at >= DATETIME('now', '-7 days')",
          "  AND outcome = 'ok'",
          "GROUP BY preset_id",
          "ORDER BY spoken_turns DESC",
          "LIMIT 10;",
        ].join("\n"),
      }}
    />
  ),
};

export const HtmlReport: Story = {
  render: () => (
    <ArtifactSheetHarness
      tall
      payload={{
        id: "storybook-roi-report",
        title: "Component Harness Footprint",
        kind: "html",
        name: "Haneul",
        shownAt: SHOWN_AT,
        updated: false,
        version: 1,
        generation: 1,
        links: [],
        content: `
          <h1>Visual Verification Snapshot</h1>
          <p>Comparison of mounted React stories against duplicated static HTML mocks.</p>
          <div class="stats">
            <div class="stat">
              <div class="stat-label">Mounted stories</div>
              <div class="stat-value">4 suites</div>
            </div>
            <div class="stat">
              <div class="stat-label">HTML duplication</div>
              <div class="stat-value">0 lines</div>
            </div>
          </div>
          <h2>Key observations</h2>
          <ul>
            <li>Real <code>src/</code> components stay prop-checked by TypeScript.</li>
            <li>Theme, locale, and text scale switch live from the toolbar.</li>
            <li>Native Tauri multi-window transparency remains outside the browser.</li>
          </ul>
        `,
      }}
    />
  ),
};
