import { join } from "node:path";
import { PLATFORMS, pixelRules, type Lock, type Platform, type Problem } from "../core";
import { unmanagedFix, type PixelTarget } from "../core/rules";
import { readIfExists } from "../io/files";
import { decodePng } from "../io/png";
import { display, type Ctx, type Loaded } from "./load";

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

export interface IconFile {
  platform: Platform;
  role: PixelTarget["role"];
  path: string;
}

// Every PNG an nsh.json "icon" object points at, as written (relative to nsh.json's directory).
export function nshIconFiles(icon: unknown): IconFile[] {
  if (typeof icon !== "object" || icon === null || Array.isArray(icon)) return [];
  const targets: IconFile[] = [];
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
  return targets;
}

// File and pixel rules on the PNGs nsh.json names; `only` limits them to some platforms.
export async function fileRules(
  ctx: Ctx,
  icon: unknown,
  nshPath: string,
  l: Loaded,
  lock: Lock | null,
  only: (p: Platform) => boolean = () => true,
): Promise<Problem[]> {
  const nshDir = join(nshPath, "..");
  const out: Problem[] = [];
  for (const t of nshIconFiles(icon).filter((x) => only(x.platform))) {
    const abs = join(nshDir, t.path);
    const file = display(ctx, abs);
    const placement = l.config.platforms[t.platform] ?? null;
    const bytes = await readIfExists(abs);
    if (!bytes) {
      const fix = "run supernsh-icon-generator generate";
      out.push({
        id: "nsh-icon-file-missing",
        severity: "error",
        message: `${file} does not exist.`,
        fix: placement ? fix : unmanagedFix("nsh-icon-file-missing", fix, t.platform),
        file,
        platform: t.platform,
      });
      continue;
    }
    if (!SIG.every((b, i) => bytes[i] === b)) {
      out.push({
        id: "nsh-icon-not-png",
        severity: "error",
        message: `${file} is not a PNG file.`,
        fix: "give a PNG",
        file,
        platform: t.platform,
      });
      continue;
    }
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
