# AGENTS.md

Hard rules for humans and coding agents in this repo.

- Never build, package or run NSH apps, Docker, emulators or simulators on a developer's machine. GitHub Actions builds and tests everything; push to `master` and read results with `gh run`. Allowed locally: `bun install`, `bunx tsc`, `bunx oxlint --deny-warnings src tests`, `bunx oxfmt --check src tests` and `bun test` in `cli/` (it includes a PTY test of interactive mode); from the root, `cli/node_modules/.bin/oxlint --deny-warnings examples/demo` and `cli/node_modules/.bin/oxfmt -c cli/.oxfmtrc.json --check examples/demo/App.tsx examples/demo/src examples/demo/tests` (the same commands as CI); and running the CLI to regenerate committed files.
- Commit small changes, each with a short conventional message and no attribution lines. Commit to `master`.
- Comments are 1-2 lines and state a non-obvious constraint. Never narrate the next line.
- Docs read like a competent human wrote them: direct, concrete, no marketing filler.
- Dead code is deleted. No speculative abstractions.
- The tool writes files and nsh.json's `"icon"` only, with the keys NSH reads (android ios macos windows linux web). It never depends on an NSH change or an undocumented NSH input.
- `cli/src/core/` imports nothing from `node:*` or Bun: the demo runs it.
- Generated files are never edited by hand: `examples/demo/assets/icons/**`, the demo's nsh.json `"icon"` and `cli/tests/fixtures/app/assets/icons/**` (with their locks) come from the CLI, and change only in the commit whose input or `GEOMETRY` change explains them.
- The main branch is `master`.

## Releasing

Add a `## [X.Y.Z] - YYYY-MM-DD` entry at the top of `CHANGELOG.md` and push to `master`. The Changelog Release workflow bumps the version, tags `vX.Y.Z`, creates the GitHub release with that entry as its notes and builds the CLI binaries onto the release. Do not bump versions or push tags by hand. A release's binaries can be replaced (`publish.yml` uses `--clobber`), but the tag cannot, so CI must be green before the entry lands. To finish a release that stopped halfway: `gh workflow run changelog-release.yml`, or `gh workflow run publish.yml -f tag=vX.Y.Z` for an older tag.
