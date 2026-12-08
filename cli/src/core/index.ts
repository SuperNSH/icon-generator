// The public surface of core: the only file the demo imports.
export type {
  Asset,
  Assets,
  Background,
  Config,
  DecodedPng,
  Image,
  Lock,
  LockOutput,
  MarkColor,
  MarkMetrics,
  NshIcon,
  OutputJob,
  Paint,
  Placement,
  Platform,
  Problem,
  ResolvedConfig,
  ResolvedPlatform,
  Severity,
  Shape,
  Stop,
} from "./types";
export { PLATFORMS } from "./types";
export { contrastRatio, mix, parseHex, relativeLuminance, toHex } from "./color";
export { ConfigError, PLATFORM_DEFAULTS, formatConfig, parseConfig, resolveConfig } from "./config";
export type { Mark } from "./svg";
export { MarkError, embedMark, parseMark, readPngHeader } from "./svg";
export { ANDROID, BODY, CANVAS, GEOMETRY, WORST_CASE_METRICS, fmt, maxSize, placeMark, reachPx } from "./geometry";
export { ANDROID_MASKS, circle, continuousRect, maskPath, rasterizePath, roundedRect } from "./shapes";
export { composeAll, composeMarkProbe, composePlatform } from "./compose";
export { JsonError, buildNshIcon, patchNshJson, readNshIcon, tokenizeJson } from "./nshjson";
export type { PixelTarget, RuleDef } from "./rules";
export { RULES, analyticRules, applyIgnore, draftRules, gapRules, nshRules, pixelRules } from "./rules";
export { LockError, OUTPUT_FILES, buildLock, canonicalInputs, formatLock, parseLock } from "./lock";
export { dirnamePath, joinPath, relativePath, toPosix } from "./paths";
export type { Scene, SceneId } from "./preview";
export { SCENE_IDS, previewScenes } from "./preview";
export type { BackgroundKind, Entry } from "./edit";
export {
  backgroundKind,
  entryOf,
  firstColor,
  ignorable,
  markPresets,
  stopColor,
  switchBackground,
  withConfig,
  withEntry,
  withIgnore,
  withManaged,
  withOverride,
  withStop,
} from "./edit";
