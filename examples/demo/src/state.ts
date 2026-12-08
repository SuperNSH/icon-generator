import { computed, signal } from "nsh";
import {
  PLATFORMS,
  draftRules,
  formatConfig,
  previewScenes,
  resolveConfig,
  withConfig,
  withEntry,
  withManaged,
  withOverride,
  type Assets,
  type Config,
  type Entry,
  type MarkMetrics,
  type Platform,
} from "./core";
import { DEMO_CONFIG, DEMO_MARK, DEMO_METRICS, SQUARE_MARK, SQUARE_METRICS, WIDE_MARK, WIDE_METRICS } from "./marks";

export type Preset = "demo" | "wide" | "square" | "pasted" | "project";
export type Tone = "light" | "dark";
export type Section = "all" | "android" | "apple" | "windows" | "linux" | "web" | "notifications";

const DEMO: Config = DEMO_CONFIG;
const DEMO_ASSETS: Assets = { source: { kind: "svg", path: "icon-source.svg", text: DEMO_MARK } };
export const DEFAULT_ACCENT = "#0067c0";

export const config = signal<Config>(DEMO);
export const assets = signal<Assets>(DEMO_ASSETS);
// null after a paste: rules use WORST_CASE_METRICS and the cards say so.
export const metrics = signal<MarkMetrics | null>(DEMO_METRICS);
export const preset = signal<Preset>("demo");
export const wallpaper = signal<Tone>("light");
export const accent = signal(DEFAULT_ACCENT);
export const project = signal<{ dir: string } | null>(null);
export const savedText = signal(formatConfig(DEMO));
export const dirty = computed(() => formatConfig(config()) !== savedText());
export const resolved = computed(() => resolveConfig(config()));
export const scenes = computed(() =>
  previewScenes(resolved(), assets(), metrics(), { themeAccent: accent(), wallpaper: wallpaper() }),
);
export const problems = computed(() => draftRules(resolved(), metrics(), null));
export const filter = signal<Section>("all");
export const platformTab = signal<Platform>("android");

export function update(fn: (c: Config) => void): void {
  config.set(withConfig(config(), fn));
}

export function updateEntry(p: Platform, fn: (e: Entry) => void): void {
  config.set(withEntry(config(), p, fn));
}

export function setManaged(p: Platform, on: boolean): void {
  config.set(withManaged(config(), p, on));
}

export function setOverride(p: Platform, on: boolean): void {
  config.set(withOverride(config(), p, on));
}

export function usePreset(next: "demo" | "wide" | "square"): void {
  const table = {
    demo: [DEMO_MARK, DEMO_METRICS, "icon-source.svg"],
    wide: [WIDE_MARK, WIDE_METRICS, "wide.svg"],
    square: [SQUARE_MARK, SQUARE_METRICS, "square.svg"],
  } as const;
  const [text, m, path] = table[next];
  preset.set(next);
  assets.set({ source: { kind: "svg", path, text } });
  metrics.set(m);
}

export function usePasted(text: string): void {
  preset.set("pasted");
  assets.set({ source: { kind: "svg", path: "pasted.svg", text } });
  metrics.set(null);
}

export function reset(): void {
  config.set(DEMO);
  assets.set(DEMO_ASSETS);
  metrics.set(DEMO_METRICS);
  preset.set("demo");
  project.set(null);
  savedText.set(formatConfig(DEMO));
}

export function command(): string {
  const p = project();
  return p ? `supernsh-icon-generator generate --cwd ${p.dir}` : "supernsh-icon-generator generate";
}

export const managedPlatforms = computed(() => PLATFORMS.filter((p) => resolved().platforms[p]));
