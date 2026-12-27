---
title: Commands & Config
summary: Commands, flags, config keys and the core module.
---

## Commands

| Command | Flags |
| --- | --- |
| `init` | `--source`, `--background`, `--color`, `--out`, `--force` |
| `generate` | `--dry-run` |
| `check` | `--deny-warnings` |
| none, `interactive` or `-i` | `--graphics auto\|kitty\|iterm2\|blocks` |

Global flags: `--cwd <dir>`, `--config <file>`, `--format text|github` (commands only), `-h`, `-v`.

## Config keys

| Key | Required | Default |
| --- | --- | --- |
| `version` | Yes | `1` is the only value |
| `source` | Yes | |
| `background` | Yes | |
| `viewBox` | No | From the source |
| `mark` | No | `color` `#ffffff`, `offset` `[0, 0]`, `size` set per platform (0.56 to 0.7) |
| `out` | No | `assets/icons` |
| `nshJson` | No | `nsh.json` |
| `ignore` | No | `[]` |
| `platforms` | No | All six |

Paths are relative to the config file. Unknown keys are errors.

## Core module

`supernsh-icon-generator/core` is the module the CLI and demo share. It uses no Node or Bun APIs. It is not published: an NSH app adds a checkout of this repository as a path dependency in `nsh.json`, `"supernsh-icon-generator": { "path": "path/to/icon-generator" }`. Its main exports:

- Config: `parseConfig`, `resolveConfig`, `formatConfig`, `ConfigError`, `PLATFORM_DEFAULTS`, `PLATFORMS`.
- Source and drawing: `parseMark`, `embedMark`, `readPngHeader`, `composeAll`, `composePlatform`, `previewScenes`.
- `nsh.json`: `readNshIcon`, `buildNshIcon`, `patchNshJson`.
- Rules and lock: `RULES`, `analyticRules`, `pixelRules`, `nshRules`, `gapRules`, `draftRules`, `applyIgnore`, `buildLock`, `parseLock`, `formatLock`.

The full list is in [index.ts](https://github.com/SuperNSH/icon-generator/blob/master/cli/src/core/index.ts).
