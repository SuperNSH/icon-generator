// Open and save a project by its directory (desktop only): the demo writes icon-generator.json and nothing else.
import { readFile, writeFile } from "fs/promises";
import {
  LockError,
  MarkError,
  formatConfig,
  joinPath,
  parseConfig,
  parseLock,
  parseMark,
  readPngHeader,
  resolveConfig,
  type Asset,
  type MarkMetrics,
} from "./core";
import { assets, config, metrics, preset, project, savedText } from "./state";
import { toast } from "./ui/toast";

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// "/..." or "C:\\..." (or "C:/..."): the demo cannot know a relative path's base.
const ABSOLUTE = /^([A-Za-z]:)?[\\/]/;

function missing(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "ENOENT";
}

function reason(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// Returns the problems that kept the project from opening; none when it opened.
export async function openProject(input: string): Promise<string[]> {
  const dir = input.trim();
  if (!ABSOLUTE.test(dir)) return [`${dir || "(empty)"} is not an absolute path to the app's directory`];
  const path = joinPath(dir, "icon-generator.json");
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    return [missing(e) ? `${path} does not exist; run supernsh-icon-generator init there first` : reason(e)];
  }
  let json: unknown;
  try {
    // Editors on Windows may write a BOM; JSON.parse refuses it.
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (e) {
    return [`${path}: ${reason(e)}`];
  }
  const parsed = parseConfig(json);
  if ("errors" in parsed) return parsed.errors.map((e) => e.message);
  const r = resolveConfig(parsed.config);
  let source: Asset;
  try {
    const at = joinPath(dir, r.source);
    if (/\.png$/i.test(r.source)) {
      const bytes = await readFile(at);
      const { width, height } = readPngHeader(bytes, r.source);
      source = { kind: "png", path: r.source, base64: base64(bytes), width, height };
    } else {
      const svg = await readFile(at, "utf8");
      parseMark(svg, r.source);
      source = { kind: "svg", path: r.source, text: svg };
    }
  } catch (e) {
    return [e instanceof MarkError ? e.message : `${r.source}: ${reason(e)}`];
  }
  let m: MarkMetrics | null = null;
  try {
    m = parseLock(await readFile(joinPath(dir, r.out, "icon-generator.lock.json"), "utf8")).mark;
  } catch (e) {
    if (!missing(e) && !(e instanceof LockError)) return [reason(e)];
  }
  config.set(parsed.config);
  assets.set({ source });
  metrics.set(m);
  preset.set("project");
  project.set({ dir });
  savedText.set(formatConfig(parsed.config));
  return [];
}

export async function saveProject(): Promise<void> {
  const p = project();
  if (!p) return;
  const text = formatConfig(config());
  // The tweaker accepts paths generate refuses (absolute, outside nsh.json's directory); do not save those.
  const checked = parseConfig(JSON.parse(text));
  if ("errors" in checked) {
    toast(`Not saved: ${checked.errors[0]!.message}`);
    return;
  }
  try {
    await writeFile(joinPath(p.dir, "icon-generator.json"), text);
  } catch (e) {
    toast(`Not saved: ${reason(e)}`);
    return;
  }
  savedText.set(text);
  toast(`Saved. Run supernsh-icon-generator generate --cwd ${p.dir}`);
}
