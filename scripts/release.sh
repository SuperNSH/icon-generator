#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

eval "$(grep -m1 '^TARGETS=(' scripts/build-binaries.sh)"
REPO=${GITHUB_REPOSITORY:-SuperNSH/icon-generator}

versions() { grep -oE '^## \[[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?\]' CHANGELOG.md | sed -E 's/^## \[(.*)\]$/\1/'; }

version() {
  local v
  v=$(versions | sed -n 1p)
  [ -n "$v" ] || { echo "no '## [x.y.z]' heading in CHANGELOG.md" >&2; exit 1; }
  echo "$v"
}

notes() { awk -v h="## [$1]" 'index($0, h) == 1 {f=1; next} f && /^## / {exit} f {print}' CHANGELOG.md | sed -e '/./,$!d'; }

assets() {
  local t
  for t in "${TARGETS[@]}"; do
    [[ $t == windows-* ]] && t="$t.exe"
    echo "supernsh-icon-generator-$t"
    echo "supernsh-icon-generator-$t.sha256"
  done
}

# 0: the release has every binary and checksum; 1: the release or an asset is missing; 2: gh failed otherwise.
published() {
  local err have name
  err=$(mktemp)
  if ! have=$(gh release view "v$1" --repo "$REPO" --json assets -q '.assets[].name' 2> "$err"); then
    if grep -q 'release not found' "$err"; then rm -f "$err"; return 1; fi
    cat "$err" >&2
    rm -f "$err"
    exit 2
  fi
  rm -f "$err"
  for name in $(assets); do
    grep -qxF "$name" <<< "$have" || return 1
  done
}

check() {
  local refs tags newest v status
  refs=$(git ls-remote --tags origin 'v*') || { echo "git ls-remote failed" >&2; exit 2; }
  tags=$(sed -nE 's#.*refs/tags/v([^^]+)$#\1#p' <<< "$refs" | sort -V)
  [ -n "$tags" ] || return 0
  newest=$(tail -1 <<< "$tags")
  if [ "$1" != "$newest" ] && [ "$(printf '%s\n%s\n' "$1" "$newest" | sort -V | head -1)" = "$1" ]; then
    echo "CHANGELOG.md's newest version $1 is below the newest tag v$newest" >&2
    exit 1
  fi
  for v in $(versions); do
    [ "$v" != "$1" ] || continue
    grep -qxF "$v" <<< "$tags" || continue
    status=0
    published "$v" || status=$?
    case $status in
      0) ;;
      1) echo "tagged v$v has no complete set of binaries; recover it with: gh workflow run publish.yml -f tag=v$v" >&2; exit 1 ;;
      *) exit "$status" ;;
    esac
  done
}

bump() {
  local tmp
  tmp=$(mktemp)
  jq --arg v "$1" '.version = $v' cli/package.json > "$tmp" && mv "$tmp" cli/package.json
  # The root nsh.json is the nshm manifest the demo imports core through; it carries the same version.
  jq --arg v "$1" '.version = $v' nsh.json > "$tmp" && mv "$tmp" nsh.json
  # README's CLI downloads are pinned to a version; the demo downloads use releases/latest.
  sed -E "s#releases/download/v[0-9][^/]*/#releases/download/v$1/#g" README.md > "$tmp" && mv "$tmp" README.md
  [ "$(jq -r .version cli/package.json)" = "$1" ] || { echo "cli/package.json is not $1" >&2; exit 1; }
  [ "$(jq -r .version nsh.json)" = "$1" ] || { echo "nsh.json is not $1" >&2; exit 1; }
}

case ${1:-} in
  version) version ;;
  notes | published | check | bump) "$1" "${2:?usage: release.sh $1 VERSION}" ;;
  *) echo "usage: release.sh version | notes VER | published VER | check VER | bump VER" >&2; exit 2 ;;
esac
