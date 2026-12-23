/** The character's model on one row; open, the radiogroup of models, the import row, and the VRoid Hub link. */

import type { AvatarOption } from "../../../../../config/validators/avatar/types";
import type { createVrmSelection } from "../../../../../io/assets/vrm-selection";
import type { Logger } from "../../../../../logger";
import { DisclosureRow } from "../../../../../ui/controls/disclosure-row/disclosure-row";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { BOLD_ICON_ATTRS } from "../../../../../ui/glyph/glyph-markup";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import { t } from "../../../../../ui/i18n";
import { useAssetList } from "../../asset-list/use-asset-list";
import { VROID_HUB_URL } from "../../constants";
import { OUT_PATHS } from "../../glyph-markup";
import { useVrmImport } from "./use-vrm-import";
import "./vrm-list.css";
import { VrmRow } from "./vrm-row";

export interface LookRowProps {
  vrmSelection: ReturnType<typeof createVrmSelection>;
  /** Load the model, then commit the selection. The list never selects on its own. */
  swapVrm: (option: AvatarOption) => Promise<void>;
  /** Pick a file, load it, add the option and select it; a reject shows the inline error. */
  importVrm: () => Promise<void>;
  /** Delete an imported VRM's file (idempotent). */
  removeUserVrm: (id: string) => Promise<void>;
  log: Logger;
  /** Moves on each open; the list is read again and an armed remove drops. */
  revision: number;
}

export function LookRow({
  vrmSelection,
  swapVrm,
  importVrm,
  removeUserVrm,
  log,
  revision,
}: LookRowProps) {
  const list = useAssetList<AvatarOption>({
    selection: vrmSelection,
    swap: swapVrm,
    removeFile: removeUserVrm,
    removeFromStore: (id) => vrmSelection.removeUserOption(id),
    revision,
    log,
    logPrefix: "vrm",
    classPrefix: "yui-vrm",
    datasetKey: "vrmId",
  });
  const imports = useVrmImport({ importVrm, log, repaint: list.repaint });
  const swapping = list.swappingId !== null;
  const active = list.options.find((option) => option.id === list.activeId);
  return (
    <DisclosureRow className="yui-look" label={t("vrm.section")} value={active?.label}>
      <div className="yui-vrm-scroll">
        <div
          ref={list.groupRef}
          className={swapping ? "yui-vrms is-swapping" : "yui-vrms"}
          role="radiogroup"
          aria-label={t("vrm.section")}
          aria-busy={swapping ? "true" : undefined}
          onKeyDown={list.onKeyDown}
        >
          {list.options.map((option) => (
            <VrmRow key={option.id} option={option} list={list} />
          ))}
          {imports.importing && (
            <div className="yui-vrm__loading" role="status">
              <span className="yui-vrm__spin" aria-hidden="true" />
              <span className="yui-vrm__loading-name">{t("vrm.loading")}</span>
            </div>
          )}
        </div>
      </div>
      <div className="yui-vrm-foot">
        <button
          className="yui-vrm yui-vrm--add is-ready"
          type="button"
          onClick={() => void imports.runImport()}
        >
          <span className="yui-vrm__tick" aria-hidden="true" />
          <span className="yui-vrm__body">
            <span className="yui-vrm__name">{t("vrm.add")}</span>
          </span>
        </button>
        <p className="yui-vrm__import-error" role="status" hidden={!imports.importError}>
          <Icon name="warn" size={18} />
          <span>{t("vrm.import_error")}</span>
        </p>
      </div>
      <p className="yui-vrm__more">
        <a
          className="yui-link yui-vrm__hub"
          href={VROID_HUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={0}
        >
          {t("vrm.hub_link")}
          <Glyph attrs={BOLD_ICON_ATTRS} paths={OUT_PATHS} />
        </a>
      </p>
    </DisclosureRow>
  );
}
