import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { MarkError, readPngHeader, type Assets, type Lock, type ResolvedConfig } from "../core";

export async function loadAssets(config: ResolvedConfig, configDir: string): Promise<Assets> {
  const path = join(configDir, config.source);
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(path));
  } catch {
    throw new MarkError(config.source, "cannot read the source file");
  }
  if (/\.svg$/i.test(config.source))
    return { source: { kind: "svg", path: config.source, text: new TextDecoder().decode(bytes) } };
  const { width, height } = readPngHeader(bytes, config.source);
  return { source: { kind: "png", path: config.source, base64: Buffer.from(bytes).toString("base64"), width, height } };
}

export async function readIfExists(path: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export async function writeIfChanged(path: string, bytes: Uint8Array): Promise<boolean> {
  const old = await readIfExists(path);
  if (old && same(old, bytes)) return false;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  return true;
}

// Removes files the old lock listed and the new one does not, except those in `keep` (absolute paths
// nsh.json still names, e.g. under a platform set to false); returns them.
export async function removeStale(
  oldLock: Lock | null,
  newLock: Lock,
  outDir: string,
  keep: ReadonlySet<string>,
  dryRun = false,
): Promise<string[]> {
  if (!oldLock) return [];
  const gone = Object.keys(oldLock.outputs).filter((f) => !(f in newLock.outputs) && !keep.has(join(outDir, f)));
  const removed: string[] = [];
  for (const f of gone) {
    const path = join(outDir, f);
    if ((await readIfExists(path)) === null) continue;
    if (!dryRun) await rm(path);
    removed.push(f);
  }
  return removed;
}
