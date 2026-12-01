/** How a backend call settled. */

/** Every outcome a backend call can settle to. */
export type TurnOutcome =
  | "ok"
  | "not_configured"
  | "parse_error"
  | "network_drop"
  | "network_stall"
  | "http_4xx_drop"
  | "superseded_by_user"
  | "skill_too_large"
  | "dnd";

/** The server's own failure text for a failed turn, with the HTTP status when the failure had one; a turn too large to send carries its size. */
export type TurnErrorDetail = { status?: number; message: string; bytes?: number };

/** Every outcome except success and the do-not-disturb hold — what a drop record and the UI error surface deal in. */
export type TurnFailure = Exclude<TurnOutcome, "ok" | "dnd">;
