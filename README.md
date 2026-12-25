# icon-generator

`supernsh-icon-generator` makes the app icons of a [Native Shell](https://nsh.dev) app from one source: a mark (SVG, or a PNG), a background colour or gradient, and a few sizes. It writes a PNG for each platform NSH packages for (Android adaptive layers, iOS, macOS, Windows, Linux, web), each with that platform's shape, padding and transparency rules applied, and points the `"icon"` field of the app's `nsh.json` at them. `check` fails in pre-commit or CI when those files are missing, stale, edited by hand or break a platform rule. It works with NSH 0.10 as it is: it writes files and the `"icon"` field, nothing else.

## Install

Download the binary for your machine:

| Platform | Binary | Checksum |
|---|---|---|
| macOS (Apple silicon) | [supernsh-icon-generator-darwin-arm64](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-darwin-arm64) | [.sha256](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-darwin-arm64.sha256) |
| macOS (Intel) | [supernsh-icon-generator-darwin-x64](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-darwin-x64) | [.sha256](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-darwin-x64.sha256) |
| Linux x64 | [supernsh-icon-generator-linux-x64](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64) | [.sha256](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64.sha256) |
| Linux arm64 | [supernsh-icon-generator-linux-arm64](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-arm64) | [.sha256](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-arm64.sha256) |
| Windows x64 | [supernsh-icon-generator-windows-x64.exe](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-windows-x64.exe) | [.sha256](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-windows-x64.exe.sha256) |
| Windows arm64 | [supernsh-icon-generator-windows-arm64.exe](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-windows-arm64.exe) | [.sha256](https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-windows-arm64.exe.sha256) |

```sh
curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64
curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64.sha256
sha256sum -c supernsh-icon-generator-linux-x64.sha256   # macOS: shasum -a 256 -c
chmod +x supernsh-icon-generator-linux-x64
```

On macOS the binary is not signed or notarized; a browser download is quarantined, so clear that first: `xattr -d com.apple.quarantine supernsh-icon-generator-darwin-arm64`. `curl` does not quarantine.

From a checkout instead, with [Bun](https://bun.sh): `(cd cli && bun install)`, then `bun cli/src/cli.ts <command>`.

## Use

Run these in the app's directory, next to `nsh.json`, or pass `--cwd <app dir>`.

```sh
supernsh-icon-generator init --source logo.svg --background "#315bd6"   # writes icon-generator.json
supernsh-icon-generator generate                                         # writes assets/icons/** and nsh.json "icon"
supernsh-icon-generator check                                            # exit 1 on errors; never writes
```

Commit `icon-generator.json`, `assets/icons/` (with its `icon-generator.lock.json`) and `nsh.json` together. `generate` writes only files whose bytes change, so a second run prints `unchanged` for each.

`check` reads no wasm, needs neither NSH nor the network, and runs in well under a second. Exit codes: 0 fine (warnings allowed unless `--deny-warnings`), 1 problems found, 2 could not run (bad config, unreadable `nsh.json`, refused source).

As a pre-commit hook (`.git/hooks/pre-commit`, or your hook runner's equivalent):

```sh
supernsh-icon-generator check --cwd app
```

### Interactive mode

Run `supernsh-icon-generator` with no command in a terminal, in the app directory or anywhere above it in a repository of apps. It finds `nsh.json` (or lists the apps below), opens `icon-generator.json` (or starts a new one) and shows the settings next to a preview of the icon the way each platform draws it, with the rules' problems updating as you edit. Save (`s` or Ctrl+S) writes the config and runs `generate`, the same code as the command. Keys: Tab and the arrows move and change values, `[` and `]` switch scenes, `p` lists the problems, `q` quits, `?` shows the rest. Pictures use the kitty graphics protocol (kitty, Ghostty) or iTerm2 inline images (iTerm2, WezTerm), and half-block characters elsewhere; `--graphics auto|kitty|iterm2|blocks` overrides the choice. Without a terminal nothing changes: no command prints the usage and exits 2. Details in [docs/interactive.md](docs/interactive.md).

In GitHub Actions, `--format github` turns each problem into an annotation on the file:

```yaml
- name: App icons are current
  run: |
    curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64
    curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64.sha256
    sha256sum -c supernsh-icon-generator-linux-x64.sha256
    chmod +x supernsh-icon-generator-linux-x64
    ./supernsh-icon-generator-linux-x64 check --cwd app --format github
```

## What it writes

Under `assets/icons/` (the config's `out`):

| File | Size | Used for |
|---|---|---|
| `android/foreground.png` | 1024, transparent | the mark inside the 66 dp circle no launcher mask cuts |
| `android/monochrome.png` | 1024, transparent | Android 13+ themed icons |
| `android/background.png` | 1024, opaque | gradients only; a solid colour goes into `nsh.json` as `"#rrggbb"` |
| `ios.png` | 1024, no alpha channel | iOS and iPadOS; the App Store rejects any alpha channel |
| `macos.png` | 1024, transparent corners | an 824 px squircle, which macOS 26 shows without a grey plate |
| `windows.png` | 1024, transparent corners | exe, installer and MSIX logos |
| `linux.png` | 512, transparent corners | Flatpak refuses larger icons |
| `web.png` | 1024, opaque | favicon, apple-touch-icon and manifest icons |
| `icon-generator.lock.json` | | hashes `check` compares; not read by NSH |

and in `nsh.json`:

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

Only the `"icon"` value changes; the rest of `nsh.json` stays byte for byte, indentation and line endings included. A one-PNG `"icon"` string is replaced by the object: with a string, Android 8+ shows the icon shrunk on a white circle.

## What NSH 0.8 cannot take

Only an NSH change can fix these. `check` warns about five of them for every app, and about the notification icon only when nsh.json enables notifications; `"ignore"` silences each by id once read.

| Warning | What users see |
|---|---|
| `gap-android-notification` | Android's status bar shows the launcher icon's silhouette, a filled shape: NSH has no notification icon setting. |
| `gap-ios-appearances` | iOS makes the dark, tinted and clear icons itself from the one 1024 icon. |
| `gap-macos-liquid-glass` | macOS 26 gets a flat `.icns`, not Icon Composer layers, so no Liquid Glass. |
| `gap-windows-plate` | The taskbar and Start draw the icon smaller on an accent-coloured plate: no unplated assets. |
| `gap-linux-sizes` | Linux gets one 512 icon; desktops scale it for 16 to 48 px. |
| `gap-web-maskable` | The manifest lists the icon without `"purpose"`, so Android installs may put it on a white circle. |

`docs/platforms.md` has what NSH does with each file, with the evidence.

## Config

`icon-generator.json`, next to `nsh.json`. Every key, default and range is in [docs/config.md](docs/config.md). EasyQuran's, which keeps its existing Android mark size:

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

## Try the demo

The demo in `examples/demo` is an NSH app that shows one icon config the way each platform draws it: Android launcher masks and themed icons, the iOS and iPad home screen with dark and tinted looks, the macOS 15 and 26 docks, the Windows taskbar and Start, a Linux dash, browser tabs and installs, and notifications. It runs the same rules as `check` while you move the size, offset, colour and background controls, and copies the config, or on desktop saves it into an app directory you open. Its own icons come from this CLI.

Open it on the web at https://supernsh.github.io/icon-generator/, or download a build of the latest `master`:

| Platform | Download |
|---|---|
| macOS (Apple silicon) | [icon-generator-demo-macos-arm64.zip](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-macos-arm64.zip) |
| macOS (Intel) | [icon-generator-demo-macos-x86_64.zip](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-macos-x86_64.zip) |
| Linux x86_64 | [icon-generator-demo-linux-x86_64.tar.gz](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-linux-x86_64.tar.gz) |
| Linux arm64 | [icon-generator-demo-linux-arm64.tar.gz](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-linux-arm64.tar.gz) |
| Windows x86_64 | [icon-generator-demo-windows-x86_64.zip](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-windows-x86_64.zip) |
| Windows arm64 | [icon-generator-demo-windows-arm64.zip](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-windows-arm64.zip) |
| iOS simulator | [icon-generator-demo-ios-simulator.zip](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-ios-simulator.zip) |
| Android (arm64) | [icon-generator-demo-android.apk](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-android.apk) |
| Web (static site) | [icon-generator-demo-web.tar.gz](https://github.com/SuperNSH/icon-generator/releases/latest/download/icon-generator-demo-web.tar.gz) |

- **macOS:** the app is signed ad hoc, not notarized, and needs macOS 14 or later. macOS quarantines what a browser downloads, so clear that before opening it: `xattr -dr com.apple.quarantine <the unzipped .app>`.
- **iOS simulator:** an arm64 simulator build, so it needs Xcode with an iOS simulator runtime on an Apple silicon Mac. Unzip it and install it on a booted simulator with `xcrun simctl install booted <the unzipped .app>`, or drag the `.app` onto the simulator window.

## What CI does

GitHub Actions does all building and testing. It type-checks, lints and tests the CLI under Bun; compiles the six binaries and, on each OS/arch, runs `check` on a fixture app and regenerates it byte for byte, then drives interactive mode in a pseudo-terminal (save with and without an edit, resizes, restoring the terminal) and compares what it saved with what `generate` writes; runs `check` on the demo, regenerates its icons and fails on any diff, then runs `nsh check`, `nsh build` and `nsh test` on it. On `master` it packages the demo for the nine targets above, checks in each package that NSH wired in the generated icon (`scripts/inspect-package.sh`), replaces the `latest` release with those builds and deploys the web build to GitHub Pages. The macOS and iOS simulator builds are added when their jobs finish; until then the release keeps the previous ones. A `## [X.Y.Z]` entry in `CHANGELOG.md` releases `vX.Y.Z` with the binaries attached.

## Docs

- [docs/config.md](docs/config.md): `icon-generator.json`.
- [docs/interactive.md](docs/interactive.md): interactive mode, its keys and what Save runs.
- [docs/platforms.md](docs/platforms.md): each platform's files, what NSH 0.8 does with them, and the gaps.
- [docs/decisions.md](docs/decisions.md): why it works this way.

## License

MIT.
