import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { SCENE_IDS, parseConfig, previewScenes, resolveConfig } from "../src/core";
import { fixture } from "./helpers";

test("every scene is drawn for a full config, with no id twice and no text", async () => {
  const path = fixture("configs", "overrides.json");
  const r = parseConfig(JSON.parse(await readFile(path, "utf8")));
  if ("errors" in r) throw new Error(r.errors[0]!.message);
  const config = resolveConfig(r.config);
  const text = await readFile(join(dirname(path), config.source), "utf8");
  const scenes = previewScenes(config, { source: { kind: "svg", path: config.source, text } }, null, {
    themeAccent: "#0067c0",
    wallpaper: "dark",
  });
  expect(scenes.map((s) => s.id)).toEqual([...SCENE_IDS]);
  for (const s of scenes) {
    const ids = [...s.svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect({ scene: s.id, dupes }).toEqual({ scene: s.id, dupes: [] });
    expect(s.svg).not.toContain("<text");
  }
});
