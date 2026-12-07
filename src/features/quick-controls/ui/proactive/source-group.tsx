/** A source group: its switch row over a fold that dims and reads Off while the source is off. */

import { type ComponentProps, type ReactNode, useSyncExternalStore } from "react";
import { Glyph } from "../../../../ui/glyph/glyph";
import { CHEVRON_PATHS, ICON_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { t } from "../../../../ui/i18n";
import { StoreSwitchRow } from "../switches/store-switch-row";

export function SourceFold({
  title,
  aside,
  off,
  children,
}: {
  title: string;
  aside: string;
  off: boolean;
  children: ReactNode;
}) {
  return (
    <details className={off ? "yui-fold yui-fold--off" : "yui-fold"}>
      <summary>
        <Glyph attrs={ICON_ATTRS} paths={CHEVRON_PATHS} />
        <span className="yui-fold__title">{title}</span>
        <span className="yui-fold__aside">{off ? t("fold.off") : aside}</span>
      </summary>
      <div className="yui-fold__body">{children}</div>
    </details>
  );
}

export function SourceGroup({
  row,
  title,
  aside,
  children,
}: {
  /** The source's switch row; its store also dims the fold. */
  row: ComponentProps<typeof StoreSwitchRow>;
  title: string;
  aside: string;
  children?: ReactNode;
}) {
  const { store } = row;
  const enabled = useSyncExternalStore(store.subscribe, () => store.get().enabled);
  return (
    <div className="yui-group">
      <StoreSwitchRow {...row} />
      {children === undefined ? null : (
        <SourceFold title={title} aside={aside} off={!enabled}>
          {children}
        </SourceFold>
      )}
    </div>
  );
}
