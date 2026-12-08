import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DecodedPng, Image } from "../src/core";

export const FIXTURES = join(import.meta.dir, "fixtures");

export function fixture(...parts: string[]): string {
  return join(FIXTURES, ...parts);
}

export async function fixtureText(...parts: string[]): Promise<string> {
  return readFile(fixture(...parts), "utf8");
}

// A temp copy of a fixture directory.
export async function tmpCopy(...parts: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "icon-generator-"));
  await cp(fixture(...parts), dir, { recursive: true });
  return dir;
}

export function image(w: number, h: number, rgba: [number, number, number, number] = [0, 0, 0, 0]): Image {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
}

export function fill(
  img: Image,
  test: (x: number, y: number) => boolean,
  rgba: [number, number, number, number],
): Image {
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) if (test(x + 0.5, y + 0.5)) img.data.set(rgba, (y * img.width + x) * 4);
  return img;
}

export function decoded(img: Image, colourType = 6, hasTrns = false): DecodedPng {
  return { image: img, colourType, hasTrns };
}

export function px(img: Image, x: number, y: number): number[] {
  const i = (y * img.width + x) * 4;
  return Array.from(img.data.subarray(i, i + 4));
}

// Largest distance from (cx, cy) of a pixel centre with alpha >= min.
export function maxAlphaDistance(img: Image, cx: number, cy: number, min = 8): number {
  let max2 = 0;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3]! < min) continue;
      const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
      if (d2 > max2) max2 = d2;
    }
  return Math.sqrt(max2);
}

export function alphaBox(img: Image, min = 128): [number, number, number, number] {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3]! >= min) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  return [x0, y0, x1, y1];
}
