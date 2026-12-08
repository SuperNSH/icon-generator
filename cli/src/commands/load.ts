import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parseConfig, resolveConfig, toPosix, type Config, type ResolvedConfig } from "../core";
import type { Format, Out } from "../output";

export interface Ctx {
  cwd: string;
  configPath: string;
  format: Format;
  out: Out;
}

// Could not run: exit 2.
export class Fatal extends Error {}

export interface Loaded {
  raw: Config;
  config: ResolvedConfig;
  configDir: string;
}

export async function loadConfig(ctx: Ctx): Promise<Loaded> {
  let text: string;
  try {
    text = await readFile(ctx.configPath, "utf8");
  } catch {
    throw new Fatal(`no config at ${display(ctx, ctx.configPath)}; run supernsh-icon-generator init`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Fatal(`${display(ctx, ctx.configPath)} is not valid JSON: ${(e as Error).message}`);
  }
  const r = parseConfig(json);
  if ("errors" in r) throw new Fatal(r.errors.map((e) => e.message).join("\n"));
  return { raw: r.config, config: resolveConfig(r.config), configDir: dirname(ctx.configPath) };
}

// A path as the user sees it: relative to --cwd, with "/".
export function display(ctx: Ctx, path: string): string {
  return toPosix(relative(ctx.cwd, path)) || ".";
}

export function lockPath(l: Loaded): string {
  return join(l.configDir, l.config.out, "icon-generator.lock.json");
}
