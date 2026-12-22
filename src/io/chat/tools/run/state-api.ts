/** yui.state: the one StateSnapshot reader's read() through the run sandbox. */

import type { StateReader, StateSnapshot } from "../../../../contract";

export function createStateApi(reader: Pick<StateReader, "read">): () => Promise<StateSnapshot> {
  return () => reader.read();
}
