import { decode, encode } from "fast-png";
import { readPngHeader, type DecodedPng, type Image } from "../core";

export class OpaqueError extends Error {}

// 8-bit, no interlace, no ancillary chunks. Without alpha, every pixel must already be opaque.
export function encodePng(image: Image, alpha: boolean): Uint8Array {
  if (alpha) return encode({ width: image.width, height: image.height, data: image.data, depth: 8, channels: 4 });
  const rgb = new Uint8Array(image.width * image.height * 3);
  for (let i = 0, j = 0; i < image.data.length; i += 4, j += 3) {
    if (image.data[i + 3] !== 255) throw new OpaqueError(`pixel ${i / 4} has alpha ${image.data[i + 3]}`);
    rgb[j] = image.data[i]!;
    rgb[j + 1] = image.data[i + 1]!;
    rgb[j + 2] = image.data[i + 2]!;
  }
  return encode({ width: image.width, height: image.height, data: rgb, depth: 8, channels: 3 });
}

function hasChunk(bytes: Uint8Array, type: string): boolean {
  let o = 8;
  while (o + 8 <= bytes.length) {
    const len = ((bytes[o]! << 24) | (bytes[o + 1]! << 16) | (bytes[o + 2]! << 8) | bytes[o + 3]!) >>> 0;
    const name = String.fromCharCode(bytes[o + 4]!, bytes[o + 5]!, bytes[o + 6]!, bytes[o + 7]!);
    if (name === type) return true;
    if (name === "IDAT" || name === "IEND") return false;
    o += 12 + len;
  }
  return false;
}

// Every colour type and depth, expanded to 8-bit RGBA.
export function decodePng(bytes: Uint8Array): DecodedPng {
  const { colourType } = readPngHeader(bytes);
  const png = decode(bytes);
  const n = png.width * png.height;
  const out = new Uint8Array(n * 4);
  const src = png.data;
  const shift = png.depth === 16 ? 8 : 0;
  const v = (i: number) => src[i]! >> shift;
  if (png.palette) {
    const t = png.transparency;
    for (let i = 0; i < n; i++) {
      const idx = src[i]!;
      const c = png.palette[idx] ?? [0, 0, 0];
      out[i * 4] = c[0]!;
      out[i * 4 + 1] = c[1]!;
      out[i * 4 + 2] = c[2]!;
      out[i * 4 + 3] = c[3] ?? (t && idx < t.length ? t[idx]! : 255);
    }
  } else {
    const ch = png.channels;
    // tRNS on grey or RGB names one colour that is fully transparent.
    const key = png.transparency;
    for (let i = 0; i < n; i++) {
      const s = i * ch;
      const grey = ch <= 2;
      const r = v(s);
      const g = grey ? r : v(s + 1);
      const b = grey ? r : v(s + 2);
      let a = ch === 2 ? v(s + 1) : ch === 4 ? v(s + 3) : 255;
      if (key && ch <= 3) {
        const raw = grey ? [src[s]] : [src[s], src[s + 1], src[s + 2]];
        if (raw.every((x, k) => x === key[k])) a = 0;
      }
      out.set([r, g, b, a], i * 4);
    }
  }
  return { image: { width: png.width, height: png.height, data: out }, colourType, hasTrns: hasChunk(bytes, "tRNS") };
}
