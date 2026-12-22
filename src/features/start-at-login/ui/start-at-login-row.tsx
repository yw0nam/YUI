/** The Start at login row in Settings › General. */

import type { ReactNode } from "react";
import type { Os } from "../../../tauri-env";
import { Row } from "../../../ui/controls/row/row";
import type { LoginItem } from "../io/login-item";

interface StartAtLoginRowDeps {
  loginItem: LoginItem;
  os: Os;
}

export function createStartAtLoginRow(_deps: StartAtLoginRowDeps): () => ReactNode {
  return () => <Row label="Start at login" />;
}
