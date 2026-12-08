// The settings rows (plan 7.4), the derived values they read, and the screen layout update and view share.
import { isAbsolute, join, normalize, relative } from "node:path";
import {
  PLATFORMS,
  applyIgnore,
  backgroundKind,
  draftRules,
  entryOf,
  firstColor,
  formatConfig,
  markPresets,
  parseConfig,
  previewScenes,
  resolveConfig,
  stopColor,
  switchBackground,
  toPosix,
  withConfig,
  withEntry,
  withManaged,
  withOverride,
  withStop,
  type Background,
  type BackgroundKind,
  type Config,
  type Platform,
  type Problem,
  type ResolvedConfig,
  type Scene,
  type Shape,
} from "../core";
import { sortProblems } from "../commands/generate";
import type { State } from "./state";

// The first is the demo's accent; the rest are fixed (typing an accent is not in 0.2.0).
export const ACCENTS = ["#0067c0", "#c42b1c", "#107c10", "#8764b8"];
export const PRESETS = ["#315bd6", "#0f766e", "#16a34a", "#ca8a04", "#ea580c", "#dc2626", "#7c3aed", "#111827"];
const KINDS: BackgroundKind[] = ["solid", "linear", "radial"];
const SHAPES: Shape[] = ["squircle", "rounded", "circle", "square", "none"];
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export interface TextSpec {
  kind: "path" | "hex" | "number";
  initial: string;
  // The new config, or why the text is refused. Path rows load the file first (update.ts) and have no apply.
  apply?(c: Config, text: string): Config | string;
}

export interface Row {
  id: string;
  label: string;
  value: string;
  indent?: boolean;
  checkbox?: boolean; // platform rows: [x] managed, [ ] not
  slider?: number; // 0..1
  swatch?: string; // hex
  error?: boolean;
  dim?: boolean;
  platform?: Platform;
  enter?: "edit" | "next" | "open";
  step?(c: Config, n: number): Config;
  reset?(c: Config): Config;
  toggle?(c: Config): Config;
  text?: TextSpec;
}

// Derived values, recomputed only when the draft, the source, nsh.json or the preview options change.
export interface Derived {
  errors: string[]; // parseConfig messages
  resolved: ResolvedConfig | null;
  problems: Problem[]; // sorted, before ignore
  shown: Problem[];
  ignored: Problem[];
  scenes: Scene[];
}

let memo: { key: unknown[]; value: Derived } | null = null;

export function derive(s: State): Derived {
  const key = [s.draft, s.source, s.app?.nshText, s.scene.tone, s.scene.accent];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.value;
  const parsed = parseConfig(s.draft);
  const errors = "errors" in parsed ? parsed.errors.map((e) => e.message) : [];
  const resolved = "errors" in parsed ? null : resolveConfig(parsed.config);
  const problems: Problem[] = errors.map((message) => ({
    id: "config",
    severity: "error",
    message,
    fix: "edit icon-generator.json",
  }));
  if (s.source.kind === "error")
    problems.push({ id: "source", severity: "error", message: s.source.message, fix: "choose a source that loads" });
  const ok = s.source.kind === "ok" ? s.source : null;
  if (resolved) {
    const size: [number, number] | undefined =
      ok?.assets.source.kind === "png" ? [ok.assets.source.width, ok.assets.source.height] : undefined;
    problems.push(...draftRules(resolved, ok?.metrics ?? null, nshJson(s.app?.nshText ?? null), size));
  }
  const sorted = sortProblems(problems);
  const { shown } = applyIgnore(sorted, s.draft.ignore ?? []);
  const scenes =
    resolved && ok
      ? previewScenes(resolved, ok.assets, ok.metrics, {
          themeAccent: ACCENTS[s.scene.accent] ?? ACCENTS[0]!,
          wallpaper: s.scene.tone,
        })
      : [];
  const value = {
    errors,
    resolved,
    problems: sorted,
    shown,
    ignored: sorted.filter((p) => !shown.includes(p)),
    scenes,
  };
  memo = { key, value };
  return value;
}

function nshJson(text: string | null): unknown {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function isDirty(s: State): boolean {
  return formatConfig(s.draft) !== s.saved;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  small: boolean; // below 80 columns: narrower settings, short hint row
  settings: Rect;
  preview: Rect;
  image: Rect; // where the picture may go, inside the preview panel
  note: Rect;
  strip: Rect;
}

export const MIN = { cols: 60, rows: 20 };

export function tooSmall(size: { cols: number; rows: number }): boolean {
  return size.cols < MIN.cols || size.rows < MIN.rows;
}

export function layout(size: { cols: number; rows: number }): Layout {
  const small = size.cols < 80;
  const strip = size.rows >= 24 ? 4 : 1;
  const h = size.rows - 2 - strip;
  const sw = small ? 30 : 34;
  const pw = size.cols - sw;
  const inner = { x: sw + 1, y: 2, w: pw - 2, h: h - 2 };
  const noteH = inner.h >= 12 ? 3 : 2;
  return {
    small,
    settings: { x: 0, y: 1, w: sw, h },
    preview: { x: sw, y: 1, w: pw, h },
    image: { x: inner.x, y: inner.y, w: inner.w, h: inner.h - noteH - 1 },
    note: { x: inner.x, y: inner.y + inner.h - noteH, w: inner.w, h: noteH },
    strip: { x: 0, y: 1 + h, w: size.cols, h: strip },
  };
}

function decimals(step: number): number {
  if (step >= 1) return 0;
  return step >= 0.01 ? 2 : 3;
}

function quantise(v: number, step: number, min: number, max: number): number {
  const r = Number((Math.round(v / step) * step).toFixed(decimals(step)));
  return Math.min(max, Math.max(min, r));
}

interface Num {
  min: number;
  max: number;
  step: number;
}

function numberRow(
  id: string,
  label: string,
  value: number,
  n: Num,
  set: (c: Config, v: number) => Config,
  reset: (c: Config) => Config,
  extra: Partial<Row> = {},
): Row {
  const shown = value.toFixed(decimals(n.step));
  return {
    id,
    label,
    value: shown,
    slider: (value - n.min) / (n.max - n.min),
    enter: "edit",
    step: (c, k) => set(c, quantise(value + k * n.step, n.step, n.min, n.max)),
    reset,
    text: {
      kind: "number",
      initial: shown,
      apply: (c, t) => {
        const v = Number(t.trim());
        if (t.trim() === "" || !Number.isFinite(v) || v < n.min || v > n.max)
          return `a number from ${n.min} to ${n.max}`;
        return set(c, v);
      },
    },
    ...extra,
  };
}

function hexApply(set: (c: Config, hex: string) => Config): (c: Config, t: string) => Config | string {
  return (c, t) => (HEX.test(t.trim()) ? set(c, t.trim().toLowerCase()) : "a colour like #315bd6");
}

function cycle<T>(list: readonly T[], current: T, n: number): T {
  const i = Math.max(0, list.indexOf(current));
  return list[(((i + Math.sign(n)) % list.length) + list.length) % list.length]!;
}

function setBackground(c: Config, bg: Background): Config {
  return withConfig(c, (next) => void (next.background = bg));
}

function backgroundRows(c: Config): Row[] {
  const bg = c.background;
  const kind = backgroundKind(bg);
  const rows: Row[] = [
    {
      id: "bg.kind",
      label: "Background",
      value: kind,
      enter: "next",
      step: (x, n) => setBackground(x, switchBackground(x.background, cycle(KINDS, kind, n))),
    },
  ];
  const stops = typeof bg === "string" ? [bg] : bg.stops;
  stops.forEach((s, i) => {
    const hex = stopColor(s);
    rows.push({
      id: `bg.stop.${i}`,
      label: kind === "solid" ? "  colour" : `  stop ${i + 1}`,
      value: hex,
      swatch: hex,
      enter: "edit",
      text: { kind: "hex", initial: hex, apply: hexApply((x, h) => setBackground(x, withStop(x.background, i, h))) },
    });
  });
  if (typeof bg === "object" && bg.type === "linear")
    rows.push(
      numberRow(
        "bg.angle",
        "  angle",
        bg.angle ?? 180,
        { min: 0, max: 359, step: 1 },
        (x, v) => setBackground(x, { ...bg, angle: v }),
        (x) => setBackground(x, { type: "linear", stops: bg.stops }),
      ),
    );
  if (typeof bg === "object" && bg.type === "radial") {
    const center = bg.center ?? [0.5, 0.5];
    const without = (key: "radius" | "center") => {
      const { [key]: _, ...rest } = bg;
      return rest;
    };
    rows.push(
      numberRow(
        "bg.radius",
        "  radius",
        bg.radius ?? 0.75,
        { min: 0.05, max: 3, step: 0.01 },
        (x, v) => setBackground(x, { ...bg, radius: v }),
        (x) => setBackground(x, without("radius")),
      ),
      numberRow(
        "bg.cx",
        "  centre x",
        center[0],
        { min: 0, max: 1, step: 0.01 },
        (x, v) => setBackground(x, { ...bg, center: [v, center[1]] }),
        (x) => setBackground(x, { ...bg, center: [0.5, center[1]] }),
      ),
      numberRow(
        "bg.cy",
        "  centre y",
        center[1],
        { min: 0, max: 1, step: 0.01 },
        (x, v) => setBackground(x, { ...bg, center: [center[0], v] }),
        (x) => setBackground(x, { ...bg, center: [center[0], 0.5] }),
      ),
    );
  }
  return rows;
}

function markRows(c: Config): Row[] {
  const color = c.mark?.color ?? "#ffffff";
  const presets = markPresets(c.background);
  const setColor = (x: Config, v: string) => withConfig(x, (n) => void (n.mark = { ...n.mark, color: v }));
  const size = c.mark?.size;
  const offset = c.mark?.offset ?? [0, 0];
  const setOffset = (x: Config, o: [number, number]) =>
    withConfig(x, (n) => {
      n.mark = { ...n.mark, offset: o };
      if (o[0] === 0 && o[1] === 0) delete n.mark.offset;
    });
  const OFFSET = { min: -0.25, max: 0.25, step: 0.005 };
  return [
    {
      id: "mark.color",
      label: "Mark colour",
      value: color,
      ...(color === "original" ? {} : { swatch: color }),
      enter: "edit",
      step: (x, n) => setColor(x, cycle(presets, color, n)),
      toggle: (x) => setColor(x, color === "original" ? "#ffffff" : "original"),
      reset: (x) => withConfig(x, (n) => void delete n.mark?.color),
      text: { kind: "hex", initial: color === "original" ? "" : color, apply: hexApply(setColor) },
    },
    numberRow(
      "mark.size",
      "Size",
      size ?? 0.62,
      { min: 0.2, max: 1, step: 0.01 },
      (x, v) => withConfig(x, (n) => void (n.mark = { ...n.mark, size: v })),
      (x) => withConfig(x, (n) => void delete n.mark?.size),
      { dim: size === undefined },
    ),
    numberRow(
      "mark.offset.x",
      "Offset x",
      offset[0],
      OFFSET,
      (x, v) => setOffset(x, [v, offset[1]]),
      (x) => setOffset(x, [0, offset[1]]),
    ),
    numberRow(
      "mark.offset.y",
      "Offset y",
      offset[1],
      OFFSET,
      (x, v) => setOffset(x, [offset[0], v]),
      (x) => setOffset(x, [offset[0], 0]),
    ),
  ];
}

function platformRows(c: Config, r: ResolvedConfig | null, p: Platform, open: boolean): Row[] {
  const entry = entryOf(c, p);
  const rp = r?.platforms[p];
  const managed = entry !== false;
  const value = rp
    ? `${rp.size.toFixed(2)}${entry && entry.size !== undefined ? "*" : ""} ${rp.offset[0].toFixed(2)} ${rp.offset[1].toFixed(2)}`
    : "not managed";
  const rows: Row[] = [
    {
      id: `platform.${p}`,
      label: p,
      value,
      checkbox: managed,
      dim: !managed,
      platform: p,
      enter: "open",
      toggle: (x) => withManaged(x, p, !managed),
      reset: (x) => withOverride(x, p, false),
    },
  ];
  if (!open || !rp || !managed) return rows;
  const e = entry || {};
  const set = (fn: (en: NonNullable<typeof e>) => void) => (x: Config) => withEntry(x, p, fn);
  const OFFSET = { min: -0.25, max: 0.25, step: 0.005 };
  const sub = (row: Row): Row => ({ ...row, indent: true, platform: p });
  rows.push(
    sub(
      numberRow(
        `${p}.size`,
        "Size",
        rp.size,
        { min: 0.2, max: 1, step: 0.01 },
        (x, v) => withEntry(x, p, (en) => void (en.size = v)),
        set((en) => void delete en.size),
      ),
    ),
    sub(
      numberRow(
        `${p}.offset.x`,
        "Offset x",
        rp.offset[0],
        OFFSET,
        (x, v) => withEntry(x, p, (en) => void (en.offset = [v, rp.offset[1]])),
        set((en) => void delete en.offset),
      ),
    ),
    sub(
      numberRow(
        `${p}.offset.y`,
        "Offset y",
        rp.offset[1],
        OFFSET,
        (x, v) => withEntry(x, p, (en) => void (en.offset = [rp.offset[0], v])),
        set((en) => void delete en.offset),
      ),
    ),
  );
  for (const row of rows.slice(1)) if (rowOverridden(e, row.id)) row.value += "*";
  if (e.background !== undefined)
    rows.push(
      sub({
        id: `${p}.bg`,
        label: "Background",
        value: `${backgroundKind(e.background)} ${firstColor(e.background)}`,
        dim: true,
      }),
    );
  if (e.color !== undefined) rows.push(sub({ id: `${p}.color`, label: "Mark colour", value: e.color, dim: true }));
  if (p === "windows" || p === "linux") {
    const shape = rp.shape as Shape;
    rows.push(
      sub({
        id: `${p}.shape`,
        label: "Shape",
        value: shape + (e.shape !== undefined ? "*" : ""),
        enter: "next",
        step: (x, n) => withEntry(x, p, (en) => void (en.shape = cycle(SHAPES, shape, n))),
        reset: set((en) => void delete en.shape),
      }),
      sub(
        numberRow(
          `${p}.inset`,
          "Inset",
          rp.inset,
          { min: 0, max: 0.2, step: 0.005 },
          (x, v) => withEntry(x, p, (en) => void (en.inset = v)),
          set((en) => void delete en.inset),
        ),
      ),
    );
    if (shape === "rounded")
      rows.push(
        sub(
          numberRow(
            `${p}.radius`,
            "Radius",
            rp.radius,
            { min: 0, max: 0.5, step: 0.01 },
            (x, v) => withEntry(x, p, (en) => void (en.radius = v)),
            set((en) => void delete en.radius),
          ),
        ),
      );
  }
  return rows;
}

function rowOverridden(e: { size?: number; offset?: [number, number] }, id: string): boolean {
  if (id.endsWith(".size")) return e.size !== undefined;
  return e.offset !== undefined;
}

// The editor's rows, in the order plan 7.4 gives (the PTY test counts on it).
export function fields(s: State): Row[] {
  const c = s.draft;
  const r = derive(s).resolved;
  return [
    {
      id: "source",
      label: "Source",
      value: c.source,
      error: s.source.kind === "error",
      enter: "edit",
      text: { kind: "path", initial: c.source },
    },
    ...backgroundRows(c),
    ...markRows(c),
    ...PLATFORMS.flatMap((p) => platformRows(c, r, p, s.focus.open === p)),
    { id: "out", label: "Out", value: c.out ?? "assets/icons", dim: true },
    { id: "nshJson", label: "nsh.json", value: c.nshJson ?? "nsh.json", dim: true },
  ];
}

// The new-config screen (plan 8.3): source, background, mark colour, Continue.
export function newRows(s: State): Row[] {
  const c = s.draft;
  const bg = typeof c.background === "string" ? c.background : firstColor(c.background);
  const color = c.mark?.color ?? "#ffffff";
  return [
    {
      id: "source",
      label: "Source",
      value: c.source,
      error: s.source.kind === "error",
      enter: "edit",
      text: { kind: "path", initial: c.source },
    },
    {
      id: "new.bg",
      label: "Background",
      value: bg,
      ...(HEX.test(bg) ? { swatch: bg } : {}),
      enter: "edit",
      text: { kind: "hex", initial: bg, apply: hexApply((x, h) => setBackground(x, h)) },
    },
    {
      id: "new.color",
      label: "Mark colour",
      value: color,
      ...(HEX.test(color) ? { swatch: color } : {}),
      enter: "edit",
      text: {
        kind: "hex",
        initial: color === "original" ? "" : color,
        apply: hexApply((x, h) => withConfig(x, (n) => void (n.mark = { color: h }))),
      },
    },
    { id: "new.continue", label: "Continue", value: "", enter: "next" },
  ];
}

// A typed path as the config stores it: relative to the app directory, with "/".
export function storedPath(dir: string, text: string): string {
  const t = text.trim();
  return toPosix(isAbsolute(t) ? relative(dir, t) || "." : normalize(t));
}

export function absolute(dir: string, path: string): string {
  return isAbsolute(path) ? path : join(dir, path);
}
