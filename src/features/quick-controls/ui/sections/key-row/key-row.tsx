/**
 * One secret API key row: the masked input, its reveal and clear buttons, and the sub line naming
 * whether an override is set. Typing commits nothing; blur, or the page's close or dispose through
 * `commit`, does. The value lives only in the input and the store.
 */

import {
  type Ref,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Logger } from "../../../../../logger";
import type { ApiKeySettingsStore } from "../../../../../settings/backend/api-key-settings";
import { Button } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { Tip } from "../../../../../ui/controls/tooltip";
import { Glyph } from "../../../../../ui/glyph/glyph";
import { CROSS_PATHS, ICON_ATTRS } from "../../../../../ui/glyph/glyph-markup";
import { t } from "../../../../../ui/i18n";
import { setValue } from "../set-value/set-value";
import { RevealToggle } from "./reveal-toggle";

/** The row's commit-if-dirty, which the page calls on close and dispose. */
export type KeyRowCommit = () => void;

export function KeyRow({
  idPrefix,
  store,
  log,
  commit,
  onCommitted,
  emptySubKey,
  sub = true,
  placeholder,
}: {
  /** Stamps the ids and the i18n keys: `chatkey`, `ttskey`, `sttkey`. */
  idPrefix: string;
  /** The i18n key of the sub line while no key is saved, in place of `<idPrefix>.sub_default`. */
  emptySubKey?: string;
  store: ApiKeySettingsStore;
  log: Logger;
  commit: Ref<KeyRowCommit>;
  /** After a typed key lands in the store on blur. */
  onCommitted?: () => void;
  /** Shows the sub line saying whether an override is set; false leaves it off. */
  sub?: boolean;
  /** The field's placeholder i18n keys: saved at rest, and empty while none is saved. */
  placeholder?: { saved: string; empty: string };
}) {
  const apiKey = useSyncExternalStore(store.subscribe, () => store.current().apiKey);
  const inputRef = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);
  const [revealed, setRevealed] = useState(false);

  const commitIfDirty = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const value = inputRef.current?.value ?? "";
    if (value) store.setApiKey(value);
    else store.clear();
  }, [store]);

  // A store change never overwrites the input while it is focused in a focused document.
  useLayoutEffect(() => {
    if (setValue(inputRef.current, apiKey)) dirty.current = false;
  }, [apiKey]);

  useImperativeHandle(commit, () => commitIfDirty, [commitIfDirty]);

  function handleBlur(): void {
    const wasDirty = dirty.current;
    commitIfDirty();
    const input = inputRef.current;
    if (input) input.value = store.current().apiKey;
    if (wasDirty) onCommitted?.();
  }

  function handleClear(): void {
    dirty.current = false;
    if (inputRef.current) inputRef.current.value = "";
    store.clear();
    log.info(`${idPrefix}_clear`);
  }

  return (
    <Row
      className="yui-input-row yui-chatkey"
      htmlFor={`yui-${idPrefix}-input`}
      label={t(`${idPrefix}.label`)}
      sub={
        sub
          ? t(apiKey ? `${idPrefix}.sub_override` : (emptySubKey ?? `${idPrefix}.sub_default`))
          : undefined
      }
      data-key-prefix={idPrefix}
    >
      <div className="yui-input-wrap yui-chatkey__wrap">
        <input
          className="yui-ep-input yui-chatkey__input"
          id={`yui-${idPrefix}-input`}
          ref={inputRef}
          type={revealed ? "text" : "password"}
          placeholder={placeholder ? t(apiKey ? placeholder.saved : placeholder.empty) : undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label={t(`${idPrefix}.label`)}
          onInput={() => {
            dirty.current = true;
          }}
          onBlur={handleBlur}
        />
        <RevealToggle
          idPrefix={idPrefix}
          revealed={revealed}
          onToggle={() => setRevealed((shown) => !shown)}
        />
        <Tip text={t(`${idPrefix}.clear`)}>
          <Button
            variant="quiet"
            iconOnly
            className="yui-chatkey__clear"
            aria-label={t(`${idPrefix}.clear`)}
            onClick={handleClear}
          >
            <Glyph attrs={ICON_ATTRS} paths={CROSS_PATHS} />
          </Button>
        </Tip>
      </div>
    </Row>
  );
}
