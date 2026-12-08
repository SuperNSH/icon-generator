import { beforeAll, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  ANDROID,
  composeAll,
  composeMarkProbe,
  maxSize,
  parseConfig,
  pixelRules,
  reachPx,
  resolveConfig,
  type Assets,
  type MarkMetrics,
  type OutputJob,
  type ResolvedConfig,
} from "../src/core";
import { measureMark } from "../src/io/measure";
import { decodePng, encodePng } from "../src/io/png";
import { initRenderer, render } from "../src/io/render";
import { alphaBox, fixture, maxAlphaDistance, px } from "./helpers";

const MARKS = ["disc.svg", "square.svg", "wide.svg", "stroke.svg", "color.svg", "logo.png"];

beforeAll(initRenderer);

async function assetsFor(mark: string): Promise<Assets> {
  const path = fixture("marks", mark);
  if (mark.endsWith(".png")) {
    const bytes = await readFile(path);
    const png = decodePng(new Uint8Array(bytes));
    return {
      source: {
        kind: "png",
        path: mark,
        base64: bytes.toString("base64"),
        width: png.image.width,
        height: png.image.height,
      },
    };
  }
  return { source: { kind: "svg", path: mark, text: await readFile(path, "utf8") } };
}

async function configFor(name: string, mark: string): Promise<ResolvedConfig> {
  const json = JSON.parse(await readFile(fixture("configs", `${name}.json`), "utf8"));
  const r = parseConfig({ ...json, source: mark });
  if ("errors" in r) throw new Error(r.errors[0]!.message);
  return resolveConfig(r.config);
}

function within(a: number[], b: number[], tol: number): boolean {
  return a.every((v, i) => Math.abs(v - b[i]!) <= tol);
}

function hexRgb(hex: string): number[] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function checkJob(config: ResolvedConfig, metrics: MarkMetrics, job: OutputJob): void {
  const p = config.platforms[job.platform]!;
  const image = render(job.svg, job.size);
  const png = decodePng(encodePng(image, job.alpha));
  expect([png.image.width, png.colourType]).toEqual([job.size, job.alpha ? 6 : 2]);
  if (!job.alpha)
    for (let i = 3; i < image.data.length; i += 4) if (image.data[i] !== 255) throw new Error(`${job.id} not opaque`);
  if (job.id === "android-foreground" || job.id === "android-monochrome") {
    const dist = maxAlphaDistance(image, 512, 512);
    const fires = pixelRules(
      { platform: "android", role: "foreground", file: job.file, managed: true, placement: p, metrics },
      png,
    ).some((x) => x.id === "android-safe-zone");
    expect(fires).toBe(dist > ANDROID.safeRadius + 1);
    // reachPx is an upper bound (offset adds as a vector), exact without offset.
    expect(dist).toBeLessThan(reachPx(metrics, p) + 1.5);
    if (p.offset[0] === 0 && p.offset[1] === 0) expect(dist).toBeGreaterThan(reachPx(metrics, p) - 1.5);
  }
  if (job.id === "android-monochrome" || (job.id === "android-foreground" && p.color !== "original")) {
    const want = job.id === "android-monochrome" ? [255, 255, 255] : hexRgb(p.color);
    for (let i = 0; i < image.data.length; i += 4)
      if (image.data[i + 3]! >= 128 && !within(Array.from(image.data.subarray(i, i + 3)), want, 1))
        throw new Error(`${job.id}: pixel ${i / 4} is ${image.data.subarray(i, i + 4)}`);
  }
  if ((job.id === "ios" || job.id === "web") && p.background.kind === "solid")
    for (const [x, y] of [
      [0, 0],
      [1023, 0],
      [0, 1023],
      [1023, 1023],
    ] as const)
      expect(px(image, x, y).slice(0, 3)).toEqual(hexRgb(p.background.color));
  if (job.id === "macos") {
    expect([px(image, 0, 0)[3], px(image, 1023, 1023)[3]]).toEqual([0, 0]);
    expect(
      pixelRules({ platform: "macos", role: "icon", file: "macos.png", managed: true, placement: p, metrics }, png),
    ).toEqual([]);
  }
}

// Each config with its own mark, and every mark with the solid config.
const MATRIX: [string, string][] = [
  ["solid", "disc.svg"],
  ["linear", "square.svg"],
  ["radial", "stroke.svg"],
  ["overrides", "color.svg"],
  ["unmanaged", "wide.svg"],
  ...MARKS.filter((m) => m !== "disc.svg").map((m): [string, string] => ["solid", m]),
  ["overrides", "logo.png"],
];

describe("every job of a config and mark", () => {
  for (const [name, mark] of MATRIX)
    test(`${name} × ${mark}`, async () => {
      const assets = await assetsFor(mark);
      const config = await configFor(name, mark);
      const metrics = await measureMark(assets, config);
      for (const job of composeAll(config, assets)) checkJob(config, metrics, job);
    });
});

describe("rendering", () => {
  test("default Android size keeps every mark in the safe circle; past maxSize the rule fires", async () => {
    for (const mark of MARKS) {
      const assets = await assetsFor(mark);
      const config = await configFor("solid", mark);
      const metrics = await measureMark(assets, config);
      const a = config.platforms.android!;
      expect(reachPx(metrics, a)).toBeLessThanOrEqual(ANDROID.safeRadius);
      const s = maxSize(metrics, a, ANDROID.safeRadius) + 0.05;
      // A mark that fits even at size 1 has nothing to fire on.
      if (s > 1) continue;
      const big = { ...config, platforms: { android: { ...a, size: s } } };
      const [fg] = composeAll(big, assets);
      const image = render(fg!.svg, 1024);
      const ids = pixelRules(
        { platform: "android", role: "foreground", file: "f.png", managed: true, placement: null, metrics: null },
        { image, colourType: 6, hasTrns: false },
      ).map((x) => x.id);
      expect(ids).toContain("android-safe-zone");
    }
  });

  test("linear gradient ends equal the stop colours", async () => {
    const config = await configFor("linear", "disc.svg");
    const ios = composeAll(config, await assetsFor("disc.svg")).find((j) => j.id === "ios")!;
    const image = render(ios.svg, 1024);
    expect(within(px(image, 0, 0), [0xff, 0x5f, 0x6d, 255], 1)).toBe(true);
    expect(within(px(image, 1023, 1023), [0xff, 0xc3, 0x71, 255], 1)).toBe(true);
  });

  test("render un-premultiplies", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4" viewBox="0 0 4 4"><rect width="4" height="4" fill="#ffffff" fill-opacity="0.5"/></svg>';
    expect(within(px(render(svg, 4), 1, 1), [255, 255, 255, 128], 1)).toBe(true);
  });

  test("viewBox origin and units do not change reach or box", async () => {
    const text = await readFile(fixture("marks/disc.svg"), "utf8");
    const config = await configFor("solid", "disc.svg");
    const variants = [
      text,
      text.replace('viewBox="0 0 64 64"', 'viewBox="-32 -32 64 64"').replace('cx="32" cy="32"', 'cx="0" cy="0"'),
      text
        .replace('viewBox="0 0 64 64"', 'viewBox="0 0 2048 2048"')
        .replace('cx="32" cy="32" r="32"', 'cx="1024" cy="1024" r="1024"'),
    ];
    const ms = await Promise.all(
      variants.map((t) => measureMark({ source: { kind: "svg", path: "d.svg", text: t } }, config)),
    );
    expect(ms[0]!.reach).toBeCloseTo(1, 2);
    for (const m of ms) {
      expect(Math.abs(m.reach - ms[0]!.reach)).toBeLessThanOrEqual(0.002);
      expect(within(m.box, ms[0]!.box, 0.002)).toBe(true);
    }
  });

  test("a mark larger than a shaped plate stays on the plate", async () => {
    const r = parseConfig({
      version: 1,
      source: "square.svg",
      background: "#315bd6",
      platforms: { macos: { size: 1, offset: [0.2, 0] }, windows: { size: 1, offset: [0.25, 0.25] } },
    });
    if ("errors" in r) throw new Error(r.errors[0]!.message);
    const jobs = composeAll(resolveConfig(r.config), await assetsFor("square.svg"));
    const box = (id: string) => alphaBox(render(jobs.find((j) => j.id === id)!.svg, 1024), 8);
    expect(box("macos")).toEqual([100, 100, 923, 923]);
    expect(box("windows")).toEqual([64, 64, 959, 959]);
  });

  test("same input, same bytes", async () => {
    const assets = await assetsFor("stroke.svg");
    const job = composeAll(await configFor("radial", "stroke.svg"), assets)[0]!;
    expect(encodePng(render(job.svg, 1024), true)).toEqual(encodePng(render(job.svg, 1024), true));
    expect(composeMarkProbe(assets, null)).toBe(composeMarkProbe(assets, null));
  });
});
