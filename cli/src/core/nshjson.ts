// Reads and patches nsh.json's "icon" with a minimal text diff (2.5).
import { dirnamePath, joinPath, relativePath } from "./paths";
import type { NshIcon, ResolvedConfig } from "./types";
import { PLATFORMS } from "./types";

export class JsonError extends Error {
  constructor(
    readonly line: number,
    readonly column: number,
    message: string,
  ) {
    super(`${line}:${column}: ${message}`);
    this.name = "JsonError";
  }
}

export interface JsonToken {
  kind: "{" | "}" | "[" | "]" | ":" | "," | "string" | "number" | "literal";
  start: number;
  end: number;
  value?: string;
}

function position(text: string, at: number): [number, number] {
  let line = 1;
  let col = 1;
  for (let i = 0; i < at && i < text.length; i++) {
    if (text[i] === "\n") {
      line++;
      col = 1;
    } else col++;
  }
  return [line, col];
}

function fail(text: string, at: number, message: string): never {
  const [l, c] = position(text, at);
  throw new JsonError(l, c, message);
}

export function tokenizeJson(text: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\uFEFF") {
      i++;
      continue;
    }
    if ("{}[]:,".includes(ch)) {
      tokens.push({ kind: ch as JsonToken["kind"], start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') {
        if (text[j] === "\\") j++;
        else if (text[j] === "\n") fail(text, j, "a string runs past the end of the line");
        j++;
      }
      if (j >= text.length) fail(text, i, "a string is not closed");
      const raw = text.slice(i, j + 1);
      let value: string;
      try {
        value = JSON.parse(raw) as string;
      } catch {
        fail(text, i, `invalid string ${raw}`);
      }
      tokens.push({ kind: "string", start: i, end: j + 1, value });
      i = j + 1;
      continue;
    }
    const num = /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?/.exec(text.slice(i, i + 64));
    if (num && num[0].length > 0 && (ch === "-" || (ch >= "0" && ch <= "9"))) {
      tokens.push({ kind: "number", start: i, end: i + num[0].length, value: num[0] });
      i += num[0].length;
      continue;
    }
    const lit = /^(true|false|null)/.exec(text.slice(i, i + 5));
    if (lit) {
      tokens.push({ kind: "literal", start: i, end: i + lit[0].length, value: lit[0] });
      i += lit[0].length;
      continue;
    }
    fail(text, i, `unexpected ${JSON.stringify(ch)}`);
  }
  return tokens;
}

interface Member {
  key: string;
  keyStart: number;
  valueStart: number;
  valueEnd: number;
}

// Validates the grammar; returns the top-level object's members with spans.
function topLevel(text: string): { members: Member[]; open: number; close: number } {
  const t = tokenizeJson(text);
  let i = 0;
  const at = () => t[i] ?? fail(text, text.length, "unexpected end of the file");
  const value = (): [number, number] => {
    const tok = at();
    const start = tok.start;
    if (tok.kind === "{" || tok.kind === "[") {
      const closeKind = tok.kind === "{" ? "}" : "]";
      i++;
      if (at().kind === closeKind) {
        i++;
        return [start, tok.end];
      }
      for (;;) {
        if (closeKind === "}") {
          const k = at();
          if (k.kind !== "string") fail(text, k.start, "expected a key in quotes");
          i++;
          if (at().kind !== ":") fail(text, at().start, 'expected ":"');
          i++;
        }
        value();
        const sep = at();
        i++;
        if (sep.kind === closeKind) return [start, sep.end];
        if (sep.kind !== ",") fail(text, sep.start, `expected "," or "${closeKind}"`);
      }
    }
    if (tok.kind === "string" || tok.kind === "number" || tok.kind === "literal") {
      i++;
      return [start, tok.end];
    }
    fail(text, tok.start, `unexpected "${text.slice(tok.start, tok.end)}"`);
  };
  const first = at();
  if (first.kind !== "{") fail(text, first.start, "nsh.json must be an object");
  const members: Member[] = [];
  i++;
  let close = -1;
  if (at().kind === "}") {
    close = at().start;
    i++;
  } else
    for (;;) {
      const k = at();
      if (k.kind !== "string") fail(text, k.start, "expected a key in quotes");
      i++;
      if (at().kind !== ":") fail(text, at().start, 'expected ":"');
      i++;
      const [vs, ve] = value();
      members.push({ key: k.value!, keyStart: k.start, valueStart: vs, valueEnd: ve });
      const sep = at();
      i++;
      if (sep.kind === "}") {
        close = sep.start;
        break;
      }
      if (sep.kind !== ",") fail(text, sep.start, 'expected "," or "}"');
    }
  if (i < t.length) fail(text, t[i]!.start, "content after the closing }");
  return { members, open: first.start, close };
}

export function readNshIcon(text: string): { icon: unknown; span: [number, number] | null } {
  const { members } = topLevel(text);
  const m = members.find((x) => x.key === "icon");
  if (!m) return { icon: undefined, span: null };
  return { icon: JSON.parse(text.slice(m.valueStart, m.valueEnd)), span: [m.valueStart, m.valueEnd] };
}

// nshDir and outDir are relative to the config's directory.
export function buildNshIcon(
  config: ResolvedConfig,
  paths: { nshDir: string; outDir: string },
  existing: unknown,
): NshIcon {
  const rel = (file: string) => relativePath(paths.nshDir, joinPath(paths.outDir, file));
  const old =
    typeof existing === "object" && existing !== null && !Array.isArray(existing)
      ? (existing as Record<string, unknown>)
      : {};
  const icon: NshIcon = {};
  for (const p of PLATFORMS) {
    const r = config.platforms[p];
    if (!r) {
      if (p in old) (icon as Record<string, unknown>)[p] = old[p];
      continue;
    }
    if (p === "android")
      icon.android = {
        foreground: rel("android/foreground.png"),
        background: r.background.kind === "solid" ? r.background.color : rel("android/background.png"),
        monochrome: rel("android/monochrome.png"),
      };
    else icon[p] = rel(`${p}.png`);
  }
  return icon;
}

export function nshPaths(config: ResolvedConfig): { nshDir: string; outDir: string } {
  return { nshDir: dirnamePath(config.nshJson), outDir: config.out };
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => k in b && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

function lineIndent(text: string, at: number): string {
  const start = text.lastIndexOf("\n", at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(start))![0];
}

function indentUnit(text: string): string {
  const m = /\n([ \t]+)\S/.exec(text);
  if (!m) return "  ";
  return m[1]!.startsWith("\t") ? "\t" : m[1]!;
}

function formatIcon(icon: NshIcon, base: string, unit: string, eol: string): string {
  const inner = base + unit;
  const entries = Object.entries(icon).map(([k, v]) => {
    if (typeof v === "object" && v !== null) {
      const sub = Object.entries(v)
        .map(([sk, sv]) => `${inner}${unit}${JSON.stringify(sk)}: ${JSON.stringify(sv)}`)
        .join(`,${eol}`);
      return `${inner}${JSON.stringify(k)}: {${eol}${sub}${eol}${inner}}`;
    }
    return `${inner}${JSON.stringify(k)}: ${JSON.stringify(v)}`;
  });
  if (entries.length === 0) return "{}";
  return `{${eol}${entries.join(`,${eol}`)}${eol}${base}}`;
}

export function patchNshJson(text: string, icon: NshIcon): { text: string; changed: boolean } {
  const { members, open, close } = topLevel(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const unit = indentUnit(text);
  const m = members.find((x) => x.key === "icon");
  if (m) {
    if (deepEqual(JSON.parse(text.slice(m.valueStart, m.valueEnd)), icon)) return { text, changed: false };
    const value = formatIcon(icon, lineIndent(text, m.keyStart), unit, eol);
    return { text: text.slice(0, m.valueStart) + value + text.slice(m.valueEnd), changed: true };
  }
  const anchor = ["build", "version", "id"].map((k) => members.find((x) => x.key === k)).find(Boolean);
  if (anchor) {
    const base = lineIndent(text, anchor.keyStart);
    const ins = `,${eol}${base}"icon": ${formatIcon(icon, base, unit, eol)}`;
    return { text: text.slice(0, anchor.valueEnd) + ins + text.slice(anchor.valueEnd), changed: true };
  }
  const first = members[0];
  if (first) {
    const base = lineIndent(text, first.keyStart);
    const ins = `"icon": ${formatIcon(icon, base, unit, eol)},${eol}${base}`;
    return { text: text.slice(0, first.keyStart) + ins + text.slice(first.keyStart), changed: true };
  }
  const body = `{${eol}${unit}"icon": ${formatIcon(icon, unit, unit, eol)}${eol}}`;
  return { text: text.slice(0, open) + body + text.slice(close + 1), changed: true };
}
