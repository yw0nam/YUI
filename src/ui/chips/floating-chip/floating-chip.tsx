/** The pill that floats over the desktop: an optional icon, a label and an optional count on the Plate. */

import type { ComponentProps, ReactNode } from "react";

export interface FloatingChipProps extends Omit<ComponentProps<"button">, "children"> {
  icon?: ReactNode;
  label: ReactNode;
  count?: ReactNode;
}

export function FloatingChip(_props: FloatingChipProps) {
  return <button type="button" />;
}
