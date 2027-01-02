/**
 * A pasted key's row: the masked field with its reveal toggle, the pill that confirms it, the
 * checking line, and the error with its key page link.
 */

import { clsx } from "clsx";
import { type ReactNode, type RefObject, useState } from "react";
import { Button, type ButtonProps } from "../../../../../ui/controls/button/button";
import { Row } from "../../../../../ui/controls/row/row";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import { t } from "../../../../../ui/i18n";
import { RevealToggle } from "../key-row/reveal-toggle";
import { KeyLink } from "./key-link";
import type { KeyError } from "./use-paste-key";
import "../../../../../ui/controls/check-line/check-line.css";
import "./key-entry.css";

export interface PasteKeyRowProps {
  id: string;
  labelKey: string;
  /** A line under the label. */
  subKey?: string;
  /** What follows the label. */
  detail?: ReactNode;
  /** What sits between the label and the field. */
  before?: ReactNode;
  placeholderKey?: string;
  actionKey: string;
  /** Soft once the key works and the next step is elsewhere. */
  actionVariant?: ButtonProps["variant"];
  /** The checking line's text; absent draws no checking line. */
  checkingKey?: string;
  /** The key page the error line links to; absent draws no link. */
  keyUrl?: string;
  /** Extra classes for the row, the action and the key page link. */
  classes: { row?: string; action?: string; checking: string; error: string; reopen?: string };
  inputRef: RefObject<HTMLInputElement | null>;
  /** The key is being checked: the field and the pill are locked. */
  busy: boolean;
  error: KeyError | null;
  hidden?: boolean;
  onAction(): void;
  /** The user edits the field. */
  onInput?(): void;
  onBlur?(): void;
  /** Lines between the checking line and the error. */
  children?: ReactNode;
}

export function PasteKeyRow({
  id,
  labelKey,
  subKey,
  detail,
  before,
  placeholderKey = "start.paste_placeholder",
  actionKey,
  actionVariant = "primary",
  checkingKey,
  keyUrl,
  classes,
  inputRef,
  busy,
  error,
  hidden,
  onAction,
  onInput,
  onBlur,
  children,
}: PasteKeyRowProps) {
  const [revealed, setRevealed] = useState(false);
  return (
    <Row
      className={clsx("yui-chatkey yui-key-entry__paste", classes.row)}
      htmlFor={id}
      label={t(labelKey)}
      sub={subKey ? t(subKey) : undefined}
      detail={detail}
      hidden={hidden}
    >
      {before}
      <div className="yui-input-wrap yui-chatkey__wrap">
        <input
          ref={inputRef}
          className="yui-ep-input yui-chatkey__input"
          id={id}
          type={revealed ? "text" : "password"}
          placeholder={t(placeholderKey)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={busy}
          onInput={onInput}
          onBlur={onBlur}
        />
        <RevealToggle
          idPrefix="chatkey"
          revealed={revealed}
          onToggle={() => setRevealed((shown) => !shown)}
        />
      </div>
      <Button
        variant={actionVariant}
        size="sm"
        className={clsx("yui-key-entry__action", classes.action)}
        disabled={busy}
        onClick={onAction}
      >
        {t(actionKey)}
      </Button>
      {checkingKey ? (
        <p className={classes.checking} role="status" hidden={!busy}>
          <i className="yui-check__dot" />
          {t(checkingKey)}
        </p>
      ) : null}
      {children}
      <div className={`${classes.error} yui-check__fade`} role="alert" hidden={!error}>
        <Icon name="warn" size={18} />
        <div>
          <span className="yui-check__err-text">{error ? t(error.textKey) : ""}</span>{" "}
          {keyUrl ? (
            <KeyLink
              url={keyUrl}
              labelKey="start.reopen"
              className={classes.reopen}
              hidden={!error?.keyLink}
            />
          ) : null}
        </div>
      </div>
    </Row>
  );
}
