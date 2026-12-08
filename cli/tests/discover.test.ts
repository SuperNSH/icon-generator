import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commonPrefix, completions, findBelow, findUp } from "../src/tui/discover";

async function tree(files: string[]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "icon-generator-"));
  for (const f of files) {
    await mkdir(f.endsWith("/") ? join(root, f) : join(root, f, ".."), { recursive: true });
    if (!f.endsWith("/")) await writeFile(join(root, f), "{}");
  }
  return root;
}

test("findUp finds the nearest app at or above the start", async () => {
  const root = await tree(["app/nsh.json", "app/src/deep/x/", "lib/icon-generator.json"]);
  expect(await findUp(join(root, "app/src/deep/x"))).toBe(join(root, "app"));
  expect(await findUp(join(root, "lib"))).toBe(join(root, "lib"));
  expect(await findUp(join(root, "app"))).toBe(join(root, "app"));
});

test("findBelow stops at depth 3 and skips dependency and hidden directories", async () => {
  const root = await tree([
    "a/nsh.json",
    "a/icon-generator.json",
    "b/c/nsh.json",
    "d/e/f/nsh.json",
    "g/h/i/j/nsh.json",
    "node_modules/x/nsh.json",
    ".git/nsh.json",
    ".hidden/nsh.json",
    "build/nsh.json",
  ]);
  const { apps, stopped } = await findBelow(root);
  expect(stopped).toBe(false);
  expect(apps).toEqual([
    { dir: join(root, "a"), hasConfig: true },
    { dir: join(root, "b/c"), hasConfig: false },
    { dir: join(root, "d/e/f"), hasConfig: false },
  ]);
});

test("completion keeps directories, .svg and .png, and finds the common prefix", async () => {
  const root = await tree([
    "art/logo.svg",
    "art/logo-dark.svg",
    "art/logo.png",
    "art/notes.txt",
    "art/old/",
    "art/.x.svg",
  ]);
  const all = await completions(root, "art/", { platform: "linux" });
  expect(all).toEqual(["art/logo-dark.svg", "art/logo.png", "art/logo.svg", "art/old/"]);
  const lo = await completions(root, "art/lo", { platform: "linux" });
  expect(commonPrefix(lo, "linux")).toBe("art/logo");
  expect(await completions(root, "art/", { platform: "linux", dirsOnly: true })).toEqual(["art/old/"]);
  expect(await completions(root, "ART/LO", { platform: "linux" })).toEqual([]);
  expect(await completions(root, "art\\LO", { platform: "win32" })).toEqual([
    "art\\logo-dark.svg",
    "art\\logo.png",
    "art\\logo.svg",
  ]);
  expect(commonPrefix(["art/Logo.svg", "art/logo.png"], "win32")).toBe("art/Logo.");
  expect(commonPrefix(["art/Logo.svg", "art/logo.png"], "linux")).toBe("art/");
});
