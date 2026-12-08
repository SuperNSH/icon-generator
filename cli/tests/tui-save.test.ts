import { afterEach, expect, spyOn, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as generate from "../src/commands/generate";
import { perform } from "../src/tui/effects";
import type { Event } from "../src/tui/state";
import { APP } from "./tui";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

async function copy(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "icon-generator-save-"));
  dirs.push(dir);
  await cp(APP, dir, { recursive: true });
  return dir;
}

async function save(dir: string, text: string, write: boolean): Promise<Event[]> {
  const events: Event[] = [];
  const configPath = join(dir, "icon-generator.json");
  await perform({ kind: "save", dir, configPath, text, write }, (e) => void events.push(e));
  return events;
}

test("an unexpected error in generate ends the saving dialog with its stack", async () => {
  const dir = await copy();
  const spy = spyOn(generate, "run").mockRejectedValue(new RangeError("offset out of bounds"));
  try {
    const events = await save(dir, "", false);
    expect(events).toEqual([expect.objectContaining({ kind: "failed", title: "Generate failed", written: null })]);
    expect((events[0] as { message: string }).message).toContain("RangeError: offset out of bounds\n    at ");
  } finally {
    spy.mockRestore();
  }
});
