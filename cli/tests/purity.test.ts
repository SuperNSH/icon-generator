import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import * as core from "../src/core";

const CORE = join(import.meta.dir, "../src/core");

test("core imports nothing platform-specific", async () => {
  for (const f of await readdir(CORE)) {
    const text = await readFile(join(CORE, f), "utf8");
    for (const bad of ['from "node:', "require(", "Bun.", "process.", "import.meta"])
      expect({ f, has: text.includes(bad) }).toEqual({ f, has: false });
  }
});

test("index exports the demo API", () => {
  const values = [
    "PLATFORMS",
    "PLATFORM_DEFAULTS",
    "parseConfig",
    "resolveConfig",
    "formatConfig",
    "ConfigError",
    "parseMark",
    "embedMark",
    "MarkError",
    "readPngHeader",
    "composePlatform",
    "placeMark",
    "reachPx",
    "maxSize",
    "fmt",
    "CANVAS",
    "BODY",
    "ANDROID",
    "WORST_CASE_METRICS",
    "continuousRect",
    "roundedRect",
    "circle",
    "ANDROID_MASKS",
    "maskPath",
    "RULES",
    "analyticRules",
    "gapRules",
    "applyIgnore",
    "parseLock",
    "joinPath",
    "dirnamePath",
    "relativePath",
    "toPosix",
    "SCENE_IDS",
    "previewScenes",
    "mix",
    "draftRules",
    "entryOf",
    "withConfig",
    "withEntry",
    "withManaged",
    "withOverride",
    "withIgnore",
    "ignorable",
    "backgroundKind",
    "switchBackground",
    "withStop",
    "firstColor",
    "stopColor",
    "markPresets",
  ];
  for (const name of values) expect({ name, exported: name in core }).toEqual({ name, exported: true });
});
