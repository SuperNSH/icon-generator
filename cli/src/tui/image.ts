import { encode } from "fast-png";
import type { Image } from "../core";

// The preview panel's colour, under the lower half of an odd last row.
const PANEL = 0x202020;
const TRUE = 0x1000000;
const CUBE = [0, 95, 135, 175, 215, 255];
const ITERM2_MAX = 1_000_000;

function png(img: Image): Uint8Array {
  const n = img.width * img.height;
  const rgb = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) {
    rgb[i * 3] = img.data[i * 4]!;
    rgb[i * 3 + 1] = img.data[i * 4 + 1]!;
    rgb[i * 3 + 2] = img.data[i * 4 + 2]!;
  }
  return encode({ width: img.width, height: img.height, data: rgb, depth: 8, channels: 3 });
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

// Transmit and display as image 1, placement 1, scaled to cols x rows cells.
export function kitty(img: Image, cols: number, rows: number): string {
  const data = base64(png(img));
  const parts: string[] = [];
  for (let i = 0; i < data.length || i === 0; i += 4096) {
    const chunk = data.slice(i, i + 4096);
    const more = i + 4096 < data.length ? 1 : 0;
    const keys = i === 0 ? `a=T,f=100,i=1,p=1,c=${cols},r=${rows},C=1,q=2,m=${more}` : `m=${more},q=2`;
    parts.push(`\x1b_G${keys};${chunk}\x1b\\`);
  }
  return parts.join("");
}

export function kittyPlace(cols: number, rows: number): string {
  return `\x1b_Ga=p,i=1,p=1,c=${cols},r=${rows},C=1,q=2\x1b\\`;
}

// d=I frees the image data; d=i keeps it.
export function kittyDelete(free: boolean): string {
  return `\x1b_Ga=d,d=${free ? "I" : "i"},i=1,q=2\x1b\\`;
}

function shrink(img: Image): Image {
  const width = Math.max(1, Math.floor(img.width * 0.7));
  const height = Math.max(1, Math.floor(img.height * 0.7));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.floor((y * img.height) / height);
    for (let x = 0; x < width; x++) {
      const s = (sy * img.width + Math.floor((x * img.width) / width)) * 4;
      data.set(img.data.subarray(s, s + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

// iTerm2 caps one sequence at 1 MiB; a smaller image is scaled up to the same cells by the terminal.
export function iterm2(img: Image, cols: number, rows: number): string {
  for (let cur = img; ; cur = shrink(cur)) {
    const bytes = png(cur);
    const seq = `\x1b]1337;File=inline=1;size=${bytes.length};width=${cols};height=${rows};preserveAspectRatio=1:${base64(bytes)}\x07`;
    if (seq.length <= ITERM2_MAX || cur.width === 1) return seq;
  }
}

// One cell per column and two pixel rows: fg is the upper pixel, bg the lower.
export function halfBlocks(img: Image): { ch: string; fg: number; bg: number }[][] {
  const px = (x: number, y: number) => {
    const i = (y * img.width + x) * 4;
    return TRUE | (img.data[i]! << 16) | (img.data[i + 1]! << 8) | img.data[i + 2]!;
  };
  const rows: { ch: string; fg: number; bg: number }[][] = [];
  for (let y = 0; y < img.height; y += 2) {
    const row: { ch: string; fg: number; bg: number }[] = [];
    for (let x = 0; x < img.width; x++)
      row.push({ ch: "▀", fg: px(x, y), bg: y + 1 < img.height ? px(x, y + 1) : TRUE | PANEL });
    rows.push(row);
  }
  return rows;
}

function nearestCube(v: number): number {
  let best = 0;
  for (let i = 1; i < CUBE.length; i++) if (Math.abs(CUBE[i]! - v) < Math.abs(CUBE[best]! - v)) best = i;
  return best;
}

// xterm's 256 colours: the 6x6x6 cube (16..231) or the grey ramp (232..255), by squared distance.
export function to256(rgb: number): number {
  const r = (rgb >> 16) & 255;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  const dist = (r2: number, g2: number, b2: number) => (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
  const [ri, gi, bi] = [nearestCube(r), nearestCube(g), nearestCube(b)];
  let best = 16 + 36 * ri + 6 * gi + bi;
  let bestD = dist(CUBE[ri]!, CUBE[gi]!, CUBE[bi]!);
  for (let k = 0; k < 24; k++) {
    const v = 8 + 10 * k;
    const d = dist(v, v, v);
    if (d < bestD) [best, bestD] = [232 + k, d];
  }
  return best;
}
