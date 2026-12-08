import { PLATFORMS, formatConfig, parseConfig, type Platform } from "../core";
import { splitBom } from "../commands/load";

export interface Change {
  op: "+" | "-" | "~";
  path: string; // dotted, as ConfigError messages write it: platforms.android.size
  from?: string; // JSON text
  to?: string;
}

function canonical(text: string): string | null {
  try {
    const r = parseConfig(JSON.parse(splitBom(text)[1]));
    return "errors" in r ? null : formatConfig(r.config);
  } catch {
    return null;
  }
}

function leaves(v: unknown, path: string, out: Map<string, string>): Map<string, string> {
  if (typeof v === "object" && v !== null && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v)) leaves(x, path ? `${path}.${k}` : k, out);
  } else out.set(path, JSON.stringify(v));
  return out;
}

const TOP = ["version", "source", "viewBox", "background", "mark", "out", "nshJson", "ignore", "platforms"];

// formatConfig's key order, so a removed key is listed where it was.
function rank(path: string): number {
  const [top, second] = path.split(".");
  const p = top === "platforms" ? PLATFORMS.indexOf(second as Platform) + 1 : 0;
  return TOP.indexOf(top!) * 10 + p;
}

// Leaves of both configs by dotted path (arrays are leaves); added, removed and changed, in the files' key order.
export function configDiff(oldText: string | null, newText: string): Change[] {
  const next = leaves(JSON.parse(newText), "", new Map());
  if (oldText === null) return [...next].map(([path, to]) => ({ op: "+", path, to }));
  const old = canonical(oldText);
  if (old === null)
    return [{ op: "~", path: "icon-generator.json", from: "a file that does not parse", to: "this config" }];
  const prev = leaves(JSON.parse(old), "", new Map());
  const out: Change[] = [];
  const order = [...new Set([...prev.keys(), ...next.keys()])].sort((a, b) => rank(a) - rank(b));
  for (const path of order) {
    const from = prev.get(path);
    const to = next.get(path);
    if (from === undefined) out.push({ op: "+", path, to: to! });
    else if (to === undefined) out.push({ op: "-", path, from });
    else if (from !== to) out.push({ op: "~", path, from, to });
  }
  return out;
}

// True when saving would also rewrite the file into formatConfig's form (key order, defaults left out).
export function rewritesForm(oldText: string): boolean {
  const old = canonical(oldText);
  return old !== null && old !== splitBom(oldText)[1];
}
