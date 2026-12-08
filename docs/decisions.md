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

Default until the first CI run settles it (Q1 in the plan): option A. The repository root has an `nsh.json` that exports `cli/src/core/index.ts` as `supernsh-icon-generator/core`, and the demo depends on it by path (`"path": "../.."`). A path dependency with only `nsh.json` and no `Cargo.toml` has no precedent in the org; NSH's own message ("neither nsh.json nor Cargo.toml") says either is enough. A plain relative import of `../../cli/src/core` is not possible: NSH's bundler refuses imports outside the app directory. If option A fails `nsh check`, `nsh build` or `nsh package --target web`, the fallback is a generated copy of core in `examples/demo/src/core/` written by `scripts/sync-demo-core.sh`, with a CI diff gate. Record the outcome here.

## The demo's file system grant is `${homeDir}`

The demo opens a project by its directory path and saves its `icon-generator.json`. The project can be anywhere in the user's home, so the grant is the home directory. The demo writes only the opened config: PNGs, the lock and `nsh.json` are written by `generate`, so they never disagree. Default until CI settles it (Q8): whether NSH 0.8.1 accepts `${homeDir}` as a grant and packages it on Android, the iOS simulator and the web. Record the outcome here.

## The continuous-corner curve

Squircles (macOS bodies, iOS preview masks, `squircle` shapes) use three cubic Béziers per corner with the offsets of the widely used reconstruction of UIKit's continuous corners (PaintCode), radius 0.225 of the body. Apple does not publish the curve. Whether it is close enough for macOS 26's shape detection (Q5) is checked later, against the Apple Design Resources macOS template or screenshots on macOS 26; a corrected curve would bump `GEOMETRY`.
