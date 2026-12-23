/** Stub. */
import type { DisclosureProps } from "../disclosure";
import type { SwitchProps } from "../switch";

export interface DisclosureRowProps extends DisclosureProps {
  value?: string;
  switch?: Omit<SwitchProps, "label">;
}

export function DisclosureRow(_props: DisclosureRowProps) {
  return null;
}
