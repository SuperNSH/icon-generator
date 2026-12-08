import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  GEOMETRY,
  PLATFORMS,
  analyticRules,
  applyIgnore,
  buildNshIcon,
  canonicalInputs,
  gapRules,
  nshRules,
  parseLock,
  pixelRules,
  readNshIcon,
  type Lock,
  type Platform,
  type Problem,
} from "../core";
import { nshPaths } from "../core/nshjson";
import type { PixelTarget } from "../core/rules";
import { loadAssets, readIfExists } from "../io/files";
import { sha256Hex } from "../io/hash";
import { decodePng } from "../io/png";
import { problemLines, summary } from "../output";
import { display, loadConfig, lockPath, type Ctx } from "./load";
import { sortProblems } from "./generate";

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

function p(id: string, severity: Problem["severity"], message: string, fix: string, file?: string): Problem {
  return file ? { id, severity, message, fix, file } : { id, severity, message, fix };
}

// Never writes. Hashes and decodes PNGs only: no renderer.
export async function run(args: string[], ctx: Ctx): Promise<number> {
  const { values } = parseArgs({
    args,
    options: { "deny-warnings": { type: "boolean", default: false } },
    strict: true,
  });
  const l = await loadConfig(ctx);
  const { config, configDir } = l;
  const assets = await loadAssets(config, configDir);
  const outDir = join(configDir, config.out);
  const managed = PLATFORMS.filter((x) => config.platforms[x]);
  const problems: Problem[] = [];
  const GEN = "run supernsh-icon-generator generate and commit the result";

  let lock: Lock | null = null;
  if (managed.length > 0) {
    const lp = lockPath(l);
    const bytes = await readIfExists(lp);
    if (!bytes) problems.push(p("lock-missing", "error", `${display(ctx, lp)} does not exist.`, GEN, display(ctx, lp)));
    else
      try {
        lock = parseLock(new TextDecoder().decode(bytes));
      } catch (e) {
        problems.push(
          p("lock-invalid", "error", `${display(ctx, lp)}: ${(e as Error).message}.`, GEN, display(ctx, lp)),
        );
      }
  }
  if (lock) {
    if (lock.geometry !== GEOMETRY)
      problems.push(
        p(
          "stale-geometry",
          "error",
          `generated with geometry ${lock.geometry}, this version draws geometry ${GEOMETRY}.`,
          GEN,
        ),
      );
    else if (lock.inputs !== `sha256-${sha256Hex(canonicalInputs(config, assets))}`)
      problems.push(
        p(
          "stale-inputs",
          "error",
          "icon-generator.json, its source or this version's defaults changed after the last generate.",
          GEN,
        ),
      );
    for (const [f, want] of Object.entries(lock.outputs)) {
      const path = join(outDir, f);
      const bytes = await readIfExists(path);
      if (!bytes)
        problems.push(p("output-missing", "error", `${display(ctx, path)} is missing.`, GEN, display(ctx, path)));
      else if (sha256Hex(bytes) !== want.sha256)
        problems.push(
          p(
            "output-modified",
            "error",
            `${display(ctx, path)} differs from what generate wrote.`,
            GEN,
            display(ctx, path),
          ),
        );
    }
  }

  const nshPath = join(configDir, config.nshJson);
  const nshText = await readFile(nshPath, "utf8").catch(() => null);
  let nshJson: unknown = null;
  if (nshText === null)
    problems.push(
      p(
        "nsh-json-missing",
        "error",
        `nsh.json not found at ${display(ctx, nshPath)} (set "nshJson" in icon-generator.json).`,
        "point nshJson at the app's nsh.json",
      ),
    );
  else {
    const existing = readNshIcon(nshText).icon;
    nshJson = JSON.parse(nshText);
    problems.push(...nshRules(nshText, config, buildNshIcon(config, nshPaths(config), existing)));
    problems.push(...(await fileRules(ctx, existing, nshPath, l, lock)));
  }
  if (lock && managed.length > 0) {
    const sourceSize: [number, number] | undefined =
      assets.source.kind === "png" ? [assets.source.width, assets.source.height] : undefined;
    problems.push(...analyticRules(config, lock.mark, sourceSize ? { sourceSize } : {}));
  }
  problems.push(...gapRules(config, nshJson));

  const { shown, ignored } = applyIgnore(sortProblems(problems), config.ignore);
  const failed = shown.some((x) => x.severity === "error" || values["deny-warnings"]);
  if (shown.length === 0) {
    const files = lock ? Object.keys(lock.outputs).length + 1 : 0;
    ctx.out.stdout(
      `icon-generator: nsh.json and ${files} files are current${ignored > 0 ? ` (${summary([], ignored)})` : ""}`,
    );
    return 0;
  }
  for (const line of problemLines(shown, ctx.format, ctx.cwd)) ctx.out.stdout(line);
  ctx.out.stdout(summary(shown, ignored));
  return failed ? 1 : 0;
}

async function fileRules(
  ctx: Ctx,
  icon: unknown,
  nshPath: string,
  l: Awaited<ReturnType<typeof loadConfig>>,
  lock: Lock | null,
): Promise<Problem[]> {
  if (typeof icon !== "object" || icon === null || Array.isArray(icon)) return [];
  const nshDir = join(nshPath, "..");
  const targets: { platform: Platform; role: PixelTarget["role"]; path: string }[] = [];
  const obj = icon as Record<string, unknown>;
  for (const platform of PLATFORMS) {
    const v = obj[platform];
    if (typeof v === "string")
      targets.push({ platform, role: platform === "android" ? "foreground" : "icon", path: v });
    else if (platform === "android" && typeof v === "object" && v !== null) {
      const a = v as Record<string, unknown>;
      for (const role of ["foreground", "background", "monochrome"] as const) {
        const f = a[role];
        if (typeof f === "string" && !(role === "background" && f.startsWith("#")))
          targets.push({ platform, role, path: f });
      }
    }
  }
  const out: Problem[] = [];
  for (const t of targets) {
    const abs = join(nshDir, t.path);
    const file = display(ctx, abs);
    const bytes = await readIfExists(abs);
    if (!bytes) {
      out.push({
        ...p("nsh-icon-file-missing", "error", `${file} does not exist.`, "run supernsh-icon-generator generate", file),
        platform: t.platform,
      });
      continue;
    }
    if (!SIG.every((b, i) => bytes[i] === b)) {
      out.push({
        ...p("nsh-icon-not-png", "error", `${file} is not a PNG file.`, "give a PNG", file),
        platform: t.platform,
      });
      continue;
    }
    const placement = l.config.platforms[t.platform] ?? null;
    out.push(
      ...pixelRules(
        {
          platform: t.platform,
          role: t.role,
          file,
          managed: placement !== null,
          placement: lock ? placement : null,
          metrics: lock && placement ? lock.mark : null,
        },
        decodePng(bytes),
      ),
    );
  }
  return out;
}
