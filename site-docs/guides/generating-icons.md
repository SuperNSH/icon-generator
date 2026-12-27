---
title: Generating Icons
summary: Write the config, adjust each platform and regenerate.
---

## Start a config

```bash
supernsh-icon-generator init --source logo.svg --background "#315bd6"
```

`--background` is required. With `--source`, the mark is painted white unless you pass `--color`, and `--color original` keeps the source colours. Without `--source`, `init` uses a PNG already named by `"icon"` in `nsh.json` and keeps its colours unless you pass `--color`. It will not overwrite a config without `--force`.

## Adjust

`icon-generator.json` sits next to `nsh.json`. This one uses a gradient and a round Windows icon:

```json
{
  "version": 1,
  "source": "logo.svg",
  "background": { "type": "linear", "angle": 135, "stops": ["#315bd6", "#0b1f5c"] },
  "mark": { "color": "#ffffff" },
  "platforms": {
    "windows": { "shape": "circle" }
  }
}
```

- `mark.size` is the mark as a fraction of the icon body, from 0.2 to 1. `mark.offset` shifts it.
- Each platform under `platforms` can set `size`, `offset`, `background` and `color`. `windows` and `linux` also take `shape`, `inset` and `radius`.
- Set a platform to `false` to leave its icon alone, for example one drawn by hand.

Every key and range is in [docs/config.md](https://github.com/SuperNSH/icon-generator/blob/master/docs/config.md).

## Generate

```bash
supernsh-icon-generator generate --dry-run
supernsh-icon-generator generate
```

`generate` writes only files whose bytes change, so a second run reports `unchanged`. It changes only the `"icon"` value of `nsh.json`.

## Interactive mode

Run `supernsh-icon-generator` with no command in a terminal. It shows the settings beside a preview per platform, and lists rule problems as you edit. `s` opens a save summary, and Enter writes the config and generates. `q` quits and `?` shows the keys. Pictures use kitty graphics or iTerm2 inline images where the terminal has them, and block characters elsewhere. See [docs/interactive.md](https://github.com/SuperNSH/icon-generator/blob/master/docs/interactive.md).

## SVG sources

The SVG must be self-contained. Outside links and `url(...)`, `@import`, DOCTYPE entities, `<text>`, `<tspan>`, `<textPath>`, `<script>` and `<foreignObject>` are refused. Convert text to outlines first.
