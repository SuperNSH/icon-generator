// The demo's scenes (6.3). Each embeds the composed SVG the CLI rasterises and draws the platform's treatment around it.
import { parseHex, toHex } from "./color";
import { composePlatform } from "./compose";
import { ANDROID, WORST_CASE_METRICS, fmt, reachPx } from "./geometry";
import { circle, continuousRect, maskPath, roundedRect, type AndroidMask } from "./shapes";
import type { Assets, MarkMetrics, OutputJob, Platform, ResolvedConfig, ResolvedPlatform } from "./types";

export const SCENE_IDS = [
  "android-masks",
  "android-themed",
  "android-legacy-compare",
  "ios-home",
  "ios-dark",
  "ios-tinted",
  "ipad-home",
  "macos-15-dock",
  "macos-26-dock",
  "macos-26-fullbleed-compare",
  "windows-taskbar",
  "windows-start",
  "linux-dash",
  "web-tab",
  "web-android-install",
  "notify-android-statusbar",
  "notify-ios-banner",
  "notify-macos",
  "notify-windows",
] as const;
export type SceneId = (typeof SCENE_IDS)[number];

export interface Scene {
  id: SceneId;
  platform: Platform;
  section: "android" | "apple" | "windows" | "linux" | "web" | "notifications";
  title: string;
  note: string;
  gap: string | null;
  width: number;
  height: number;
  svg: string;
}

type Tone = "light" | "dark";
interface Options {
  themeAccent: string;
  wallpaper: Tone;
}

// Approximations of system colours; none of them is something NSH or this tool controls.
const WALL: Record<Tone, [string, string]> = { light: ["#e3e9f4", "#b4c3df"], dark: ["#2a3245", "#0b0f17"] };
const INK: Record<Tone, string> = { light: "#1f1f1f", dark: "#e3e3e3" };
const IOS_TINT = "#ff9f0a";
const IOS_MASK = 0.2237;

class Draw {
  defs: string[] = [];
  private n = 0;
  constructor(
    readonly id: SceneId,
    readonly config: ResolvedConfig,
    readonly assets: Assets,
    readonly opts: Options,
  ) {}

  uid(name: string): string {
    return `${this.id}-${this.n++}-${name}`;
  }

  // One embedded copy: its own id prefix, so no id occurs twice in the scene.
  copy(platform: Platform, p?: ResolvedPlatform): { jobs: OutputJob[]; pre: string } {
    const pre = `${this.id}-${this.n++}-`;
    const config = p ? { ...this.config, platforms: { ...this.config.platforms, [platform]: p } } : this.config;
    return { jobs: composePlatform(config, this.assets, platform, { idPrefix: pre }), pre };
  }

  icon(platform: Platform, x: number, y: number, size: number, p?: ResolvedPlatform): string {
    const job = this.copy(platform, p).jobs[0];
    return job ? nest(job, x, y, size) : "";
  }

  clip(d: string, inner: string): string {
    const id = this.uid("clip");
    this.defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`);
    return `<g clip-path="url(#${id})">${inner}</g>`;
  }

  // Paints every pixel of inner one colour, keeping alpha (or luminance as alpha).
  flood(color: string, box: [number, number, number, number], inner: string, luminance = false): string {
    const id = this.uid("flood");
    const [x, y, w, h] = box.map(fmt);
    const src = luminance
      ? `<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.2126 0.7152 0.0722 0 0" result="a"/>`
      : "";
    this.defs.push(
      `<filter id="${id}" filterUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}" color-interpolation-filters="sRGB">${src}<feFlood flood-color="${color}"/><feComposite in2="${luminance ? "a" : "SourceAlpha"}" operator="in"/></filter>`,
    );
    return `<g filter="url(#${id})">${inner}</g>`;
  }

  wallpaper(x: number, y: number, w: number, h: number, tone: Tone = this.opts.wallpaper, r = 12): string {
    const id = this.uid("wall");
    const [a, b] = WALL[tone];
    this.defs.push(
      `<linearGradient id="${id}" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`,
    );
    return rect(x, y, w, h, `url(#${id})`, r);
  }

  // Background and foreground layers (108 dp) under a launcher mask over the 72 dp viewport at (x, y, size).
  adaptive(x: number, y: number, size: number, mask: AndroidMask): string {
    const { jobs } = this.copy("android");
    const fg = jobs.find((j) => j.id === "android-foreground");
    const p = this.config.platforms.android;
    if (!fg || !p) return "";
    const bg = jobs.find((j) => j.id === "android-background");
    const layer = size * 1.5;
    const lx = x - size / 4;
    const ly = y - size / 4;
    const back = bg ? nest(bg, lx, ly, layer) : rect(lx, ly, layer, layer, solidOf(p));
    return this.clip(maskPath(mask, { x, y, side: size }), back + nest(fg, lx, ly, layer));
  }

  themed(x: number, y: number, size: number, container: string, on: string): string {
    const { jobs } = this.copy("android");
    const mono = jobs.find((j) => j.id === "android-monochrome");
    if (!mono) return "";
    const layer = size * 1.5;
    const lx = x - size / 4;
    const ly = y - size / 4;
    const art = this.flood(on, [lx, ly, layer, layer], nest(mono, lx, ly, layer));
    return this.clip(maskPath("circle", { x, y, side: size }), rect(lx, ly, layer, layer, container) + art);
  }

  // iOS draws the icon under its continuous-corner mask.
  ios(x: number, y: number, size: number, p?: ResolvedPlatform): string {
    return this.clip(
      continuousRect(x, y, size, size, IOS_MASK * size),
      this.icon("ios", x, y, size, p ?? iosLike(this.config)),
    );
  }
}

function rect(x: number, y: number, w: number, h: number, fill: string, r = 0, extra = ""): string {
  const rr = r > 0 ? ` rx="${fmt(r)}"` : "";
  return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"${rr} fill="${fill}"${extra}/>`;
}

// A grey stand-in for text: scenes carry no <text>.
function bar(x: number, y: number, w: number, fill: string, h = 6): string {
  return rect(x, y, w, h, fill, h / 2, ` opacity="0.55"`);
}

function nest(job: OutputJob, x: number, y: number, size: number): string {
  const inner = job.svg.slice(job.svg.indexOf(">") + 1).trim();
  return `<svg x="${fmt(x)}" y="${fmt(y)}" width="${fmt(size)}" height="${fmt(size)}" viewBox="0 0 ${job.size} ${job.size}">${inner}`;
}

function solidOf(p: ResolvedPlatform): string {
  return p.background.kind === "solid" ? p.background.color : (p.background.stops[0]?.color ?? "#000000");
}

// What a single full-bleed PNG looks like: the iOS file, or the Android settings drawn full bleed when iOS is unmanaged.
function iosLike(config: ResolvedConfig): ResolvedPlatform | undefined {
  if (config.platforms.ios) return config.platforms.ios;
  const a = config.platforms.android;
  return a ? { ...a, platform: "ios", shape: "square", inset: 0, radius: 0 } : undefined;
}

function mix(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  const m = (u: number, v: number) => Math.round(u + (v - u) * t);
  return toHex({ r: m(x.r, y.r), g: m(x.g, y.g), b: m(x.b, y.b) });
}

// Material 3's themed-icon tones, approximated from the accent by mixing with white and black.
function themedTones(accent: string): Record<Tone, { container: string; on: string }> {
  const light = mix(accent, "#ffffff", 0.85);
  return {
    light: { container: light, on: mix(accent, "#000000", 0.75) },
    dark: { container: mix(accent, "#000000", 0.45), on: light },
  };
}

function windowsPlate(d: Draw, x: number, y: number, size: number): string {
  const art = size * 0.66;
  const o = (size - art) / 2;
  return (
    `<path d="${roundedRect(x, y, size, size, size * 0.18)}" fill="${d.opts.themeAccent}"/>` +
    d.icon("windows", x + o, y + o, art)
  );
}

interface Def {
  platform: Platform;
  section: Scene["section"];
  title: string;
  gap: string | null;
  width: number;
  height: number;
  note: (d: Draw, metrics: MarkMetrics | null) => string;
  draw: (d: Draw) => string;
}

const MASKS: AndroidMask[] = ["circle", "squircle", "rounded", "teardrop"];

function dock(d: Draw, macos26: boolean): string {
  const strip = macos26
    ? rect(32, 32, 248, 160, "#ffffff", 40, ` fill-opacity="0.18" stroke="#ffffff" stroke-opacity="0.5"`)
    : rect(32, 32, 248, 160, "#ffffff", 20, ` fill-opacity="0.3"`);
  return d.wallpaper(0, 0, 312, 216) + strip + d.icon("macos", 48, 48, 128) + d.icon("macos", 200, 112, 64);
}

function taskbar(d: Draw, y: number, tone: Tone): string {
  const fill = tone === "light" ? "#f3f3f3" : "#202020";
  const ph = tone === "light" ? "#c8c8c8" : "#4a4a4a";
  return (
    rect(16, y, 328, 56, fill, 8) +
    rect(32, y + 16, 24, 24, ph, 4) +
    windowsPlate(d, 72, y + 16, 24) +
    windowsPlate(d, 112, y + 4, 48) +
    rect(176, y + 16, 24, 24, ph, 4) +
    rect(216, y + 16, 24, 24, ph, 4)
  );
}

function startPanel(d: Draw, x: number, tone: Tone): string {
  const fill = tone === "light" ? "#f3f3f3" : "#202020";
  return (
    rect(x, 8, 216, 160, fill, 8) +
    windowsPlate(d, x + 24, 48, 48) +
    bar(x + 28, 112, 40, INK[tone]) +
    windowsPlate(d, x + 96, 24, 96) +
    bar(x + 112, 136, 64, INK[tone])
  );
}

function tabStrip(d: Draw, tone: Tone): string {
  const strip = tone === "light" ? "#dee1e6" : "#202124";
  const tab = tone === "light" ? "#ffffff" : "#35363a";
  return (
    rect(0, 0, 240, 40, strip) +
    rect(8, 6, 160, 34, tab, 8) +
    rect(8, 30, 160, 10, tab) +
    d.icon("web", 20, 15, 16) +
    bar(44, 20, 96, INK[tone]) +
    rect(184, 15, 16, 16, INK[tone], 8, ` opacity="0.3"`)
  );
}

function card(tone: Tone): { fill: string; ink: string } {
  return tone === "light" ? { fill: "#ffffff", ink: INK.light } : { fill: "#2b2b2f", ink: INK.dark };
}

const DEFS: Record<SceneId, Def> = {
  "android-masks": {
    platform: "android",
    section: "android",
    title: "Launcher masks",
    gap: null,
    width: 568,
    height: 160,
    note: (d, metrics) => {
      const p = d.config.platforms.android!;
      const dp = reachPx(metrics ?? WORST_CASE_METRICS, p) / ANDROID.pxPerDp;
      return `Circle, squircle, rounded square and teardrop: the AOSP mask shapes over both layers. The mark reaches ${dp.toFixed(1)} dp from the centre; every mask keeps 33 dp${metrics ? "" : " (assumed: this mark is not measured)"}.`;
    },
    draw: (d) => d.wallpaper(0, 0, 568, 160) + MASKS.map((m, i) => d.adaptive(24 + i * 136, 24, 112, m)).join(""),
  },
  "android-themed": {
    platform: "android",
    section: "android",
    title: "Themed icon",
    gap: null,
    width: 352,
    height: 160,
    note: () =>
      "Android 13+ themed icons: the monochrome layer's alpha in the theme's colours, light and dark (tones approximated from the accent).",
    draw: (d) => {
      const t = themedTones(d.opts.themeAccent);
      return (
        d.wallpaper(0, 0, 176, 160, "light") +
        d.themed(32, 24, 112, t.light.container, t.light.on) +
        d.wallpaper(176, 0, 176, 160, "dark") +
        d.themed(208, 24, 112, t.dark.container, t.dark.on)
      );
    },
  },
  "android-legacy-compare": {
    platform: "android",
    section: "android",
    title: "One PNG vs adaptive layers",
    gap: null,
    width: 304,
    height: 160,
    note: () =>
      'This is what "icon": "x.png" gives: Android 8+ launchers shrink a single PNG onto a white circle (approx., left). Right: the adaptive layers this tool writes.',
    draw: (d) =>
      d.wallpaper(0, 0, 304, 160) +
      `<path d="${circle(80, 80, 56)}" fill="#ffffff"/>` +
      d.icon("ios", 80 - 37, 80 - 37, 74, iosLike(d.config)) +
      d.adaptive(168, 24, 112, "circle"),
  },
  "ios-home": {
    platform: "ios",
    section: "apple",
    title: "Home Screen",
    gap: null,
    width: 456,
    height: 228,
    note: () => "60 pt at 3x (180 px) under iOS's continuous-corner mask, on a light and a dark wallpaper.",
    draw: (d) =>
      d.wallpaper(0, 0, 228, 228, "light") +
      d.ios(24, 24, 180) +
      d.wallpaper(228, 0, 228, 228, "dark") +
      d.ios(252, 24, 180),
  },
  "ios-dark": {
    platform: "ios",
    section: "apple",
    title: "Dark appearance",
    gap: "gap-ios-appearances",
    width: 228,
    height: 228,
    note: () => "Approx.: iOS 18+ makes the dark icon itself, putting the mark on a near-black background.",
    draw: (d) => {
      const p = d.config.platforms.ios!;
      const dark: ResolvedPlatform = {
        ...p,
        background: {
          kind: "linear",
          angle: 180,
          stops: [
            { color: "#1c1c1e", at: 0 },
            { color: "#000000", at: 1 },
          ],
        },
      };
      return d.wallpaper(0, 0, 228, 228, "dark") + d.ios(24, 24, 180, dark);
    },
  },
  "ios-tinted": {
    platform: "ios",
    section: "apple",
    title: "Tinted appearance",
    gap: "gap-ios-appearances",
    width: 228,
    height: 228,
    note: () => "Approx.: iOS 18+ tints the icon's luminance in the user's colour on black.",
    draw: (d) => {
      const art = d.flood(IOS_TINT, [24, 24, 180, 180], d.icon("ios", 24, 24, 180), true);
      return (
        d.wallpaper(0, 0, 228, 228, "dark") +
        d.clip(continuousRect(24, 24, 180, 180, IOS_MASK * 180), rect(24, 24, 180, 180, "#000000") + art)
      );
    },
  },
  "ipad-home": {
    platform: "ios",
    section: "apple",
    title: "iPad Home Screen",
    gap: null,
    width: 200,
    height: 200,
    note: () => "76 pt at 2x (152 px) under the same mask.",
    draw: (d) => d.wallpaper(0, 0, 200, 200) + d.ios(24, 24, 152),
  },
  "macos-15-dock": {
    platform: "macos",
    section: "apple",
    title: "Dock, macOS 15",
    gap: null,
    width: 312,
    height: 216,
    note: () => "macos.png at 128 and 64 px, drawn as it is: macOS adds no mask.",
    draw: (d) => dock(d, false),
  },
  "macos-26-dock": {
    platform: "macos",
    section: "apple",
    title: "Dock, macOS 26",
    gap: "gap-macos-liquid-glass",
    width: 312,
    height: 216,
    note: () => "A squircle on transparency is shown as is on macOS 26, without Liquid Glass layers.",
    draw: (d) => dock(d, true),
  },
  "macos-26-fullbleed-compare": {
    platform: "macos",
    section: "apple",
    title: "Why macos.png is a squircle",
    gap: null,
    width: 400,
    height: 208,
    note: () =>
      "Approx.: macOS 26 shrinks an unshaped square onto a grey squircle plate (left). macos.png (right) is already the shape, so it is left alone.",
    draw: (d) => {
      const plate = 160 * (824 / 1024);
      const px = 24 + (160 - plate) / 2;
      const art = plate * 0.8;
      return (
        d.wallpaper(0, 0, 400, 208) +
        `<path d="${continuousRect(px, px, plate, plate, 0.225 * plate)}" fill="#e5e5ea"/>` +
        d.icon("ios", 104 - art / 2, 104 - art / 2, art, iosLike(d.config)) +
        d.icon("macos", 216, 24, 160)
      );
    },
  },
  "windows-taskbar": {
    platform: "windows",
    section: "windows",
    title: "Taskbar",
    gap: "gap-windows-plate",
    width: 360,
    height: 144,
    note: () =>
      "Approx.: at 24 and 48 px (100% and 200%), Windows draws an icon without unplated assets at 66% on an accent plate.",
    draw: (d) => taskbar(d, 16, "light") + taskbar(d, 80, "dark"),
  },
  "windows-start": {
    platform: "windows",
    section: "windows",
    title: "Start",
    gap: "gap-windows-plate",
    width: 456,
    height: 176,
    note: () => "Approx.: Start pins at 48 and 96 px on the same plate.",
    draw: (d) => startPanel(d, 8, "light") + startPanel(d, 232, "dark"),
  },
  "linux-dash": {
    platform: "linux",
    section: "linux",
    title: "Dash",
    gap: "gap-linux-sizes",
    width: 376,
    height: 112,
    note: () => "A GNOME-like dash at 64 px; linux.png is drawn as it is, scaled from its one size.",
    draw: (d) =>
      d.wallpaper(0, 0, 376, 112, "dark") +
      rect(16, 16, 344, 80, "#242424", 20) +
      d.icon("linux", 24, 24, 64) +
      [104, 184, 264].map((x) => rect(x + 6, 30, 52, 52, "#4a4a4a", 12)).join(""),
  },
  "web-tab": {
    platform: "web",
    section: "web",
    title: "Browser tab",
    gap: null,
    width: 480,
    height: 216,
    note: () => "The favicon at 16 px and, on a 2x screen, 32 px, in a light and a dark tab strip.",
    draw: (d) =>
      tabStrip(d, "light") +
      `<g transform="translate(240 0)">${tabStrip(d, "dark")}</g>` +
      `<g transform="translate(0 48) scale(2)">${tabStrip(d, "light")}</g>` +
      `<g transform="translate(0 136) scale(2)">${tabStrip(d, "dark")}</g>`,
  },
  "web-android-install": {
    platform: "web",
    section: "web",
    title: "Installed on Android",
    gap: "gap-web-maskable",
    width: 160,
    height: 160,
    note: () => "Approx.: Chrome puts an icon without a maskable purpose at 72% on a white circle.",
    draw: (d) => {
      const art = 112 * 0.72;
      return (
        d.wallpaper(0, 0, 160, 160) +
        d.clip(circle(80, 80, 56), rect(24, 24, 112, 112, "#ffffff") + d.icon("web", 80 - art / 2, 80 - art / 2, art))
      );
    },
  },
  "notify-android-statusbar": {
    platform: "android",
    section: "notifications",
    title: "Android status bar",
    gap: "gap-android-notification",
    width: 360,
    height: 176,
    note: () =>
      "With no notification icon, Android shows the launcher icon's silhouette: the circle-masked icon is a filled disc, in the status bar and the notification header.",
    draw: (d) => {
      const silhouette = (x: number, y: number, s: number, color: string) =>
        d.flood(color, [x, y, s, s], d.adaptive(x, y, s, "circle"));
      const c = card(d.opts.wallpaper);
      return (
        rect(0, 0, 360, 32, "#1c1b1f") +
        bar(16, 13, 32, "#ffffff") +
        silhouette(60, 4, 24, "#ffffff") +
        rect(0, 40, 360, 32, "#f7f2fa") +
        bar(16, 53, 32, "#000000") +
        silhouette(60, 44, 24, "#000000") +
        d.wallpaper(0, 80, 360, 96) +
        rect(8, 88, 344, 80, c.fill, 16) +
        silhouette(24, 102, 16, c.ink) +
        bar(48, 107, 72, c.ink) +
        bar(24, 130, 200, c.ink, 8) +
        bar(24, 148, 140, c.ink)
      );
    },
  },
  "notify-ios-banner": {
    platform: "ios",
    section: "notifications",
    title: "iOS banner",
    gap: null,
    width: 360,
    height: 88,
    note: () => "A notification banner with the app icon at 38 px under the mask.",
    draw: (d) => {
      const c = card(d.opts.wallpaper);
      return (
        d.wallpaper(0, 0, 360, 88, d.opts.wallpaper, 0) +
        rect(8, 8, 344, 72, c.fill, 22, ` fill-opacity="0.85"`) +
        d.ios(22, 25, 38) +
        bar(72, 30, 96, c.ink, 8) +
        bar(72, 50, 200, c.ink)
      );
    },
  },
  "notify-macos": {
    platform: "macos",
    section: "notifications",
    title: "macOS notification",
    gap: null,
    width: 360,
    height: 88,
    note: () => "macos.png at 40 px in a notification.",
    draw: (d) => {
      const c = card(d.opts.wallpaper);
      return (
        d.wallpaper(0, 0, 360, 88, d.opts.wallpaper, 0) +
        rect(8, 8, 344, 72, c.fill, 16, ` fill-opacity="0.9"`) +
        d.icon("macos", 20, 24, 40) +
        bar(72, 30, 96, c.ink, 8) +
        bar(72, 50, 200, c.ink)
      );
    },
  },
  "notify-windows": {
    platform: "windows",
    section: "notifications",
    title: "Windows toast",
    gap: null,
    width: 360,
    height: 120,
    note: () => "windows.png at 16 px in a toast's header.",
    draw: (d) => {
      const tone = d.opts.wallpaper;
      const fill = tone === "light" ? "#f9f9f9" : "#2c2c2c";
      return (
        d.wallpaper(0, 0, 360, 120, tone, 0) +
        rect(8, 8, 344, 104, fill, 8) +
        d.icon("windows", 20, 20, 16) +
        bar(44, 25, 80, INK[tone]) +
        bar(20, 52, 220, INK[tone], 8) +
        bar(20, 72, 280, INK[tone]) +
        bar(20, 88, 180, INK[tone])
      );
    },
  },
};

export function previewScenes(
  config: ResolvedConfig,
  assets: Assets,
  metrics: MarkMetrics | null,
  options: Options,
): Scene[] {
  const out: Scene[] = [];
  for (const id of SCENE_IDS) {
    const def = DEFS[id];
    if (!config.platforms[def.platform]) continue;
    const d = new Draw(id, config, assets, options);
    const body = def.draw(d);
    const defs = d.defs.length > 0 ? `<defs>${d.defs.join("")}</defs>` : "";
    out.push({
      id,
      platform: def.platform,
      section: def.section,
      title: def.title,
      note: def.note(d, metrics),
      gap: def.gap,
      width: def.width,
      height: def.height,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${def.width}" height="${def.height}" viewBox="0 0 ${def.width} ${def.height}">${defs}${body}</svg>`,
    });
  }
  return out;
}
