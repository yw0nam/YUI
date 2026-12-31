/** A preset's face rendered as a span hosting the imperative avatar element. */

import type { ComponentProps } from "react";
import type { PresetEntry } from "../../settings/preset/active-preset";
import { usePrepended } from "../use-prepended/use-prepended";
import { avatarEl } from "./avatar";

type FaceProps = {
  entry: PresetEntry;
  size: number;
} & Omit<ComponentProps<"span">, "children" | "ref">;

// concept-owner: avatar-face
export function Face({ entry, size, ...rest }: FaceProps) {
  const { host } = usePrepended<HTMLSpanElement>(
    () => avatarEl(entry, size),
    [
      entry.id,
      entry.thumbnail,
      entry.portrait,
      entry.crop?.x,
      entry.crop?.y,
      entry.crop?.size,
      size,
    ],
  );
  return <span ref={host} {...rest} />;
}
