// The lock: the tool's own bookkeeping of inputs and outputs (3.6). No timestamps, no absolute paths.
import { GEOMETRY } from "./geometry";
import type { Assets, Lock, LockOutput, MarkMetrics, NshIcon, ResolvedConfig } from "./types";

export class LockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LockError";
  }
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (typeof v === "object" && v !== null)
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
    );
  return v;
}

// UTF-8 without TextEncoder, which QuickJS may lack.
export function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

// The bytes "inputs" hashes: resolved config without "ignore" (it changes no output), GEOMETRY and the source.
export function canonicalInputs(config: ResolvedConfig, assets: Assets): Uint8Array {
  const { ignore: _ignore, ...rest } = config;
  const a = assets.source;
  const source = a.kind === "svg" ? a.text.replace(/\r\n/g, "\n") : a.base64;
  return utf8(`${JSON.stringify(sortKeys({ config: rest, geometry: GEOMETRY }))}\n${a.kind}:${a.path}\n${source}`);
}

// Every file generate can write, relative to "out". A lock naming anything else is refused, so generate never removes it.
export const OUTPUT_FILES: readonly string[] = [
  "android/foreground.png",
  "android/monochrome.png",
  "android/background.png",
  ...["ios", "macos", "windows", "linux", "web"].map((p) => `${p}.png`),
];

export function buildLock(input: {
  inputs: string;
  metrics: MarkMetrics;
  outputs: Record<string, LockOutput>;
  nshIcon: NshIcon;
}): Lock {
  return {
    lock: 1,
    geometry: GEOMETRY,
    inputs: input.inputs,
    mark: input.metrics,
    outputs: input.outputs,
    nshIcon: input.nshIcon,
  };
}

export function parseLock(text: string): Lock {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new LockError(`the lock is not JSON: ${(e as Error).message}`);
  }
  const o = v as Partial<Lock> | null;
  if (typeof o !== "object" || o === null) throw new LockError("the lock is not an object");
  if (o.lock !== 1) throw new LockError(`lock version ${JSON.stringify(o.lock)} is unknown (expected 1)`);
  if (typeof o.geometry !== "number" || typeof o.inputs !== "string")
    throw new LockError("the lock has no geometry or inputs");
  const mark = o.mark;
  if (!mark || typeof mark.reach !== "number" || !Array.isArray(mark.box) || mark.box.length !== 4)
    throw new LockError("the lock has no mark metrics");
  if (typeof o.outputs !== "object" || o.outputs === null) throw new LockError("the lock has no outputs");
  const unknown = Object.keys(o.outputs).find((f) => !OUTPUT_FILES.includes(f));
  if (unknown !== undefined)
    throw new LockError(`the lock lists ${JSON.stringify(unknown)}, which generate never writes`);
  if (typeof o.nshIcon !== "object" || o.nshIcon === null) throw new LockError("the lock has no nshIcon");
  return o as Lock;
}

export function formatLock(lock: Lock): string {
  return JSON.stringify(sortKeys(lock), null, 2) + "\n";
}
