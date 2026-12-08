/** A select row: the label on the left, the control (and its description line) after it. */

import type { ReactNode } from "react";
import { Row } from "../../../../../ui/controls/row/row";
import { t } from "../../../../../ui/i18n";

export function SelectRow({
  id,
  labelKey,
  children,
}: {
  id: string;
  labelKey: string;
  children: ReactNode;
}) {
  return (
    <Row htmlFor={id} label={t(labelKey)}>
      {children}
    </Row>
  );
}
