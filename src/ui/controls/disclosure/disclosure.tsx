/** A more fold: a chevron summary over its rows, closed by default. */

import type { ReactNode, Ref } from "react";
import { Chevron } from "./chevron";

export interface DisclosureProps {
  /** The summary's text; the caller passes the translated label. */
  label: string;
  /** Classes beside the control's own. */
  className?: string;
  ref?: Ref<HTMLDetailsElement>;
  children: ReactNode;
}

export function Disclosure({ label, className, ref, children }: DisclosureProps) {
  return (
    <details ref={ref} className={className ? `yui-more ${className}` : "yui-more"}>
      <summary>
        <Chevron />
        {label}
      </summary>
      {children}
    </details>
  );
}
