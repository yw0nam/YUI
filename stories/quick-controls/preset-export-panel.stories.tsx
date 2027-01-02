import "../../src/features/quick-controls/ui/quick-controls.css";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useMemo } from "react";
import type { AvatarOption } from "../../src/config/validators/avatar/types";
import type { VrmInspection } from "../../src/io/assets/preset-file/preset-file-export";
import type { SpeakerOption } from "../../src/io/voice/voices/speaker-selection";
import { createLogger } from "../../src/logger";
import type { PresetEntry } from "../../src/settings/preset/active-preset";
import { PresetExportPanel } from "../../src/features/quick-controls/ui/persona/card/preset-export-panel";

type VrmScenario = "allowed" | "prohibited" | "unknown" | "unreadable";

interface PresetExportStoryArgs {
  cardLabel: string;
  vrmLabel: string;
  vrmScenario: VrmScenario;
  hasVoiceClip: boolean;
  hasThumbnail: boolean;
  keepExporting: boolean;
}

const log = createLogger("preset-export-panel.stories");

function PresetExportHarness({
  cardLabel,
  vrmLabel,
  vrmScenario,
  hasVoiceClip,
  hasThumbnail,
  keepExporting,
}: PresetExportStoryArgs) {
  const vrm: AvatarOption = useMemo(
    () => ({
      id: `vrm-${vrmScenario}`,
      label: vrmLabel,
      url: `asset://localhost/${vrmScenario}.vrm`,
      source: "user",
    }),
    [vrmLabel, vrmScenario],
  );

  const voice: SpeakerOption = useMemo(
    () =>
      hasVoiceClip
        ? {
            id: "yui-warm-clip",
            label: "Warm voice clip",
            ref_url: "asset://localhost/voices/yui-warm-clip.wav",
            source: "user",
          }
        : {
            id: "bundled-default",
            label: "Default",
            ref_url: "",
            source: "bundled",
          },
    [hasVoiceClip],
  );

  const entry: PresetEntry = useMemo(
    () => ({
      id: "preset-haneul",
      name: cardLabel,
      ...(hasThumbnail
        ? {
            thumbnail: "asset://localhost/app-data/cards/preset-haneul.png",
            crop: { x: 0.12, y: 0.08, size: 0.72 },
          }
        : {}),
    }),
    [cardLabel, hasThumbnail],
  );

  const inspectPresetVrm = useMemo(
    () => async (): Promise<VrmInspection> => {
      if (vrmScenario === "unreadable") {
        throw new Error("corrupt VRM header");
      }
      return { license: vrmScenario, bytes: 18_420_000 };
    },
    [vrmScenario],
  );

  return (
    <div className="yui-group sb-yui-settings-card">
      <PresetExportPanel
        vrmSelection={{ getActive: () => vrm, subscribe: () => () => {} }}
        speakerSelection={{ getActive: () => voice, subscribe: () => () => {} }}
        entry={entry}
        cardLabel={cardLabel}
        inspectPresetVrm={inspectPresetVrm}
        onExport={() => (keepExporting ? new Promise<boolean>(() => {}) : Promise.resolve(false))}
        onExportPng={() => {}}
        onClose={() => {}}
        log={log}
      />
    </div>
  );
}

const meta: Meta<PresetExportStoryArgs> = {
  title: "Quick Controls/PresetExportPanel",
  component: PresetExportHarness,
  argTypes: {
    vrmScenario: {
      control: "inline-radio",
      options: ["allowed", "prohibited", "unknown", "unreadable"],
    },
  },
  args: {
    cardLabel: "Haneul",
    vrmLabel: "Haneul-v2.vrm",
    vrmScenario: "allowed",
    hasVoiceClip: true,
    hasThumbnail: true,
    keepExporting: false,
  },
};

export default meta;
type Story = StoryObj<PresetExportStoryArgs>;

export const VrmRedistributionAllowed: Story = {};

export const VrmRedistributionProhibited: Story = {
  args: {
    vrmLabel: "Booth-Licensed-Model.vrm",
    vrmScenario: "prohibited",
    hasVoiceClip: false,
  },
};

export const VrmLicenseUnknown: Story = {
  args: {
    vrmLabel: "Custom-Export.vrm",
    vrmScenario: "unknown",
  },
};

export const UnreadableVrmAndNoPicture: Story = {
  args: {
    vrmLabel: "Broken-Archive.vrm",
    vrmScenario: "unreadable",
    hasVoiceClip: false,
    hasThumbnail: false,
    keepExporting: true,
  },
};
