---
title: Checking in CI
summary: Fail a commit or a build when the icons are out of date or break a rule.
---

## Check

```bash
supernsh-icon-generator check
```

`check` never writes and needs neither NSH nor the network. It compares the files with the hashes in `icon-generator.lock.json` and applies the platform rules.

| Exit code | Meaning |
| --- | --- |
| 0 | Fine. Warnings are allowed |
| 1 | Errors, or warnings with `--deny-warnings` |
| 2 | Could not run: bad config, unreadable input or refused source |

## Pre-commit hook

```bash
supernsh-icon-generator check --cwd app
```

## GitHub Actions

`--format github` turns each problem into an annotation. On a Linux x64 runner, download the tool and run it in one step:

```bash
curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64
curl -fsSLO https://github.com/SuperNSH/icon-generator/releases/download/v0.5.0/supernsh-icon-generator-linux-x64.sha256
sha256sum -c supernsh-icon-generator-linux-x64.sha256
chmod +x supernsh-icon-generator-linux-x64
./supernsh-icon-generator-linux-x64 check --cwd app --format github
```

## Warnings

`--deny-warnings` includes the platform gap warnings, so list the ones you accept:

```json
{
  "version": 1,
  "source": "logo.svg",
  "background": "#315bd6",
  "ignore": [
    "gap-ios-appearances",
    "gap-macos-liquid-glass",
    "gap-windows-plate",
    "gap-linux-sizes",
    "gap-web-maskable"
  ]
}
```

Apps with notifications enabled also get `gap-android-notification`. Errors cannot be ignored.
