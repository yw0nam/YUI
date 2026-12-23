/** One VRM radio: a bundled option is a button, an imported one a div carrying rename and remove. */

import { clsx } from "clsx";
import type { MouseEvent, ReactNode } from "react";
import type { AvatarOption } from "../../../../../config/validators/avatar/types";
import { Button } from "../../../../../ui/controls/button/button";
import { RenameInput } from "../../../../../ui/controls/rename-input/rename-input";
import { Tip } from "../../../../../ui/controls/tooltip";
import { t } from "../../../../../ui/i18n";
import type { AssetList } from "../../asset-list/use-asset-list";
import { REMOVE_GLYPH, RENAME_GLYPH } from "../../glyphs";

type VrmList = AssetList<AvatarOption>;

function Actions({ option, list }: { option: AvatarOption; list: VrmList }) {
  const armed = list.armedId === option.id;
  const stop = (e: MouseEvent, act: () => void): void => {
    // A control does not also select the row.
    e.stopPropagation();
    act();
  };
  return (
    <>
      <Tip text={t("vrm.rename")}>
        <Button
          variant="quiet"
          iconOnly
          className="yui-vrm__rename"
          aria-label={t("vrm.rename")}
          onClick={(e) => stop(e, () => list.startRename(option.id))}
        >
          {RENAME_GLYPH}
        </Button>
      </Tip>
      {/* Arming remounts the button, so a hint open on the old one closes; a disarm keeps the node. */}
      <Tip key={list.removeKey(option.id)} text={armed ? t("vrm.remove_confirm") : t("vrm.remove")}>
        {armed ? (
          <Button
            variant="danger"
            size="sm"
            className="yui-vrm__remove is-armed"
            aria-label={t("vrm.remove_confirm_aria", { name: option.label })}
            disabled={list.removingId === option.id}
            onClick={(e) => stop(e, () => void list.remove(option.id))}
          >
            {REMOVE_GLYPH}
            <span className="yui-vrm__remove-confirm">{t("vrm.remove_confirm")}</span>
          </Button>
        ) : (
          <Button
            variant="quiet"
            iconOnly
            className="yui-vrm__remove"
            aria-label={t("vrm.remove")}
            disabled={list.removingId === option.id}
            onClick={(e) => stop(e, () => void list.remove(option.id))}
          >
            {REMOVE_GLYPH}
            <span className="yui-vrm__remove-confirm">{t("vrm.remove_confirm")}</span>
          </Button>
        )}
      </Tip>
    </>
  );
}

export function VrmRow({ option, list }: { option: AvatarOption; list: VrmList }) {
  const user = option.source === "user";
  const selected = option.id === list.activeId;
  const renaming = user && option.id === list.renamingId;
  const error = option.id === list.errorId;
  const busy = option.id === list.swappingId || option.id === list.removingId;
  const classes = [
    "yui-vrm",
    renaming && "yui-vrm--renaming",
    user && option.id === list.armedId && "is-remove-armed",
    error && "is-error",
  ];
  // A user row holds buttons, so it is a div; a button in a button is invalid.
  const Row = user ? "div" : "button";
  let children: ReactNode;
  if (renaming) {
    children = (
      <RenameInput
        label={option.label}
        classPrefix="yui-vrm"
        namespace="vrm"
        onCommit={(label) => list.commitRename(option.id, label)}
        onCancel={list.cancelRename}
      />
    );
  } else {
    children = (
      <>
        <span className="yui-vrm__tick" aria-hidden="true" />
        <span className="yui-vrm__body">
          <span className="yui-vrm__name">{option.label}</span>
        </span>
        {option.id === list.swappingId && (
          <span className="yui-vrm__hint">{t("vrm.swapping")}</span>
        )}
        {user && <Actions option={option} list={list} />}
        {selected && <span className="yui-vrm__badge">{t("vrm.in_use")}</span>}
      </>
    );
  }
  return (
    <>
      <Row
        type={user ? undefined : "button"}
        role="radio"
        className={clsx(classes)}
        data-vrm-id={option.id}
        aria-checked={selected}
        aria-busy={busy ? "true" : undefined}
        aria-invalid={error ? "true" : undefined}
        tabIndex={option.id === list.rovedId ? 0 : -1}
        onClick={renaming ? undefined : () => void list.swapTo(option)}
      >
        {children}
      </Row>
      {error && (
        <p className="yui-vrm__error" role="status">
          {t("vrm.swap_error")}
        </p>
      )}
    </>
  );
}
