# Decisions

Each entry says what was chosen and why.

## A CLI and a demo app, no Rust crate and no nshm library

Everything the tool does happens before `nsh package`: it writes PNGs and one field of `nsh.json`. Nothing runs inside an app, so there is no runtime library to ship. Rendering is SVG composed in TypeScript and rasterised by resvg compiled to wasm, so there is no Rust to build either. The demo is an NSH app because the point is to see the icon the way each platform draws it, on every platform NSH targets.

## Rendering with `@resvg/resvg-wasm`

The same SVG gives the same pixels on every OS, so one set of committed outputs is the reference everywhere (CI regenerates them on six OS/arch pairs and compares bytes). There is no native addon, so one Linux runner cross-compiles every binary with `bun build --compile`. `sharp` and `@resvg/resvg-js` ship a `.node` file per platform and would need a build per target. Pinned: `@resvg/resvg-wasm` 2.6.2 and `fast-png` 8.0.0, exact versions. resvg-wasm has no system fonts, so a source with `<text>` is refused; outline the text first.

## Release binaries, no npm in v0.1.0

A consumer's CI downloads one file, checks its `.sha256` and runs it: no Node, Bun or `node_modules`. Six targets: macOS, Linux and Windows on x64 and arm64. An npm package can come later without changing the CLI.

## One 1024 PNG per key, 512 for Linux

NSH resizes from what it is given (432 px for Android xxxhdpi, 512 for the web manifest, 1024 for iOS, the `.icns`, the MSIX logos and the `.ico`), so one size it only ever scales down from is enough. Flatpak refuses hicolor icons above 512, so Linux gets 512.

## Separate iOS and macOS files

iOS needs an opaque full-bleed square: it masks the icon itself, and the App Store rejects any alpha channel (ITMS-90717). macOS draws the PNG as given, so it needs the squircle on transparency, and macOS 26 puts anything else on a grey plate. One file cannot be both, and `check` fails an `nsh.json` that points both keys at one path.

## Android always gets adaptive layers

NSH's minSdk is 26, so every device it supports uses adaptive icons, and a plain PNG gets the 192 px legacy icon that launchers draw shrunk on a white circle. The tool always writes the layers object, including a monochrome layer for Android 13+ themed icons, and `check` fails the string form.

## Sizes are numbers, not fitted to the mark

The mark's size is a number in the config, per platform if needed. A fit computed from the mark's rendered shape would move when the artwork changes and could not be read in a diff. `check` measures instead: when a size puts the mark outside a safe zone, it says so and gives the largest size that passes.

## A lock file, and `GEOMETRY` instead of the tool version

`<out>/icon-generator.lock.json` holds a SHA-256 of the config with defaults applied plus the source bytes, the mark's measured reach and box, and a SHA-256 per output. `check` compares those, so it needs no renderer and runs in well under a second. These hashes cover the tool's own inputs and outputs, not anything NSH reads. `GEOMETRY` is an integer bumped by any change that alters the composed SVGs; a release that changes no pixels leaves every lock valid.

## CI compares regenerated outputs byte for byte

`check` trusts the lock. CI adds the stronger test: it runs `generate` on the demo and fails on `git diff`, and the binary smoke test regenerates the fixture app on six OS/arch pairs and `diff -r`s it. resvg-wasm and fast-png contain no OS-dependent code, so any difference is a bug; a renderer bump regenerates the committed outputs in one commit.

## NSH 0.8 gaps are warnings, ignorable by id

Six things NSH 0.8 cannot take (notification icon, iOS appearances, macOS Liquid Glass, the Windows plate, Linux sizes, web maskable) cannot be fixed in an app. Five hold for every NSH 0.8 app; the notification icon matters only to apps that enable notifications, so it warns only then. They are warnings so the owner reads them once, and `ignore` silences each by id. Errors cannot be ignored.

## Extensionless imports and `moduleResolution: bundler`

`cli/src/core` is imported by Bun and by NSH's bundler. Both resolve relative extensionless specifiers. NSH resolving `.ts` specifiers is untested, so core avoids them, and `cli/tsconfig.json` uses `module: preserve` with `moduleResolution: bundler`, and `lib: ["ES2023"]` to match the tsconfig NSH generates. NSH runs the demo on QuickJS, which has no `WebAssembly`, so core never touches `io/`.

## How the demo imports core

Option A, confirmed by CI on NSH 0.8.1 (https://github.com/SuperNSH/icon-generator/actions/runs/48008350781): `nsh check`, `nsh build`, `nsh test` and `nsh package` for all nine targets accept the path dependency. The repository root has an `nsh.json` that exports `cli/src/core/index.ts` as `supernsh-icon-generator/core`, and the demo depends on it by path (`"path": "../.."`). A path dependency with only `nsh.json` and no `Cargo.toml` has no precedent in the org; NSH's own message ("neither nsh.json nor Cargo.toml") says either is enough. A plain relative import of `../../cli/src/core` is not possible: NSH's bundler refuses imports outside the app directory. The fallback, if a later NSH refuses it, is a generated copy of core in `examples/demo/src/core/` with a CI diff gate.

## The demo's file system grant is `${homeDir}`

The demo opens a project by its directory path and saves its `icon-generator.json`. The project can be anywhere in the user's home, so the grant is the home directory. The demo writes only the opened config: PNGs, the lock and `nsh.json` are written by `generate`, so they never disagree. NSH 0.8.1 accepts `${homeDir}` and packages it on all nine targets, Android, the iOS simulator and the web included (https://github.com/SuperNSH/icon-generator/actions/runs/48008350781).

## The continuous-corner curve

Squircles (macOS bodies, iOS preview masks, `squircle` shapes) use three cubic Béziers per corner with the offsets of the widely used reconstruction of UIKit's continuous corners (PaintCode), radius 0.225 of the body. Apple does not publish the curve. Whether it is close enough for macOS 26's shape detection is not checked yet; that needs against the Apple Design Resources macOS template or screenshots on macOS 26; a corrected curve would bump `GEOMETRY`.

## Interactive mode in the same binary

One CLI: no command in a terminal (or `-i`) opens the editor, and the commands keep their flags, output and exit codes for scripts and CI. The choice is made by testing stdin and stdout for a terminal before anything reads stdin, so a CI job that runs the binary with no command still gets the usage and exit 2 at once. The editor is loaded with a dynamic import, so the flag path does not evaluate it.

## Hand-rolled terminal code, no TUI library

The binaries must keep cross-compiling from one Linux runner with no native code. ink (React and yoga, 25 packages) redraws line by line and has no place for an image; @clack/prompts is a wizard, not an editor; terminal-kit is 4 MB with 8 dependencies and no kitty or iTerm2 support; blessed reads terminfo files at run time, which `--compile` does not embed, and is unmaintained; OpenTUI loads a Zig library through `bun:ffi`, the one thing that could break the six-target build. The editor needs a fixed layout, a cell buffer with a diff, a key parser and two image encoders, each a small pure function with tests. Bun provides raw mode and VT output on every OS, and `Bun.Terminal` gives the tests a PTY.

## Images: kitty, iTerm2, half-blocks (sixel later)

Kitty graphics where the terminal answers its query, iTerm2 inline images where `TERM_PROGRAM` names iTerm2 or WezTerm, half-block characters everywhere else. Sixel would serve Windows Terminal, foot and mlterm, but needs a cell-size probe, a palette encoder and three more terminals to check by hand; those terminals get half-blocks until then.

## Edit operations in core, shared with the demo

The demo's tweaker and the editor make the same config edits (managed, overrides, background kinds, stops, ignore), so they live in `core/edit.ts` and both call them; `draftRules` is the rules both show while editing. Save runs `generate`'s `run()` with a capturing output: no second copy of what `generate` writes, and no subprocess.

## Interactive mode searches for the app; commands do not

A person starting the editor somewhere in a repository wants the nearest app, so it walks up to `nsh.json` or lists the apps below. The commands stay exact (`--cwd` or the current directory), because a search in a monorepo could pick the wrong app in CI. The editor prints the equivalent `--cwd` command so the flag path is easy to learn.

## Not in 0.2.0

Not built and not stubbed: no flag, type member or file exists for them until they are picked up.

- CLI: a `preview` command; `check --strict` (re-render and compare pixels); `--format json`, `--quiet`, coloured output from the commands; `init --trim`.
- Interactive mode: mouse input; Ctrl+Z suspend; reloading the source when the file changes; editing `viewBox`, `out` and `nshJson`; editing a per-platform background or mark colour, or typing an accent; image passthrough in tmux and screen; kitty Unicode placeholders; sixel; colour themes; a wider layout with a problems panel, or a zoomed preview.
- Config: `image` backgrounds; a separate monochrome source; `platforms.macos.shadow`.
- CI: launcher screenshots on macOS 26, Windows and Android, which would settle the open items in `docs/platforms.md` (the macOS 26 plate, the squircle curve, the Windows `.ico` sizes).
- Demo: a web Download button; scenes for small iOS sizes, the Windows title bar and Explorer, a Linux app grid and an iOS home-screen web app.
- Distribution: npm.
