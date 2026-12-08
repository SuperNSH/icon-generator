# icon-generator

`supernsh-icon-generator` takes one mark (SVG or PNG), a background colour or gradient and a few sizes, and writes the app icon files for every platform NSH packages for: Android adaptive layers, iOS, macOS, Windows, Linux and web. It points the `"icon"` field of the app's `nsh.json` at them, and `check` fails in pre-commit or CI when they are missing, stale or break a platform rule.

Work in progress.
