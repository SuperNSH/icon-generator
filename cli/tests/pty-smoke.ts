// bun cli/tests/pty-smoke.ts <binary>: the PTY scenarios against a compiled binary (the CI smoke job).
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { POSIX_ONLY, SCENARIOS, type Target } from "./pty-scenarios";

const bin = process.argv[2];
if (!bin) {
  console.error("usage: bun cli/tests/pty-smoke.ts <binary>");
  process.exit(2);
}
const exe = resolve(bin);
const target: Target = {
  cmd: [exe],
  async generate(dir) {
    const proc = Bun.spawn([exe, "generate", "--cwd", dir], { stdout: "inherit", stderr: "inherit" });
    if ((await proc.exited) !== 0) throw new Error(`generate --cwd ${dir} failed`);
  },
  tmp: await mkdtemp(join(process.env.RUNNER_TEMP || tmpdir(), "pty-smoke-")),
};

let current = "";
// Inside the job's 15 minutes, so a hang names its scenario instead of cancelling the job.
setTimeout(() => {
  console.error(`pty-smoke: still running ${current} after 8 minutes`);
  process.exit(1);
}, 8 * 60_000).unref();

for (const [name, run] of Object.entries(SCENARIOS)) {
  if (process.platform === "win32" && POSIX_ONLY.has(name)) continue;
  current = name;
  const t0 = Date.now();
  try {
    await run(target);
  } catch (e) {
    console.error(`pty-smoke: ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
  console.log(`pty-smoke: ${name} passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
process.exit(0);
