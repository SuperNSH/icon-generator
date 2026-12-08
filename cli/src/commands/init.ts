import { readFile, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { formatConfig, parseConfig, readNshIcon, toPosix, type Config } from "../core";
import { readIfExists } from "../io/files";
import { Fatal, display, type Ctx } from "./load";

export async function run(args: string[], ctx: Ctx): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      source: { type: "string" },
      background: { type: "string" },
      color: { type: "string" },
      out: { type: "string" },
      force: { type: "boolean", default: false },
    },
    strict: true,
  });
  if (!values.force && (await readIfExists(ctx.configPath)))
    throw new Fatal(`${display(ctx, ctx.configPath)} exists; pass --force to overwrite it`);
  // No default: a white plate under the default white mark is a blank icon.
  if (!values.background) throw new Fatal('give the plate colour: supernsh-icon-generator init --background "#315bd6"');
  let source = values.source;
  let color = values.color ?? "#ffffff";
  if (!source) {
    const nsh = await readFile(join(ctx.cwd, "nsh.json"), "utf8").catch(() => null);
    const icon = nsh ? readNshIcon(nsh).icon : undefined;
    if (typeof icon !== "string" || !/\.png$/i.test(icon))
      throw new Fatal("give the mark: supernsh-icon-generator init --source logo.svg");
    source = icon;
    // A full-colour app icon keeps its colours unless --color says otherwise.
    color = values.color ?? "original";
    ctx.out.stdout(`using nsh.json "icon" (${icon}) as the source`);
  }
  const config = initialConfig(
    { source, background: values.background, color, ...(values.out ? { out: values.out } : {}) },
    join(ctx.configPath, ".."),
    ctx.cwd,
  );
  await writeFile(ctx.configPath, formatConfig(config));
  ctx.out.stdout(`wrote ${basename(ctx.configPath)}; next: supernsh-icon-generator generate`);
  return 0;
}

// The config init writes; paths are relative to cwd and stored relative to configDir. Throws Fatal on parseConfig errors.
export function initialConfig(
  opts: { source: string; background: string; color?: string; out?: string },
  configDir: string,
  cwd: string,
): Config {
  const rel = (p: string) => toPosix(relative(configDir, join(cwd, p)));
  const color = opts.color ?? "#ffffff";
  const json: Record<string, unknown> = { version: 1, source: rel(opts.source), background: opts.background };
  if (color !== "#ffffff") json.mark = { color };
  if (opts.out) json.out = rel(opts.out);
  const r = parseConfig(json);
  if ("errors" in r) throw new Fatal(r.errors.map((e) => e.message).join("\n"));
  return r.config;
}
