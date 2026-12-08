// The demo's scenes (package B). Stub until B fills it in.
import type { Assets, MarkMetrics, Platform, ResolvedConfig } from "./types";

export const SCENE_IDS = [
  "android-masks",
  "android-themed",
  "android-legacy-compare",
  "ios-home",
  "ios-dark",
  "ios-tinted",
  "ipad-home",
  "macos-15-dock",
  "macos-26-dock",
  "macos-26-fullbleed-compare",
  "windows-taskbar",
  "windows-start",
  "linux-dash",
  "web-tab",
  "web-android-install",
  "notify-android-statusbar",
  "notify-ios-banner",
  "notify-macos",
  "notify-windows",
] as const;
export type SceneId = (typeof SCENE_IDS)[number];

export interface Scene {
  id: SceneId;
  platform: Platform;
  section: "android" | "apple" | "windows" | "linux" | "web" | "notifications";
  title: string;
  note: string;
  gap: string | null;
  width: number;
  height: number;
  svg: string;
}

export function previewScenes(
  _config: ResolvedConfig,
  _assets: Assets,
  _metrics: MarkMetrics | null,
  _options: { themeAccent: string; wallpaper: "light" | "dark" },
): Scene[] {
  return [];
}
