/** Which lines keep the place under them for buttons of their own, so no voice notice offers one there. */

import { isTimeSensitive, type UtteranceIdentity } from "../../../contract";

export const keepsOwnButtons = (identity: UtteranceIdentity): boolean =>
  identity.event_name === "greeting" ||
  identity.event_name === "focus.break_ended" ||
  identity.event_name === "focus.ended" ||
  isTimeSensitive(identity);
