/** Palette contract and non-token illustration tones for tool panels. */

export interface ThemeTokens {
  readonly accent: string;
  readonly ink: string;
  readonly danger: string;
  readonly ok: string;
}

export interface ToolPanelPalette extends ThemeTokens {
  /** Ring under-stroke tone, darker in hearth than in dawn for desktop contrast. */
  readonly ringUnderStroke: string;
  /** Frame shadow and edge rims around each card. */
  readonly shadow: string;
  readonly innerRim: string;
  readonly outerRim: string;
  /** Failed scrim, border and badge strokes, badge ground, and cross strokes. */
  readonly failedScrim: string;
  readonly failedStroke: string;
  readonly failedBadgeBg: string;
  readonly doneBadgeBg: string;
  readonly failedCross: string;
  /** Tap ripple fill and inner ring. */
  readonly rippleCore: string;
  readonly rippleInner: string;
  /** Web illustration tones. */
  readonly webCanvas: string;
  readonly webTabBar: string;
  readonly webPaper: string;
  readonly webTabInactive: string;
  readonly webTabInactiveText: string;
  readonly webDivider: string;
  readonly webNavDot: string;
  readonly webAddressPill: string;
  readonly webAddressStroke: string;
  readonly webHeadingInk: string;
  readonly webSubInk: string;
  readonly webHeroStart: string;
  readonly webHeroEnd: string;
  readonly webHeroTitle: string;
  readonly webHeroSub: string;
  readonly webHeroPreviewOuter: string;
  readonly webHeroPreviewInner: string;
  readonly webCardBg: string;
  readonly webCardBorder: string;
  readonly webCardTops: readonly [string, string, string];
  /** Terminal illustration tones. */
  readonly termBody: string;
  readonly termTitleBar: string;
  readonly termDivider: string;
  readonly termDotClose: string;
  readonly termCommand: string;
  readonly termArg: string;
  readonly termOutputDim: string;
  readonly termOutputMid: string;
  readonly termOutputBright: string;
  readonly termOutputMuted: string;
  /** Files illustration tones. */
  readonly filesBody: string;
  readonly filesToolbar: string;
  readonly filesDivider: string;
  readonly filesSidebar: string;
  readonly filesSidebarDivider: string;
  readonly filesSidebarActive: string;
  readonly filesTextBright: string;
  readonly filesTextMid: string;
  readonly filesTextDim: string;
  readonly filesFolderTab: string;
  readonly filesFolderTop: string;
  readonly filesFolderBottom: string;
  readonly filesFolderStroke: string;
  readonly filesFolderHighlight: string;
}

/** Ring under-stroke tones per theme (tokens.css has no opaque dark token that differs per theme). */
const RING_UNDERSTROKE_DAWN = "#32281f";
const RING_UNDERSTROKE_HEARTH = "#16120e";

/** Illustration and overlay tones that have no matching role in tokens.css. */
const ILLUSTRATION_TONES = {
  shadowDawn: "rgba(32, 24, 16, 0.46)",
  shadowHearth: "rgba(18, 13, 9, 0.56)",
  innerRimDawn: "rgba(245, 236, 220, 0.62)",
  innerRimHearth: "rgba(245, 236, 220, 0.68)",
  outerRimDawn: "rgba(38, 29, 20, 0.78)",
  outerRimHearth: "rgba(24, 19, 14, 0.86)",
  failedScrim: "rgba(24, 18, 16, 0.58)",
  /** Dark-ground danger tone matching hearth --yui-danger in src/ui/tokens.css. */
  failedStroke: "oklch(0.828 0.098 36)",
  failedBadgeBg: "rgba(36, 22, 18, 0.94)",
  failedCross: "#f2dfd9",
  doneBadgeBgDawn: "rgba(250, 248, 243, 0.96)",
  doneBadgeBgHearth: "rgba(24, 30, 25, 0.94)",
  rippleCore: "#f6e7cb",
  rippleInner: "#f0d39c",
  webCanvas: "#ebe4d8",
  webTabBar: "#2b241d",
  webPaper: "#f4efe6",
  webTabInactive: "#3d342b",
  webTabInactiveText: "#a89d8e",
  webDivider: "#c9bfb0",
  webNavDot: "#7e7366",
  webAddressPill: "#dcd4c6",
  webAddressStroke: "#8a7e70",
  webHeadingInk: "#3b322a",
  webSubInk: "#7a6f62",
  webHeroStart: "#46515e",
  webHeroEnd: "#2f3640",
  webHeroTitle: "#f2ece2",
  webHeroSub: "#c5beb3",
  webHeroPreviewOuter: "#5b6674",
  webHeroPreviewInner: "#8c97a4",
  webCardBg: "#f7f3eb",
  webCardBorder: "#b8ae9e",
  webCardTops: ["#b87333", "#4b7c62", "#5d6c7d"] as const,
  termBody: "#1c1814",
  termTitleBar: "#29231d",
  termDivider: "#43392f",
  termDotClose: "#c45b49",
  termCommand: "#ebe2d4",
  termArg: "#a3988a",
  termOutputDim: "#8c8175",
  termOutputMid: "#c2b8aa",
  termOutputBright: "#dfd6c7",
  termOutputMuted: "#b0a596",
  filesBody: "#2f2923",
  filesToolbar: "#3a332b",
  filesDivider: "#50463c",
  filesSidebar: "#241f1a",
  filesSidebarDivider: "#4a4036",
  filesSidebarActive: "#3c342b",
  filesTextBright: "#efe7da",
  filesTextMid: "#d8cfc0",
  filesTextDim: "#9c9183",
  filesFolderTab: "#bd7c2a",
  filesFolderTop: "#e8ad52",
  filesFolderBottom: "#c7852d",
  filesFolderStroke: "#523514",
  filesFolderHighlight: "rgba(255, 245, 224, 0.42)",
} as const;

/** Combines live CSS theme tokens with the fixed illustration and theme-specific rim tones. */
export function buildToolPanelPalette(isHearth: boolean, tokens: ThemeTokens): ToolPanelPalette {
  return {
    ...tokens,
    ringUnderStroke: isHearth ? RING_UNDERSTROKE_HEARTH : RING_UNDERSTROKE_DAWN,
    shadow: isHearth ? ILLUSTRATION_TONES.shadowHearth : ILLUSTRATION_TONES.shadowDawn,
    innerRim: isHearth ? ILLUSTRATION_TONES.innerRimHearth : ILLUSTRATION_TONES.innerRimDawn,
    outerRim: isHearth ? ILLUSTRATION_TONES.outerRimHearth : ILLUSTRATION_TONES.outerRimDawn,
    failedScrim: ILLUSTRATION_TONES.failedScrim,
    failedStroke: ILLUSTRATION_TONES.failedStroke,
    failedBadgeBg: ILLUSTRATION_TONES.failedBadgeBg,
    failedCross: ILLUSTRATION_TONES.failedCross,
    doneBadgeBg: isHearth
      ? ILLUSTRATION_TONES.doneBadgeBgHearth
      : ILLUSTRATION_TONES.doneBadgeBgDawn,
    rippleCore: ILLUSTRATION_TONES.rippleCore,
    rippleInner: ILLUSTRATION_TONES.rippleInner,
    webCanvas: ILLUSTRATION_TONES.webCanvas,
    webTabBar: ILLUSTRATION_TONES.webTabBar,
    webPaper: ILLUSTRATION_TONES.webPaper,
    webTabInactive: ILLUSTRATION_TONES.webTabInactive,
    webTabInactiveText: ILLUSTRATION_TONES.webTabInactiveText,
    webDivider: ILLUSTRATION_TONES.webDivider,
    webNavDot: ILLUSTRATION_TONES.webNavDot,
    webAddressPill: ILLUSTRATION_TONES.webAddressPill,
    webAddressStroke: ILLUSTRATION_TONES.webAddressStroke,
    webHeadingInk: ILLUSTRATION_TONES.webHeadingInk,
    webSubInk: ILLUSTRATION_TONES.webSubInk,
    webHeroStart: ILLUSTRATION_TONES.webHeroStart,
    webHeroEnd: ILLUSTRATION_TONES.webHeroEnd,
    webHeroTitle: ILLUSTRATION_TONES.webHeroTitle,
    webHeroSub: ILLUSTRATION_TONES.webHeroSub,
    webHeroPreviewOuter: ILLUSTRATION_TONES.webHeroPreviewOuter,
    webHeroPreviewInner: ILLUSTRATION_TONES.webHeroPreviewInner,
    webCardBg: ILLUSTRATION_TONES.webCardBg,
    webCardBorder: ILLUSTRATION_TONES.webCardBorder,
    webCardTops: ILLUSTRATION_TONES.webCardTops,
    termBody: ILLUSTRATION_TONES.termBody,
    termTitleBar: ILLUSTRATION_TONES.termTitleBar,
    termDivider: ILLUSTRATION_TONES.termDivider,
    termDotClose: ILLUSTRATION_TONES.termDotClose,
    termCommand: ILLUSTRATION_TONES.termCommand,
    termArg: ILLUSTRATION_TONES.termArg,
    termOutputDim: ILLUSTRATION_TONES.termOutputDim,
    termOutputMid: ILLUSTRATION_TONES.termOutputMid,
    termOutputBright: ILLUSTRATION_TONES.termOutputBright,
    termOutputMuted: ILLUSTRATION_TONES.termOutputMuted,
    filesBody: ILLUSTRATION_TONES.filesBody,
    filesToolbar: ILLUSTRATION_TONES.filesToolbar,
    filesDivider: ILLUSTRATION_TONES.filesDivider,
    filesSidebar: ILLUSTRATION_TONES.filesSidebar,
    filesSidebarDivider: ILLUSTRATION_TONES.filesSidebarDivider,
    filesSidebarActive: ILLUSTRATION_TONES.filesSidebarActive,
    filesTextBright: ILLUSTRATION_TONES.filesTextBright,
    filesTextMid: ILLUSTRATION_TONES.filesTextMid,
    filesTextDim: ILLUSTRATION_TONES.filesTextDim,
    filesFolderTab: ILLUSTRATION_TONES.filesFolderTab,
    filesFolderTop: ILLUSTRATION_TONES.filesFolderTop,
    filesFolderBottom: ILLUSTRATION_TONES.filesFolderBottom,
    filesFolderStroke: ILLUSTRATION_TONES.filesFolderStroke,
    filesFolderHighlight: ILLUSTRATION_TONES.filesFolderHighlight,
  };
}
