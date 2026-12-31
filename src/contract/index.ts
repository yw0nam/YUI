/**
 * Contract barrel — single entry point for the wire contract types.
 * Other modules access them via `import { ... } from "../contract"`.
 */
export type {
  ActivateDroppedResult,
  AllCommandsRow,
  AllCommandsState,
  AttachedFile,
  CommandAccessRow,
  DroppedItem,
  FolderAccessRow,
  LocalAccessDecision,
  LocalAccessOutcome,
  LocalAccessRequest,
  LocalAccessRequestFrame,
  LocalAccessRequestKind,
  LocalAccessSnapshot,
  LocalOpResponse,
} from "./local-access";
export type {
  // Pending read or write on a terminal — the Allow / Deny card
  AccessRequest,
  // A WebSocket Ask, its questions, choices, and its Answer
  Ask,
  AskAnswer,
  AskChoice,
  AskQuestion,
  // A Thread attached to the main character's chat input
  AttachedThread,
  AvatarPosition,
  AwayKind,
  // Emotion
  BlinkMode,
  // Current posture reported each turn
  BodyState,
  CaptureFailureReason,
  CharacterEntry,
  ChatApi,
  // Flat system-message context (client → backend each turn)
  ClientContext,
  Closeness,
  ControlEnvelope,
  ControlReactionKind,
  DecisionModelState,
  // Emotion
  EmotionCandidate,
  EmotionId,
  EmotionRegistry,
  EmotionRegistryEntry,
  EmotionSignal,
  // Endpoint config
  EndpointsConfig,
  // Control envelope
  ExpressArgs,
  ExpressStrength,
  // Latest frontmost-window sample reported each turn
  FrontmostState,
  GuideKey,
  Holding,
  InputContext,
  InterruptPolicy,
  // Face blink
  LidExpressionKey,
  MoodFact,
  // Motion
  MotionKind,
  MotionRegistry,
  MotionRegistryEntry,
  MotionSignal,
  Mouth,
  OutputState,
  Place,
  PlaybackOutcome,
  Posture,
  // Last turn with backend speech, as the client remembers it
  PreviousTurn,
  QuestionAnswer,
  Reacted,
  ReactionMarkId,
  ResistibleAction,
  // Client-only geometry (window-sit perch)
  ScreenPoint,
  ScreenRect,
  // Input context
  ScreenSource,
  ScreenshotNotAttachedReason,
  // One sentence of a line on the sink: its clip started, ended, or was skipped unheard
  SentencePlayback,
  SignalEnvelope,
  SignalGroup,
  SignalItem,
  // A Skill command a message route carries, and the turn the pet window read for it
  SkillCall,
  SkillTurn,
  StateBody,
  StateBodySnapshot,
  StateCore,
  StateMoodSnapshot,
  StateReader,
  StateSnapshot,
  // PTY terminal shared by the user and a preset
  Terminal,
  TerminalOwner,
  TerminalSnapshot,
  // Threads store snapshot
  Thread,
  ThreadEntry,
  ThreadsSnapshot,
  ToolKind,
  ToolPanel,
  ToolStatus,
  // Dispatcher-layer metadata
  TriggerMeta,
  TtsProviderName,
  TurnEnded,
  TurnImageDropReason,
  Usage,
  UtteranceIdentity,
  // Voice direction schema
  VoiceSchema,
  VoiceSchemaProperty,
  WaitedItem,
  WindowPushAction,
  WindowPushFact,
  WindowRect,
} from "./types";

export {
  BACKEND_EVENT_NAME,
  BACKEND_TIME_SENSITIVE_EVENT_NAME,
  BLINK_MODES,
  CHAT_APIS,
  CONTROL_REACTION_KINDS,
  EXPRESS_STRENGTH_INTENSITY,
  EXPRESS_STRENGTHS,
  isBackendLine,
  isChatApi,
  isControlReactionKind,
  isExpressStrength,
  isLidExpressionKey,
  isResistibleAction,
  isSameUtterance,
  isTimeSensitive,
  isWebSocketApi,
  LID_EXPRESSION_KEYS,
  poseHolds,
  REACTION_MARK_IDS,
  RESISTIBLE_ACTIONS,
  SIGNALS_TIME_SENSITIVE_EVENT_NAME,
  TOOL_KINDS,
} from "./types";
