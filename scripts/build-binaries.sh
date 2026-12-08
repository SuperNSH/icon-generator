#!/usr/bin/env bash
# Builds the CLI for every OS/arch into dist/, each with a sha256sum-format .sha256 file.
set -euo pipefail
cd "$(dirname "$0")/.."
TARGETS=(darwin-arm64 darwin-x64 linux-x64 linux-arm64 windows-x64 windows-arm64)
rm -rf dist && mkdir -p dist
(cd cli && bun install --frozen-lockfile)
for t in "${TARGETS[@]}"; do
  out="dist/supernsh-icon-generator-$t"
  [[ $t == windows-* ]] && out="$out.exe"
  bun build cli/src/cli.ts --compile --minify --target="bun-$t" --outfile "$out"
  (cd dist && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
done
