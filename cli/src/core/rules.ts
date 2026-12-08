// Every rule check and generate report (5.5). Pixel rules take decoded images, not files.
import { contrastRatio, parseHex } from "./color";
import {
  ANDROID,
  IOS_EDGE_PX,
  SQUIRCLE_RADIUS,
  WEB_SAFE_PX,
  WORST_CASE_METRICS,
  bodyOf,
  maxSize,
  reachPx,
} from "./geometry";
import { deepEqual } from "./nshjson";
import { continuousRect, rasterizePath } from "./shapes";
import type {
  DecodedPng,
  MarkMetrics,
  NshIcon,
  Platform,
  Problem,
  ResolvedConfig,
  ResolvedPlatform,
  Severity,
} from "./types";
import { PLATFORMS } from "./types";

export interface RuleDef {
  id: string;
  severity: Severity;
  group: "nsh" | "files" | "stale" | "pixels" | "analytic" | "gap";
  summary: string;
}

const r = (id: string, severity: Severity, group: RuleDef["group"], summary: string): RuleDef => ({
  id,
  severity,
  group,
  summary,
});

export const RULES: readonly RuleDef[] = [
  r("nsh-json-missing", "error", "nsh", "nsh.json not found"),
  r("nsh-icon-missing", "error", "nsh", 'nsh.json has no "icon"'),
  r("nsh-icon-string", "error", "nsh", '"icon" is one PNG for every platform'),
  r("nsh-icon-unknown-key", "error", "nsh", '"icon" has a key NSH does not read'),
  r("nsh-icon-adaptive-outside-android", "error", "nsh", "a non-Android icon is not a PNG path"),
  r("nsh-icon-android-png", "error", "nsh", "Android gets a legacy PNG instead of adaptive layers"),
  r("nsh-icon-android-layers", "error", "nsh", "the Android layers object is malformed"),
  r("nsh-icon-android-no-monochrome", "warn", "nsh", "Android has no monochrome layer for themed icons"),
  r("nsh-icon-platform-missing", "error", "nsh", "a managed platform has no icon"),
  r("nsh-icon-drift", "error", "nsh", 'nsh.json "icon" differs from what generate writes'),
  r("nsh-icon-file-missing", "error", "nsh", "an icon file does not exist"),
  r("nsh-icon-not-png", "error", "nsh", "an icon file is not a PNG"),
  r("nsh-icon-not-square", "error", "nsh", "an icon file is not square"),
  r("nsh-icon-shared-apple", "error", "nsh", "iOS and macOS share one file"),
  r("lock-missing", "error", "stale", "no lock file"),
  r("lock-invalid", "error", "stale", "the lock file cannot be read"),
  r("stale-inputs", "error", "stale", "the config or source changed after generate"),
  r("stale-geometry", "error", "stale", "the outputs were drawn by another geometry version"),
  r("output-missing", "error", "files", "a generated file is missing"),
  r("output-modified", "error", "files", "a generated file was changed by hand"),
  r("android-safe-zone", "error", "pixels", "the Android mark leaves the 66 dp safe circle"),
  r("android-layer-size", "warn", "pixels", "an Android layer is under 432 px"),
  r("android-foreground-plate", "warn", "pixels", "the Android foreground has a plate baked in"),
  r("android-monochrome-colours", "warn", "pixels", "the monochrome layer has more than one colour"),
  r("android-background-transparent", "error", "pixels", "the Android background has transparency"),
  r("ios-size", "error", "pixels", "the iOS icon is not 1024x1024"),
  r("ios-alpha-channel", "error", "pixels", "the iOS icon has an alpha channel"),
  r("ios-prerounded", "warn", "pixels", "the iOS icon has rounded corners baked in"),
  r("macos-size", "error", "pixels", "the macOS icon is not 1024x1024"),
  r("macos-full-bleed", "error", "pixels", "the macOS icon fills its corners"),
  r("macos-not-squircle", "warn", "pixels", "the macOS icon is not Apple's squircle"),
  r("windows-too-small", "error", "pixels", "the Windows icon is under 256 px"),
  r("windows-small", "warn", "pixels", "the Windows icon is under 600 px"),
  r("windows-opaque", "warn", "pixels", "the Windows icon has no transparency"),
  r("linux-too-large", "error", "pixels", "the Linux icon is over 512 px"),
  r("linux-small", "warn", "pixels", "the Linux icon is under 256 px"),
  r("web-too-small", "error", "pixels", "the web icon is under 180 px"),
  r("web-small", "warn", "pixels", "the web icon is under 512 px"),
  r("web-transparent", "error", "pixels", "the web icon has transparency"),
  r("android-mark-small", "warn", "analytic", "the Android mark is under 36 dp"),
  r("ios-mark-near-edge", "warn", "analytic", "the iOS mark reaches the mask's corners"),
  r("web-safe-zone", "warn", "analytic", "the web mark leaves the maskable 40% circle"),
  r("low-contrast", "warn", "analytic", "the mark and background contrast is under 3:1"),
  r("mark-invisible", "error", "analytic", "the mark and background contrast is under 1.2:1"),
  r("source-low-res", "warn", "analytic", "the PNG source is under 1024 px"),
  r("gap-android-notification", "warn", "gap", "NSH 0.8 has no Android notification icon"),
  r("gap-ios-appearances", "warn", "gap", "NSH 0.8 ships no iOS dark, tinted or clear icons"),
  r("gap-macos-liquid-glass", "warn", "gap", "NSH 0.8 ships a flat .icns on macOS 26"),
  r("gap-windows-plate", "warn", "gap", "NSH 0.8 ships no unplated Windows assets"),
  r("gap-linux-sizes", "warn", "gap", "NSH 0.8 ships one Linux icon size"),
  r("gap-web-maskable", "warn", "gap", 'NSH 0.8 lists the web icon without "purpose"'),
];

function severityOf(id: string): Severity {
  return RULES.find((x) => x.id === id)?.severity ?? "error";
}

function problem(
  id: string,
  message: string,
  fix: string,
  extra: { platform?: Platform; file?: string; severity?: Severity } = {},
): Problem {
  const p: Problem = { id, severity: extra.severity ?? severityOf(id), message, fix };
  if (extra.platform) p.platform = extra.platform;
  if (extra.file) p.file = extra.file;
  return p;
}

const GENERATE = "run supernsh-icon-generator generate";

// generate never touches a platform set to false, so its problems need a fix by hand.
const MANUAL: Record<string, string> = {
  "ios-size": "give a 1024x1024 PNG",
  "macos-size": "give a 1024x1024 PNG",
  "ios-alpha-channel": "flatten the PNG to RGB with no alpha channel",
  "android-background-transparent": "give an opaque PNG",
  "nsh-icon-file-missing": "give the path of an existing PNG",
  "nsh-icon-android-png": 'set "icon.android" to { foreground, background, monochrome }',
  "nsh-icon-android-layers": 'give "icon.android" a foreground PNG and a "#rrggbb" or PNG background',
  "nsh-icon-android-no-monochrome": 'add "icon.android.monochrome", a one-colour PNG',
};

export function unmanagedFix(id: string, fix: string, platform: Platform): string {
  if (!fix.includes(GENERATE)) return fix;
  const tail = `, or ${GENERATE}`;
  const manual = fix.endsWith(tail) ? fix.slice(0, -tail.length) : (MANUAL[id] ?? "fix the file by hand");
  return `${manual}, or remove "platforms.${platform}": false and ${GENERATE}`;
}
const r2 = (n: number) => Math.round(n * 100) / 100;
const r1 = (n: number) => Math.round(n * 10) / 10;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function nshRules(nshText: string, config: ResolvedConfig, expected: NshIcon): Problem[] {
  const nsh = JSON.parse(nshText) as Record<string, unknown>;
  const icon = nsh.icon;
  const out: Problem[] = [];
  if (icon === undefined)
    return [problem("nsh-icon-missing", 'nsh.json has no "icon"; NSH packages the default icon.', GENERATE)];
  if (typeof icon === "string")
    return [
      problem(
        "nsh-icon-string",
        `"icon" is one PNG for every platform (${icon}); Android 8+ shows it shrunk on a white circle.`,
        GENERATE,
      ),
    ];
  if (!isObj(icon))
    return [problem("nsh-icon-missing", '"icon" is neither a PNG path nor an object keyed by platform.', GENERATE)];
  for (const k of Object.keys(icon))
    if (!(PLATFORMS as readonly string[]).includes(k))
      out.push(
        problem(
          "nsh-icon-unknown-key",
          `"icon.${k}" is not a platform NSH reads; NSH ignores it (keys: ${PLATFORMS.join(" ")}).`,
          `remove "icon.${k}" from nsh.json`,
        ),
      );
  for (const p of PLATFORMS) {
    const v = icon[p];
    if (v === undefined) continue;
    if (p !== "android") {
      if (typeof v !== "string")
        out.push(
          problem(
            "nsh-icon-adaptive-outside-android",
            `"icon.${p}" is ${isObj(v) ? "an object; an adaptive icon is Android's only" : "not a string"}; give the path of a PNG.`,
            `set "icon.${p}" to a PNG path, or ${GENERATE}`,
            { platform: p },
          ),
        );
      continue;
    }
    if (typeof v === "string") {
      out.push(
        problem(
          "nsh-icon-android-png",
          `"icon.android" is one PNG (${v}): Android gets the legacy 192 px PNG on a white plate; use adaptive layers.`,
          GENERATE,
          {
            platform: p,
          },
        ),
      );
      continue;
    }
    if (!isObj(v)) {
      out.push(
        problem(
          "nsh-icon-android-layers",
          '"icon.android" is neither a PNG path nor { foreground, background, monochrome }.',
          GENERATE,
          { platform: p },
        ),
      );
      continue;
    }
    for (const k of Object.keys(v))
      if (!["foreground", "background", "monochrome"].includes(k))
        out.push(
          problem(
            "nsh-icon-android-layers",
            `"icon.android.${k}" is not a layer NSH reads (foreground, background, monochrome).`,
            `remove "icon.android.${k}"`,
            { platform: p },
          ),
        );
    for (const k of ["foreground", "background"])
      if (typeof v[k] !== "string")
        out.push(
          problem(
            "nsh-icon-android-layers",
            `"icon.android.${k}" is missing; NSH needs it for an adaptive icon.`,
            GENERATE,
            { platform: p },
          ),
        );
    const bg = v.background;
    if (typeof bg === "string" && !/^#[0-9a-fA-F]{6}$/.test(bg) && !/\.png$/i.test(bg))
      out.push(
        problem(
          "nsh-icon-android-layers",
          `"icon.android.background" is ${JSON.stringify(bg)}; NSH takes "#rrggbb" or a PNG path.`,
          GENERATE,
          { platform: p },
        ),
      );
    if (v.monochrome === undefined)
      out.push(
        problem(
          "nsh-icon-android-no-monochrome",
          'Android 13+ themed icons need a monochrome layer; "icon.android" has none.',
          GENERATE,
          { platform: p },
        ),
      );
  }
  for (const p of PLATFORMS) {
    if (!config.platforms[p]) continue;
    const v = icon[p];
    if (v === undefined) {
      out.push(
        problem("nsh-icon-platform-missing", `"icon.${p}" is missing; NSH packages ${p} without an icon.`, GENERATE, {
          platform: p,
        }),
      );
      continue;
    }
    if (!deepEqual(v, expected[p]))
      out.push(
        problem(
          "nsh-icon-drift",
          `"icon.${p}" differs from what generate writes: have ${JSON.stringify(v)}, want ${JSON.stringify(expected[p])}.`,
          GENERATE,
          {
            platform: p,
          },
        ),
      );
  }
  for (const x of out) if (x.platform && !config.platforms[x.platform]) x.fix = unmanagedFix(x.id, x.fix, x.platform);
  if (typeof icon.ios === "string" && icon.ios === icon.macos)
    out.push(
      problem(
        "nsh-icon-shared-apple",
        `"icon.ios" and "icon.macos" are the same file (${icon.ios}); iOS needs a full-bleed opaque square, macOS a squircle on transparency: they cannot be one file.`,
        GENERATE,
      ),
    );
  return out;
}

export function analyticRules(
  config: ResolvedConfig,
  metrics: MarkMetrics,
  opts: { predictSafeZone?: boolean; sourceSize?: [number, number] } = {},
): Problem[] {
  const out: Problem[] = [];
  const a = config.platforms.android;
  if (a) {
    const reach = reachPx(metrics, a);
    if (opts.predictSafeZone && reach > ANDROID.safeRadius)
      out.push(
        problem(
          "android-safe-zone",
          `The Android mark reaches ${r1(reach / ANDROID.pxPerDp)} dp from the centre; launcher masks keep 33 dp.`,
          `set the Android size to ${maxSize(metrics, a, ANDROID.safeRadius)} or less`,
          { platform: "android" },
        ),
      );
    const side = a.size * bodyOf(a).side;
    const painted = Math.max(metrics.box[2] - metrics.box[0], metrics.box[3] - metrics.box[1]) * side;
    if (painted < ANDROID.minMarkPx)
      out.push(
        problem(
          "android-mark-small",
          `The Android mark is ${r1(painted / ANDROID.pxPerDp)} dp across; under 36 dp it reads as a dot in the launcher.`,
          "raise the Android size",
          { platform: "android" },
        ),
      );
  }
  const ios = config.platforms.ios;
  if (ios && reachPx(metrics, ios) > IOS_EDGE_PX)
    out.push(
      problem(
        "ios-mark-near-edge",
        `The iOS mark reaches ${Math.round(reachPx(metrics, ios))} px from the centre (over ${IOS_EDGE_PX}); the rounded mask cuts close to it.`,
        `set the iOS size to ${maxSize(metrics, ios, IOS_EDGE_PX)} or less`,
        { platform: "ios" },
      ),
    );
  const web = config.platforms.web;
  if (web && reachPx(metrics, web) > WEB_SAFE_PX)
    out.push(
      problem(
        "web-safe-zone",
        `The web mark reaches ${Math.round(reachPx(metrics, web))} px from the centre, outside the maskable 40% circle (${WEB_SAFE_PX} px).`,
        `set the web size to ${maxSize(metrics, web, WEB_SAFE_PX)} or less`,
        { platform: "web" },
      ),
    );
  for (const p of PLATFORMS) {
    const rp = config.platforms[p];
    if (!rp || rp.background.kind !== "solid" || rp.color === "original" || rp.shape === "none") continue;
    const ratio = contrastRatio(parseHex(rp.color), parseHex(rp.background.color));
    if (ratio < 1.2)
      out.push(
        problem(
          "mark-invisible",
          `On ${p} the mark ${rp.color} on ${rp.background.color} has contrast ${r2(ratio)}:1: the icon is a blank plate.`,
          "pick a mark colour or background further apart",
          { platform: p },
        ),
      );
    else if (ratio < 3)
      out.push(
        problem(
          "low-contrast",
          `On ${p} the mark ${rp.color} on ${rp.background.color} has contrast ${r2(ratio)}:1, under 3:1.`,
          "pick a mark colour or background further apart",
          { platform: p },
        ),
      );
  }
  if (opts.sourceSize && Math.min(...opts.sourceSize) < 1024)
    out.push(
      problem(
        "source-low-res",
        `The PNG source is ${opts.sourceSize[0]}x${opts.sourceSize[1]}; under 1024 px it blurs on the 1024 icons.`,
        "use an SVG source, or a PNG of at least 1024 px",
      ),
    );
  return out;
}

export interface PixelTarget {
  platform: Platform;
  role: "icon" | "foreground" | "monochrome" | "background";
  file: string;
  managed: boolean;
  placement: ResolvedPlatform | null;
  metrics: MarkMetrics | null;
}

// Failures a hand-made file cannot get away with: store rejection, NSH or Flatpak refusing it, the macOS 26 plate.
const HARD = new Set([
  "ios-size",
  "ios-alpha-channel",
  "macos-full-bleed",
  "linux-too-large",
  "android-background-transparent",
  "nsh-icon-not-square",
]);

function alphaAt(png: DecodedPng, x: number, y: number): number {
  return png.image.data[(y * png.image.width + x) * 4 + 3]!;
}

function anyAlphaBelow(png: DecodedPng, limit: number): boolean {
  const d = png.image.data;
  for (let i = 3; i < d.length; i += 4) if (d[i]! < limit) return true;
  return false;
}

function blockMean(png: DecodedPng, x0: number, y0: number, n: number): number[] {
  const sum = [0, 0, 0, 0];
  const d = png.image.data;
  for (let y = y0; y < y0 + n; y++)
    for (let x = x0; x < x0 + n; x++) for (let c = 0; c < 4; c++) sum[c]! += d[(y * png.image.width + x) * 4 + c]!;
  return sum.map((s) => s / (n * n));
}

function pixel(png: DecodedPng, x: number, y: number): number[] {
  const i = (y * png.image.width + x) * 4;
  return Array.from(png.image.data.subarray(i, i + 4));
}

function safeZone(t: PixelTarget, png: DecodedPng, out: Problem[]): void {
  const w = png.image.width;
  const k = w / ANDROID.canvas;
  const c = w / 2;
  const d = png.image.data;
  let max2 = 0;
  for (let y = 0; y < w; y++) {
    const dy = y + 0.5 - c;
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3]! < 8) continue;
      const dx = x + 0.5 - c;
      if (dx * dx + dy * dy > max2) max2 = dx * dx + dy * dy;
    }
  }
  const max = Math.sqrt(max2);
  if (max <= ANDROID.safeRadius * k + 1) return;
  const dp = r1(max / (ANDROID.pxPerDp * k));
  const fix =
    t.placement && t.metrics
      ? `set the Android size to ${maxSize(t.metrics, t.placement, ANDROID.safeRadius)} or less, then ${GENERATE}`
      : "redraw the layer inside the 66 dp circle (33 dp from the centre)";
  out.push(
    problem(
      "android-safe-zone",
      `${t.file} reaches ${dp} dp from the centre; launcher masks keep 33 dp and cut the rest.`,
      fix,
    ),
  );
}

export function pixelRules(t: PixelTarget, png: DecodedPng): Problem[] {
  const out: Problem[] = [];
  const { width: w, height: h } = png.image;
  if (w !== h) {
    out.push(
      problem("nsh-icon-not-square", `${t.file} is ${w}x${h}; NSH needs a square PNG.`, "make the image square"),
    );
    return finish(t, out);
  }
  switch (t.platform) {
    case "android":
      if (t.role === "background") {
        if (anyAlphaBelow(png, 255))
          out.push(
            problem(
              "android-background-transparent",
              `${t.file} has transparent pixels; the background layer must be opaque.`,
              GENERATE,
            ),
          );
        if (w < 432)
          out.push(
            problem(
              "android-layer-size",
              `${t.file} is ${w} px; NSH upscales it to 432 px for xxxhdpi.`,
              "give a layer of at least 432 px",
            ),
          );
        break;
      }
      if (w < 432)
        out.push(
          problem(
            "android-layer-size",
            `${t.file} is ${w} px; NSH upscales it to 432 px for xxxhdpi.`,
            "give a layer of at least 432 px",
          ),
        );
      safeZone(t, png, out);
      if (t.role === "foreground") {
        const k = w / ANDROID.canvas;
        const v0 = Math.round(ANDROID.viewport.x * k);
        const v1 = Math.round((ANDROID.viewport.x + ANDROID.viewport.side) * k);
        let painted = 0;
        for (let y = v0; y < v1; y++) for (let x = v0; x < v1; x++) if (alphaAt(png, x, y) >= 8) painted++;
        const share = painted / ((v1 - v0) * (v1 - v0));
        if (share > 0.85)
          out.push(
            problem(
              "android-foreground-plate",
              `${t.file} covers ${Math.round(share * 100)}% of the 72 dp viewport; a plate in the foreground hides the background layer and the mask.`,
              "put the plate colour in the background layer",
            ),
          );
      }
      if (t.role === "monochrome") {
        const d = png.image.data;
        let ref: number[] | null = null;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3]! < 128) continue;
          if (!ref) ref = [d[i]!, d[i + 1]!, d[i + 2]!];
          else if (
            Math.abs(d[i]! - ref[0]!) > 2 ||
            Math.abs(d[i + 1]! - ref[1]!) > 2 ||
            Math.abs(d[i + 2]! - ref[2]!) > 2
          ) {
            out.push(
              problem(
                "android-monochrome-colours",
                `${t.file} has more than one colour; Android uses only its alpha.`,
                "draw the monochrome layer in one colour",
              ),
            );
            break;
          }
        }
      }
      break;
    case "ios":
      if (w !== 1024) out.push(problem("ios-size", `${t.file} is ${w}x${h}; iOS needs 1024x1024.`, GENERATE));
      if (png.colourType === 4 || png.colourType === 6 || png.hasTrns)
        out.push(
          problem(
            "ios-alpha-channel",
            `${t.file} has an alpha channel; the App Store rejects it (ITMS-90717).`,
            GENERATE,
          ),
        );
      // Generated icons are square by construction; a gradient would trip the edge comparison.
      if (!t.managed) {
        const n = Math.max(1, Math.round((8 * w) / 1024));
        const mid = Math.floor(w / 2);
        const corners: [number, number, number, number][] = [
          [0, 0, mid, 0],
          [w - n, 0, mid, 0],
          [0, w - n, mid, w - 1],
          [w - n, w - n, mid, w - 1],
        ];
        const rounded = corners.some(([bx, by, px, py]) => {
          const mean = blockMean(png, bx, by, n);
          const ref = pixel(png, px, py);
          return mean.some((m, c) => Math.abs(m - ref[c]!) > 24);
        });
        if (rounded)
          out.push(
            problem(
              "ios-prerounded",
              `${t.file} has corners unlike its edges: rounding baked in shows as a second edge under iOS's mask.`,
              "fill the corners; iOS rounds the icon itself",
            ),
          );
      }
      break;
    case "macos": {
      if (w !== 1024) out.push(problem("macos-size", `${t.file} is ${w}x${h}; macOS needs 1024x1024.`, GENERATE));
      const n = Math.max(1, Math.round((16 * w) / 1024));
      const blocks = [
        [0, 0],
        [w - n, 0],
        [0, w - n],
        [w - n, w - n],
      ];
      const filled = blocks.some(([bx, by]) => {
        for (let y = by!; y < by! + n; y++)
          for (let x = bx!; x < bx! + n; x++) if (alphaAt(png, x, y) !== 0) return true;
        return false;
      });
      if (filled) {
        out.push(
          problem(
            "macos-full-bleed",
            `${t.file} fills its corners; macOS 15 shows a square and macOS 26 puts it on a grey plate.`,
            "draw the 824 px squircle on transparency, or " + GENERATE,
          ),
        );
        break;
      }
      const k = w / 1024;
      let x0 = w;
      let y0 = w;
      let x1 = -1;
      let y1 = -1;
      const ref = rasterizePath(continuousRect(100 * k, 100 * k, 824 * k, 824 * k, SQUIRCLE_RADIUS * 824 * k), w);
      let inter = 0;
      let union = 0;
      for (let y = 0; y < w; y++)
        for (let x = 0; x < w; x++) {
          const on = alphaAt(png, x, y) >= 128;
          const want = ref[y * w + x] === 255;
          if (on) {
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
          }
          if (on && want) inter++;
          if (on || want) union++;
        }
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      const cx = (x0 + x1 + 1) / 2;
      const cy = (y0 + y1 + 1) / 2;
      const iou = union === 0 ? 0 : inter / union;
      const off = Math.abs(cx - w / 2) > 2 * k || Math.abs(cy - w / 2) > 2 * k;
      if (Math.abs(bw - 824 * k) > 8 * k || Math.abs(bh - 824 * k) > 8 * k || off || iou < 0.98)
        out.push(
          problem(
            "macos-not-squircle",
            `${t.file}'s shape is ${bw}x${bh} px${off ? " off centre" : ""} with ${r2(iou)} overlap with the 824 px squircle; macOS 26 may not recognise it.`,
            "draw the body as Apple's 824 px squircle, or " + GENERATE,
          ),
        );
      break;
    }
    case "windows":
      if (w < 256)
        out.push(
          problem(
            "windows-too-small",
            `${t.file} is ${w} px; Windows needs at least 256.`,
            "give a larger PNG, or " + GENERATE,
          ),
        );
      else if (w < 600)
        out.push(
          problem(
            "windows-small",
            `${t.file} is ${w} px; NSH scales it up for large Start tiles.`,
            "give at least 600 px, or " + GENERATE,
          ),
        );
      if (!anyAlphaBelow(png, 255))
        out.push(
          problem(
            "windows-opaque",
            `${t.file} has no transparent pixel; the taskbar plate frames the square a second time.`,
            "give the icon a shape on transparency, or " + GENERATE,
          ),
        );
      break;
    case "linux":
      if (w > 512)
        out.push(
          problem(
            "linux-too-large",
            `${t.file} is ${w} px; Flatpak refuses hicolor icons over 512.`,
            "give 512 px, or " + GENERATE,
          ),
        );
      else if (w < 256)
        out.push(
          problem(
            "linux-small",
            `${t.file} is ${w} px; Flathub asks for at least 256 and NSH scales it up.`,
            "give 256-512 px, or " + GENERATE,
          ),
        );
      break;
    case "web":
      if (w < 180)
        out.push(
          problem(
            "web-too-small",
            `${t.file} is ${w} px; the apple-touch-icon needs 180.`,
            "give at least 512 px, or " + GENERATE,
          ),
        );
      else if (w < 512)
        out.push(
          problem(
            "web-small",
            `${t.file} is ${w} px; NSH scales it up for the 512 manifest icon.`,
            "give at least 512 px, or " + GENERATE,
          ),
        );
      if (anyAlphaBelow(png, 255))
        out.push(
          problem(
            "web-transparent",
            `${t.file} has transparent pixels; iOS fills them black and Android installs put the icon on white.`,
            "give an opaque icon, or " + GENERATE,
          ),
        );
      break;
  }
  return finish(t, out);
}

function finish(t: PixelTarget, out: Problem[]): Problem[] {
  return out.map((p) => ({
    ...p,
    platform: t.platform,
    file: t.file,
    severity: !t.managed && !HARD.has(p.id) ? "warn" : p.severity,
    fix: t.managed ? p.fix : unmanagedFix(p.id, p.fix, t.platform),
  }));
}

function hasNotifications(nsh: unknown): boolean {
  if (!isObj(nsh)) return false;
  if (isObj(nsh.capabilities) && nsh.capabilities.notifications) return true;
  if (!isObj(nsh.dependencies)) return false;
  return Object.values(nsh.dependencies).some(
    (d) => isObj(d) && Array.isArray(d.features) && d.features.includes("push"),
  );
}

const CANNOT = "nothing to change here: it needs an NSH release that reads it; ignore the id once read";

export function gapRules(config: ResolvedConfig, nshJson: unknown): Problem[] {
  const out: Problem[] = [];
  if (nshJson !== null && hasNotifications(nshJson))
    out.push(
      problem(
        "gap-android-notification",
        "Android's status bar shows the launcher icon's silhouette, a filled shape: NSH 0.8 has no notification icon setting.",
        CANNOT,
        {
          platform: "android",
        },
      ),
    );
  const gaps: [Platform, string, string][] = [
    ["ios", "gap-ios-appearances", "iOS makes the dark, tinted and clear icons itself: NSH 0.8 ships one 1024 icon."],
    [
      "macos",
      "gap-macos-liquid-glass",
      "macOS 26 gets a flat .icns, not Icon Composer layers: no Liquid Glass on the icon.",
    ],
    [
      "windows",
      "gap-windows-plate",
      "Windows draws the icon smaller on a plate in the taskbar and Start: NSH 0.8 ships no unplated assets.",
    ],
    ["linux", "gap-linux-sizes", "Linux gets one icon size; desktops scale it for 16-48 px."],
    [
      "web",
      "gap-web-maskable",
      'The web manifest lists the icon without "purpose": Android installs may draw it on a white circle.',
    ],
  ];
  for (const [p, id, msg] of gaps) if (config.platforms[p]) out.push(problem(id, msg, CANNOT, { platform: p }));
  return out;
}

// What generate would report about this config before rendering: predicted safe zones instead of pixel rules.
export function draftRules(
  config: ResolvedConfig,
  metrics: MarkMetrics | null,
  nshJson: unknown,
  sourceSize?: [number, number],
): Problem[] {
  return [
    ...analyticRules(config, metrics ?? WORST_CASE_METRICS, {
      predictSafeZone: true,
      ...(sourceSize ? { sourceSize } : {}),
    }),
    ...gapRules(config, nshJson),
  ];
}

export function applyIgnore(problems: Problem[], ignore: string[]): { shown: Problem[]; ignored: number } {
  const shown = problems.filter((p) => p.severity === "error" || !ignore.includes(p.id));
  return { shown, ignored: problems.length - shown.length };
}
