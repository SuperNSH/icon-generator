---
title: Overview & Installation
summary: Make and check the app icons of a Native Shell app from one mark and a background.
---

## Why icon-generator

`supernsh-icon-generator` is a command line tool. You give it a mark (SVG or PNG) and a background colour or gradient. It writes a PNG for Android, iOS, macOS, Windows, Linux and web, each shaped and padded for that platform, and points the `"icon"` field of `nsh.json` at them. `check` fails when those files are missing, stale, edited by hand or break a platform rule.

There is no Rust crate and nothing to add to your app. It writes files and the `"icon"` field only.

## Installation

Download the binary for your machine. This picks the file on macOS and Linux:

```bash
curl -fsSLo supernsh-icon-generator https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-$(uname -s | tr A-Z a-z)-$(uname -m | sed -e s/x86_64/x64/ -e s/aarch64/arm64/) && chmod +x supernsh-icon-generator
./supernsh-icon-generator --help
```

Move it onto your `PATH` to run it as `supernsh-icon-generator`. Builds exist for macOS, Linux and Windows on x64 and arm64. To verify the checksum, for Linux x64:

```bash
curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64
curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64.sha256
sha256sum -c supernsh-icon-generator-linux-x64.sha256
chmod +x supernsh-icon-generator-linux-x64
sudo install supernsh-icon-generator-linux-x64 /usr/local/bin/supernsh-icon-generator
```

The other file names are `darwin-arm64`, `darwin-x64`, `linux-arm64`, `windows-x64.exe` and `windows-arm64.exe`. All downloads are listed in the [README](https://github.com/SuperNSH/icon-generator/blob/master/README.md). The macOS binary is not signed or notarized, so a browser download needs `xattr -d com.apple.quarantine <file>`.

Or run it from a checkout with [Bun](https://bun.sh):

```bash
git clone https://github.com/SuperNSH/icon-generator
cd icon-generator/cli
bun install
bun src/cli.ts --help
```

## Quick start

Run these next to `nsh.json`, or pass `--cwd <app dir>`.

```bash
supernsh-icon-generator init --source logo.svg --background "#315bd6"
supernsh-icon-generator generate
supernsh-icon-generator check
```

Commit `icon-generator.json`, `assets/icons/` with its lock file, and `nsh.json` together.

## What it writes

| File under `assets/icons/` | Size | Notes |
| --- | --- | --- |
| `android/foreground.png` | 1024 | Transparent adaptive layer |
| `android/monochrome.png` | 1024 | Themed icons |
| `android/background.png` | 1024 | Gradients only. A solid colour goes into `nsh.json` |
| `ios.png` | 1024 | No alpha channel |
| `macos.png` | 1024 | Squircle on transparency |
| `windows.png` | 1024 | Rounded shape on transparency |
| `linux.png` | 512 | Squircle on transparency |
| `web.png` | 1024 | Opaque |

## Limits

- Each platform gets one image per file above. There is no `favicon.ico`, maskable web icon, Windows unplated set, multi-size Linux set, iOS dark or tinted icon, macOS Liquid Glass icon or Android notification icon.
- `check` warns about most of these gaps. It has no `favicon.ico` warning, and the notification one appears only when the app enables notifications. Add the ids to `ignore` once you have read them.
- Colours have no alpha.

## Next

- [Generating icons](/icon-generator/latest/docs/guides/generating-icons/)
- [Checking in CI](/icon-generator/latest/docs/guides/checking-in-ci/)
- [Commands and config](/icon-generator/latest/docs/api/cli/)
