import { readFile, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { parseArgs } from "node:util";
import { formatConfig, parseConfig, readNshIcon, toPosix } from "../core";
import { readIfExists } from "../io/files";
import { Fatal, display, type Ctx } from "./load";

export async function run(args: string[], ctx: Ctx): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      source: { type: "string" },
      background: { type: "string", default: "#ffffff" },
      color: { type: "string", default: "#ffffff" },
      out: { type: "string" },
      force: { type: "boolean", default: false },
    },
    strict: true,
  });
  if (!values.force && (await readIfExists(ctx.configPath)))
    throw new Fatal(`${display(ctx, ctx.configPath)} exists; pass --force to overwrite it`);
  let source = values.source;
  if (!source) {
    const nsh = await readFile(join(ctx.cwd, "nsh.json"), "utf8").catch(() => null);
    const icon = nsh ? readNshIcon(nsh).icon : undefined;
    if (typeof icon !== "string" || !/\.png$/i.test(icon))
      throw new Fatal("give the mark: supernsh-icon-generator init --source logo.svg");
    source = icon;
    ctx.out.stdout(`using nsh.json "icon" (${icon}) as the source`);
  }
  const configDir = join(ctx.configPath, "..");
  const rel = (p: string) => toPosix(relative(configDir, join(ctx.cwd, p)));
  const json: Record<string, unknown> = { version: 1, source: rel(source), background: values.background };
  if (values.color !== "#ffffff") json.mark = { color: values.color };
  if (values.out) json.out = rel(values.out);
  const r = parseConfig(json);
  if ("errors" in r) throw new Fatal(r.errors.map((e) => e.message).join("\n"));
  await writeFile(ctx.configPath, formatConfig(r.config));
  ctx.out.stdout(`wrote ${basename(ctx.configPath)}; next: supernsh-icon-generator generate`);
  return 0;
}
