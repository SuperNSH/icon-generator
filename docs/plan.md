# icon-generator: implementation plan

Status: plan for v0.1.0. Written 2026-12-08 against NSH 0.8.0 (local binary) and 0.8.1 (CI pin).
Inputs: `scratchpad/plan/01-platform-rules.md`, `02-nsh-capabilities.md`, `03-repo-ci-design.md` (copies of the findings that matter are inlined below, so this file stands alone), `/Users/hmziq/nsh/icons`, `/Users/hmziq/nsh/biometrics`, `/Users/hmziq/nsh/.swarm/SPEC.md`, `/Users/hmziq/os/easyquran/native`.

Read sections 1-5 before writing any code. Section 10 says who builds what, in which order.

---

## 1. Purpose, scope, constraint

### 1.1 Purpose
`supernsh-icon-generator` takes one mark (SVG, or a PNG), a background (colour, or linear or radial gradient) and a few numbers, and writes the app icon files for every platform NSH packages for, then sets the `"icon"` field of the app's `nsh.json` to point at them. `check` fails in pre-commit or CI when those files are missing, stale, hand-edited or break a platform rule.

The bug that started this: an NSH app whose `"icon"` is one PNG path gets only `res/mipmap-xxxhdpi-v4/ic_launcher.png` on Android, and Android 8+ launchers draw it shrunk on a white circle. Every platform has a rule like that (iOS rejects alpha, macOS 26 jails non-squircle icons in a grey plate, web `any` icons get a white circle on Android installs). The tool encodes those rules so an app gets them right without reading five vendors' guidelines.

### 1.2 In scope (v0.1.0)
- CLI `supernsh-icon-generator` with `init`, `generate`, `check`.
- Outputs for the six `icon` keys NSH 0.8 reads: `android` (adaptive layers, always), `ios`, `macos`, `windows`, `linux`, `web`.
- Writing the object form of nsh.json `"icon"` with a minimal text diff.
- A demo NSH app (`examples/demo`) that previews the icon the way each platform shows it, including the looks NSH cannot change, and a tweaker that writes the tool's config.
- Release binaries built with `bun build --compile`, one per OS/arch, each with a `.sha256` file.
- CI that tests the CLI, dogfoods it on the demo, packages the demo for nine targets and inspects that NSH put the icon in each package.

### 1.3 Non-goals (v0.1.0)
- No change to NSH, no reliance on an NSH change, no undocumented NSH input. The tool only writes files and the `icon` field.
- No npm package (decided). No Rust crate (decided). No nshm runtime library.
- No outputs that nsh.json cannot reference: no favicon.ico, no SVG favicon, no maskable/monochrome manifest entries, no Windows `targetsize-*` / `altform-unplated` assets, no Linux multi-size hicolor set, no iOS dark/tinted/clear PNGs, no macOS `.icon` (Icon Composer), no Android `ic_stat_*` notification icon, no Play Store / App Store marketing PNGs, no launch-screen images. Each is listed as a gap (section 5.5, group E), shown in the demo, and warned about by `check`. If NSH later reads one of them, adding it is a new minor version.
- No auto-fitting of the mark from its rendered shape. Sizes are numbers in the config; `check` says when a number breaks a rule and what the largest legal value is.
- No text rendering. A source SVG with `<text>` is refused (resvg-wasm has no system fonts; outline the text first).

### 1.4 The constraint, stated once
NSH 0.8.x is fixed. What it does with `"icon"` (verified from the binary, its help, the Android runtime dex and packages already on disk):

| `icon` key | Accepts | What NSH 0.8 makes from it |
|---|---|---|
| (whole field) | a PNG path string, or an object keyed by platform | String: the same PNG for every platform. Object keys other than the six below warn ``unknown key `icon.…` `` and are ignored. |
| `android` | PNG path, or `{foreground, background, monochrome}`; `background` is `"#rrggbb"` or a PNG path | String: only `mipmap-xxxhdpi-v4/ic_launcher.png` at 192 px (white-plate bug). Object: `mipmap-anydpi-v26/ic_launcher.xml` + `ic_launcher_round.xml` (`<adaptive-icon>`), `ic_launcher_foreground.png` / `ic_launcher_monochrome.png` at mdpi..xxxhdpi = 108/162/216/324/432 px resized from the input, background as `@color/ic_launcher_background` or `@mipmap/ic_launcher_background`. minSdk 26, so no legacy PNG is needed. |
| `ios` | PNG path | `AppIcon.appiconset/Contents.json` with one `universal` 1024x1024 entry; `xcrun actool` makes the rest. No dark/tinted/clear slots. |
| `macos` | PNG path | `AppIcon.icns` via `sips -z` + `iconutil` (16..1024), `CFBundleIconFile=AppIcon`. Used as drawn: no mask, no padding. |
| `windows` | PNG path | exe: `.ico` embedded (only when packaging on Windows). MSIX: `Square150x150Logo.png`, `Square44x44Logo.png`, `StoreLogo.png`, `BackgroundColor="transparent"`; no unplated/targetsize variants. |
| `linux` | PNG path | one `hicolor/<N>x<N>/apps/<id>.png` (N not visible in strings), `.desktop` `Icon=<id>`, `.DirIcon` for AppImage. Must be square; a smaller source is "scaled up". |
| `web` | PNG path | `icons/32.<hash>.png`, `180`, `192`, `512`; `<link rel="icon" sizes="32x32">`, `<link rel="apple-touch-icon">`, manifest with 192 and 512, no `purpose`. |

Error strings NSH prints that `check` mirrors: `an adaptive icon is Android's only; give the path of a PNG`, `expected the path of a PNG, or (Android) an adaptive icon's layers`, ``no icon for linux (`icon` in nsh.json)``, `an MSIX package needs the app's logos: set "icon" (or "icon.windows") in nsh.json`.

Paths in `icon` are relative to the directory holding nsh.json (verified on EasyQuran: `assets/android/foreground.png`).

### 1.5 Later (cut from v0.1.0 by audit 2)
Not built in v0.1.0, and not stubbed: no flag, type member or file exists for them until they are picked up.
- CLI: the `preview` command and `contactSheet`; `check --strict` and `output-render-mismatch` (CI compares bytes instead, 5.4); `--format json`, `--quiet`, coloured output; `init --trim`.
- Config: `image` backgrounds; `monochrome.source` / `monochrome.viewBox` (the themed layer is the mark's silhouette); `platforms.macos.shadow`.
- Tests: golden-image tests (the committed fixture-app and demo outputs are the byte-exact references).
- CI: `evidence.yml` (macOS 26, Windows and Android launcher screenshots; Q4, Q5, Q6, Q11 stay open); `inspect-package.sh` corner-pixel check of the `.icns` and comparison of the Windows exe icon.
- Demo: the web Download button; scenes `ios-small`, `windows-titlebar`, `windows-explorer`, `linux-grid`, `web-ios-home`.
- Distribution: npm.

---

## 2. Configuration

### 2.1 File name and location
- Name: `icon-generator.json`. Location: the NSH app directory, next to `nsh.json`. One config per app.
- Discovery: `--config <path>` if given; else `<cwd>/icon-generator.json` where `<cwd>` is `--cwd` or the process working directory. No upward search (an app dir is explicit; upward search finds the wrong app in monorepos like EasyQuran).
- All paths inside the config are relative to the config file's directory, written with `/`. Absolute paths are refused (they break on other machines). `..` is allowed for inputs (EasyQuran's source lives in `../web/`). `out` must resolve inside nsh.json's directory: NSH reading `icon` paths with `..` is untested, and its bundler refuses imports outside the app directory.
- Strict JSON, 2-space indent, trailing newline. Unknown keys are errors (they are typos). The demo's "save" and `init` write it through `formatConfig()` (section 4.4) so the file has one canonical form: keys in schema order, defaults omitted.

### 2.2 Schema
TypeScript is the reference schema (`cli/src/core/types.ts`); `docs/config.md` documents it in prose with the same defaults. No JSON Schema file in v0.1.0.

```ts
// Colours are "#rgb" or "#rrggbb" (any case); stored and written lowercased as "#rrggbb". No alpha.
type Hex = string;

type Background =
  | Hex                                                           // solid
  | { type: "linear"; angle?: number; stops: Stop[] }             // angle in CSS degrees, default 180 (top to bottom)
  | { type: "radial"; center?: [number, number]; radius?: number; stops: Stop[] }; // fractions of the body, defaults [0.5, 0.5], 0.75
type Stop = Hex | { color: Hex; at: number };                     // at 0..1; bare colours are spread evenly

type MarkColor = Hex | "original";                                // Hex tints every painted pixel; "original" keeps the source paints

interface Placement {
  size?: number;              // mark box side / body side, 0.2..1.0
  offset?: [number, number];  // centre shift as a fraction of the body side, each -0.25..0.25
}

interface Config {
  version: 1;                                   // required
  source: string;                               // required: the mark, .svg or .png
  viewBox?: [number, number, number, number];   // crop of the source in its own units; default: the SVG viewBox, or the PNG's pixel box
  background: Background;                       // required
  mark?: { color?: MarkColor } & Placement;     // defaults: color "#ffffff", size per platform (2.3), offset [0, 0]
  out?: string;                                 // default "assets/icons"
  nshJson?: string;                             // default "nsh.json"
  ignore?: string[];                            // warning ids to silence (errors cannot be silenced)
  platforms?: {
    android?: false | (Placement & { background?: Background; color?: MarkColor });
    ios?: false | (Placement & { background?: Background; color?: MarkColor });
    macos?: false | (Placement & { background?: Background; color?: MarkColor });
    windows?: false | (Placement & { background?: Background; color?: MarkColor; shape?: Shape; inset?: number; radius?: number });
    linux?: false | (Placement & { background?: Background; color?: MarkColor; shape?: Shape; inset?: number; radius?: number });
    web?: false | (Placement & { background?: Background; color?: MarkColor });
  };
}
type Shape = "squircle" | "rounded" | "circle" | "square" | "none";
```

Rules:
- Precedence for size/offset/colour/background: `platforms.<p>.x`, then `mark.x` / top-level `background`, then the platform default (2.3). So `mark.size` sets every platform at once and a platform entry overrides it.
- `platforms.<p>: false` means "not managed here": nothing is written for that platform, its key in nsh.json is left exactly as it is (including absent), and `check` runs only the NSH-level rules on it (section 5.5, group A).
- A gradient on Android makes `android/background.png` (opaque, 1024). A solid colour is written into nsh.json as the string, never as a PNG.
- Range errors name the key, the value and the range, e.g. `platforms.android.size: 1.4 is outside 0.2..1 (the mark box as a fraction of the icon body)`.

### 2.3 Platform defaults
"Body" is the square the mark is sized against: the part of the icon a user sees as the icon's tile.

| Platform | Canvas px | Body (x, y, side) px | Default size | Default shape | Alpha |
|---|---|---|---|---|---|
| android foreground / monochrome | 1024 (= 108 dp, 9.4815 px/dp) | (170.67, 170.67, 682.67) = the 72 dp viewport | 0.64 | none (layer) | RGBA |
| android background (gradient only) | 1024 | (0, 0, 1024) | n/a | full canvas | RGB |
| ios | 1024 | (0, 0, 1024) | 0.62 | square, full bleed | RGB, no alpha channel |
| macos | 1024 | (100, 100, 824) | 0.62 | squircle (fixed) | RGBA |
| windows | 1024 | inset 0.0625 → (64, 64, 896) | 0.70 | rounded, radius 0.08 | RGBA |
| linux | 512 | inset 50/512 → (50, 50, 412) | 0.62 | squircle | RGBA |
| web | 1024 | (0, 0, 1024) | 0.56 | square, full bleed | RGB |

Why these: Android 0.64 gives a 46.1 dp mark box; a mark that fills its whole box diagonally (reach √2, a square logo) stays inside the 66 dp safe circle (0.64 × 72 / 2 × 1.414 = 32.6 dp ≤ 33; at 0.66 it would be 33.6 dp and fail the `android-safe-zone` error). Google's "logo at least 48 dp" cannot hold for a square logo inside the 66 dp circle (its inscribed square is 46.7 dp), so `android-mark-small` uses a lower bound (5.5 D). Web 0.56 keeps a reach-√2 mark inside the 40% maskable circle (0.56 × 512 × 1.414 = 405 px < 409.6). macOS and Linux bodies follow Apple's 824-in-1024 grid. Windows has no published padding; 0.0625 inset and 0.08 radius are a starting point the demo lets owners tune.

`inset` and `radius` (windows, linux): `inset` 0..0.2 of the canvas per side, `radius` 0..0.5 of the body side, used by `rounded` only. `squircle` ignores `radius` (fixed ratio, 3.5). `none` means no body: the mark on transparency, sized against the inset square. `square` means a full-bleed body inside the inset.

### 2.4 Example: EasyQuran
```json
{
  "version": 1,
  "source": "../web/src/lib/assets/open-pages.svg",
  "background": "#315bd6",
  "platforms": {
    "android": { "size": 0.8116 }
  }
}
```
0.8116 = today's 554/1024 mark box on the 108 dp canvas expressed against the 72 dp body (554 / 682.67). `mark.color` is left out because `#ffffff` is the default (`formatConfig` drops defaults). Audit check: open-pages.svg has reach 1.0063 (measured by `generate`: 1.005) (path extremes 6..58 x 13..50.5 in a 64 box), so reachPx = 278.8 px < 312.889 (s_max 0.91); EasyQuran's current foreground.png measures 278.5 px.

### 2.5 What the tool writes into nsh.json
The object form, every managed platform, keys in this order: `android`, `ios`, `macos`, `windows`, `linux`, `web`; `android`'s keys in the order `foreground`, `background`, `monochrome`. Paths are relative to nsh.json's directory, `/`-separated, no leading `./`.

```json
"icon": {
  "android": {
    "foreground": "assets/icons/android/foreground.png",
    "background": "#315bd6",
    "monochrome": "assets/icons/android/monochrome.png"
  },
  "ios": "assets/icons/ios.png",
  "macos": "assets/icons/macos.png",
  "windows": "assets/icons/windows.png",
  "linux": "assets/icons/linux.png",
  "web": "assets/icons/web.png"
}
```

Minimal-diff patch (`patchNshJson`, section 4.6):
1. Tokenise nsh.json with positions (strict JSON; a parse error is exit 2 with line:column). Find the top-level member `"icon"`.
2. Build the desired `icon` value. Managed platforms come from the config; keys of unmanaged platforms (`false`) are copied from the existing object unchanged, in the order above. If the existing value deep-equals the desired value, write nothing.
3. Present: replace only the value's character span. Absent: insert `"icon": …` as a new member after `"build"`, else `"version"`, else `"id"`, else as the first member.
4. Format the new value: indent unit detected from the file (first indented line: its leading spaces, or one tab; default 2 spaces); base indent = the indent of the `"icon"` key line; one member per line; the `android` object expanded one key per line; line ending detected (`\r\n` if the file has any, else `\n`); the file's trailing-newline state kept.
5. Everything outside the replaced span stays byte-identical. A test pins that EasyQuran's current nsh.json, patched with its own current values, is unchanged.

If `icon` was a string, it is replaced by the object (and `generate` prints `replaced the single-PNG "icon" with the per-platform object`).

---
## 3. Output specification

### 3.1 Files
All under `<out>` (default `assets/icons`, relative to the config). `generate` writes only these and deletes only files the previous lock (3.6) listed that the new run no longer makes (e.g. `android/background.png` after switching to a solid colour). It never deletes anything else.

| File | Size | PNG colour type | nsh.json | Content |
|---|---|---|---|---|
| `android/foreground.png` | 1024x1024 | 6 (RGBA) | `icon.android.foreground` | mark only, on transparency, inside the 66 dp safe circle |
| `android/monochrome.png` | 1024x1024 | 6 (RGBA) | `icon.android.monochrome` | silhouette in `#ffffff`, alpha from the mark, same placement |
| `android/background.png` | 1024x1024 | 2 (RGB) | `icon.android.background` | only for gradient backgrounds; else the `#rrggbb` string |
| `ios.png` | 1024x1024 | 2 (RGB), no alpha channel | `icon.ios` | full-bleed background + mark; no rounded corners, no shadow |
| `macos.png` | 1024x1024 | 6 (RGBA) | `icon.macos` | squircle body 824 px centred on transparency, mark inside |
| `windows.png` | 1024x1024 | 6 (RGBA) | `icon.windows` | body shape per config inside the inset, transparent outside |
| `linux.png` | 512x512 | 6 (RGBA) | `icon.linux` | body shape per config (default squircle) on transparency |
| `web.png` | 1024x1024 | 2 (RGB) | `icon.web` | full-bleed background + mark inside the 40% circle |
| `icon-generator.lock.json` | n/a | n/a | not referenced | inputs hash, mark metrics, output hashes (3.6) |

Why 1024 everywhere but Linux: NSH resizes from what it is given (432 for Android xxxhdpi, 512 for web, 1024 for iOS/macOS, the MSIX logos and the .ico), so one size it only ever downsamples from is enough. Linux is 512 because Flatpak refuses larger hicolor icons. ios and macos are separate files on purpose: one must be full-bleed and opaque, the other a squircle on transparency.

PNG encoding: 8-bit, no interlace, no ancillary chunks (no `tIME`, `tEXt`, `iCCP`, `gAMA`; untagged sRGB). Encoder: `fast-png`, exact pin (the newest at implementation time; 8.0.0 on 2026-12-08). Same input gives the same bytes on every OS (tested, 8.5).

### 3.2 Shared placement maths
Inputs: canvas side `C`; body square `B = (bx, by, bw)`; placement `size s`, `offset (ox, oy)`; mark crop `V = (vx, vy, vw, vh)` (the config `viewBox`, the SVG `viewBox`, or `0 0 width height` of a PNG).

```
side   = s * bw                          // mark box side, px
cx     = bx + bw/2 + ox * bw             // mark box centre
cy     = by + bw/2 + oy * bw
k      = side / max(vw, vh)              // uniform scale; the longer side of V fills the box
mark transform = translate(cx - (vx + vw/2) * k, cy - (vy + vh/2) * k) scale(k)
```
The mark's content is clipped to `V` (a `<clipPath>` with the rect `V`) so a crop is a crop.

### 3.3 Mark metrics: reach
`reach` is how far the mark's painted pixels get from the centre of `V`, in units of half the box side: `reach = max over pixels with alpha ≥ 8 of distance(pixel centre, centre of V) / (max(vw, vh) / 2)`. A disc filling the box has reach 1.0; a filled square has 1.414.
- Measured by the CLI only (it needs pixels): `generate` renders the mark alone with `C = 1024`, body = canvas, `s = 1`, no offset, and records `reach` (rounded up to 4 decimals) and the painted bounding box (fractions of the box) in the lock.
- The demo and the analytic rules use it: `reachPx = reach * side/2 + hypot(ox, oy) * bw`.
- For a mark the demo cannot measure (pasted SVG without a lock), the demo assumes `reach = 1.414` (worst case) and says so.

### 3.4 Platform geometry

**Android foreground / monochrome** (`C = 1024`, 108 dp, `px/dp = 1024/108 = 9.48148`)
- Body = the 72 dp viewport: `bx = by = 18 dp = 170.667 px`, `bw = 682.667 px`.
- Safe circle: centre (512, 512), `r = 33 dp = 312.889 px`. A square of 66 dp is not safe under a circular mask (its corners are at 46.7 dp); the circle is the rule.
- Foreground: background is transparent, no plate, no shadow, no mask baked in.
- Monochrome: the mark tinted `#ffffff` through the tint filter (3.5), same placement. Only alpha matters to Android.
- Background: solid → the `#rrggbb` string. Gradient → `android/background.png` filling the whole 1024 canvas (not just the viewport: parallax shows the bleed). Fully opaque.
- `check` geometry (pixel rule): every pixel with alpha ≥ 8 in foreground and monochrome lies within `r + 1 px` of (512, 512). Largest legal size for the message: `s_max = (312.889 - hypot(ox, oy)*bw) / (reach * bw/2)`.

**iOS** (`C = 1024`)
- Body = the whole canvas. Background fills it; mark on top. Rendered RGBA, asserted fully opaque, then written as RGB (colour type 2). ITMS-90717 rejects any alpha channel, even a fully opaque one.
- Background colours are hex without alpha, so ios, web and the android background are opaque by construction; `encodePng` still asserts it (a failure is a bug: exit 2 with the job id).
- Preview mask (demo only): continuous-corner rect over the canvas with `r = 0.2237 * C`.
- Analytic warn when `reachPx > 0.45 * C` (the mask's corners and Liquid Glass segmentation cut close to the edge).

**macOS** (`C = 1024`)
- Body `(100, 100, 824)`; shape = continuous-corner rect (3.5) with `r = 0.225 * 824 = 185.4` px. The background is clipped to the body; everything outside is alpha 0.
- `check` pixel rules: four 16x16 corner blocks alpha 0 (`macos-full-bleed`, error); bounding box of alpha ≥ 128 is `824 ± 8` px wide and high and centred ± 2 px, and IoU of (alpha ≥ 128) against the reference squircle mask ≥ 0.98 (`macos-not-squircle`, warn). The reference mask comes from core's `rasterizePath` (pure JS, 4.7), so `check` needs no renderer.

**Windows** (`C = 1024`)
- Inset `i = inset * C` (default 64); body `(i, i, C - 2i)`. Shapes: `rounded` = `<rect rx=radius*bw>` (default 0.08 → 71.7 px); `squircle` = continuous rect `r = 0.225 * bw`; `circle`; `square`; `none` = no body, mark alone, sized against the inset square, coloured by `color`.
- Analytic warn `windows-plate` always (gap, 5.5 E) and pixel warn when the image has no transparent pixel (a full-bleed square becomes a square on a plate).

**Linux** (`C = 512`)
- Same construction as Windows with defaults `shape squircle`, `inset 50/512` → body `(50, 50, 412)`, so it matches the macOS proportions at half size.
- `check`: square; > 512 is an error (`linux-too-large`), < 256 a warning (`linux-small`).

**Web** (`C = 1024`)
- Body = whole canvas, opaque, written RGB.
- Maskable safe circle: centre (512, 512), `r = 0.4 * C = 409.6 px`. NSH's manifest has no `purpose`, so browsers treat the icon as `any`; keeping the mark inside 40% still makes it survive Android's install-time crop and iOS's rounding.
- Analytic warn `web-safe-zone` when `reachPx > 409.6`.

### 3.5 Shapes and filters (exact)

**Continuous-corner rectangle** (Apple's "squircle" for iOS masks, macOS bodies, `squircle` shapes). For rect `(x, y, w, h)` and corner radius `r` (clamped to `min(w, h) / 2 / 1.52866483`), each corner is three cubic Béziers. Offsets are multiples of `r` measured from the corner along the two edges. Top-right corner, going clockwise from the top edge:

```
L (x+w - 1.52866483r, y)
C (x+w - 1.08849323r, y)            (x+w - 0.86840689r, y)            (x+w - 0.66993427r, y + 0.06549600r)
C (x+w - 0.37282392r, y + 0.16906013r) (x+w - 0.16906013r, y + 0.37282392r) (x+w - 0.06549600r, y + 0.66993427r)
C (x+w, y + 0.86840689r)            (x+w, y + 1.08849323r)            (x+w, y + 1.52866483r)
```
The other three corners are this one mirrored. These are the widely used reconstruction of UIKit's continuous corners (PaintCode). Apple does not publish the curve; Q5 (section 12) compares it with the Apple Design Resources macOS template. If a corrected curve is adopted, bump `GEOMETRY` (3.6) and the goldens in the same commit.

**Android launcher masks** (demo previews only; AOSP `IconShape*Overlay` paths in a 0..100 box, mapped onto the 72 dp viewport, i.e. `x' = 170.667 + x * 6.82667`):
- circle: `M50 0A50 50,0,1,1 50,100A50 50,0,1,1 50,0Z`
- squircle: `M50,0 C10,0 0,10 0,50 0,90 10,100 50,100 90,100 100,90 100,50 100,10 90,0 50,0 Z`
- rounded square: `M50,0L88,0 C94.4,0 100,5.4 100 12 L100,88 C100,94.6 94.6 100 88 100 L12,100 C5.4,100 0,94.6 0,88 L0 12 C0 5.4 5.4 0 12 0 L50,0 Z`
- teardrop: `M50,0 C77.6,0 100,22.4 100,50 L100,88 C100,94.6 94.6,100 88,100 L50,100 C22.4 100 0 77.6 0 50C0 22.4 22.4 0 50 0 Z`
Copied from AOSP `frameworks/base/packages/overlays/IconShape{Squircle,RoundedRect,Teardrop}Overlay/res/values/config.xml` (android11-release; the overlays are gone from later branches). The rounded-square and teardrop values an earlier draft listed did not match AOSP and were replaced.

**Tint filter** (mark colour, monochrome): every painted pixel becomes one colour, alpha kept. Works for fills, strokes, gradients and embedded PNGs alike.
```xml
<filter id="tint" filterUnits="userSpaceOnUse" x="0" y="0" width="C" height="C" color-interpolation-filters="sRGB">
  <feFlood flood-color="#ffffff"/>
  <feComposite in2="SourceAlpha" operator="in"/>
</filter>
```
The filter sits on an outer `<g>` with no transform, so its `userSpaceOnUse` region is canvas pixels; the mark's `transform` and V clip sit on an inner `<g>` (4.7). Putting filter and transform on one element would make the region `0..C` in mark units and clip marks whose viewBox has a negative origin or large units.
`mark.color: "original"` skips the filter. `currentColor` in the source resolves to the mark colour (the wrapper `<g>` sets `color`), or `#000000` with `original`.

**Backgrounds**, in body space:
- solid: `<rect>` (or the body shape) filled with the colour.
- linear: `gradientUnits="userSpaceOnUse"`; CSS angle `a` (0 = to top, 90 = to right); direction `(sin a, -cos a)`; half length `L = (|bw sin a| + |bw cos a|) / 2`; `x1,y1 = centre - dir*L`, `x2,y2 = centre + dir*L`.
- radial: `cx, cy = bx + center*bw`, `r = radius * bw`, `gradientUnits="userSpaceOnUse"`.

### 3.6 Lock file and `GEOMETRY`
`<out>/icon-generator.lock.json`, written by `generate` only when its content changes, 2-space JSON, keys sorted, no timestamps, no absolute paths:
```json
{
  "lock": 1,
  "geometry": 1,
  "inputs": "sha256-<hex>",
  "mark": { "reach": 1.0063, "box": [0.0937, 0.2031, 0.9063, 0.7891] },
  "outputs": {
    "android/foreground.png": { "width": 1024, "height": 1024, "sha256": "<hex>" },
    "android/monochrome.png": { "width": 1024, "height": 1024, "sha256": "<hex>" },
    "ios.png": { "width": 1024, "height": 1024, "sha256": "<hex>" }
  },
  "nshIcon": { "android": { "foreground": "assets/icons/android/foreground.png", "background": "#315bd6", "monochrome": "assets/icons/android/monochrome.png" }, "ios": "assets/icons/ios.png" }
}
```
- `geometry` is `GEOMETRY`, an integer constant in `core/geometry.ts`, bumped by any change that alters composed SVG output (and the goldens change in the same commit). It is not the tool version: a release that changes no pixels leaves locks valid.
- `inputs` = SHA-256 of `canonicalInputs()` (4.8): resolved config (defaults applied, keys sorted, `ignore` left out since it changes no output) + `GEOMETRY` + each input file's bytes, SVG text normalised to `\n` line endings so a Windows checkout with `autocrlf` is not stale.
- These hashes cover the tool's own config and the app's logo files. They are not Quran data and not an NSH input; EasyQuran's "no SHA-256 over Quran data" rule does not apply (section 11 notes it for that repo's guards).

---
## 4. Core design

### 4.1 Boundary
`cli/src/core/` is pure TypeScript: no `node:*`, no `Bun`, no `fetch`, no file or wasm access, no globals beyond ECMAScript. It turns config + input bytes into SVG strings, nsh.json text, rule results and lock data. The CLI (`cli/src/io`, `cli/src/commands`) does files, hashing, rasterising and PNG coding. The demo imports core the same way (section 6.6).

Imports inside core are relative and extensionless (`./color`), which both Bun and NSH's bundler resolve; `cli/tsconfig.json` uses `"module": "preserve", "moduleResolution": "bundler"` for that reason (icons uses nodenext with `.ts` extensions; NSH's bundler resolving `.ts` specifiers is untested, so we avoid them). NSH's generated tsconfig uses `moduleResolution: "Bundler"`, `lib: ["ES2023"]`, `types: []`; core must type-check there, so `cli/tsconfig.json` sets `lib: ["ES2023"]` too (no `Object.groupBy`, `Promise.withResolvers`). The demo runs core on NSH's QuickJS, which has no `WebAssembly`: core never imports `io/`, and the demo never loads resvg. A bun test fails if any file under `core/` contains `from "node:`, `require(`, `Bun.` or `process.` (8.1).

Data flow:
```
icon-generator.json ─► parseConfig ─► resolveConfig ─┐
source bytes ──────► loadAssets (io) ─► Assets ───┼─► composeAll ─► OutputJob[] (SVG) ─► render (io, resvg-wasm) ─► RGBA ─► encodePng (io) ─► files
                                                     ├─► buildNshIcon ─► patchNshJson ─► nsh.json text
lock (io read) ─► parseLock ─► MarkMetrics ──────────┴─► analyticRules / pixelRules / nshRules ─► Problem[]
```

### 4.2 Files and responsibilities
| File | Exports | Notes |
|---|---|---|
| `types.ts` | all shared types (4.3) | no code |
| `color.ts` | `parseHex`, `toHex`, `relativeLuminance`, `contrastRatio` | `#rgb` expands; anything else throws `ConfigError` |
| `config.ts` | `parseConfig`, `resolveConfig`, `formatConfig`, `PLATFORM_DEFAULTS` | validation with JSON-pointer paths |
| `svg.ts` | `parseMark`, `embedMark`, `readPngHeader` | minimal XML tokenizer, no DOM; `readPngHeader(bytes)` returns width, height, colour type from the IHDR |
| `geometry.ts` | `GEOMETRY`, `CANVAS`, `BODY`, `ANDROID`, `WORST_CASE_METRICS`, `fmt`, `placeMark`, `reachPx`, `maxSize` | numbers in 2.3 and 3.4 live here and nowhere else |
| `shapes.ts` | `continuousRect`, `roundedRect`, `circle`, `ANDROID_MASKS`, `maskPath`, `rasterizePath` | return SVG path data strings, 3 decimals |
| `compose.ts` | `composeAll`, `composePlatform`, `composeMarkProbe` | the SVGs the CLI rasterises |
| `nshjson.ts` | `buildNshIcon`, `readNshIcon`, `patchNshJson`, `tokenizeJson` | 2.5 |
| `rules.ts` | `RULES`, `nshRules`, `analyticRules`, `pixelRules`, `gapRules`, `applyIgnore` | 5.5; pixel rules take decoded images, not files |
| `lock.ts` | `canonicalInputs`, `buildLock`, `parseLock`, `formatLock` | 3.6 |
| `preview.ts` | `previewScenes`, `SceneId`, `Scene`, `SCENE_IDS` | the demo's scenes; owned by package B (section 10) |
| `paths.ts` | `joinPath`, `dirnamePath`, `relativePath`, `toPosix` | posix and Windows separators; used by the demo, the CLI uses `node:path` and `toPosix` |
| `index.ts` | re-exports the public surface | the only file the demo imports |

### 4.3 Types (`types.ts`)
```ts
export type Platform = "android" | "ios" | "macos" | "windows" | "linux" | "web";
export const PLATFORMS: readonly Platform[] = ["android", "ios", "macos", "windows", "linux", "web"]; // nsh.json key order

export interface Rgb { r: number; g: number; b: number }          // 0..255
export type Paint =
  | { kind: "solid"; color: string }
  | { kind: "linear"; angle: number; stops: { color: string; at: number }[] }
  | { kind: "radial"; center: [number, number]; radius: number; stops: { color: string; at: number }[] };

export interface ResolvedPlacement { size: number; offset: [number, number] }
export interface ResolvedPlatform extends ResolvedPlacement {
  platform: Platform;
  background: Paint;
  color: string | "original";
  shape: "squircle" | "rounded" | "circle" | "square" | "none" | "layer";
  inset: number; radius: number;
}
export interface ResolvedConfig {
  version: 1;
  source: string; viewBox: [number, number, number, number] | null;
  out: string; nshJson: string; ignore: string[];
  platforms: Partial<Record<Platform, ResolvedPlatform>>;   // absent = false (unmanaged)
}

// Input bytes the caller loaded. Paths are config-relative, as written in the config.
export type Asset =
  | { kind: "svg"; path: string; text: string }
  | { kind: "png"; path: string; base64: string; width: number; height: number };
export interface Assets { source: Asset }

export interface MarkMetrics { reach: number; box: [number, number, number, number] } // box: painted bbox as fractions of the mark box (x0, y0, x1, y1)

export interface OutputJob {
  id: string;                         // "android-foreground" | "android-monochrome" | "android-background" | "ios" | "macos" | "windows" | "linux" | "web"
  platform: Platform;
  file: string;                       // relative to <out>, e.g. "android/foreground.png"
  size: number;                       // square side, px
  alpha: boolean;                     // false: assert opaque, write RGB
  svg: string;                        // complete document, width=height=size, viewBox "0 0 size size"
}

export type NshIcon = Partial<Record<Platform, string | { foreground: string; background: string; monochrome?: string }>>;

export type Severity = "error" | "warn";
export interface Problem {
  id: string; severity: Severity; platform?: Platform; file?: string;
  message: string;                    // one sentence, says what is wrong and the number that broke the rule
  fix: string;                        // one sentence, an action
}

export interface Image { width: number; height: number; data: Uint8Array } // 8-bit RGBA, unpremultiplied; decodePng expands every colour type to this
export interface DecodedPng { image: Image; colourType: number; hasTrns: boolean } // colourType from IHDR; hasTrns: a tRNS chunk exists

export interface Lock {
  lock: 1; geometry: number; inputs: string;          // inputs: "sha256-<hex>"
  mark: MarkMetrics;
  outputs: Record<string, { width: number; height: number; sha256: string }>; // keyed by path relative to <out>
  nshIcon: NshIcon;
}
// Errors: ConfigError (config.ts, has `path`), MarkError (svg.ts, has `path` of the source), JsonError (nshjson.ts, has `line`, `column`), LockError (lock.ts). All extend Error; the CLI maps each to exit 2.
```

### 4.4 Config (`config.ts`)
```ts
export class ConfigError extends Error { constructor(readonly path: string, message: string) }
export function parseConfig(json: unknown): { config: Config } | { errors: ConfigError[] };   // collects every error, not just the first
export function resolveConfig(config: Config): ResolvedConfig;                               // applies 2.2 precedence and 2.3 defaults
export function formatConfig(config: Config): string;                                        // canonical text: schema key order, 2 spaces, "\n" at end
export const PLATFORM_DEFAULTS: Record<Platform, Omit<ResolvedPlatform, "platform" | "background" | "color">>;
```
Validation: required keys; unknown keys (with "did you mean" for an edit distance ≤ 2 against the known keys); types; ranges (2.2/2.3); hex colours; `source` extension `.svg` or `.png` (case-insensitive); `ignore` entries must be ids of warn rules in `RULES`; absolute paths refused; `viewBox` width and height > 0.

### 4.5 SVG input (`svg.ts`)
```ts
export interface Mark { viewBox: [number, number, number, number]; inner: string; ids: string[] }
export function parseMark(text: string, path: string): Mark;           // throws MarkError with a one-line reason
export function embedMark(mark: Mark, prefix: string): string;         // inner markup with ids prefixed: id="a" -> id="<prefix>a", url(#a), href="#a", xlink:href="#a"
```
- Tokenises tags, attributes, text and CDATA; ignores comments, `<?xml?>`, `<!DOCTYPE>` (a DOCTYPE with an internal subset, i.e. entities, is refused).
- Root must be `<svg>`. `viewBox` from the attribute; without one, from numeric `width`/`height` (`px` or unitless); neither → error `the SVG has no viewBox and no numeric width/height`.
- Refused with a reason: `<text>`/`<tspan>`/`<textPath>` (no fonts in the renderer), `<script>`, `<foreignObject>`, external references (`href` not starting with `#` or `data:image/png;base64,`/`data:image/jpeg;base64,`), `@import` or `url(http…)` in `<style>`.
- Kept: `<style>` blocks (resvg supports CSS selectors); `currentColor`; `fill`/`stroke` on the root are moved onto a wrapper `<g>` so they still apply.
- PNG sources become `<image width=W height=H href="data:image/png;base64,…">` with `viewBox 0 0 W H`.

### 4.6 nsh.json (`nshjson.ts`)
```ts
export interface JsonToken { kind: "{" | "}" | "[" | "]" | ":" | "," | "string" | "number" | "literal"; start: number; end: number; value?: string }
export function tokenizeJson(text: string): JsonToken[];                       // throws JsonError { line, column, message }
export function readNshIcon(text: string): { icon: unknown; span: [number, number] | null };
export function buildNshIcon(config: ResolvedConfig, paths: { nshDir: string; outDir: string }, existing: unknown): NshIcon;
export function patchNshJson(text: string, icon: NshIcon): { text: string; changed: boolean };
```
`buildNshIcon` takes both directories relative to the config dir (core has no filesystem) and builds `relativePath(nshDir, outDir + "/" + file)`. Algorithm and formatting rules: 2.5.

### 4.7 Composition (`geometry.ts`, `shapes.ts`, `compose.ts`)
```ts
export const GEOMETRY = 2; // 2: the mark is clipped to a shaped plate
export function placeMark(body: { x: number; y: number; side: number }, p: ResolvedPlacement, viewBox: [number, number, number, number]): { transform: string; side: number; cx: number; cy: number };
export function reachPx(metrics: MarkMetrics, platform: ResolvedPlatform): number;   // 3.3
export function maxSize(metrics: MarkMetrics, platform: ResolvedPlatform, limitPx: number): number; // largest size keeping reachPx <= limitPx, floor to 0.01

export function composeAll(config: ResolvedConfig, assets: Assets): OutputJob[];
export function composePlatform(config: ResolvedConfig, assets: Assets, platform: Platform, opts?: { idPrefix?: string }): OutputJob[]; // every id in the document gets idPrefix
export function rasterizePath(d: string, size: number): Uint8Array; // in shapes.ts: pure-JS nonzero scanline fill, Béziers flattened to ≤ 0.25 px, coverage at pixel centres (0/255)
export function composeMarkProbe(assets: Assets, viewBox: [number, number, number, number] | null): string; // 3.3 measurement document, 1024
export const WORST_CASE_METRICS: MarkMetrics = { reach: Math.SQRT2, box: [0, 0, 1, 1] }; // geometry.ts: what the demo assumes for a mark it cannot measure
```
Every document has the same skeleton, so goldens and diffs read alike:
```xml
<svg xmlns="http://www.w3.org/2000/svg" width="S" height="S" viewBox="0 0 S S">
  <defs> clip paths, gradients, tint filter, mark clip (V) </defs>
  <g id="body"> background paint clipped to the body shape (absent for Android layers) </g>
  <g clip-path="url(#plate)">   (only when the body is a shape smaller than the canvas: macOS, Windows, Linux)
    <g id="mark" filter="url(#tint)" color="#rrggbb">
      <g transform="…" clip-path="url(#v)"> embedded mark </g>
    </g>
  </g>
</svg>
```
The plate clip keeps a mark that is larger than the body (legal sizes and offsets allow it) off the transparent corners, where macOS, Windows and Linux would otherwise show it.
Numbers are printed with at most 3 decimals, trailing zeros removed (`fmt(n)` in geometry.ts), so output is stable across JS engines. The mark's `scale(k)` is the exception: it keeps 6 decimals, because 3 would move a mark drawn in 2048-unit space by a pixel.

### 4.8 Lock (`lock.ts`)
```ts
export function canonicalInputs(config: ResolvedConfig, assets: Assets): Uint8Array; // the bytes 3.6 hashes; the CLI hashes them
export function buildLock(input: { inputs: string; metrics: MarkMetrics; outputs: Record<string, { width: number; height: number; sha256: string }>; nshIcon: NshIcon }): Lock;
export function parseLock(text: string): Lock;     // throws on unknown "lock" version or an output key not in OUTPUT_FILES
export function formatLock(lock: Lock): string;
```

### 4.9 Rules (`rules.ts`)
```ts
export interface RuleDef { id: string; severity: Severity; group: "nsh" | "files" | "stale" | "pixels" | "analytic" | "gap"; summary: string }
export const RULES: readonly RuleDef[];                                    // the table in 5.5, one entry per id
export function nshRules(nshText: string, config: ResolvedConfig, expected: NshIcon): Problem[];
export function analyticRules(config: ResolvedConfig, metrics: MarkMetrics, opts?: { predictSafeZone?: boolean; sourceSize?: [number, number] }): Problem[]; // the demo passes predictSafeZone: true; the CLI passes a PNG source's size for source-low-res
export interface PixelTarget {
  platform: Platform;
  role: "icon" | "foreground" | "monochrome" | "background"; // "icon" for every non-Android file
  file: string;                    // as written in nsh.json, for messages
  managed: boolean;                // false: C rules downgrade to warn except the hard ones (5.5)
  placement: ResolvedPlatform | null; metrics: MarkMetrics | null; // both set when managed and the lock is valid: the message then gives s_max
}
export function pixelRules(target: PixelTarget, png: DecodedPng): Problem[];
export function gapRules(config: ResolvedConfig, nshJson: unknown): Problem[]; // the demo passes null: gap-android-notification is then not reported
export function applyIgnore(problems: Problem[], ignore: string[]): { shown: Problem[]; ignored: number };
```
Pixel rules are pure functions over `Image`, so tests run them on synthetic images and the CLI on decoded files.

### 4.10 Previews (`preview.ts`, package B)
```ts
export const SCENE_IDS = [
  "android-masks", "android-themed", "android-legacy-compare",
  "ios-home", "ios-dark", "ios-tinted", "ipad-home",
  "macos-15-dock", "macos-26-dock", "macos-26-fullbleed-compare",
  "windows-taskbar", "windows-start",
  "linux-dash",
  "web-tab", "web-android-install",
  "notify-android-statusbar", "notify-ios-banner", "notify-macos", "notify-windows",
] as const;
export type SceneId = (typeof SCENE_IDS)[number];
export interface Scene { id: SceneId; platform: Platform; section: "android" | "apple" | "windows" | "linux" | "web" | "notifications"; title: string; note: string; gap: string | null; width: number; height: number; svg: string }
export function previewScenes(config: ResolvedConfig, assets: Assets, metrics: MarkMetrics | null, options: { themeAccent: string; wallpaper: "light" | "dark" }): Scene[]; // one Scene per SCENE_IDS entry whose platform is managed, in that order; notify-* scenes belong to android, ios, macos, windows; section drives the 6.4 filter
```
Each scene embeds the platform's composed SVG (from `composePlatform`, the same document the CLI rasterises) as a nested `<svg>` and draws the platform's treatment around it. Every embedded copy gets its own `idPrefix` (`<scene id>-<copy index>-`), so no id occurs twice in a document (duplicate ids resolve to the first definition and would mix tints and backgrounds). Scenes contain no `<text>` (labels are NSH `Text` outside the image, and a later `preview` command would render scenes with resvg-wasm, which has no fonts). `gap` is the id of the gap rule the scene shows (5.5 E), or null. Scene definitions are in 6.3.

### 4.11 I/O layer (CLI only)
| File | Does | Dependency |
|---|---|---|
| `io/render.ts` | `initRenderer()` loads the wasm once; `render(svg, size): Image` (RGBA, unpremultiplied: resvg-wasm's `pixels` is tiny-skia's premultiplied buffer, so `render` divides by alpha, `c = a ? round(c * 255 / a) : 0`) | `@resvg/resvg-wasm`, exact pin; wasm embedded with `import wasmPath from "@resvg/resvg-wasm/index_bg.wasm" with { type: "file" }` and `Bun.file(wasmPath).arrayBuffer()` so `--compile` bundles it. Options: `fitTo: { mode: "width", value: size }`, `font: { loadSystemFonts: false }`, `shapeRendering: 2`. If `@types/bun` declares no `*.wasm` module, add a 1-line `io/wasm.d.ts`. |
| `io/png.ts` | `encodePng(image, alpha)` (drops the alpha channel when `alpha` is false after asserting every alpha is 255), `decodePng(bytes): DecodedPng` (colour types 0, 2, 3, 4, 6; 8 and 16 bit, 16 reduced to 8; always expanded to RGBA; fast-png returns palette images as indices, so expand `palette` and apply `transparency` from tRNS) | `fast-png`, exact pin |
| `io/files.ts` | `loadAssets(config, configDir): Promise<Assets>`, `writeIfChanged(path, bytes)`, `removeStale(oldLock, newLock, outDir)` | `node:fs/promises`, `node:path` |
| `io/hash.ts` | `sha256Hex(bytes)`, synchronous | `node:crypto` `createHash` (crypto.subtle's async API and `BufferSource` typing added nothing) |
| `io/measure.ts` | `measureMark(assets, config): Promise<MarkMetrics>` renders `composeMarkProbe` and computes 3.3 | render.ts |

### 4.12 Dependencies (`cli/package.json`)
Runtime: `@resvg/resvg-wasm` (2.6.2 today; it exports `./index_bg.wasm`), `fast-png` (8.0.0 today); both exact versions, the newest at implementation time; record both in `docs/decisions.md`. Dev: `typescript 7.0.2`, `@types/bun 1.4.4`, `@types/node 26.6.6` (icons' pins), `oxlint` and `oxfmt` (exact). Nothing else. Argument parsing is `node:util` `parseArgs`.

---
## 5. CLI

### 5.1 Shape
- Entry `cli/src/cli.ts`: `#!/usr/bin/env bun`, exports `main(argv: string[], out?: { stdout(s: string): void; stderr(s: string): void }): Promise<number>` and calls `process.exit(await main(process.argv.slice(2)))` only when it is the entry module (`import.meta.main`). Tests call `main` directly, as icons' tests do.
- `supernsh-icon-generator <command> [flags]`. Commands live in `cli/src/commands/{init,generate,check}.ts`, each `run(args, ctx): Promise<number>`.
- Global flags: `--cwd <dir>` (default: process cwd), `--config <file>` (default `<cwd>/icon-generator.json`), `--format text|github` (default `text`; no colour in any format), `-h, --help`, `-v, --version` (prints the `cli/package.json` version, imported as JSON so `--compile` embeds it).
- Unknown flag or command: usage on stderr, exit 2.

### 5.2 Exit codes
| Code | Meaning |
|---|---|
| 0 | Done; for `check`: no errors (warnings allowed unless `--deny-warnings`) |
| 1 | `check` found errors (or warnings with `--deny-warnings`); `generate` wrote files but its own output, or a file an unmanaged platform's key names, breaks an error rule (e.g. a size that puts the Android mark outside the safe circle) |
| 2 | Could not run: usage error, config invalid, nsh.json unreadable or invalid JSON, source missing or refused, I/O failure |

### 5.3 Commands

**`init`**: write a starting `icon-generator.json`.
- Flags: `--source <file>`, `--background <hex>` (required: no default, because a white plate under the default white mark is a blank icon; exit 2 without it), `--color <hex|original>` (default `#ffffff`, or `original` when the source comes from nsh.json), `--out <dir>`, `--force`.
- Without `--source`: if nsh.json `icon` is a string ending in `.png`, use it as the source with `--color` defaulting to `original` (it is a full-colour app icon) and say so; otherwise exit 2 with `give the mark: supernsh-icon-generator init --source logo.svg`.
- Refuses to overwrite without `--force` (exit 2). Writes through `formatConfig` and prints `wrote icon-generator.json; next: supernsh-icon-generator generate`.

**`generate`**: write every managed output, the lock and nsh.json `icon`. A leading UTF-8 BOM in nsh.json or the config is skipped when parsing and kept when nsh.json is rewritten.
1. Load + validate config (exit 2 on errors, all listed). Load assets; parse marks (exit 2 on refusal).
2. Measure mark metrics (3.3). Compose all jobs. Render, encode. Run pixel and analytic rules on the in-memory results, and the file rules (5.5 C) on the files unmanaged platforms' keys name, so generate reports what check would.
3. Write files whose bytes changed; remove files the old lock listed and the new one does not, unless the new nsh.json `icon` still names them (a platform set to `false` keeps its key, so its old file stays). Write the lock if changed. Patch nsh.json if the `icon` value changed.
4. Print one line per file and the problems (same format as `check`). Exit 1 if any error rule failed (files are still written, so the demo can show the problem), else 0.
- `--dry-run`: steps 1-2 only, then list what would change (`would write`, `would remove`, `would update nsh.json "icon"`); exit 0.
- `--only <platform,...>` is not offered: a partial run would leave the lock describing a mix of inputs.

Text output:
```
wrote      assets/icons/android/foreground.png   1024x1024
wrote      assets/icons/android/monochrome.png   1024x1024
unchanged  assets/icons/ios.png
unchanged  assets/icons/macos.png
wrote      assets/icons/windows.png              1024x1024
unchanged  assets/icons/linux.png
unchanged  assets/icons/web.png
removed    assets/icons/android/background.png
updated    nsh.json "icon"
warn   gap-ios-appearances   iOS makes the dark, tinted and clear icons itself: NSH 0.8 ships one 1024 icon.
1 warning
```

**`check`**: never writes. Evaluates every rule in 5.5 and prints problems.
- Flags: `--deny-warnings`.
- Needs neither NSH nor the network, and loads no wasm: it hashes and decodes PNGs only. Target time under 1 s.
- Analytic rules (5.5 D) take metrics from the lock; with no valid lock they are skipped (`lock-missing` / `lock-invalid` already fail). Pixel rules on a managed platform get `placement` and `metrics` the same way.
- Text output: one line per problem `<severity> <id> <message>`, then an indented `fix:` line, then a summary `2 errors, 1 warning (5 ignored by icon-generator.json "ignore")`. With no problems: `icon-generator: nsh.json and 8 files are current`.

Example:
```
error  ios-alpha-channel   assets/icons/ios.png has an alpha channel; the App Store rejects it (ITMS-90717).
       fix: run supernsh-icon-generator generate
error  stale-inputs        icon-generator.json or its source changed after the last generate.
       fix: run supernsh-icon-generator generate and commit the result
2 errors
```

### 5.4 Staleness without hashing anything NSH reads
- Fast path (default): `inputs` recomputed from config + source bytes vs the lock (`stale-inputs`); `geometry` vs `GEOMETRY` (`stale-geometry`); each output's bytes hashed vs the lock (`output-modified`, `output-missing`); nsh.json `icon` vs `buildNshIcon` (`nsh-icon-drift`). Hashes are the tool's own bookkeeping in its own lock file.
- Re-render comparison (`--strict`) is later (1.5). CI gets the stronger byte-for-byte guarantee instead: `generate` then `git diff --exit-code` on the demo (9.1), and `generate` + `diff -r` on the fixture app on all six OS/arch (8.5). resvg-wasm and fast-png are wasm and plain JS, so their bytes do not depend on the OS.
- Upgrading the tool without a `GEOMETRY` bump keeps locks valid; with a bump, `check` says `stale-geometry: generated with geometry 1, this version draws geometry 2; run generate`.

### 5.5 Rules
Severity `error` fails `check`; `warn` does not (unless `--deny-warnings`) and can be silenced by id in `ignore`. "Managed" = platform not `false` in the config. File rules (C) run on whatever file nsh.json references for that platform, managed or not, because the platform rule holds either way. On an unmanaged platform a C rule is reported as a warning unless it is a hard failure (store rejection, NSH or Flatpak refusing the file, the macOS 26 plate): `ios-size`, `ios-alpha-channel`, `macos-full-bleed`, `linux-too-large`, `android-background-transparent`. Their fix never says only "run generate" (generate leaves the platform alone): it names the change by hand, then `or remove "platforms.<p>": false and run supernsh-icon-generator generate`. A hand-made file may break a guideline on purpose (art in the Android bleed, a transparent favicon, artwork past Apple's squircle); `check` must not fail it. Group A rules stay errors everywhere.

**A. nsh.json**
| id | sev | condition | message (abridged) |
|---|---|---|---|
| `nsh-json-missing` | error | `nshJson` path does not exist | `nsh.json not found at <path> (set "nshJson" in icon-generator.json)` |
| `nsh-icon-missing` | error | no top-level `icon` | `nsh.json has no "icon"; NSH packages the default icon` |
| `nsh-icon-string` | error | `icon` is a string | `"icon" is one PNG for every platform; Android 8+ shows it shrunk on a white circle` |
| `nsh-icon-unknown-key` | error | object key not in the six | `"icon.<key>" is not a platform NSH reads; NSH ignores it (keys: android ios macos windows linux web)` |
| `nsh-icon-adaptive-outside-android` | error | non-android key holds an object | `"icon.<p>" is an object; an adaptive icon is Android's only; give the path of a PNG` |
| `nsh-icon-android-png` | error | `icon.android` is a string | `Android gets the legacy 192 px PNG on a white plate; use adaptive layers` |
| `nsh-icon-android-layers` | error | android object lacks `foreground`/`background`, has another key, or `background` is neither `#rrggbb` nor a `.png` path | names the key |
| `nsh-icon-android-no-monochrome` | warn | android object has no `monochrome` | `Android 13+ themed icons need a monochrome layer` |
| `nsh-icon-platform-missing` | error | managed platform key absent | `"icon.<p>" is missing; NSH packages <p> without an icon` |
| `nsh-icon-drift` | error | a managed key's value differs from what `generate` writes | shows `have` / `want` for that key |
| `nsh-icon-file-missing` | error | a referenced path does not exist | path |
| `nsh-icon-not-png` | error | file does not start with the PNG signature | path |
| `nsh-icon-not-square` | error | width ≠ height | `<w>x<h>` |
| `nsh-icon-shared-apple` | error | `icon.ios` and `icon.macos` are the same path | `iOS needs a full-bleed opaque square, macOS a squircle on transparency: they cannot be one file` |

**B. Lock and staleness** (managed platforms; skipped entirely when every platform is unmanaged)
| id | sev | condition |
|---|---|---|
| `lock-missing` | error | `<out>/icon-generator.lock.json` absent |
| `lock-invalid` | error | unreadable, `lock` version unknown, or an output that generate never writes (so a hand-edited lock cannot make generate delete a file outside `out`) |
| `stale-inputs` | error | `inputs` differs (the message names the config, the source files and this version's defaults as the possible causes) |
| `stale-geometry` | error | lock `geometry` ≠ `GEOMETRY` |
| `output-missing` | error | a file the lock lists is absent |
| `output-modified` | error | file bytes' SHA-256 ≠ lock |

**C. Pixels** (on the referenced file of each platform)
| id | sev | condition |
|---|---|---|
| `android-safe-zone` | error | a pixel with alpha ≥ 8 in foreground or monochrome is more than `312.889 + 1` px (scaled to the file's size) from the centre; message gives the reach in dp and `s_max` when managed |
| `android-layer-size` | warn | a layer PNG under 432 px (NSH would upscale for xxxhdpi) |
| `android-foreground-plate` | warn | alpha ≥ 8 covers > 85% of the 72 dp viewport (a plate baked into the foreground) |
| `android-monochrome-colours` | warn | pixels of monochrome with alpha ≥ 128 differ by more than 2 in any channel (Android uses alpha only; lower alpha is quantisation noise) |
| `android-background-transparent` | error | background PNG has any alpha < 255 |
| `ios-size` | error | not 1024x1024 |
| `ios-alpha-channel` | error | colour type 4 or 6, or a `tRNS` chunk |
| `ios-prerounded` | warn | unmanaged only (a generated ios.png is square by construction): the mean of an 8x8 corner block differs from the middle pixel of the same top or bottom edge by > 24 in any channel, alpha included. The 64 px reference an earlier draft used sits inside any iOS-sized rounding, so it missed it. |
| `macos-size` | error | not 1024x1024 |
| `macos-full-bleed` | error | corner blocks not alpha 0 (macOS 15 shows a square; macOS 26 jails it in a grey plate) |
| `macos-not-squircle` | warn | bbox/centring/IoU outside 3.4 (the shape may not match macOS 26's squircle detection) |
| `windows-too-small` / `windows-small` | error / warn | side < 256 / < 600 |
| `windows-opaque` | warn | no pixel with alpha < 255 (a full square, which the taskbar plate frames twice) |
| `linux-too-large` | error | side > 512 (Flatpak refuses larger hicolor icons) |
| `linux-small` | warn | side < 256 (Flathub asks for ≥ 256; NSH scales it up) |
| `web-too-small` / `web-small` | error / warn | side < 180 / < 512 |
| `web-transparent` | error | any alpha < 255 (iOS fills it black, Android installs put it on white); a warning on an unmanaged platform |

**D. Analytic** (managed platforms, from config + lock metrics; no pixels). The demo, which has no pixels, also runs the predicted form of `android-safe-zone` (same id, error, fires when Android `reachPx` > 312.889 px); `check` and `generate` use only the pixel form.
| id | sev | condition |
|---|---|---|
| `android-mark-small` | warn | the painted box's longer side (lock `box` × mark side) < 36 dp (341.3 px), half the viewport. Not Google's 48 dp: a square logo inside the 66 dp circle is at most 46.7 dp |
| `ios-mark-near-edge` | warn | iOS `reachPx` > 460.8 px |
| `web-safe-zone` | warn | web `reachPx` > 409.6 px (outside the maskable 40% circle) |
| `low-contrast` | warn | solid background and hex mark colour with WCAG contrast < 3:1 (and at least 1.2:1), per platform |
| `mark-invisible` | error | the same pair under 1.2:1: the icon is a blank plate (e.g. a white mark on a white background) |
| `source-low-res` | warn | PNG source shorter side < 1024 px |

**E. NSH 0.8 gaps** (warn; each says what the user will see and that the tool cannot change it without an NSH change)
| id | shown when | text |
|---|---|---|
| `gap-android-notification` | nsh.json `capabilities.notifications` is truthy, or some `dependencies.<name>.features` array contains `"push"` | `Android's status bar shows the launcher icon's silhouette, a filled shape: NSH 0.8 has no notification icon setting.` |
| `gap-ios-appearances` | ios managed | `iOS makes the dark, tinted and clear icons itself: NSH 0.8 ships one 1024 icon.` |
| `gap-macos-liquid-glass` | macos managed | `macOS 26 gets a flat .icns, not Icon Composer layers: no Liquid Glass on the icon.` |
| `gap-windows-plate` | windows managed | `Windows draws the icon smaller on a plate in the taskbar and Start: NSH 0.8 ships no unplated assets.` |
| `gap-linux-sizes` | linux managed | `Linux gets one icon size; desktops scale it for 16-48 px.` |
| `gap-web-maskable` | web managed | `The web manifest lists the icon without "purpose": Android installs may draw it on a white circle.` |

### 5.6 GitHub output
`--format github` prints `::error file=<path>,title=<id>::<message> <fix>` (and `::warning`) per problem, paths relative to the repository root when `GITHUB_WORKSPACE` is set, then the text summary. A fatal error (exit 2) prints `::error title=icon-generator::<message>`. `--format json` is later (1.5).

---
## 6. Demo NSH app (`examples/demo`)

### 6.1 What it is
A TSX-only NSH app that shows one icon config the way each platform draws it, flags what breaks a rule, and edits the config. It is also this repo's dogfood: its own `nsh.json` `icon` and `assets/icons/` come from `supernsh-icon-generator generate` run on `examples/demo/icon-generator.json`.

Previews are SVG documents from core's `previewScenes`, shown with NSH's `Image` as `data:image/svg+xml,` URIs (`encodeURIComponent`), the way icons' gallery studio shows exports. NSH's `svg` element leaves out masks, filters and patterns; `Image`'s renderer has them (icons docs/decisions.md). NSH draws `Image` SVGs with its native usvg/resvg (0.48 in nsh 0.8.0; the browser on web), so launcher masks, tint filters and gradients render; resvg-wasm 2.6.2 in the CLI is an older resvg, so pixels are close, not identical. The preview is the file: each scene embeds the same SVG the CLI rasterises. The demo renders nothing itself: NSH's QuickJS has no `WebAssembly`.

NSH primitives the demo uses, each already used by icons' gallery (`/Users/hmziq/nsh/icons/examples/gallery`) unless noted: `Image` with a `data:image/svg+xml,` `src` (studio-view.tsx), `View`, `Text`, `Scroll`, `windowSize`, `signal`/`computed`, `platform`, `Clipboard` from `nsh`; `Slider`, `Tabs`/`Tab` (behind `ui/segmented.tsx`), `Input`, `Popover`, `ColorPicker`/`ColorArea`/`ColorSlider`/`ColorSwatch`/`ColorField` (behind `ui/color.tsx`), `Button` from `nsh/base`; `Switch` from `nsh/base` (in NSH 0.8.0's d.ts, not used by the gallery); `readFile`/`writeFile` from `fs/promises` (desktop only). Every scene is one `Image`; no scene needs `svg()` (it drops masks and filters) or `Canvas`.

### 6.2 Files
```
examples/demo/
  nsh.json                 app config; "icon" written by the CLI (do not edit that field)
  tsconfig.json            { "extends": "./.nsh/tsconfig.json", "include": ["App.tsx", "src/**/*.ts", "src/**/*.tsx", "tests/**/*.tsx"] }
  icon-generator.json      the demo's own icon config
  icon-source.svg          the demo's mark
  assets/icons/            GENERATED by the CLI, committed
  App.tsx                  shell: layout, sections, sheet on narrow windows
  src/
    core.ts                the only import of core (6.6)
    marks.ts               DEMO_MARK (= icon-source.svg), DEMO_CONFIG (= icon-generator.json), DEMO_METRICS (= lock "mark"), two sample marks with their metrics: WIDE_MARK/WIDE_METRICS, SQUARE_MARK/SQUARE_METRICS
    state.ts               signals and actions (6.5)
    project.ts             open/save a project by directory path (desktop only)
    scenes.tsx             SceneCard: Image + title + note + gap badge + problems
    tweaker.tsx            the controls (6.4)
    ui/                    button, slider, segmented, color, toast, theme: copied from icons/examples/gallery/src/ui (they import only nsh and nsh/base), trimmed to what is used
  tests/
    app.test.tsx           nsh/test (8.6)
```
`marks.ts` mirrors three committed files by hand; `cli/tests/demo-mirror.test.ts` (package B) fails if they drift. It has no imports at all, not even type-only ones: bun imports it in that test and `cli/`'s `tsc` type-checks it, and neither can resolve the nshm specifier behind `./core`. `state.ts` gives the literals their core types (`const c: Config = DEMO_CONFIG`). TSX cannot read the app's own files at run time on every platform, and NSH bundles only imported images and fonts, so the constants are the portable way in.

`nsh.json`:
```json
{
  "name": "icon-generator demo",
  "id": "dev.supernsh.icon-generator.demo",
  "entry": "App.tsx",
  "version": "0.1.0",
  "build": 1,
  "icon": { "…": "written by supernsh-icon-generator generate" },
  "capabilities": {
    "clipboard": true,
    "fs": { "read": ["${homeDir}"], "write": ["${homeDir}"] }
  },
  "theme": { "cssVars": { "…": "icons gallery's theme block, plus the preview tokens below" } }
}
```
The `fs` grant is the home directory because the project the user opens can be anywhere under it; the demo writes only the config file the user opened. NSH 0.8.0 accepts a grant that is an absolute path or `${homeDir}/...` (its message: "is neither an absolute path nor `${homeDir}/...`"); if `nsh check` refuses the bare `"${homeDir}"`, use `"${homeDir}/"`; if `nsh package` for android, ios-simulator or web refuses the `fs` grant, delete the grant and Open/Save, and keep Copy config (Q8).

### 6.3 Scenes
All scenes draw at 1x in SVG px; the card shows them at their natural size (scaled down to fit on phones). "Approx." in the note means the scene imitates system behaviour NSH and this tool do not control.

| Section | Scene | What it draws | Gap badge |
|---|---|---|---|
| Android | `android-masks` | four icons, 112 px each: background + foreground layers clipped by circle, squircle, rounded square, teardrop (3.5), on the wallpaper | none |
| Android | `android-themed` | monochrome alpha painted in the "on" colour over the "container" colour, circle mask; tones mixed from the accent (light: container = accent 85% to white, on = accent 75% to black; dark: container = accent 45% to black, on = the light container); the default accent `#0067c0` gives about the Material blue `#d8e2ff`/`#001a41` and `#284777`/`#d8e2ff` | none |
| Android | `android-legacy-compare` | what a single-PNG `icon` gets: the iOS composition scaled to 66% on a white circle (approx.), next to the adaptive result; with ios unmanaged, the Android settings drawn full bleed | none (`gap` is a rule id; the note starts "This is what `"icon": "x.png"` gives") |
| Apple | `ios-home` | 180 px (60 pt @3x) continuous-corner mask r = 0.2237, on light and dark wallpaper | none |
| Apple | `ios-dark` | approx.: background replaced by `#1c1c1e`→`#000000` linear, mark kept | `gap-ios-appearances` |
| Apple | `ios-tinted` | approx.: icon luminance (Rec. 709) as alpha of the tint colour (default `#ff9f0a`) on `#000000` | `gap-ios-appearances` |
| Apple | `ipad-home` | 152 px (76 pt @2x) | none |
| Apple | `macos-15-dock` | a dock strip (translucent `#ffffff` 30% over wallpaper) with macos.png at 128 and 64 px, unmasked | none |
| Apple | `macos-26-dock` | the same on macOS 26: a conforming squircle shown as is | `gap-macos-liquid-glass` |
| Apple | `macos-26-fullbleed-compare` | approx.: a full-bleed square scaled to 80% on a `#e5e5ea` squircle plate (what an unshaped PNG gets) | "Why macos.png is a squircle" |
| Windows | `windows-taskbar` | taskbar light `#f3f3f3` and dark `#202020`, 24 px and 48 px (100%/200%); approx. plate: a rounded square in the accent colour (default `#0067c0`) with the icon at 66% | `gap-windows-plate` |
| Windows | `windows-start` | Start pins at 48 and 96 px with the same approx. plate | `gap-windows-plate` |
| Linux | `linux-dash` | GNOME-like dash `#242424`, 64 px, unmasked | `gap-linux-sizes` |
| Web | `web-tab` | a tab strip in light and in dark with the favicon at 16 px and 32 px | none |
| Web | `web-android-install` | approx.: the `any` icon at 72% on a white circle (Chrome's treatment of non-maskable icons) | `gap-web-maskable` |
| Notifications | `notify-android-statusbar` | status bar light/dark with the launcher icon's alpha (circle-masked adaptive icon, so a filled disc) in white/black at 24 px, and a notification header with it | `gap-android-notification` |
| Notifications | `notify-ios-banner` | a banner with the iOS icon at 38 px masked | none |
| Notifications | `notify-macos` | a notification with macos.png at 40 px | none |
| Notifications | `notify-windows` | a toast with windows.png at 16 px (header) | none |

Each card (`SceneCard`, testID `scene-<id>`) also lists the analytic and gap problems (`analyticRules`, `gapRules`) for its platform, with the same ids and wording as `check`; the full list is a `View` with testID `problems`.

### 6.4 Layout and tweaker
- Wide window (≥ 1000 pt): left panel 340 pt with the tweaker (scrolls), main area with a sticky `Segmented` filter (All, Android, Apple, Windows, Linux, Web, Notifications) and the scene cards in a wrapping grid. Narrow: a `Segmented` at the top switches Preview / Tweak (a segment switches state, not a route).
- Controls, each bound to one `Config` field (6.5):
  - Mark: `Segmented` Demo / Wide / Square / Pasted; "Paste SVG" multiline `Input` + Apply (errors from `parseMark` shown inline); desktop only: "Open project…" (6.5).
  - Mark colour: Original switch; swatches (`#ffffff`, `#000000`, current background's contrast colour) + hex `Input`.
  - Size, all platforms: `Slider` 0.20-1.00 step 0.01 next to a numeric `Input` (testID `size-all`; per platform `size-<platform>`) that takes any value in range, for sizes the step cannot hit (EasyQuran's 0.8116) and for tests; the label shows `size 0.64 · padding 18%` (padding = (1 - size) / 2).
  - Per platform: `Segmented` android/ios/macos/windows/linux/web + "Override" switch; on: size, offset x, offset y (`Slider` -0.25..0.25 step 0.005), background and colour overrides; windows/linux: shape `Segmented`, inset `Slider` 0-0.2, radius `Slider` 0-0.5 (rounded only).
  - Background: `Segmented` Solid / Linear / Radial; colours by swatch + hex `Input`; linear angle `Slider` 0-359; radial radius `Slider` 0.3-1.5.
  - Preview: wallpaper light/dark; accent colour (themed icons, Windows plate).
  - Actions: Reset; Copy config (`formatConfig` to the clipboard); Copy command (`supernsh-icon-generator generate`, with `--cwd <dir>` when a project is open); Save (desktop project only).
- Live update: every control writes the config signal; scenes are `computed` from it. Sliders update on change; no debounce unless CI's `nsh test` shows dropped frames (then a 50 ms trailing debounce in `state.ts` only).

### 6.5 State and project I/O (`state.ts`, `project.ts`)
```ts
export const config = signal<Config>(DEMO_CONFIG);
export const assets = signal<Assets>({ source: { kind: "svg", path: "icon-source.svg", text: DEMO_MARK } });
export const metrics = signal<MarkMetrics | null>(DEMO_METRICS); // null after a paste or a preset: rules use WORST_CASE_METRICS and the card says so
export const wallpaper = signal<"light" | "dark">("light");
export const accent = signal("#0067c0");                        // themed icons and the Windows plate
export const project = signal<{ dir: string } | null>(null);    // absolute app directory, desktop only
export const savedText = signal(formatConfig(DEMO_CONFIG));     // the text last opened or saved
export const dirty = computed(() => formatConfig(config()) !== savedText());
export const resolved = computed(() => resolveConfig(config()));
export const scenes = computed(() => previewScenes(resolved(), assets(), metrics(), { themeAccent: accent(), wallpaper: wallpaper() }));
export const problems = computed(() => [...analyticRules(resolved(), metrics() ?? WORST_CASE_METRICS, { predictSafeZone: true }), ...gapRules(resolved(), null)]);
```
Presets (Wide, Square) set `assets` to `WIDE_MARK` / `SQUARE_MARK` and `metrics` to their committed metrics in `marks.ts` (Square: reach 1.4129 as measured by the CLI, Wide 0.9995), so the 8.6 test is deterministic.
- Open project (desktop, `platform.desktop`): `Picker.pickFiles` returns a `PickedFile` with name, type, size and bytes but no path (NSH 0.8.0 d.ts), so it cannot find the source or save back; the demo takes the app directory as an absolute path in an `Input` (testID `project-dir`) + Open. It reads `<dir>/icon-generator.json` with `readFile` from `fs/promises` (NSH caps one `readFile`; read a large PNG source in chunks through a file handle) → `parseConfig` (errors listed, project not opened) → the source (SVG text, or PNG bytes → base64 + size from core `readPngHeader`) and `<out>/icon-generator.lock.json` (`parseLock` → `metrics`; missing → null), joined with `core/paths.ts`.
- The Source field is read-only (testID `source`): the scenes draw the mark loaded at Open, so a new path would not show; change it in the file and Open again. A leading BOM in the file is skipped.
- Save: `parseConfig` on the formatted text first (a path the tweaker took but `generate` refuses, such as an absolute `out`, shows `Not saved: <error>` and writes nothing), then `writeFile(<dir>/icon-generator.json, formatConfig(config()))`, `savedText` updated, toast `Saved. Run supernsh-icon-generator generate --cwd <dir>`. The demo never writes PNGs or nsh.json: `generate` does, so the lock and the files never disagree.
- Phones and web: no Open/Save; Copy config and Copy command.

### 6.6 How the demo imports core
`examples/demo/src/core.ts` is the only file that names core's location; everything else imports `./core`. Two ways, settled by the first CI run (Q1). A plain relative import of `../../../cli/src/core` is not an option: NSH's bundler refuses it ("… which is outside the app's directory: the files an app imports ship with it, so move it inside").
- A (preferred, icons' pattern): root `nsh.json` `{ "name": "supernsh-icon-generator", "version": "0.0.0", "nsh": ">=0.8.1", "exports": { "supernsh-icon-generator/core": "cli/src/core/index.ts" } }`; demo `"dependencies": { "supernsh-icon-generator": { "path": "../.." } }`; `core.ts`: `export * from "supernsh-icon-generator/core";`. Risk: a path dependency with no `Cargo.toml` has no precedent in the org. Evidence it works: NSH's own message "not an nshm: it has neither nsh.json nor Cargo.toml" (either one is enough), "`platform` is for an nshm with Rust" (so nshms without Rust exist), and export paths must be inside the nshm directory, which `cli/src/core/index.ts` is. Local evidence (package B, nsh 0.8.0, `nsh check` only): a root nsh.json without `"name"` and `"version"` is refused (`nsh.json has no "name"`, then `no "version"`; icons gets both from Cargo.toml); with them, and the `nsh` gate lowered to `>=0.8.0` in a temp copy, `nsh check` resolves `supernsh-icon-generator/core` and type-checks core under NSH's tsconfig with no errors. `nsh build` and `package` are still CI's to settle.
- B (fallback, icons' gallery-files pattern; the script is package B's, the `demo-check` step package C's): `scripts/sync-demo-core.sh` copies `cli/src/core/*.ts` to `examples/demo/src/core/` (committed, each file headed `// Generated by scripts/sync-demo-core.sh; edit cli/src/core.`); `core.ts`: `export * from "./core/index";`; `demo-check` runs the script, then `git diff --exit-code -- examples/demo`. No root nsh.json.
Pick the first that passes `nsh check`, `nsh build` (no warnings) and `nsh package --target web` in a `workflow_dispatch` run with `demo: true`; record the result in `docs/decisions.md` and delete the other option's files. If neither works, raise it with the owner.

---
## 7. Repository

### 7.1 Layout (every file)
```
icon-generator/
  .gitignore
  .gitattributes                 *.png binary; *.svg text eol=lf; *.json text eol=lf; cli/tests/fixtures/nsh/crlf.json -text
  AGENTS.md
  CHANGELOG.md                   starts with "## [Unreleased]"; the first release entry is "## [0.1.0] - YYYY-MM-DD"
  LICENSE                        MIT, "hmziqrs"
  README.md
  nsh.json                       only if 6.6 option A wins
  .github/workflows/
    ci.yml
    changelog-release.yml
    publish.yml
  scripts/
    release.sh                   version | notes VER | published VER | check VER | bump VER
    build-binaries.sh            bun build --compile for each target into dist/, with .sha256
    sync-demo-core.sh            only if 6.6 option B wins
    inspect-package.sh           <target> <outdir>: asserts NSH wired the generated icon into the package
  docs/
    plan.md                      this file; items are deleted as they land, the file when empty
    decisions.md
    platforms.md                 per platform: files, sizes, what NSH 0.8 does with them, the gaps, with evidence
    config.md                    icon-generator.json reference
  cli/
    .oxfmtrc.json                printWidth 120; ignores tests/fixtures/** (fixtures are byte-exact, CRLF and tabs included)
    package.json                 "name": "supernsh-icon-generator", "private": true, "version", "bin": { "supernsh-icon-generator": "./src/cli.ts" }
    bun.lock
    tsconfig.json                target es2024, lib [ES2023] (4.1), module preserve, moduleResolution bundler, strict, noEmit, allowImportingTsExtensions false, skipLibCheck, types [bun, node], resolveJsonModule; include src/**/*.ts, tests/**/*.ts
    src/
      cli.ts
      commands/init.ts generate.ts check.ts load.ts nshfiles.ts   load.ts: config loading and the exit-2 error shared by the commands; nshfiles.ts: the PNGs nsh.json names and their file rules, shared by check and generate
      core/types.ts color.ts config.ts svg.ts geometry.ts shapes.ts compose.ts nshjson.ts rules.ts lock.ts preview.ts paths.ts index.ts
      io/render.ts png.ts files.ts hash.ts measure.ts
      output.ts                  text/github formatting of files and problems
    tests/
      helpers.ts                 tmp app dirs, pixel helpers (alpha outside circle, opaque, uniform colour, diff)
      purity.test.ts             core imports nothing platform-specific
      config.test.ts
      svg.test.ts
      geometry.test.ts
      compose.test.ts
      nshjson.test.ts
      rules.test.ts
      pixels.test.ts
      preview.test.ts            (package B) every SceneId drawn for a full config; no id twice in a scene
      demo-mirror.test.ts        (package B) marks.ts equals the demo's committed files
      cli.test.ts
      fixtures/
        marks/disc.svg square.svg wide.svg stroke.svg color.svg gradient-defs.svg text.svg external.svg logo.png
        configs/solid.json linear.json radial.json overrides.json unmanaged.json
        nsh/none.json string.json object.json extra-keys.json crlf.json tabs.json easyquran.json
        app/                     a minimal app: nsh.json, icon-generator.json, mark.svg, assets/icons/** (generated, committed): the binary smoke test target
        bad/                     hand-made broken PNGs for C rules: ios-rgba.png, macos-square.png, android-overflow.png, web-alpha.png, linux-1024.png
  examples/
    demo/                        6.2
```

`.gitignore` (SPEC.md base, TS-only):
```
.nsh/
node_modules/
.DS_Store
*.log
dist/
cli/tests/.actual/
examples/*/nsh.lock
.zcode/
.agents/
.refs/
```

### 7.2 AGENTS.md
Copy icons' AGENTS.md and adapt. Final text:
- Never build, package or run NSH apps, Docker, emulators or simulators on a developer's machine. GitHub Actions builds and tests everything; push to `master` and read results with `gh run`. Allowed locally: `bun install`, `bunx tsc`, `bunx oxlint --deny-warnings src tests`, `bunx oxfmt --check src tests` and `bun test` in `cli/`; from the root, `cli/node_modules/.bin/oxlint --deny-warnings examples/demo` and `cli/node_modules/.bin/oxfmt -c cli/.oxfmtrc.json --check examples/demo/App.tsx examples/demo/src examples/demo/tests` (the same commands as CI); and running the CLI to regenerate committed files.
- Commit small changes, each with a short conventional message and no attribution lines. Commit to `master`.
- Comments are 1-2 lines and state a non-obvious constraint. Never narrate the next line.
- Docs read like a competent human wrote them: direct, concrete, no marketing filler.
- Dead code is deleted. No speculative abstractions.
- The tool writes files and nsh.json's `"icon"` only, with the keys NSH reads (android ios macos windows linux web). It never depends on an NSH change or an undocumented NSH input.
- `cli/src/core/` imports nothing from `node:*` or Bun: the demo runs it.
- Generated files are never edited by hand: `examples/demo/assets/icons/**`, the demo's nsh.json `"icon"` and `cli/tests/fixtures/app/assets/icons/**` (with their locks) come from the CLI, and change only in the commit whose input or `GEOMETRY` change explains them.
- The main branch is `master`.
- Releasing: icons' paragraph with "publishes to crates.io" replaced by "builds the CLI binaries onto the release". A release's binaries can be replaced (`publish.yml` uses `--clobber`), but the tag cannot, so CI must be green before the entry lands.

### 7.3 README.md outline
1. One paragraph: what it does, for NSH apps, one source to every platform's icon, and `check` for CI.
2. Install: the CLI binary table (version-pinned URLs, rewritten by `release.sh bump`), `chmod +x` and `xattr -d com.apple.quarantine` note, `.sha256` verification one-liner; or from a checkout: `bun cli/src/cli.ts`.
3. Use: `init`, `generate`, `check` (with the pre-commit and CI snippets).
4. What it writes: the files table (3.1, shortened) and the nsh.json block (2.5).
5. What NSH 0.8 cannot take: the six gaps in one table, each with what the user sees.
6. Config: link to `docs/config.md`, the EasyQuran-sized example.
7. Demo: icons' download table renamed to `icon-generator-demo-*`, live web demo at `https://supernsh.github.io/icon-generator/`, the macOS quarantine and iOS simulator notes verbatim from icons.
8. What CI does (one paragraph). Docs links. License.

### 7.4 docs/decisions.md entries
Each entry says what was chosen and why, in icons' style:
1. A CLI and a demo, no Rust crate and no nshm library: rendering is SVG + resvg compiled to wasm from TypeScript, and nothing runs inside an app.
2. Rendering with `@resvg/resvg-wasm`: same pixels on every OS (one golden set), no native addon, so one runner cross-compiles every binary. `sharp` and `@resvg/resvg-js` ship per-platform `.node` files.
3. Release binaries, no npm in v0.1.0: nothing to install in a consumer's CI; npm can be added later without changing the CLI.
4. One 1024 PNG per key (512 for Linux): NSH only resizes; Flatpak caps hicolor at 512.
5. Separate iOS and macOS files: opaque full-bleed vs squircle on transparency; ITMS-90717; macOS 26's plate.
6. Android always gets adaptive layers: minSdk 26 and the white-plate bug.
7. Sizes are numbers, not auto-fit: reproducible, reviewable in a diff, and `check` names the largest legal value.
8. The lock file and staleness: hashes of the tool's own inputs and outputs, no NSH involvement; `GEOMETRY` instead of the tool version.
9. CI compares regenerated outputs byte for byte (demo `generate` + `git diff`, smoke `diff -r` on six OS/arch): resvg-wasm and fast-png have no OS-dependent code, and a renderer bump regenerates the committed outputs in one commit.
10. Gaps are warnings, ignorable by id: nothing here can fix them. Five are true of every NSH 0.8 app; `gap-android-notification` only of apps that enable notifications.
11. Extensionless imports and `moduleResolution: bundler` so Bun and NSH resolve core alike.
12. How the demo imports core (6.6 outcome).
13. The demo's fs grant is `${homeDir}`: the opened project can be anywhere; it writes only the opened config.
14. Continuous-corner curve constants and their source (PaintCode reconstruction; checking it against Apple's template, Q5, is later).

---

## 8. Tests

Policy: tests where a bug is costly or invisible (a mark clipped by a launcher mask, an iOS upload rejected, a stale icon shipped, nsh.json damaged). No tests for copy or layout. Locally a developer may run `bunx tsc` and `bun test` in `cli/`; everything with NSH runs only in CI.

### 8.1 Unit (bun test, `cli/tests`)
- `purity.test.ts`: every file in `src/core/` has no `from "node:`, `require(`, `Bun.`, `process.`, `import.meta`; `src/core/index.ts` exports every name of the demo API (section 10, interface A→B).
- `demo-mirror.test.ts` (package B): `DEMO_MARK` equals `examples/demo/icon-source.svg`, `DEMO_CONFIG` deep-equals `examples/demo/icon-generator.json`, `DEMO_METRICS` equals the demo lock's `mark`; skipped while `examples/demo` does not exist.
- `preview.test.ts` (package B): `previewScenes` on `fixtures/configs/overrides.json` returns one scene per `SCENE_IDS` entry; no `id="…"` value occurs twice in any scene; no scene contains `<text`.
- `config.test.ts`: each error kind names its JSON pointer and the allowed range; unknown key suggests the near key; precedence (platform > mark > default); `false` platforms resolve as absent; `formatConfig` is a fixed point (`format(parse(format(x))) == format(x)`) and omits defaults.
- `svg.test.ts`: viewBox from attribute / width-height / missing (error); id prefixing covers `url(#)`, `href`, `xlink:href`, `<style>` selectors `#id`; refusals for text, script, foreignObject, external href, DOCTYPE entities; root `fill` moved to the wrapper.
- `geometry.test.ts`: `placeMark` for a 64x64 viewBox at Android 0.8116 gives a 554 px box at (235, 235) (EasyQuran parity); `reachPx` and `maxSize` round trips; continuous rect path for a 824 body starts at `x = 100 + 1.52866483 * 185.4`; numbers have ≤ 3 decimals.
- `nshjson.test.ts` (the costliest bug class after clipping): EasyQuran's nsh.json (`fixtures/nsh/easyquran.json`, copied verbatim) patched with its current icon is byte-identical; patched with new paths changes only the `icon` lines; string icon → object; absent icon inserted after `build`/`version`/`id`; tabs and CRLF kept; no trailing newline kept; unmanaged platform keys preserved; invalid JSON reports line and column.
- `rules.test.ts`: only the rules whose condition is more than a comparison, each with one triggering and one passing case: every group A rule (nsh.json texts); `android-safe-zone` (scaled to a 432 px layer too, and the `s_max` in the message); `ios-alpha-channel` (RGBA, grey+alpha and an RGB file with `tRNS`); `ios-prerounded` (alpha-0 corners); `macos-full-bleed` and `macos-not-squircle` (against `rasterizePath`); `android-monochrome-colours` (noise below alpha 128 ignored); the unmanaged-platform downgrade; `ignore` silences warns only; `gap-android-notification` only with the capability or a `push` feature. Size thresholds (`ios-size`, `linux-too-large`, …) are covered by 8.4 alone.

### 8.2 Pixel invariants (`pixels.test.ts`, real renders through `io/render.ts`)
For each fixture config × mark (disc, square, wide, stroke, color, logo.png):
- every job's PNG has its declared size and colour type (RGB for ios, web, android background);
- Android foreground and monochrome: no alpha ≥ 8 outside the safe circle at default size; at a size above `maxSize` the rule fires;
- monochrome: one colour among visible pixels;
- iOS and web: decoded alpha all 255 before the channel is dropped; corners equal the background;
- macOS: corners alpha 0, bbox 824 ± 8 centred ± 2, IoU ≥ 0.98 against the `rasterizePath` reference mask;
- linear gradient: the start and end pixels along the axis equal the stop colours ± 1;
- tint: every mark pixel with alpha ≥ 128 equals the configured colour ± 1;
- un-premultiply: a 50%-alpha white rect renders as (255, 255, 255, 128) ± 1;
- viewBox handling: `disc.svg` re-authored with viewBox `-32 -32 64 64` and with `0 0 2048 2048` gives the same reach and bbox as the original (catches a filter region in mark units);
- same input rendered twice gives identical bytes.

### 8.3 Golden images
Later (1.5). For v0.1.0 the committed outputs of `cli/tests/fixtures/app` (8.5) and `examples/demo` (9.1) are the byte-exact references; a geometry change shows up as a diff of those PNGs in the same commit as the `GEOMETRY` bump.

### 8.4 End to end (`cli.test.ts`, `main(argv)` in `mkdtemp` copies of `fixtures/app`)
1. `init --source mark.svg --background #315bd6` writes a config that `parseConfig` accepts; second `init` without `--force` exits 2.
2. `generate` exits 0, writes 7 files + lock, patches nsh.json; second `generate` prints only `unchanged` and leaves every byte (including the lock and nsh.json) identical.
3. `check` exits 0 and prints `icon-generator: nsh.json and <n> files are current`.
4. Each break exits 1 and names the id: delete `ios.png` (`output-missing`); append a byte to `web.png` (`output-modified`); edit `background` in the config (`stale-inputs`); hand-edit nsh.json `icon.macos` (`nsh-icon-drift`); set `icon` to a string (`nsh-icon-string`); add `icon.default` (`nsh-icon-unknown-key`); copy `fixtures/bad/ios-rgba.png` over `ios.png` and update the lock hash by hand in the test (`ios-alpha-channel` alone); same for `macos-square.png` (`macos-full-bleed`), `android-overflow.png`, `web-alpha.png`, `linux-1024.png` (`linux-too-large`); lock `geometry` set to 0 (`stale-geometry`).
5. Switching background solid → linear writes `android/background.png` and nsh.json `background` becomes its path; back to solid removes the file.
6. `platforms.web: false`: web key untouched in nsh.json, `web.png` removed only if the old lock listed it and nsh.json no longer names it.
7. `--format github` lines match `::error file=…,title=…::`.
8. Exit 2 cases: missing config, invalid JSON config (all errors listed), source with `<text>`, unknown flag.
9. `check` never writes: directory listing and mtimes unchanged.

### 8.5 Binary smoke (CI `smoke` job)
On each OS the compiled binary runs `--version`, `check --cwd cli/tests/fixtures/app` (exit 0: the lock, hashes and pixel rules hold on that OS), then `generate` into a temp copy and `diff -r` against the committed outputs (bytes equal across OSes).

### 8.6 Demo (`nsh test`, CI only)
`examples/demo/tests/app.test.tsx` with `open("../App.tsx", { width: 1400, height: 900 })`:
- every section's first scene appears (`id:scene-android-masks`, `id:scene-ios-home`, `id:scene-macos-26-dock`, `id:scene-windows-taskbar`, `id:scene-linux-dash`, `id:scene-web-tab`, `id:scene-notify-android-statusbar`);
- gap badges show (`text:` of `gap-ios-appearances`'s message);
- choosing the Square preset (reach 1.4142), turning on the Android override and typing `0.7` into `id:size-android` shows `android-safe-zone` in `id:problems` (the predicted form, 5.5 D); typing `0.6` clears it;
- Copy config puts `formatConfig` text on the clipboard (`clipboard()` polling as in icons' test) and it contains the slider's value;
- a narrow window (720 x 900) shows the Preview / Tweak segments and both views.

### 8.7 What runs where
| Check | Local | CI (PR) | CI (master) |
|---|---|---|---|
| `bunx tsc`, `bun test` (8.1-8.4) | yes | yes | yes |
| `oxlint`, `oxfmt --check` | yes | yes | yes |
| binaries + smoke (8.5) | no | yes | yes |
| dogfood check/generate diff, `nsh check`, `nsh build`, `nsh test` (8.6) | no | yes | yes |
| demo packaging, 9 targets + `inspect-package.sh` | no | dispatch only | yes |

---
## 9. CI/CD

Pins (copied from icons; keep them identical across the org):
```
actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9
actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333
actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d
actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9
actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346
NSH_VERSION: v0.8.1     BUN_VERSION: 1.4.4
```
Not carried over from icons (Rust only): `dtolnay/rust-toolchain`, `kunobi-ninja/kache-action`, `taiki-e/install-action` (wasm-bindgen), `LINUX_PACKAGES`, the `format`/`rust`/`package`/`cross-check`/`sets`/`data`/`drawn` jobs. If the first CI run shows TSX-only packaging needs one of them (Q2), restore exactly icons' step and note why in decisions.md.

### 9.1 `.github/workflows/ci.yml`
```yaml
name: CI

on:
  push:
    branches: [master]
  pull_request:
  workflow_dispatch:
    inputs:
      demo:
        description: "Also package the demo for every platform, without publishing it"
        type: boolean
        default: false

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

env:
  NSH_VERSION: v0.8.1
  BUN_VERSION: 1.4.4

jobs:
  cli:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version: ${{ env.BUN_VERSION }}
      - name: The CLI, type checked, linted and tested
        working-directory: cli
        run: |
          bun install --frozen-lockfile
          bunx tsc
          bunx oxlint --deny-warnings src tests
          bunx oxfmt --check src tests
          bun test
      # oxlint and oxfmt refuse paths with ".." ("PATH must not contain"), so the demo is linted from the root.
      # Generated files (assets/icons/**, nsh.json "icon") are left out of the format check.
      - name: The demo, linted and format-checked
        run: |
          cli/node_modules/.bin/oxlint --deny-warnings examples/demo
          cli/node_modules/.bin/oxfmt -c cli/.oxfmtrc.json --check examples/demo/App.tsx examples/demo/src examples/demo/tests

  binaries:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version: ${{ env.BUN_VERSION }}
      - run: scripts/build-binaries.sh
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9
        with:
          name: binaries
          path: dist/*
          if-no-files-found: error

  smoke:
    name: smoke (${{ matrix.bin }})
    needs: binaries
    runs-on: ${{ matrix.os }}
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        include:
          - { os: ubuntu-latest, bin: linux-x64 }
          - { os: ubuntu-24.04-arm, bin: linux-arm64 }
          - { os: macos-latest, bin: darwin-arm64 }
          - { os: macos-15-intel, bin: darwin-x64 }
          - { os: windows-latest, bin: windows-x64.exe }
          - { os: windows-11-arm, bin: windows-arm64.exe }
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333
        with:
          name: binaries
          path: dist
      - name: The binary checks and regenerates the fixture app byte for byte
        shell: bash
        run: |
          bin="dist/supernsh-icon-generator-${{ matrix.bin }}"
          chmod +x "$bin"
          "$bin" --version
          "$bin" check --cwd cli/tests/fixtures/app
          work="$RUNNER_TEMP/app"
          cp -R cli/tests/fixtures/app "$work"
          rm -rf "$work/assets/icons"
          "$bin" generate --cwd "$work"
          diff -r cli/tests/fixtures/app "$work"

  demo-check:
    runs-on: ubuntu-latest
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version: ${{ env.BUN_VERSION }}
      - name: Install NSH
        run: |
          curl -fsSL https://nsh.dev/install.sh | sh
          echo "$HOME/.nsh/bin" >> "$GITHUB_PATH"
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"
      - name: The demo's icons are what the CLI writes now
        run: |
          (cd cli && bun install --frozen-lockfile)
          bun cli/src/cli.ts check --cwd examples/demo --format github
          bun cli/src/cli.ts generate --cwd examples/demo
          git diff --exit-code -- examples/demo
      - name: The demo, checked, built without warnings and tested
        # bash, not the default bash -e: pipefail makes a failed build fail the tee pipeline.
        shell: bash
        working-directory: examples/demo
        run: |
          nsh check
          nsh build 2>&1 | tee build.log
          if grep -i warn build.log | grep -v 'without a doc comment'; then exit 1; fi
          nsh test

  demo:
    name: demo (${{ matrix.name }})
    if: (github.event_name == 'push' && github.ref == 'refs/heads/master') || inputs.demo
    needs: [cli, smoke, demo-check]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 90
    strategy:
      fail-fast: false
      matrix:
        include:
          - { os: macos-latest, target: macos, name: macos-arm64 }
          - { os: macos-15-intel, target: macos, name: macos-x86_64 }
          - { os: ubuntu-latest, target: linux, name: linux-x86_64 }
          - { os: ubuntu-24.04-arm, target: linux, name: linux-arm64 }
          - { os: windows-latest, target: windows, name: windows-x86_64 }
          - { os: windows-11-arm, target: windows, name: windows-arm64 }
          - { os: macos-latest, target: ios-simulator, name: ios-simulator }
          - { os: ubuntu-latest, target: android, name: android }
          - { os: ubuntu-latest, target: web, name: web }
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
      - name: Install NSH
        if: runner.os != 'Windows'
        run: |
          curl -fsSL https://nsh.dev/install.sh | sh
          echo "$HOME/.nsh/bin" >> "$GITHUB_PATH"
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"
      - name: Install NSH
        if: runner.os == 'Windows'
        shell: pwsh
        run: |
          irm https://nsh.dev/install.ps1 | iex
          "$env:LOCALAPPDATA\nsh\bin" | Out-File -FilePath $env:GITHUB_PATH -Append
      - name: Package
        shell: bash
        working-directory: examples/demo
        # No --icon: it would override nsh.json and hide a broken "icon" object.
        run: |
          abi=""
          [ "${{ matrix.target }}" = android ] && abi="--abi arm64-v8a"
          nsh package App.tsx --target ${{ matrix.target }} $abi --app-version 0.1.0 --build ${{ github.run_number }} --out "$RUNNER_TEMP/out"
      - name: NSH put the generated icon in the package
        shell: bash
        run: scripts/inspect-package.sh ${{ matrix.target }} "$RUNNER_TEMP/out"
      - name: Name the build
        shell: bash
        run: |
          mkdir -p dist
          cd "$RUNNER_TEMP/out"
          name="icon-generator-demo-${{ matrix.name }}"
          case "${{ matrix.target }}" in
            android) cp ./*.apk "$GITHUB_WORKSPACE/dist/$name.apk" ;;
            linux) cp ./*.tar.gz "$GITHUB_WORKSPACE/dist/$name.tar.gz" ;;
            macos|ios-simulator) ditto -c -k --keepParent ./*.app "$GITHUB_WORKSPACE/dist/$name.zip" ;;
            windows) 7z a "$GITHUB_WORKSPACE/dist/$name.zip" ./* > /dev/null ;;
            web) tar -czf "$GITHUB_WORKSPACE/dist/$name.tar.gz" * ;;
          esac
          ls -la "$GITHUB_WORKSPACE/dist"
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9
        with:
          name: demo-${{ matrix.name }}
          path: dist/*
          if-no-files-found: error

  publish:
    name: publish the latest build
    needs: [cli, smoke, demo-check, demo]
    if: github.event_name == 'push' && github.ref == 'refs/heads/master'
    # icons' job verbatim: download pattern demo-*, expect 9 files, delete and recreate the "latest" release --latest,
    # title "Latest build", notes "Demo builds from master at $GITHUB_SHA, replaced on every push to master. Unsigned: …".

  pages:
    name: deploy the web demo to Pages
    needs: [cli, smoke, demo-check, demo]
    if: github.event_name == 'push' && github.ref == 'refs/heads/master'
    # icons' job verbatim with the artifact demo-web and the tarball icon-generator-demo-web.tar.gz
    # (tar -xzf … --strip-components=1), artifact github-pages-${{ github.run_attempt }}, one retry after 60 s.
```
`publish` and `pages` are copied from `/Users/hmziq/nsh/icons/.github/workflows/ci.yml` (the `publish:` and `pages:` jobs) with only the names above changed; the comments in the block stand for those copied steps. The Pages source must be set to "GitHub Actions" once in the repo settings (owner action). No repository secrets are needed anywhere: every job uses `github.token`.

Staging (section 10): package C first lands this file with the `cli`, `binaries` and `smoke` jobs only, without the demo lint step (oxlint and oxfmt fail on a path that does not exist). It adds the demo lint step and the `demo-check`, `demo`, `publish` and `pages` jobs in one commit after package B's gate G3, so no job ever runs against a missing demo and no `hashFiles` guards are needed (job-level `if` cannot call `hashFiles` anyway).

### 9.2 `scripts/inspect-package.sh <target> <outdir>`
Reads the package only; exits 1 with the evidence printed when an expectation fails. It turns `<outdir>` into a POSIX path first (`cd && pwd`), so Git Bash's `find` takes `$RUNNER_TEMP` on Windows.
- `android`: (names verified on EasyQuran's 0.8.0 APK, not obfuscated) `unzip -l *.apk` lists `res/mipmap-anydpi-v26/ic_launcher.xml`, `res/mipmap-anydpi-v26/ic_launcher_round.xml`, and `ic_launcher_foreground.png` and `ic_launcher_monochrome.png` under each of mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi (`-v4` suffix); fails if `res/mipmap-xxxhdpi-v4/ic_launcher.png` exists (the white-plate path). Resource paths may be obfuscated in a release APK; if the first run shows short names, switch to `aapt2 dump resources` from the runner's Android SDK (`$ANDROID_HOME/build-tools/*/aapt2`) and pin what it prints (Q3).
- `ios-simulator`: the `.app` has `Assets.car` and `AppIcon60x60@2x.png`; `plutil -p Info.plist` shows `CFBundleIconName` `AppIcon`.
- `macos`: `Contents/Resources/AppIcon.icns` exists; `Info.plist` `CFBundleIconFile` is `AppIcon`; `sips -g hasAlpha` on the `.icns` prints `yes` (NSH kept transparency). The corner-pixel check is later (1.5).
- `windows`: the output directory contains an `*.exe`; print the directory listing (exe icon frames, Q6, are later).
- `linux`: the tarball has a `.desktop` whose `Icon=<name>` (an icon name, not a path) has a `share/icons/hicolor/*/apps/<name>.png` in the tarball (or the AppImage's `.DirIcon`); print its hicolor size directory (Q7).
- `web`: `index.html` has `<link rel="icon"` and `<link rel="apple-touch-icon"` whose `href` files exist; `manifest.webmanifest` lists 192 and 512 icons; print the manifest (Q9).

### 9.3 `scripts/build-binaries.sh`
```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
TARGETS=(darwin-arm64 darwin-x64 linux-x64 linux-arm64 windows-x64 windows-arm64)
rm -rf dist && mkdir -p dist
(cd cli && bun install --frozen-lockfile)
for t in "${TARGETS[@]}"; do
  out="dist/supernsh-icon-generator-$t"
  [[ $t == windows-* ]] && out="$out.exe"
  bun build cli/src/cli.ts --compile --minify --target="bun-$t" --outfile "$out"
  (cd dist && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
done
```
`bun-windows-arm64` is a documented `--compile` target (Bun's executables doc), smoke-tested on `windows-11-arm`. Darwin binaries are cross-compiled on Linux; if the macOS smoke run is killed for a missing signature, build the darwin targets on `macos-latest` with `codesign --force --sign -`.

### 9.4 `.github/workflows/changelog-release.yml`
Copy icons' file. Changes: delete the `dtolnay/rust-toolchain` step; give the "Read the version" (`plan`) step `env: GH_TOKEN: ${{ github.token }}`, because `release.sh check` and `published` now call `gh` (icons' versions curl crates.io and need no token; without it `gh` exits 4, `published` maps that to 2 and the job fails); reword the comment "The tag is made before the crates are published, so a tag does not mean published." to "…before the binaries are uploaded…". Everything else stays: trigger on `CHANGELOG.md` pushes to master and `workflow_dispatch`; `release.sh version`/`check`/`published` plan step with the 0/1/other cases; bump, commit `chore: release vX.Y.Z`, annotated tag, `git push --atomic origin HEAD:master "$TAG"`; `gh release create --verify-tag`, `--prerelease` for `*-*`, `--latest=false` when `latest` exists; `publish` job calling `./.github/workflows/publish.yml` with `secrets: inherit`.

### 9.5 `.github/workflows/publish.yml` ("Publish (Manual)")
```yaml
name: Publish (Manual)
on:
  workflow_call:
    inputs:
      tag: { type: string, required: true }
  workflow_dispatch:
    inputs:
      tag: { description: "Existing tag, such as v0.1.0", required: true }
concurrency:
  group: publish
  cancel-in-progress: false
permissions:
  contents: read
env:
  TAG: ${{ inputs.tag }}
  BUN_VERSION: 1.4.4
jobs:
  binaries:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          ref: refs/tags/${{ inputs.tag }}
          persist-credentials: false
      - name: Check the versions match the tag
        run: |   # icons' step verbatim (tag regex, cli/package.json .version, CHANGELOG entry)
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version: ${{ env.BUN_VERSION }}
      - run: scripts/build-binaries.sh
      - name: Upload to the release
        env:
          GH_TOKEN: ${{ github.token }}
        run: gh release upload "$TAG" dist/* --clobber --repo "$GITHUB_REPOSITORY"
      - name: The uploaded Linux binary verifies and runs
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          mkdir "$RUNNER_TEMP/dl" && cd "$RUNNER_TEMP/dl"
          gh release download "$TAG" --repo "$GITHUB_REPOSITORY" -p 'supernsh-icon-generator-linux-x64*'
          sha256sum -c supernsh-icon-generator-linux-x64.sha256
          chmod +x supernsh-icon-generator-linux-x64
          [ "$(./supernsh-icon-generator-linux-x64 --version)" = "$VERSION" ]
```

### 9.6 `scripts/release.sh`
Same interface as icons'. `versions`, `version`, `notes` verbatim. Replaced:
- `published VER` (needs `GH_TOKEN`): 0 when `gh release view "vVER" --json assets -q '.assets[].name'` lists every `supernsh-icon-generator-<target>` and its `.sha256`; 1 when the release or an asset is missing; 2 when `gh` fails otherwise.
- `check VER`: exit 1 when VER is below the newest `v*` tag (`git ls-remote --tags origin 'v*'` + `sort -V`); exit 1 when an older tagged version in CHANGELOG lacks its binaries (`published` = 1), printing `recover it with: gh workflow run publish.yml -f tag=vX`.
- `bump VER`: `jq --arg v "$1" '.version = $v' cli/package.json` and the same on the root `nsh.json` (6.6 option A needs a `version` there; keep 2-space format, trailing newline); `sed` on README.md `releases/download/v[0-9][^/]*/` → `releases/download/v$1/`. No python, no cargo.

### 9.7 `evidence.yml`
Later (1.5). Q4, Q5, Q6 and Q11 stay open until it exists; v0.1.0 ships the defaults in section 2.3 and 3.5.

---
## 10. Work packages

Three implementer agents, one package each: **A** core + CLI, **B** demo, **C** CI/CD + docs + scripts + release. Each lands small conventional commits on `master` (`feat(core): compose android layers`, `test(cli): pin nsh.json patching`), runs `git pull --rebase` before every push and never force-pushes. A package edits only the files it owns (10.2); a change needed in another package's file is a message to that package's agent, never an edit. Locally an agent may run only what 7.2 allows (`bun install`, `bunx tsc`, `bunx oxlint`, `bunx oxfmt`, `bun test` in `cli/`, and the CLI on this repo's own files or temp copies); everything with NSH runs in CI (`gh workflow run`, `gh run watch`, `gh run view --log-failed`). Each agent deletes its own finished items from this section only; C deletes this file after v0.1.0.

### 10.1 Order and gates
```
G0 (A) skeleton ──► G1 (A) core done ──► G2 (A) CLI done ──┬──► G3 (B) demo on master ──► G4 (C) full ci.yml ──► G5 (C) v0.1.0
                 │                    │                     │
                 └► C: docs, release   └► B: UI + preview.ts └► C: binaries + smoke jobs
```
- G0, G1 and G2 (package A) are on master.
- **G3** (B, needs G2 for `generate`): `examples/demo` on master with `nsh.json`, `tsconfig.json`, `icon-generator.json`, `icon-source.svg`, the generated `assets/icons/**` and `"icon"` field, option A wiring (root `nsh.json`, `src/core.ts`), `src/marks.ts`, an `App.tsx` that shows at least `scene-android-masks`, and `cli/tests/demo-mirror.test.ts`. B messages C when it lands.
- **G4** (C, after G3): the full 9.1 `ci.yml`. The first master run after it settles Q1, Q2, Q3, Q7 and Q9; C forwards the `demo-check` and `demo (web)`/`demo (android)` results to B. If Q1 fails, B switches to option B (6.6) and asks C for the `demo-check` step.
- **G5** (C, after A, B and C acceptance all hold): `## [0.1.0] - YYYY-MM-DD` in `CHANGELOG.md`, then 9.4/9.5 do the rest.
- C may start right after G0 on files that need nothing from A or B: `docs/config.md`, `docs/platforms.md`, `docs/decisions.md`, `scripts/release.sh`, `changelog-release.yml`, `publish.yml`, `scripts/inspect-package.sh`. It adds the `binaries` and `smoke` jobs after G2. B may start after G1 on everything that does not need `generate`: `preview.ts`, `ui/`, `scenes.tsx`, `tweaker.tsx`, `state.ts`, `project.ts`.

### 10.2 File ownership
| Path | Owner |
|---|---|
| `cli/package.json`, `cli/tsconfig.json`, `cli/bun.lock` | A (`release.sh bump` in CI rewrites the version only) |
| `cli/src/**` except `cli/src/core/preview.ts` | A |
| `cli/src/core/preview.ts` (after the G1 stub) | B |
| `cli/tests/**` except the two below | A |
| `cli/tests/preview.test.ts`, `cli/tests/demo-mirror.test.ts` | B |
| `scripts/build-binaries.sh` | A |
| `examples/demo/**`, root `nsh.json` (option A), `scripts/sync-demo-core.sh` (option B) | B |
| `.github/**`, `scripts/release.sh`, `scripts/inspect-package.sh` | C (A writes the first `ci.yml` at G0) |
| `docs/config.md`, `docs/platforms.md`, `docs/decisions.md`, `README.md`, `CHANGELOG.md`, `AGENTS.md`, `LICENSE`, `.gitignore`, `.gitattributes` | C (A writes them at G0) |
| `docs/plan.md` | each package its own items in section 10; C deletes the file |

### 10.3 Interfaces
**A → B: the demo API.** Exactly these names, exported from `cli/src/core/index.ts` (`purity.test.ts` lists them):
- types: `Config`, `Background`, `Stop`, `MarkColor`, `Placement`, `Shape`, `Platform`, `ResolvedConfig`, `ResolvedPlatform`, `Paint`, `Asset`, `Assets`, `MarkMetrics`, `Lock`, `NshIcon`, `Problem`, `Severity`, `RuleDef`, `Mark`;
- values: `PLATFORMS`, `PLATFORM_DEFAULTS`, `parseConfig`, `resolveConfig`, `formatConfig`, `ConfigError`, `parseMark`, `embedMark`, `MarkError`, `readPngHeader`, `composePlatform`, `placeMark`, `reachPx`, `maxSize`, `fmt`, `CANVAS`, `BODY`, `ANDROID`, `WORST_CASE_METRICS`, `continuousRect`, `roundedRect`, `circle`, `ANDROID_MASKS`, `maskPath`, `RULES`, `analyticRules`, `gapRules`, `applyIgnore`, `parseLock`, `joinPath`, `dirnamePath`, `relativePath`, `toPosix`;
- B's own, re-exported by A's `index.ts`: `SCENE_IDS`, `SceneId`, `Scene`, `previewScenes`.

**A → C: the CLI as CI calls it.**
- `bun cli/src/cli.ts <command> --cwd <dir>` after `(cd cli && bun install --frozen-lockfile)`; commands `generate`, `check [--deny-warnings] [--format github]`, `init`, `--version`; exit codes 5.2.
- `scripts/build-binaries.sh` (no arguments, run from anywhere) writes `dist/supernsh-icon-generator-{darwin-arm64,darwin-x64,linux-x64,linux-arm64,windows-x64.exe,windows-arm64.exe}` and next to each `<name>.sha256` in `sha256sum` format, nothing else in `dist/`.
- `cli/tests/fixtures/app`: `check --cwd` on it exits 0, and `generate` after `rm -rf assets/icons` reproduces it byte for byte (8.5).

**B → C: the demo as CI packages it.** `examples/demo` packages with `nsh package App.tsx --target <t>` from that directory and needs no step before it (its generated files are committed). Its icon config is `examples/demo/icon-generator.json` with the default `out`. B reports the Q1 option and Q8 outcome to C, who records them in `docs/decisions.md` (entries 12 and 13).

**C → A, B:** CI run URLs and failing logs for their jobs (`cli`, `smoke` → A; `demo-check`, `demo` → B), and the `inspect-package.sh` output of the first master run.

### 10.4 Package A: core + CLI
Built (G0-G2). Remaining acceptance:
- Once C adds them, `binaries` and all six `smoke` rows are green, and the `cli` job is green; A fixes any CLI-side failure.

### 10.5 Package B: demo
Built (G3 and `tests/app.test.tsx`). Remaining acceptance, all CI:
- On master: `demo-check` green (`check`, regenerate + `git diff`, `nsh check`, `nsh build` without warnings, `nsh test` with every 8.6 case) and all nine `demo` rows green including `inspect-package.sh`.
- Q1 settled by those runs (option A passes `nsh check` on 0.8.0 locally; switch to B only if `demo-check` or `demo` fails on the path dependency) and Q8 by `nsh check` plus the nine rows; B sends both outcomes to C.

### 10.6 Package C: CI/CD, docs, scripts, release
Built (local only): `docs/config.md`, `docs/platforms.md`, `docs/decisions.md` (entries 1-14, with 12 and 13 stating the defaults until Q1/Q8 settle), `scripts/release.sh`, `changelog-release.yml`, `publish.yml`, `scripts/inspect-package.sh`, the `binaries` and `smoke` jobs, the full 9.1 `ci.yml` (G4), README. `release.sh version`, `notes`, `bump`, `published` and `check` were run against a scratch CHANGELOG with a fake `gh` and a local bare origin; `inspect-package.sh` against EasyQuran's 0.8.0 APK and simulator app and nsh-starter's macOS and web builds (read only).
Landing order: the G4 commit (`ci: dogfood, package and publish the demo…`) adds `../examples/demo` to the lint step and the demo jobs, so it must reach master after B's G3, never before.
Remaining acceptance:
- On master: `cli`, `binaries`, `smoke` (6), `demo-check`, `demo` (9), `publish` (the `latest` release has 9 files) and `pages` (https://supernsh.github.io/icon-generator/ loads the demo) are green.
- `docs/platforms.md` records Q3, Q7 and Q9 with the run URL; `docs/decisions.md` entries 12 and 13 record B's Q1/Q8 outcomes.
- G5, v0.1.0: `changelog-release.yml` and `publish.yml` green; the release has 6 binaries + 6 `.sha256`; `publish.yml`'s last step (9.5) downloads `supernsh-icon-generator-linux-x64` from the release, passes `sha256sum -c` and checks `--version` prints the tag's version; README links resolve.

### 10.7 EasyQuran adoption (section 11; done in that repo, by its rules, after v0.1.0)

---

## 11. EasyQuran migration (plan only; nothing here is done by this repo's agents)

Current state (read-only): `native/nsh.json` `icon` is the object form; Android layers come from `web/scripts/gen-brand-icons.ts` (sharp, `adaptiveLayerSvg`, inset 235/1024, fills `#fff` and `#000`) into `native/assets/android/{foreground,monochrome}.png`; the other five keys point at `native/assets/icon.png`, a 1024 PNG **with alpha** used for iOS and macOS alike. So today: the iOS upload would hit ITMS-90717, macOS shows whatever shape icon.png has (macOS 26 plate if it is not the squircle), and web/ios share a file.

Steps (one EasyQuran commit each):
1. Add `native/icon-generator.json` (2.4). Run `supernsh-icon-generator generate --cwd native` once; review it in the demo (Open project on desktop with the `native/` path) and Copy config back if sizes change.
2. Commit `native/assets/icons/**` (7 files + lock) and the `native/nsh.json` `icon` change (paths move from `assets/android/*` and `assets/icon.png` to `assets/icons/*`; nothing else in nsh.json changes, pinned by 8.1's EasyQuran test).
3. Delete the "Native Android adaptive layers" block at the end of `web/scripts/gen-brand-icons.ts` (from the `nativeAssets` constant to its loop) and `native/assets/android/`. Keep the web half unchanged (it manages the website's own icons and manifest `?v=` cache-buster, which NSH does not touch). Delete `native/assets/icon.png` only after `rg -n "assets/icon.png" native web` finds no other user.
4. Tool pinning: `native/scripts/icon-generator.sh` downloads `supernsh-icon-generator-<os>-<arch>` for a pinned version (a `VERSION=0.1.0` line) into `~/.cache/supernsh-icon-generator/<version>/`, verifies its `.sha256`, and execs it with the given arguments. Offline with no cached binary: print `icon-generator: not cached and offline; skipped` and exit 0 in pre-commit, exit 1 in CI (`CI=true`).
5. Pre-commit: in the root `vite.config.ts` `staged` block add `"native/{icon-generator.json,nsh.json,assets/icons/**}": "native/scripts/icon-generator.sh check --cwd native"` and `"web/src/lib/assets/open-pages.svg": "native/scripts/icon-generator.sh check --cwd native"` (the script ignores the file arguments `vp staged` appends). Commits that touch none of these pay nothing.
6. CI: in `.github/workflows/android.yml` (or the job that runs `nsh` checks) add `native/scripts/icon-generator.sh check --cwd native --format github` before packaging.
7. EasyQuran rule checks before landing: the lock holds SHA-256 of icon inputs/outputs, not Quran data; confirm `rust/backend/api/tests/quran_v1.rs` and `web catalogue-sha-guard.test.ts` scan only Quran/catalogue paths and do not match `native/assets/icons/icon-generator.lock.json` (`bun run test` in `web/`). `documentation/` is not touched. `bun run check` and `bun run lint` in `web/` still pass after step 3.
8. Expected warnings to decide on: `gap-android-notification` (EasyQuran has `capabilities.notifications` and `nsh-extra` `push`: real, keep visible), `gap-ios-appearances`, `gap-macos-liquid-glass`, `gap-windows-plate`, `gap-linux-sizes`, `gap-web-maskable` (owner may `ignore` the last five once read).

---

## 12. Open questions only CI (or the owner) can settle

| # | Question | Default until settled | Verification |
|---|---|---|---|
| Q1 | Does NSH 0.8.1 accept a path dependency that is only an `nsh.json` with TSX `exports` (no Cargo.toml)? Strings say yes ("neither nsh.json nor Cargo.toml"); a relative import outside the app is refused | option A, fallback B = generated copy (6.6) | the first master run after G4: `demo-check` + `demo (web)` + `demo (android)` green |
| Q2 | Does TSX-only `nsh package`, or `nsh test` in `demo-check`, need icons' Rust toolchain, wasm-bindgen or Linux packages (dbus, GTK/WebKit runtime)? | not installed | first `demo` matrix run; restore icons' exact step per failing target |
| Q3 | Exact APK entry names for the adaptive icon (obfuscated or not) | settled for 0.8.0: plain names (EasyQuran APK) | first master `demo (android)` log confirms 0.8.1 |
| Q4 | Does a 824 squircle `.icns` escape the macOS 26 plate? | assumed yes | later: `evidence.yml` (1.5) |
| Q5 | Is the continuous-corner curve (3.5) close enough to Apple's template for macOS 26's shape detection? | PaintCode constants | later: `evidence.yml` screenshots, or the owner computes the IoU against Apple Design Resources' macOS template; adjust + bump `GEOMETRY` if needed |
| Q6 | Which sizes NSH puts in the Windows `.ico` and whether the exe icon is ours | unchecked | later: `evidence.yml` (1.5) |
| Q7 | Which hicolor size directory NSH uses for a 512 PNG | 512 assumed | `inspect-package.sh linux` prints it on the first master run |
| Q8 | Is `"${homeDir}"` (or `"${homeDir}/"`) accepted as an fs grant, and does the grant package on android, ios-simulator and web? `pickFiles` is settled: its `PickedFile` has no path (NSH 0.8.0 d.ts), so the demo takes a directory path | `"${homeDir}"`; fallbacks in 6.2 | `nsh check` in `demo-check`, then the nine `demo` rows; the owner opens a project in the macOS build once |
| Q9 | Web manifest content NSH 0.8.1 emits (purpose, sizes) | `any`, 192/512 | `inspect-package.sh web` prints the manifest |
| Q10 | Does Bun 1.4.4 `--compile` support `bun-windows-arm64`? | settled: documented target, built | smoke on `windows-11-arm` |
| Q11 | Android launcher shapes look as the demo draws them | AOSP paths | later: `evidence.yml` (1.5) |
| Q12 | The web target has no `Fs`, so the demo's Open/Save stay hidden there | hidden on web | owner opens the Pages site after the first deploy |
| Q13 | Does iOS 26 Liquid Glass segment our flat mark-on-background well? | flat art, no effects | not settleable in CI without a signed device build; owner checks on a device after the next TestFlight of an adopting app |

---

## Audit 1 changes

Audit 1 (correctness; findings in `scratchpad/plan/audit-1.md`) changed:
- 4.11: `render` un-premultiplies resvg-wasm's `pixels` (tiny-skia's buffer is premultiplied); pixel test added.
- 3.5, 4.7: tint filter on an outer untransformed `<g>`, transform and V clip on an inner one (the filter region was in mark units and clipped some viewBoxes); viewBox fixtures added to 8.2.
- 6.6, Q1: a relative import outside the app is refused by NSH's bundler, so fallback B is now a generated copy of core with a diff gate; evidence for option A recorded.
- 3.4, 4.7, 5.5: macOS IoU reference mask from a pure-JS `rasterizePath`, so `check` stays renderer-free; `macos-full-bleed` (error) split from `macos-not-squircle` (warn).
- 4.7, 4.10, 8.2: per-copy `idPrefix` in preview scenes and the contact sheet; scenes carry no `<text>`.
- 2.3, 2.4, 5.5 D, 6.4: Android default size 0.64 (a full-box square logo stays in the safe circle); `android-mark-small` uses the painted box against 36 dp; EasyQuran's 0.8116 checked against its real foreground.
- 5.5: C rules on unmanaged platforms are warnings except hard failures; `linux-size` split into `linux-too-large` / `linux-small`; `nsh-icon-android-no-monochrome` added; alpha thresholds for monochrome, tint and `ios-prerounded`.
- 2.1: `out` must stay inside nsh.json's directory.
- 3.1, 4.11, 4.12: fast-png 8.0.0 (not 4.11), palette expansion, `*.wasm` declaration; resvg-wasm 2.6.2.
- 3.4: opaque underlay for ios, web and the android background.
- 3.6, 5.4: `ignore` left out of `inputs`; `stale-inputs` names defaults as a cause; `monoReach` mapping stated.
- 4.1, 6.1, 6.2, 7.1: core limited to ES2023 lib (NSH's tsconfig); QuickJS has no WebAssembly, stated; preview fidelity reworded (NSH's usvg 0.48 vs resvg-wasm); `marks.ts` type-only imports.
- 6.5: `predictSafeZone: true` in the demo; `fs/promises` and NSH's `readFile` size cap.
- 9.1, 9.3, Q10, WP4, WP6: `bun-windows-arm64` built and smoke-tested (6 binaries); darwin signing fallback; preview upload guarded until the demo exists.
- 9.2, Q3: Android entry names settled for 0.8.0; Linux `Icon=` is a name.
- Q2, Q8: `demo-check` included in Q2; `${homeDir}` is a known NSH placeholder.
- 11: `rust/backend/api/tests/quran_v1.rs` path.

## Audit 2 changes

Audit 2 (implementability, scope, operations; findings in `scratchpad/plan/audit-2.md`) changed:
- 1.5 (new): the "later" list. Cut from v0.1.0: `preview` command and `contactSheet`, `check --strict` / `output-render-mismatch`, `--format json`, `--quiet`, colour, `init --trim`, `image` backgrounds, `monochrome.source`/`viewBox`, `platforms.macos.shadow`, golden tests, `evidence.yml`, the demo's web Download, five scenes, the `.icns` corner-pixel and Windows exe-icon checks. 2.2, 2.3, 3.1, 3.3-3.6, 4.1, 4.3, 4.7, 5.1, 5.3-5.6, 7.1-7.4, 8.1-8.7, 9.1, 9.2, 9.7, 11, Q4/Q5/Q6/Q11 follow.
- 3.4: the opaque underlay is gone (no image backgrounds, colours have no alpha); `encodePng` still asserts opacity.
- 4.3, 4.7, 4.9, 4.11: defined `Lock`, `DecodedPng` (with `hasTrns`), the error classes, `WORST_CASE_METRICS`; `Image` is always RGBA; `pixelRules(target: PixelTarget, png)` carries `managed`, placement and metrics; `loadAssets`/`measureMark` are async.
- 4.10, 6.3: `SCENE_IDS` const (19 scenes) with `section`; `preview.ts` belongs to package B.
- 5.3: `check` takes analytic metrics from the lock and skips analytic rules without one.
- 5.5 E: `gap-android-notification` reads `dependencies.<name>.features`.
- 6.1: the NSH primitives each scene and control uses, with where they are proven.
- 6.2, 6.5, Q8: `pickFiles` gives no path (NSH 0.8.0 `PickedFile`), so Open takes a directory path; `picker` and `webview` capabilities dropped; `fs` grant fallbacks; missing signals defined; presets carry metrics.
- 6.2, 8.1: `marks.ts` has no imports (a type-only import still breaks `cli/`'s `tsc`); demo-mirror and preview tests are B's files.
- 6.4, 8.6: numeric size `Input`s (`size-<platform>`) for exact values and deterministic tests.
- 8.1: `rules.test.ts` limited to rules whose condition is more than a comparison.
- 9.1: staged landing instead of `hashFiles` guards; no secrets needed.
- 9.4, 9.6: `GH_TOKEN` on the release plan step (`release.sh` now calls `gh`).
- 9.5: the publish job verifies the uploaded Linux binary and its `.sha256`.
- 10: rewritten as packages A (core + CLI), B (demo), C (CI/CD, docs, scripts, release) with gates G0-G5, a file-ownership table, the A→B demo API, the A→C and B→C interfaces, and acceptance per package. Old WP5 (evidence) is later; old WP6 (release) is C's G5.
