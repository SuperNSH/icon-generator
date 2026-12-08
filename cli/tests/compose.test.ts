import { describe, expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  composeAll,
  composeMarkProbe,
  composePlatform,
  parseConfig,
  resolveConfig,
  type Assets,
  type ResolvedConfig,
} from "../src/core";
import { fixture } from "./helpers";

const CONFIGS = ["solid", "linear", "radial", "overrides", "unmanaged"];
const ACTUAL = join(import.meta.dir, ".actual/compose");

async function load(name: string): Promise<{ config: ResolvedConfig; assets: Assets }> {
  const path = fixture("configs", `${name}.json`);
  const r = parseConfig(JSON.parse(await readFile(path, "utf8")));
  if ("errors" in r) throw new Error(r.errors[0]!.message);
  const config = resolveConfig(r.config);
  const text = await readFile(join(dirname(path), config.source), "utf8");
  return { config, assets: { source: { kind: "svg", path: config.source, text } } };
}

function ids(svg: string): string[] {
  return [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
}

describe("composeAll", () => {
  for (const name of CONFIGS)
    test(name, async () => {
      const { config, assets } = await load(name);
      const jobs = composeAll(config, assets);
      if (process.env.DEBUG_SVG)
        for (const j of jobs) {
          const out = join(ACTUAL, name, j.file.replace(/\.png$/, ".svg"));
          await mkdir(dirname(out), { recursive: true });
          await writeFile(out, j.svg);
        }
      for (const j of jobs) {
        expect(j.svg).toStartWith(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${j.size}" height="${j.size}" viewBox="0 0 ${j.size} ${j.size}">`,
        );
        const list = ids(j.svg);
        expect(new Set(list).size).toBe(list.length);
        expect(j.svg).not.toContain("<text");
        // Only the mark's scale keeps more than 3 decimals.
        const numbers =
          j.svg
            .replace(/scale\([^)]*\)/g, "")
            .replace(/base64,[^"]*/g, "")
            .match(/\d+\.\d+/g) ?? [];
        for (const n of numbers) expect(n.split(".")[1]!.length).toBeLessThanOrEqual(3);
      }
      const files = jobs.map((j) => j.file);
      if (name === "unmanaged") expect(files).not.toContain("macos.png");
      if (name === "linear" || name === "radial") expect(files).toContain("android/background.png");
      if (name === "solid")
        expect(files).toEqual([
          "android/foreground.png",
          "android/monochrome.png",
          "ios.png",
          "macos.png",
          "windows.png",
          "linux.png",
          "web.png",
        ]);
      const opaque = ["android-background", "ios", "web"].filter((id) => jobs.some((j) => j.id === id));
      expect(jobs.filter((j) => !j.alpha).map((j) => j.id)).toEqual(opaque);
    });

  test("the tint sits on an untransformed group, the transform and V clip inside it", async () => {
    const { config, assets } = await load("solid");
    const [fg] = composePlatform(config, assets, "android");
    expect(fg!.svg).toMatch(
      /<g id="mark" filter="url\(#tint\)" color="#ffffff"><g transform="translate\([^)]*\) scale\([^)]*\)" clip-path="url\(#v\)">/,
    );
    expect(fg!.svg).not.toContain('id="body"');
  });

  test("monochrome is always white; original skips the tint", async () => {
    const { config, assets } = await load("overrides");
    const [fg, mono] = composePlatform(config, assets, "android");
    expect(fg!.svg).toContain('<g id="mark" color="#000000">');
    expect(mono!.svg).toContain('flood-color="#ffffff"');
  });

  test("idPrefix reaches every id and reference", async () => {
    const { config, assets } = await load("linear");
    for (const j of composePlatform(config, assets, "ios", { idPrefix: "s-0-" })) {
      for (const id of ids(j.svg)) expect(id).toStartWith("s-0-");
      for (const m of j.svg.matchAll(/url\(#([^)]+)\)/g)) expect(m[1]).toStartWith("s-0-");
    }
  });

  test("the probe fills the 1024 canvas with the mark", async () => {
    const { assets } = await load("solid");
    expect(composeMarkProbe(assets, null)).toContain("translate(0 0) scale(16)");
    expect(composeMarkProbe(assets, [-32, -32, 64, 64])).toContain("translate(512 512) scale(16)");
  });
});
