import { isHex, normalizeHex } from "./color";
import { dirnamePath, isAbsolutePath, joinPath, relativePath } from "./paths";
import { RULES } from "./rules";
import type { Background, Config, Paint, Platform, ResolvedConfig, ResolvedPlatform, Stop } from "./types";
import { PLATFORMS } from "./types";

// path is a JSON pointer into icon-generator.json, such as "/platforms/android/size".
export class ConfigError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

export const PLATFORM_DEFAULTS: Record<Platform, Omit<ResolvedPlatform, "platform" | "background" | "color">> = {
  android: { size: 0.64, offset: [0, 0], shape: "layer", inset: 18 / 108, radius: 0 },
  ios: { size: 0.62, offset: [0, 0], shape: "square", inset: 0, radius: 0 },
  macos: { size: 0.62, offset: [0, 0], shape: "squircle", inset: 100 / 1024, radius: 0.225 },
  windows: { size: 0.7, offset: [0, 0], shape: "rounded", inset: 0.0625, radius: 0.08 },
  linux: { size: 0.62, offset: [0, 0], shape: "squircle", inset: 50 / 512, radius: 0.08 },
  web: { size: 0.56, offset: [0, 0], shape: "square", inset: 0, radius: 0 },
};

const DEFAULT_COLOR = "#ffffff";
const DEFAULT_OUT = "assets/icons";
const DEFAULT_NSH = "nsh.json";
const SHAPES = ["squircle", "rounded", "circle", "square", "none"];
const TOP_KEYS = ["version", "source", "viewBox", "background", "mark", "out", "nshJson", "ignore", "platforms"];
const MARK_KEYS = ["color", "size", "offset"];
const ENTRY_KEYS = ["size", "offset", "background", "color"];
const SHAPED_KEYS = [...ENTRY_KEYS, "shape", "inset", "radius"];
const SHAPED: Platform[] = ["windows", "linux"];

function dotted(pointer: string): string {
  return pointer.slice(1).replace(/\//g, ".");
}

function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

class Checker {
  errors: ConfigError[] = [];

  fail(path: string, message: string): void {
    this.errors.push(new ConfigError(path, `${dotted(path) || "icon-generator.json"}: ${message}`));
  }

  keys(obj: Record<string, unknown>, path: string, known: string[]): void {
    for (const k of Object.keys(obj)) {
      if (known.includes(k)) continue;
      const near = known.find((n) => editDistance(n.toLowerCase(), k.toLowerCase()) <= 2);
      this.fail(`${path}/${k}`, `unknown key${near ? `; did you mean "${near}"?` : ` (keys: ${known.join(" ")})`}`);
    }
  }

  number(v: unknown, path: string, min: number, max: number, what: string): void {
    if (typeof v !== "number" || !Number.isFinite(v)) this.fail(path, `${JSON.stringify(v)} is not a number`);
    else if (v < min || v > max) this.fail(path, `${v} is outside ${min}..${max} (${what})`);
  }

  path(v: unknown, path: string): void {
    if (typeof v !== "string" || v === "") this.fail(path, "must be a non-empty path");
    else if (isAbsolutePath(v)) this.fail(path, `${v} is absolute; write it relative to icon-generator.json`);
  }

  hex(v: unknown, path: string): void {
    if (!isHex(v)) this.fail(path, `${JSON.stringify(v)} is not a colour; write "#rrggbb" or "#rgb"`);
  }

  markColor(v: unknown, path: string): void {
    if (v !== "original") {
      if (!isHex(v)) this.fail(path, `${JSON.stringify(v)} is not a colour; write "#rrggbb", "#rgb" or "original"`);
    }
  }

  offset(v: unknown, path: string): void {
    if (!Array.isArray(v) || v.length !== 2) {
      this.fail(path, "must be [x, y]");
      return;
    }
    v.forEach((n, i) => this.number(n, `${path}/${i}`, -0.25, 0.25, "a shift as a fraction of the icon body"));
  }

  background(v: unknown, path: string): void {
    if (typeof v === "string") {
      this.hex(v, path);
      return;
    }
    if (!isObject(v)) {
      this.fail(path, 'must be a colour, or { "type": "linear" | "radial", "stops": [...] }');
      return;
    }
    if (v.type === "linear") {
      this.keys(v, path, ["type", "angle", "stops"]);
      if (v.angle !== undefined) this.number(v.angle, `${path}/angle`, -360, 360, "CSS degrees");
    } else if (v.type === "radial") {
      this.keys(v, path, ["type", "center", "radius", "stops"]);
      if (v.center !== undefined) {
        if (!Array.isArray(v.center) || v.center.length !== 2) this.fail(`${path}/center`, "must be [x, y]");
        else v.center.forEach((n, i) => this.number(n, `${path}/center/${i}`, 0, 1, "a fraction of the body"));
      }
      if (v.radius !== undefined) this.number(v.radius, `${path}/radius`, 0.05, 3, "a fraction of the body side");
    } else {
      this.fail(`${path}/type`, `${JSON.stringify(v.type)} is not "linear" or "radial"`);
      return;
    }
    if (!Array.isArray(v.stops) || v.stops.length < 2) {
      this.fail(`${path}/stops`, "a gradient needs at least 2 stops");
      return;
    }
    v.stops.forEach((s: unknown, i: number) => {
      const p = `${path}/stops/${i}`;
      if (typeof s === "string") this.hex(s, p);
      else if (isObject(s)) {
        this.keys(s, p, ["color", "at"]);
        this.hex(s.color, `${p}/color`);
        this.number(s.at, `${p}/at`, 0, 1, "a position along the gradient");
      } else this.fail(p, 'must be a colour or { "color", "at" }');
    });
  }

  size(v: unknown, path: string): void {
    this.number(v, path, 0.2, 1, "the mark box as a fraction of the icon body");
  }
}

export function parseConfig(json: unknown): { config: Config } | { errors: ConfigError[] } {
  const c = new Checker();
  if (!isObject(json)) {
    c.fail("", "must be a JSON object");
    return { errors: c.errors };
  }
  c.keys(json, "", TOP_KEYS);
  if (json.version !== 1) c.fail("/version", `${JSON.stringify(json.version)} is not a known version (expected 1)`);
  if (json.source === undefined) c.fail("/source", "is required: the mark, an .svg or .png file");
  else {
    c.path(json.source, "/source");
    if (typeof json.source === "string" && !/\.(svg|png)$/i.test(json.source))
      c.fail("/source", `${json.source} is not an .svg or .png file`);
  }
  if (json.viewBox !== undefined) {
    const vb = json.viewBox;
    if (!Array.isArray(vb) || vb.length !== 4 || !vb.every((n) => typeof n === "number" && Number.isFinite(n)))
      c.fail("/viewBox", "must be [x, y, width, height]");
    else if (vb[2] <= 0 || vb[3] <= 0) c.fail("/viewBox", "width and height must be greater than 0");
  }
  if (json.background === undefined) c.fail("/background", 'is required: a colour such as "#315bd6", or a gradient');
  else c.background(json.background, "/background");
  if (json.mark !== undefined) {
    if (!isObject(json.mark)) c.fail("/mark", "must be an object");
    else {
      c.keys(json.mark, "/mark", MARK_KEYS);
      if (json.mark.color !== undefined) c.markColor(json.mark.color, "/mark/color");
      if (json.mark.size !== undefined) c.size(json.mark.size, "/mark/size");
      if (json.mark.offset !== undefined) c.offset(json.mark.offset, "/mark/offset");
    }
  }
  if (json.out !== undefined) c.path(json.out, "/out");
  if (json.nshJson !== undefined) c.path(json.nshJson, "/nshJson");
  const out = typeof json.out === "string" ? json.out : DEFAULT_OUT;
  const nsh = typeof json.nshJson === "string" ? json.nshJson : DEFAULT_NSH;
  if (relativePath(dirnamePath(nsh), out).split("/")[0] === "..")
    c.fail("/out", `${out} is outside the directory of ${nsh}; NSH reads icon paths inside the app`);
  if (json.ignore !== undefined) {
    if (!Array.isArray(json.ignore)) c.fail("/ignore", "must be a list of warning ids");
    else
      json.ignore.forEach((id: unknown, i: number) => {
        const rule = RULES.find((r) => r.id === id);
        if (!rule) c.fail(`/ignore/${i}`, `${JSON.stringify(id)} is not a rule id`);
        else if (rule.severity === "error")
          c.fail(`/ignore/${i}`, `${rule.id} is an error; only warnings can be ignored`);
      });
  }
  if (json.platforms !== undefined) {
    if (!isObject(json.platforms)) c.fail("/platforms", "must be an object");
    else {
      c.keys(json.platforms, "/platforms", [...PLATFORMS]);
      for (const p of PLATFORMS) {
        const e = json.platforms[p];
        const path = `/platforms/${p}`;
        if (e === undefined || e === false) continue;
        if (!isObject(e)) {
          c.fail(path, "must be an object, or false to leave this platform alone");
          continue;
        }
        const shaped = SHAPED.includes(p);
        c.keys(e, path, shaped ? SHAPED_KEYS : ENTRY_KEYS);
        if (e.size !== undefined) c.size(e.size, `${path}/size`);
        if (e.offset !== undefined) c.offset(e.offset, `${path}/offset`);
        if (e.background !== undefined) c.background(e.background, `${path}/background`);
        if (e.color !== undefined) c.markColor(e.color, `${path}/color`);
        if (!shaped) continue;
        if (e.shape !== undefined && !SHAPES.includes(e.shape as string))
          c.fail(`${path}/shape`, `${JSON.stringify(e.shape)} is not one of ${SHAPES.join(" ")}`);
        if (e.inset !== undefined)
          c.number(e.inset, `${path}/inset`, 0, 0.2, "the gap around the body as a fraction of the canvas");
        if (e.radius !== undefined)
          c.number(e.radius, `${path}/radius`, 0, 0.5, "the corner radius as a fraction of the body side");
      }
    }
  }
  if (c.errors.length > 0) return { errors: c.errors };
  return { config: json as unknown as Config };
}

function stopsOf(stops: Stop[]): { color: string; at: number }[] {
  return stops.map((s, i) =>
    typeof s === "string"
      ? { color: normalizeHex(s), at: i / (stops.length - 1) }
      : { color: normalizeHex(s.color), at: s.at },
  );
}

export function toPaint(bg: Background): Paint {
  if (typeof bg === "string") return { kind: "solid", color: normalizeHex(bg) };
  if (bg.type === "linear") return { kind: "linear", angle: bg.angle ?? 180, stops: stopsOf(bg.stops) };
  return { kind: "radial", center: bg.center ?? [0.5, 0.5], radius: bg.radius ?? 0.75, stops: stopsOf(bg.stops) };
}

function colorOf(c: string): string {
  return c === "original" ? c : normalizeHex(c);
}

export function resolveConfig(config: Config): ResolvedConfig {
  const platforms: ResolvedConfig["platforms"] = {};
  const mark = config.mark ?? {};
  for (const p of PLATFORMS) {
    const raw = config.platforms?.[p];
    if (raw === false) continue;
    const e = (raw ?? {}) as Record<string, unknown>;
    const d = PLATFORM_DEFAULTS[p];
    const shaped = SHAPED.includes(p);
    platforms[p] = {
      platform: p,
      size: (e.size as number | undefined) ?? mark.size ?? d.size,
      offset: [...((e.offset as [number, number] | undefined) ?? mark.offset ?? d.offset)] as [number, number],
      background: toPaint((e.background as Background | undefined) ?? config.background),
      color: colorOf((e.color as string | undefined) ?? mark.color ?? DEFAULT_COLOR),
      shape: shaped ? ((e.shape as ResolvedPlatform["shape"] | undefined) ?? d.shape) : d.shape,
      inset: shaped ? ((e.inset as number | undefined) ?? d.inset) : d.inset,
      radius: shaped ? ((e.radius as number | undefined) ?? d.radius) : d.radius,
    };
  }
  return {
    version: 1,
    source: config.source,
    viewBox: config.viewBox ? [...config.viewBox] : null,
    out: joinPath(config.out ?? DEFAULT_OUT),
    nshJson: joinPath(config.nshJson ?? DEFAULT_NSH),
    ignore: [...(config.ignore ?? [])],
    platforms,
  };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function canonicalBackground(bg: Background): Background {
  if (typeof bg === "string") return normalizeHex(bg);
  const stops = bg.stops.map((s) =>
    typeof s === "string" ? normalizeHex(s) : { color: normalizeHex(s.color), at: s.at },
  );
  if (bg.type === "linear")
    return bg.angle !== undefined && bg.angle !== 180
      ? { type: "linear", angle: bg.angle, stops }
      : { type: "linear", stops };
  const center = bg.center && !sameJson(bg.center, [0.5, 0.5]) ? bg.center : undefined;
  const radius = bg.radius !== undefined && bg.radius !== 0.75 ? bg.radius : undefined;
  return {
    type: "radial",
    ...(center ? { center } : {}),
    ...(radius !== undefined ? { radius } : {}),
    stops,
  };
}

// Canonical object: schema key order, colours normalised, values equal to what they would inherit dropped.
export function canonicalConfig(config: Config): Config {
  const out: Record<string, unknown> = { version: config.version, source: config.source };
  if (config.viewBox) out.viewBox = config.viewBox;
  const background = canonicalBackground(config.background);
  out.background = background;
  const m = config.mark ?? {};
  const markColor = m.color !== undefined ? colorOf(m.color) : DEFAULT_COLOR;
  const markOffset = m.offset ?? [0, 0];
  const mark: Record<string, unknown> = {};
  if (markColor !== DEFAULT_COLOR) mark.color = markColor;
  if (m.size !== undefined) mark.size = m.size;
  if (!sameJson(markOffset, [0, 0])) mark.offset = markOffset;
  if (Object.keys(mark).length > 0) out.mark = mark;
  if (config.out !== undefined && joinPath(config.out) !== DEFAULT_OUT) out.out = config.out;
  if (config.nshJson !== undefined && joinPath(config.nshJson) !== DEFAULT_NSH) out.nshJson = config.nshJson;
  if (config.ignore && config.ignore.length > 0) out.ignore = config.ignore;
  const platforms: Record<string, unknown> = {};
  for (const p of PLATFORMS) {
    const e = config.platforms?.[p];
    if (e === undefined) continue;
    if (e === false) {
      platforms[p] = false;
      continue;
    }
    const d = PLATFORM_DEFAULTS[p];
    const s = e as Record<string, unknown>;
    const entry: Record<string, unknown> = {};
    if (s.size !== undefined && s.size !== (m.size ?? d.size)) entry.size = s.size;
    if (s.offset !== undefined && !sameJson(s.offset, markOffset)) entry.offset = s.offset;
    if (s.background !== undefined) {
      const b = canonicalBackground(s.background as Background);
      if (!sameJson(b, background)) entry.background = b;
    }
    if (s.color !== undefined && colorOf(s.color as string) !== markColor) entry.color = colorOf(s.color as string);
    if (SHAPED.includes(p)) {
      if (s.shape !== undefined && s.shape !== d.shape) entry.shape = s.shape;
      if (s.inset !== undefined && s.inset !== d.inset) entry.inset = s.inset;
      if (s.radius !== undefined && s.radius !== d.radius) entry.radius = s.radius;
    }
    if (Object.keys(entry).length > 0) platforms[p] = entry;
  }
  if (Object.keys(platforms).length > 0) out.platforms = platforms;
  return out as unknown as Config;
}

function isFlat(v: unknown): boolean {
  if (Array.isArray(v)) return v.every((x) => typeof x !== "object" || x === null || (isObject(x) && isFlat(x)));
  if (isObject(v)) return Object.values(v).every((x) => typeof x !== "object" || x === null || isFlat(x));
  return true;
}

function inline(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(inline).join(", ")}]`;
  if (isObject(v))
    return `{ ${Object.entries(v)
      .map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`)
      .join(", ")} }`;
  return JSON.stringify(v);
}

// Arrays of plain values, and objects inside arrays, stay on one line.
export function stringifyJson(v: unknown, indent = ""): string {
  const next = indent + "  ";
  if (Array.isArray(v)) {
    if (v.length === 0 || isFlat(v)) return inline(v);
    return `[\n${v.map((x) => next + (isObject(x) && isFlat(x) ? inline(x) : stringifyJson(x, next))).join(",\n")}\n${indent}]`;
  }
  if (isObject(v)) {
    const entries = Object.entries(v);
    if (entries.length === 0) return "{}";
    return `{\n${entries.map(([k, x]) => `${next}${JSON.stringify(k)}: ${stringifyJson(x, next)}`).join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(v);
}

export function formatConfig(config: Config): string {
  return stringifyJson(canonicalConfig(config)) + "\n";
}
