/** A sticker icon as markup. It is decoration: the text or `aria-label` beside it names it. */

import { ICON_ART, type IconName } from "./icon-art";
import "./icon.css";

/** An icon's inner markup: the art in the outline's paint, then the art itself. */
export const iconLayers = (name: IconName): string =>
  `<g class="yui-icon__outline">${ICON_ART[name]}</g>${ICON_ART[name]}`;

/** `size` is in whole px, 18 or more. */
// concept-owner: sticker-icons
export const iconMarkup = (name: IconName, size = 20): string =>
  `<svg class="yui-icon" data-icon="${name}" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true">${iconLayers(name)}</svg>`;
