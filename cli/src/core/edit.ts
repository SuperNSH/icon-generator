// Config edits shared by the demo's tweaker and interactive mode. Each returns a new Config.
import { mix, parseHex, relativeLuminance } from "./color";
import type { Background, Config, MarkColor, Platform, Problem, Shape, Stop } from "./types";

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

type Entries = Record<Platform, Entry | false | undefined>;

// JSON copies: the demo runs on QuickJS, where structuredClone is not assumed.
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function withConfig(c: Config, fn: (next: Config) => void): Config {
  const next = clone(c);
  fn(next);
  return next;
}

export function entryOf(c: Config, p: Platform): Entry | false | undefined {
  return c.platforms?.[p] as Entry | false | undefined;
}

export function withEntry(c: Config, p: Platform, fn: (e: Entry) => void): Config {
  return withConfig(c, (next) => {
    const platforms = (next.platforms ??= {}) as Entries;
    const e = platforms[p] || {};
    fn(e);
    platforms[p] = e;
  });
}

export function withManaged(c: Config, p: Platform, on: boolean): Config {
  return withConfig(c, (next) => {
    const platforms = (next.platforms ??= {}) as Entries;
    if (on) delete platforms[p];
    else platforms[p] = false;
  });
}

// An override with no values is an empty entry; formatConfig drops it.
export function withOverride(c: Config, p: Platform, on: boolean): Config {
  return withConfig(c, (next) => {
    const platforms = (next.platforms ??= {}) as Entries;
    if (on) platforms[p] = platforms[p] || {};
    else delete platforms[p];
  });
}

export function withIgnore(c: Config, id: string, on: boolean): Config {
  return withConfig(c, (next) => {
    const rest = (next.ignore ?? []).filter((x) => x !== id);
    next.ignore = on ? [...rest, id].sort() : rest;
  });
}

// Warnings shown now, and those already ignored, can be ignored by id.
export function ignorable(c: Config, problems: Problem[]): string[] {
  const ids = new Set(c.ignore ?? []);
  for (const p of problems) if (p.severity === "warn") ids.add(p.id);
  return [...ids].sort();
}

export type BackgroundKind = "solid" | "linear" | "radial";

export function backgroundKind(bg: Background): BackgroundKind {
  return typeof bg === "string" ? "solid" : bg.type;
}

export function stopColor(s: Stop): string {
  return typeof s === "string" ? s : s.color;
}

export function firstColor(bg: Background): string {
  return typeof bg === "string" ? bg : stopColor(bg.stops[0] ?? "#000000");
}

// Keeps the first colour; a gradient made from a solid gets a lighter second stop.
export function switchBackground(bg: Background, kind: BackgroundKind): Background {
  const c = firstColor(bg);
  const stops: Stop[] = typeof bg === "string" ? [bg] : bg.stops;
  const two: Stop[] = stops.length > 1 ? stops : [c, mix(c, "#ffffff", 0.35)];
  if (kind === "solid") return c;
  if (kind === "linear") return { type: "linear", angle: 135, stops: two };
  return { type: "radial", stops: two };
}

export function withStop(bg: Background, i: number, hex: string): Background {
  if (typeof bg === "string") return hex;
  const stops = bg.stops.map((s, j) => {
    if (j !== i) return s;
    return typeof s === "string" ? hex : { ...s, color: hex };
  });
  return { ...bg, stops };
}

// White, black, and a tint of the background that stands out on it.
export function markPresets(bg: Background): string[] {
  const c = firstColor(bg);
  const tint = relativeLuminance(parseHex(c)) > 0.4 ? mix(c, "#000000", 0.7) : mix(c, "#ffffff", 0.8);
  return ["#ffffff", "#000000", tint];
}
