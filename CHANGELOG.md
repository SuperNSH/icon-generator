# Changelog

## [Unreleased]

## [0.1.0] - 2026-12-08

### Added

- `supernsh-icon-generator init` writes `icon-generator.json` next to an app's `nsh.json`.
- `generate` renders every icon NSH 0.8 reads from one SVG mark and a background colour or gradient: Android adaptive layers (foreground, background, monochrome), a full-bleed opaque iOS icon, a macOS squircle on a transparent canvas, Windows, Linux and web icons. It writes the `icon` object of `nsh.json` and leaves the rest of the file as it was.
- `check` fails on the Android white-plate setup (one PNG for Android), an iOS icon with an alpha channel, a full-bleed macOS icon, marks outside a platform's safe zone and outputs that no longer match their config or source. It warns about what NSH 0.8 cannot express yet (Android notification icon, iOS dark and tinted icons, Windows unplated assets, Linux sizes, maskable web icons). `--deny-warnings` and `--format github` are for CI.
- Standalone binaries for macOS, Linux and Windows on x64 and arm64, each with a `.sha256`.
- A demo app that previews the icon the way each platform draws it and tweaks the config live, on the web and as downloads for every NSH target.
