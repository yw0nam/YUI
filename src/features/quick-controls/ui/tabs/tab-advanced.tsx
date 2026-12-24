/** The Advanced fold at the end of a tab: its summary counts the rows it holds now, and it starts closed. */

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { Disclosure } from "../../../../ui/controls/disclosure";
import { t } from "../../../../ui/i18n";

/** What counts as one row in the summary. */
const ROWS = ".yui-row, .yui-stack, .yui-gain, .yui-disclosure-row, .yui-caution-row";

/** The rows in view while the fold is open: a row inside another one is not counted. */
function rowCount(fold: HTMLDetailsElement): number {
  return [...fold.querySelectorAll(ROWS)].filter((row) => !row.parentElement?.closest(ROWS)).length;
}

/** Closes every tab's Advanced fold: the panel was opened. */
export function closeAdvanced(root: ParentNode): void {
  for (const details of root.querySelectorAll<HTMLDetailsElement>(
    "details.yui-tabadvanced__fold",
  )) {
    details.open = false;
  }
}

interface TabAdvancedProps {
  children?: ReactNode;
}

export function TabAdvanced({ children }: TabAdvancedProps) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [count, setCount] = useState(0);

  useLayoutEffect(() => {
    const details = ref.current;
    if (!details) return;
    const update = (): void => setCount(rowCount(details));
    update();
    const observer = new MutationObserver(update);
    observer.observe(details, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div className="yui-tabadvanced">
      <Disclosure
        ref={ref}
        className="yui-tabadvanced__fold"
        label={t("settings.advanced", { n: count })}
      >
        {children}
      </Disclosure>
    </div>
  );
}
