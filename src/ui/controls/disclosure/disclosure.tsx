/** A more fold: a chevron summary over its rows, closed by default. */

import type { ReactNode, Ref } from "react";
import { Chevron } from "./chevron";

export interface DisclosureProps {
  /** The summary's text; the caller passes the translated label. */
  label: string;
  /** Classes beside the control's own. */
  className?: string;
  ref?: Ref<HTMLDetailsElement>;
  /** Fires when the details opens or closes. */
  onToggle?(open: boolean): void;
  children: ReactNode;
}

export function Disclosure({ label, className, ref, onToggle, children }: DisclosureProps) {
  return (
    <details
      ref={ref}
      className={className ? `yui-more ${className}` : "yui-more"}
      onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined}
    >
      <summary>
        <Chevron />
        {label}
      </summary>
      {children}
    </details>
  );
}
