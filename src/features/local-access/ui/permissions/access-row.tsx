/** One allowance of this session: what it reaches, for whom, and Take back. */

import type { Ref } from "react";
import type { AllCommandsRow, CommandAccessRow, FolderAccessRow } from "../../../../contract";
import { Button } from "../../../../ui/controls/button/button";
import { Row } from "../../../../ui/controls/row/row";
import { t } from "../../../../ui/i18n";

export type DisplayRow =
  | { kind: "all_commands"; id: string; row: AllCommandsRow }
  | { kind: "folder"; id: string; row: FolderAccessRow }
  | { kind: "command"; id: string; row: CommandAccessRow };

const SCOPE_KEY: Record<FolderAccessRow["access"], string> = {
  read: "local_access.perms.scope_read",
  read_dropped: "local_access.perms.scope_read_dropped",
  read_write: "local_access.perms.scope_read_write",
};

interface AccessRowProps {
  item: DisplayRow;
  /** The character it is allowed for. */
  preset: string;
  disabled: boolean;
  onTakeBack(): void;
  /** The Take back button. */
  ref: Ref<HTMLButtonElement>;
}

/** The allowance's name, its label and its sub-line. */
function wordsOf(item: DisplayRow, preset: string) {
  switch (item.kind) {
    case "all_commands": {
      const name = t("local_access.perms.allow_all_label");
      return { name, label: `${name} · ${preset}`, sub: t("local_access.perms.allow_all_sub") };
    }
    case "command":
      return {
        name: item.row.command,
        label: (
          <code className="yui-local-access__command" title={item.row.command}>
            {item.row.command}
          </code>
        ),
        sub: t("local_access.perms.command_sub", { preset, folder: item.row.display_cwd }),
      };
    case "folder":
      return {
        name: item.row.name,
        label: `${item.row.name} · ${preset}`,
        sub: (
          <>
            <span className="yui-local-access__path">{item.row.display_path}</span>
            {` · ${t(SCOPE_KEY[item.row.access])}`}
          </>
        ),
      };
  }
}

export function AccessRow({ item, preset, disabled, onTakeBack, ref }: AccessRowProps) {
  const { name, label, sub } = wordsOf(item, preset);
  return (
    <Row
      data-access-id={item.id}
      label={<span className="yui-local-access__label">{label}</span>}
      sub={<span className="yui-local-access__sub">{sub}</span>}
    >
      <Button
        ref={ref}
        variant="danger"
        size="sm"
        className="yui-local-access__revoke"
        aria-label={t("local_access.perms.take_back_aria", { name, preset })}
        disabled={disabled}
        onClick={onTakeBack}
      >
        {t("local_access.perms.take_back")}
      </Button>
    </Row>
  );
}
