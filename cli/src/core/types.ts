// Shared types. The config types are the reference schema for icon-generator.json (docs/config.md).

export type Platform = "android" | "ios" | "macos" | "windows" | "linux" | "web";
// nsh.json key order.
export const PLATFORMS: readonly Platform[] = ["android", "ios", "macos", "windows", "linux", "web"];

// "#rgb" or "#rrggbb", any case; stored lowercased as "#rrggbb". No alpha.
export type Hex = string;
export type Stop = Hex | { color: Hex; at: number };
export type Background =
  | Hex
  | { type: "linear"; angle?: number; stops: Stop[] }
  | { type: "radial"; center?: [number, number]; radius?: number; stops: Stop[] };
export type MarkColor = Hex | "original";
export type Shape = "squircle" | "rounded" | "circle" | "square" | "none";

export interface Placement {
  size?: number;
  offset?: [number, number];
}
export interface PlatformEntry extends Placement {
  background?: Background;
  color?: MarkColor;
}
export interface ShapedEntry extends PlatformEntry {
  shape?: Shape;
  inset?: number;
  radius?: number;
}

export interface Config {
  version: 1;
  source: string;
  viewBox?: [number, number, number, number];
  background: Background;
  mark?: { color?: MarkColor } & Placement;
  out?: string;
  nshJson?: string;
  ignore?: string[];
  platforms?: {
    android?: false | PlatformEntry;
    ios?: false | PlatformEntry;
    macos?: false | PlatformEntry;
    windows?: false | ShapedEntry;
    linux?: false | ShapedEntry;
    web?: false | PlatformEntry;
  };
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}
export type Paint =
  | { kind: "solid"; color: string }
  | { kind: "linear"; angle: number; stops: { color: string; at: number }[] }
  | {
      kind: "radial";
      center: [number, number];
      radius: number;
      stops: { color: string; at: number }[];
    };

export interface ResolvedPlacement {
  size: number;
  offset: [number, number];
}
export interface ResolvedPlatform extends ResolvedPlacement {
  platform: Platform;
  background: Paint;
  color: string;
  shape: Shape | "layer";
  inset: number;
  radius: number;
}
export interface ResolvedConfig {
  version: 1;
  source: string;
  viewBox: [number, number, number, number] | null;
  out: string;
  nshJson: string;
  ignore: string[];
  // Absent = false (unmanaged).
  platforms: Partial<Record<Platform, ResolvedPlatform>>;
}

// Input bytes the caller loaded. Paths are config-relative, as written in the config.
export type Asset =
  | { kind: "svg"; path: string; text: string }
  | { kind: "png"; path: string; base64: string; width: number; height: number };
export interface Assets {
  source: Asset;
}

// box: painted bbox as fractions of the mark box (x0, y0, x1, y1).
export interface MarkMetrics {
  reach: number;
  box: [number, number, number, number];
}

export interface OutputJob {
  id: string;
  platform: Platform;
  file: string;
  size: number;
  alpha: boolean;
  svg: string;
}

export type AndroidIcon = { foreground: string; background: string; monochrome?: string };
export type NshIcon = Partial<Record<Platform, string | AndroidIcon>>;

export type Severity = "error" | "warn";
export interface Problem {
  id: string;
  severity: Severity;
  platform?: Platform;
  file?: string;
  message: string;
  fix: string;
}

// 8-bit RGBA, unpremultiplied.
export interface Image {
  width: number;
  height: number;
  data: Uint8Array;
}
export interface DecodedPng {
  image: Image;
  colourType: number;
  hasTrns: boolean;
}

export interface LockOutput {
  width: number;
  height: number;
  sha256: string;
}
export interface Lock {
  lock: 1;
  geometry: number;
  inputs: string;
  mark: MarkMetrics;
  outputs: Record<string, LockOutput>;
  nshIcon: NshIcon;
}
