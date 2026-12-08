# icon-generator.json

The config lives next to the app's `nsh.json`, one per app. `supernsh-icon-generator` reads `<cwd>/icon-generator.json`, where `<cwd>` is `--cwd` or the current directory, or the file `--config` names. It does not search parent directories (the commands; interactive mode does, see [interactive.md](interactive.md)).

It is strict JSON. Unknown keys are errors, with a "did you mean" when the key is close to a known one. Every error names its key as a dotted path, the value and the allowed range, and `generate` and `check` list all of them at once (exit 2). `init` and the demo's Save write the file in one canonical form: keys in the order below, 2-space indent, colours as lowercase `#rrggbb`, and any value equal to what it would inherit left out.

## Paths

Every path is relative to the config file and written with `/`. Absolute paths are refused. `..` is allowed for the source (EasyQuran's mark lives in `../web/`), but `out` must stay inside the directory of `nsh.json`: NSH resolves icon paths from there and its bundler keeps an app inside its own directory.

## Keys

| Key | Required | Default | Value |
|---|---|---|---|
| `version` | yes | | `1` |
| `source` | yes | | The mark: an `.svg` or `.png` file. |
| `viewBox` | no | the SVG's `viewBox`, or the PNG's pixel box | `[x, y, width, height]` in the source's own units. Crops the source; width and height above 0. |
| `background` | yes | | A colour or a gradient (below). |
| `mark` | no | | `{ color, size, offset }` for every platform at once. |
| `out` | no | `"assets/icons"` | Where the files and the lock go. |
| `nshJson` | no | `"nsh.json"` | The app's `nsh.json`. |
| `ignore` | no | `[]` | Warning ids to silence. An error id is refused. |
| `platforms` | no | every platform, with its defaults | Per platform overrides, or `false` (below). |

### Colours

`"#rgb"` or `"#rrggbb"`, any case. No alpha: iOS, web and the Android background must be opaque.

### `background`

- A colour: `"#315bd6"`.
- Linear gradient: `{ "type": "linear", "angle": 135, "stops": ["#315bd6", "#0b1f5c"] }`. `angle` is in CSS degrees, -360..360, default 180 (top to bottom); 90 runs left to right.
- Radial gradient: `{ "type": "radial", "center": [0.5, 0.35], "radius": 0.9, "stops": [...] }`. `center` is a fraction of the icon body on each axis, 0..1, default `[0.5, 0.5]`. `radius` is a fraction of the body side, 0.05..3, default 0.75.
- `stops`: at least 2. A bare colour is spread evenly; `{ "color": "#ffffff", "at": 0.3 }` places a stop at 0..1.

The gradient is laid out over the icon body, not the whole canvas, so it lines up with the shape you see; on Android the body for the background layer is the whole 108 dp layer, because launchers move it under the mask. On Android a solid colour goes into `nsh.json` as the string; a gradient becomes `android/background.png`.

### `mark` and placement

| Key | Range | Meaning |
|---|---|---|
| `color` | colour, or `"original"` | A colour paints every visible pixel of the mark in it, keeping the alpha; this works for fills, strokes, gradients and PNG marks. `"original"` keeps the source's own paints. Default `"#ffffff"`. |
| `size` | 0.2..1 | The side of the mark's box as a fraction of the icon body. The longer side of the source's `viewBox` fills the box. |
| `offset` | each -0.25..0.25 | `[x, y]` shift of the box centre, as a fraction of the body side. Default `[0, 0]`. |

The body is the square the mark is sized against: the part of the icon you see as its tile. Padding on each side is `(1 - size) / 2` of the body.

### `platforms`

Keys: `android`, `ios`, `macos`, `windows`, `linux`, `web`. Each is an object or `false`.

Every platform takes `size`, `offset`, `background` and `color`. `windows` and `linux` also take:

| Key | Range | Meaning |
|---|---|---|
| `shape` | `squircle` `rounded` `circle` `square` `none` | The body drawn on transparency. `squircle` is the continuous-corner rectangle macOS uses; `square` fills the inset square; `none` draws no body, only the mark, sized against the inset square. |
| `inset` | 0..0.2 | The transparent gap around the body on each side, as a fraction of the canvas. |
| `radius` | 0..0.5 | Corner radius as a fraction of the body side. Used by `rounded` only. |

`false` means the platform is not managed here: nothing is written for it, its key in `nsh.json` is left as it is (or absent), and `check` and `generate` run only the `nsh.json` rules and the file rules on whatever file that key names. A file generate wrote earlier stays while that key still names it; once the key points elsewhere, the next `generate` removes it. Use it when a platform's icon is drawn by hand.

### Precedence

For `size`, `offset`, `color` and `background`: `platforms.<p>.<key>`, then `mark.<key>` (or the top-level `background`), then the platform default. So `mark.size` sets every platform at once and a platform entry overrides it.

## Platform defaults

| Platform | Canvas | Body | Default `size` | Shape |
|---|---|---|---|---|
| `android` | 1024 (108 dp) | the 72 dp viewport, 682.67 px | 0.64 | layers, no shape |
| `ios` | 1024 | the whole canvas | 0.62 | full-bleed square, opaque |
| `macos` | 1024 | 824, centred | 0.62 | squircle, fixed |
| `windows` | 1024 | inset 0.0625 (896) | 0.70 | `rounded`, radius 0.08 |
| `linux` | 512 | inset 50/512 (412) | 0.62 | `squircle` |
| `web` | 1024 | the whole canvas | 0.56 | full-bleed square, opaque |

Android's 0.64 keeps a square logo (whose corners reach `sqrt(2)` of its half side) inside the 66 dp circle no launcher mask cuts. Web's 0.56 keeps the same logo inside the 40% circle a maskable icon must fit. `docs/platforms.md` has the reasoning per platform.

Sizes are numbers, not fitted to the mark's shape. When a size breaks a rule, `check` says so and gives the largest size that passes (for Android, `s_max`).

## `ignore`

Takes warning ids, such as the `gap-*` warnings once you have read them (five fire for every NSH 0.8 app, plus `gap-android-notification` when nsh.json enables notifications). Errors cannot be ignored. `ignore` changes no output, so editing it does not make the icons stale.

## Examples

Solid background, defaults everywhere (what `init --source logo.svg --background "#315bd6"` writes):

```json
{
  "version": 1,
  "source": "logo.svg",
  "background": "#315bd6"
}
```

Linear gradient and a black mark:

```json
{
  "version": 1,
  "source": "logo.svg",
  "background": { "type": "linear", "angle": 135, "stops": ["#ffd84d", "#ff8a00"] },
  "mark": { "color": "#000000" }
}
```

Per-platform overrides: EasyQuran's mark at its current Android size, the Windows icon as a bare mark, and the gap warnings read and silenced:

```json
{
  "version": 1,
  "source": "../web/src/lib/assets/open-pages.svg",
  "background": "#315bd6",
  "ignore": ["gap-ios-appearances", "gap-macos-liquid-glass", "gap-windows-plate", "gap-linux-sizes", "gap-web-maskable"],
  "platforms": {
    "android": { "size": 0.8116 },
    "windows": { "shape": "none", "color": "#315bd6", "size": 0.9 }
  }
}
```

0.8116 is EasyQuran's existing 554/1024 mark box on the 108 dp canvas, measured against the 72 dp body (554 / 682.67).

An unmanaged platform: a hand-drawn macOS icon stays as `nsh.json` names it, and the web icon keeps the source's colours on white:

```json
{
  "version": 1,
  "source": "logo.svg",
  "background": "#0f172a",
  "platforms": {
    "macos": false,
    "web": { "background": "#ffffff", "color": "original" }
  }
}
```
