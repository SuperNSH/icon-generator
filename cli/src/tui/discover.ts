import { readdir, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";

export interface Found {
  dir: string; // absolute
  hasConfig: boolean;
}

const SKIP = new Set(["node_modules", "dist", "build", "target"]);
const LIMIT = 2000;

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

// Nearest directory at or above start holding nsh.json or icon-generator.json; null at the root.
export async function findUp(start: string): Promise<string | null> {
  let dir = resolve(start);
  for (;;) {
    if ((await exists(join(dir, "nsh.json"))) || (await exists(join(dir, "icon-generator.json")))) return dir;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

// Directories up to depth below start holding nsh.json, sorted by path. Stops after 2,000 directories so a
// start in a home directory cannot hang the picker.
export async function findBelow(start: string, depth = 3): Promise<{ apps: Found[]; stopped: boolean }> {
  const apps: Found[] = [];
  let seen = 0;
  let level = [resolve(start)];
  for (let d = 1; d <= depth && level.length > 0; d++) {
    const next: string[] = [];
    for (const dir of level) {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith(".") || SKIP.has(e.name)) continue;
        if (++seen > LIMIT) return { apps: apps.sort((a, b) => a.dir.localeCompare(b.dir)), stopped: true };
        const sub = join(dir, e.name);
        next.push(sub);
        if (await exists(join(sub, "nsh.json")))
          apps.push({ dir: sub, hasConfig: await exists(join(sub, "icon-generator.json")) });
      }
    }
    level = next;
  }
  return { apps: apps.sort((a, b) => a.dir.localeCompare(b.dir)), stopped: false };
}

function insensitive(platform: string): boolean {
  return platform === "win32" || platform === "darwin";
}

// What Tab may complete text to: whole texts (the typed directory part plus an entry), directories with a
// trailing "/", and .svg and .png files unless dirsOnly. Relative texts are read from base.
export async function completions(
  base: string,
  text: string,
  opts: { dirsOnly?: boolean; platform?: string } = {},
): Promise<string[]> {
  const platform = opts.platform ?? process.platform;
  const seps = platform === "win32" ? /[\\/]/ : /\//;
  let cut = -1;
  for (let i = text.length - 1; i >= 0; i--)
    if (seps.test(text[i]!)) {
      cut = i;
      break;
    }
  const head = text.slice(0, cut + 1);
  const name = text.slice(cut + 1);
  // Windows accepts "/" too, so reading through "/" lets the tests run the win32 rules anywhere.
  const fsHead = platform === "win32" ? head.replace(/\\/g, "/") : head;
  const dir = isAbsolute(fsHead) ? fsHead : join(base, fsHead);
  const entries = await readdir(dir || ".", { withFileTypes: true }).catch(() => []);
  const fold = (s: string) => (insensitive(platform) ? s.toLowerCase() : s);
  const out: string[] = [];
  for (const e of entries) {
    if (!fold(e.name).startsWith(fold(name))) continue;
    if (e.name.startsWith(".") && !name.startsWith(".")) continue;
    let isDir = e.isDirectory();
    if (e.isSymbolicLink())
      isDir = await stat(join(dir, e.name)).then(
        (s) => s.isDirectory(),
        () => false,
      );
    if (isDir) out.push(head + e.name + "/");
    else if (!opts.dirsOnly && /\.(svg|png)$/i.test(e.name)) out.push(head + e.name);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

// Longest prefix every item shares; compared without case where the file system ignores it.
export function commonPrefix(items: string[], platform: string = process.platform): string {
  if (items.length === 0) return "";
  const fold = (s: string) => (insensitive(platform) ? s.toLowerCase() : s);
  let n = items[0]!.length;
  for (const s of items.slice(1)) {
    let i = 0;
    while (i < n && i < s.length && fold(s[i]!) === fold(items[0]![i]!)) i++;
    n = i;
  }
  return items[0]!.slice(0, n);
}
