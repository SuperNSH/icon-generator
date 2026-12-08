import { ConfigError } from "./config";
import type { Rgb } from "./types";

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHex(s: unknown): s is string {
  return typeof s === "string" && HEX.test(s);
}

export function parseHex(s: string, path = ""): Rgb {
  if (!isHex(s)) throw new ConfigError(path, `${JSON.stringify(s)} is not a colour; write "#rrggbb" or "#rgb"`);
  let h = s.slice(1);
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const n = parseInt(h, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function toHex(c: Rgb): string {
  return "#" + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

export function normalizeHex(s: string, path = ""): string {
  return toHex(parseHex(s, path));
}

// WCAG 2.x relative luminance.
export function relativeLuminance(c: Rgb): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

// Linear blend of two hex colours: t = 0 is a, 1 is b.
export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  const m = (u: number, v: number) => Math.round(u + (v - u) * t);
  return toHex({ r: m(x.r, y.r), g: m(x.g, y.g), b: m(x.b, y.b) });
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
