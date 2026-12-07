export { fmtCoords, fmtDate, ordinal } from "./format";
export { CARD, SHAPES, cardHeightUnits, geometryOf, layoutCard } from "./layout";
export type { CaptionLine, CardGeometry, CardLayout, CardSpec, LineKind, Shape, ShapeDef } from "./layout";
export { CARD_FONT_FAMILY, cardFont, loadCardFonts } from "./fonts";
export { INTROS, assignIntro } from "./intros";
export type { Intro, IntroId } from "./intros";
export {
  NEUTRAL_PALETTE,
  TIERS,
  TONES,
  VARIATION_RULES,
  deriveTexture,
  deriveTier,
  deriveTone,
  deriveToneStrength,
  deriveVariation,
  knownToneStrength,
  paletteFor,
  seasonStep,
  sunStep,
  variationSeed,
  whiteBalance,
  withOverrides,
  withWash,
} from "./variation";
export type {
  Palette,
  PlaceKindLike,
  SeedFacts,
  Tier,
  TierDef,
  Tone,
  ToneDef,
  ToneFacts,
  Variation,
  VariationInputs,
  VariationOverrides,
} from "./variation";
export { MOTIONS, knownMotion } from "./motions";
export type { Motion, MotionDef } from "./motions";
export { GREY_SATURATION, paletteFromPixels } from "./palette";
export { hexToHsl, hslToHex, rgbToHsl } from "./colour";
export { captureInstant, sunElevation } from "./sun";
export { TEXTURES, foilFill, grainFilter, mottleFilter, wearStrokes } from "./textures";
export type { BorderDraw, Texture, TextureDef, TextureFragments } from "./textures";
export { borderDataUrl, borderSvg, mulberry32, svgDataUrl } from "./border";
export {
  CAPTION_INK,
  CAPTION_MIN_CONTRAST,
  COORDS_INK,
  COORDS_MIN_CONTRAST,
  clearsCaptionFloor,
  contrastRatio,
  lightenToCaptionFloor,
  relativeLuminance,
  withCaptionContrast,
} from "./contrast";
export { Card } from "./Card";
export type { CardPhoto, CardProps } from "./Card";
export { PRINT_DPI, PRINT_FALLBACK_WIDTHS, drawCard, ellipsize, printDimensions, renderPng } from "./renderPng";
export type { CanvasTarget, Ctx2D, DrawSpec, PrintDims, RenderPngInput, RenderPngResult } from "./renderPng";
