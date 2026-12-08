import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  PLATFORMS,
  analyticRules,
  applyIgnore,
  buildLock,
  buildNshIcon,
  canonicalInputs,
  composeAll,
  formatLock,
  gapRules,
  nshRules,
  parseLock,
  patchNshJson,
  pixelRules,
  readNshIcon,
  type Lock,
  type LockOutput,
  type OutputJob,
  type Problem,
} from "../core";
import { nshPaths } from "../core/nshjson";
import { loadAssets, readIfExists, removeStale, writeIfChanged } from "../io/files";
import { sha256Hex } from "../io/hash";
import { measureMark } from "../io/measure";
import { OpaqueError, encodePng } from "../io/png";
import { initRenderer, render } from "../io/render";
import { fileLine, problemLines, summary } from "../output";
import { Fatal, display, loadConfig, lockPath, splitBom, type Ctx } from "./load";
import { fileRules, nshIconFiles } from "./nshfiles";

interface Rendered {
  job: OutputJob;
  png: Uint8Array;
  problems: Problem[];
}

export async function run(args: string[], ctx: Ctx): Promise<number> {
  const { values } = parseArgs({ args, options: { "dry-run": { type: "boolean", default: false } }, strict: true });
  const dry = values["dry-run"];
  const l = await loadConfig(ctx);
  const { config, configDir } = l;
  const assets = await loadAssets(config, configDir);
  const outDir = join(configDir, config.out);
  const nshPath = join(configDir, config.nshJson);
  const rawNsh = await readFile(nshPath, "utf8").catch(() => {
    throw new Fatal(`nsh.json not found at ${display(ctx, nshPath)} (set "nshJson" in icon-generator.json)`);
  });
  const [bom, nshText] = splitBom(rawNsh);
  const existing = readNshIcon(nshText).icon;

  const jobs = composeAll(config, assets);
  await initRenderer();
  const metrics = await measureMark(assets, config);
  const rendered: Rendered[] = jobs.map((job) => {
    const image = render(job.svg, job.size);
    let png: Uint8Array;
    try {
      png = encodePng(image, job.alpha);
    } catch (e) {
      if (e instanceof OpaqueError)
        throw new Fatal(`${job.id}: rendered with transparency where it must be opaque (${e.message}); this is a bug`);
      throw e;
    }
    const placement = config.platforms[job.platform]!;
    const role = job.id.startsWith("android-")
      ? (job.id.slice(8) as "foreground" | "monochrome" | "background")
      : "icon";
    const file = display(ctx, join(outDir, job.file));
    const problems = pixelRules(
      { platform: job.platform, role, file, managed: true, placement, metrics },
      { image, colourType: job.alpha ? 6 : 2, hasTrns: false },
    );
    return { job, png, problems };
  });

  const outputs: Record<string, LockOutput> = {};
  for (const r of rendered) outputs[r.job.file] = { width: r.job.size, height: r.job.size, sha256: sha256Hex(r.png) };
  const nshIcon = buildNshIcon(config, nshPaths(config), existing);
  const lock = buildLock({ inputs: `sha256-${sha256Hex(canonicalInputs(config, assets))}`, metrics, outputs, nshIcon });
  const lockFile = lockPath(l);
  const oldLockBytes = await readIfExists(lockFile);
  let oldLock: Lock | null = null;
  if (oldLockBytes) {
    try {
      oldLock = parseLock(new TextDecoder().decode(oldLockBytes));
    } catch {
      oldLock = null;
    }
  }
  const patched = patchNshJson(nshText, nshIcon);

  const lines: string[] = [];
  for (const r of rendered) {
    const path = join(outDir, r.job.file);
    const shown = display(ctx, path);
    if (dry) {
      const old = await readIfExists(path);
      const same = old !== null && sha256Hex(old) === outputs[r.job.file]!.sha256;
      lines.push(same ? fileLine("unchanged", shown) : fileLine("would write", shown, r.job.size));
    } else if (await writeIfChanged(path, r.png)) lines.push(fileLine("wrote", shown, r.job.size));
    else lines.push(fileLine("unchanged", shown));
  }
  const nshDir = join(nshPath, "..");
  const keep = new Set(nshIconFiles(nshIcon).map((f) => join(nshDir, f.path)));
  for (const f of await removeStale(oldLock, lock, outDir, keep, dry))
    lines.push(fileLine(dry ? "would remove" : "removed", display(ctx, join(outDir, f))));
  const lockText = formatLock(lock);
  if (!dry) await writeIfChanged(lockFile, new TextEncoder().encode(lockText));
  if (patched.changed) {
    if (!dry) await writeFile(nshPath, bom + patched.text);
    lines.push(fileLine(dry ? "would update" : "updated", `${display(ctx, nshPath)} "icon"`));
    if (typeof existing === "string") lines.push('replaced the single-PNG "icon" with the per-platform object');
  }

  const nshJson = JSON.parse(patched.text) as unknown;
  const sourceSize: [number, number] | undefined =
    assets.source.kind === "png" ? [assets.source.width, assets.source.height] : undefined;
  const all = [
    ...nshRules(patched.text, config, nshIcon),
    ...rendered.flatMap((r) => r.problems),
    ...analyticRules(config, metrics, sourceSize ? { sourceSize } : {}),
    ...gapRules(config, nshJson),
    // Unmanaged platforms' files: what check would report, so generate does not pass what check fails.
    ...(await fileRules(ctx, nshIcon, nshPath, l, null, (p) => !config.platforms[p])),
  ];
  const { shown, ignored } = applyIgnore(sortProblems(all), config.ignore);
  for (const line of lines) ctx.out.stdout(line);
  for (const line of problemLines(shown, ctx.format, ctx.cwd)) ctx.out.stdout(line);
  if (shown.length > 0 || ignored > 0) ctx.out.stdout(summary(shown, ignored));
  return shown.some((p) => p.severity === "error") ? 1 : 0;
}

// Errors first, then by platform order, stable otherwise.
export function sortProblems(ps: Problem[]): Problem[] {
  const rank = (p: Problem) => (p.severity === "error" ? 0 : 10) + (p.platform ? PLATFORMS.indexOf(p.platform) + 1 : 0);
  return ps
    .map((p, i) => [p, i] as const)
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([p]) => p);
}
