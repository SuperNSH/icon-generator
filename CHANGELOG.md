# Changelog

## [0.6.0] - 2026-12-27

- Require NSH 0.11.1.

## [0.5.0] - 2026-12-24

- Require NSH 0.11.0.

## [0.4.0] - 2026-12-18

- Require NSH 0.10.0.

## [0.3.0] - 2026-12-09

- Require NSH 0.9.
- CI run [48413029551](https://github.com/SuperNSH/icon-generator/actions/runs/48413029551) on the release commit was green on every job.

## [0.2.0] - 2026-12-08

### Added

- Interactive mode: run `supernsh-icon-generator` with no command in a terminal, or with `-i`, to edit `icon-generator.json` with a live preview of every platform's scenes, the rules' results as you edit, and Save, which writes the config and runs `generate`. It finds the app by walking up to the nearest `nsh.json`, or offers the apps below. Pictures use the kitty graphics protocol or iTerm2 inline images where the terminal has one, and half-block characters otherwise; `--graphics` overrides the choice. Without a terminal, nothing changes: no command prints the usage and exits 2.

## [0.1.0] - 2026-12-08

### Added

- `supernsh-icon-generator init` writes `icon-generator.json` next to an app's `nsh.json`.
- `generate` renders every icon NSH 0.8 reads from one SVG mark and a background colour or gradient: Android adaptive layers (foreground, background, monochrome), a full-bleed opaque iOS icon, a macOS squircle on a transparent canvas, Windows, Linux and web icons. It writes the `icon` object of `nsh.json` and leaves the rest of the file as it was.
- `check` fails on the Android white-plate setup (one PNG for Android), an iOS icon with an alpha channel, a full-bleed macOS icon, marks outside a platform's safe zone and outputs that no longer match their config or source. It warns about what NSH 0.8 cannot express yet (Android notification icon, iOS dark and tinted icons, Windows unplated assets, Linux sizes, maskable web icons). `--deny-warnings` and `--format github` are for CI.
- Standalone binaries for macOS, Linux and Windows on x64 and arm64, each with a `.sha256`.
- A demo app that previews the icon the way each platform draws it and tweaks the config live, on the web and as downloads for every NSH target.
