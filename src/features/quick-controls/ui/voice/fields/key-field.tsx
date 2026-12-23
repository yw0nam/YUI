/** A secret API key row inside an opened service row: masked field, reveal and clear, commits on blur or close. */

import {
  type Ref,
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
import { RevealToggle } from "../../sections/key-row/reveal-toggle";
import { setValue } from "../../sections/set-value/set-value";

/** The row's commit-if-dirty, which the tab calls on close and dispose. */
export type KeyFieldCommit = () => void;

export interface KeyFieldProps {
  /** Stamps the ids and the i18n keys: `ttskey`, `sttkey`. */
  idPrefix: string;
  store: ApiKeySettingsStore;
  log: Logger;
  commit: Ref<KeyFieldCommit>;
}

export function KeyField({ idPrefix, store, log, commit }: KeyFieldProps) {
  const apiKey = useSyncExternalStore(store.subscribe, () => store.current().apiKey);
  const inputRef = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);
  const [revealed, setRevealed] = useState(false);
  const value = apiKey ?? "";

  function commitIfDirty(): void {
    if (!dirty.current) return;
    dirty.current = false;
    const typed = inputRef.current?.value ?? "";
    if (typed) store.setApiKey(typed);
    else store.clear();
  }

  // A store change never overwrites the input while it is focused in a focused document.
  useLayoutEffect(() => {
    if (setValue(inputRef.current, value)) dirty.current = false;
  }, [value]);

  useImperativeHandle(commit, () => commitIfDirty);

  function handleBlur(): void {
    commitIfDirty();
    const input = inputRef.current;
    if (input) input.value = store.current().apiKey ?? "";
  }

  function handleClear(): void {
    dirty.current = false;
    if (inputRef.current) inputRef.current.value = "";
    store.clear();
    log.info(`${idPrefix}_clear`);
  }

  const label = t(`${idPrefix}.label`);
  return (
    <Row
      className="yui-input-row yui-chatkey"
      htmlFor={`yui-${idPrefix}-input`}
      label={label}
      data-key-prefix={idPrefix}
    >
      <div className="yui-input-wrap yui-chatkey__wrap">
        <input
          className="yui-ep-input yui-chatkey__input"
          id={`yui-${idPrefix}-input`}
          ref={inputRef}
          type={revealed ? "text" : "password"}
          placeholder={t(value ? "key.placeholder_saved" : "key.placeholder_default")}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label={label}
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
