---
title: Basic App Icons
summary: From one SVG to every platform icon.
---

## Setup

An app directory with `nsh.json` and a mark:

```text
app/
  nsh.json
  logo.svg
```

`logo.svg`:

```text
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <circle cx="50" cy="50" r="40"/>
</svg>
```

## Run

```bash
cd app
supernsh-icon-generator init --source logo.svg --background "#315bd6"
supernsh-icon-generator generate
supernsh-icon-generator check
```

## Result

`nsh.json` now has:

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

A demo app that previews these shapes is in [examples/demo](https://github.com/SuperNSH/icon-generator/blob/master/examples/demo/App.tsx), and runs [on the web](https://supernsh.github.io/icon-generator/).
