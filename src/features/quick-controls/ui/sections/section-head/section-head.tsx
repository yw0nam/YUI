/** A section heading row with optional right-side control and note line. */

import type { ReactNode } from "react";

interface SectionHeadProps {
  title: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}

// concept-owner: section-head
export function SectionHead({ title, note, children }: SectionHeadProps) {
  return (
    <>
      <div className="yui-sec__head">
        <h2 className="yui-sec__title">{title}</h2>
        {children}
      </div>
      {note != null ? <p className="yui-sec__note">{note}</p> : null}
    </>
  );
}
