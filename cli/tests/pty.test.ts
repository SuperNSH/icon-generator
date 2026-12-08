import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli";
import { POSIX_ONLY, SCENARIOS, type Target } from "./pty-scenarios";

const target: Target = {
  cmd: [process.execPath, join(import.meta.dir, "../src/cli.ts")],
  async generate(dir) {
    const code = await main(["generate", "--cwd", dir], { stdout: () => {}, stderr: () => {} });
    expect(code).toBe(0);
  },
  tmp: tmpdir(),
};

describe("interactive mode in a pseudo-terminal", () => {
  for (const [name, run] of Object.entries(SCENARIOS))
    test.skipIf(process.platform === "win32" && POSIX_ONLY.has(name))(name, () => run(target), 180_000);
});
