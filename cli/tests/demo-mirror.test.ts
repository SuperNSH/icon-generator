import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const DEMO = join(import.meta.dir, "../../examples/demo");

test.skipIf(!existsSync(DEMO))("marks.ts mirrors the demo's committed files", async () => {
  const marks = await import("../../examples/demo/src/marks");
  expect(marks.DEMO_MARK).toBe(await readFile(join(DEMO, "icon-source.svg"), "utf8"));
  expect(marks.DEMO_CONFIG).toEqual(JSON.parse(await readFile(join(DEMO, "icon-generator.json"), "utf8")));
  const lock = JSON.parse(await readFile(join(DEMO, "assets/icons/icon-generator.lock.json"), "utf8"));
  expect(marks.DEMO_METRICS).toEqual(lock.mark);
});
