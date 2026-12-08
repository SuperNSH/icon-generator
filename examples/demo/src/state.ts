import { computed, signal } from "nsh";
import {
  PLATFORMS,
  WORST_CASE_METRICS,
  analyticRules,
  formatConfig,
  gapRules,
  previewScenes,
  resolveConfig,
  type Assets,
  type Background,
  type Config,
  type MarkColor,
  type MarkMetrics,
  type Platform,
  type Shape,
} from "./core";
import { DEMO_CONFIG, DEMO_MARK, DEMO_METRICS, SQUARE_MARK, SQUARE_METRICS, WIDE_MARK, WIDE_METRICS } from "./marks";

export type Preset = "demo" | "wide" | "square" | "pasted" | "project";
export type Tone = "light" | "dark";
export type Section = "all" | "android" | "apple" | "windows" | "linux" | "web" | "notifications";
// A platform entry of icon-generator.json; shape, inset and radius are read for windows and linux only.
export interface Entry {
  size?: number;
  offset?: [number, number];
  background?: Background;
  color?: MarkColor;
  shape?: Shape;
  inset?: number;
  radius?: number;
}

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
export const problems = computed(() => [
  ...analyticRules(resolved(), metrics() ?? WORST_CASE_METRICS, { predictSafeZone: true }),
  ...gapRules(resolved(), null),
]);
export const filter = signal<Section>("all");
export const platformTab = signal<Platform>("android");

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function update(fn: (c: Config) => void): void {
  const next = clone(config());
  fn(next);
  config.set(next);
}

export function entryOf(c: Config, p: Platform): Entry | false | undefined {
  return c.platforms?.[p] as Entry | false | undefined;
}

export function updateEntry(p: Platform, fn: (e: Entry) => void): void {
  update((c) => {
    const platforms = (c.platforms ??= {}) as Record<Platform, Entry | false | undefined>;
    const e = platforms[p] || {};
    fn(e);
    platforms[p] = e;
  });
}

export function setManaged(p: Platform, on: boolean): void {
  update((c) => {
    const platforms = (c.platforms ??= {}) as Record<Platform, Entry | false | undefined>;
    if (on) delete platforms[p];
    else platforms[p] = false;
  });
}

// An override with no values is an empty entry; formatConfig drops it.
export function setOverride(p: Platform, on: boolean): void {
  update((c) => {
    const platforms = (c.platforms ??= {}) as Record<Platform, Entry | false | undefined>;
    if (on) platforms[p] = platforms[p] || {};
    else delete platforms[p];
  });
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
