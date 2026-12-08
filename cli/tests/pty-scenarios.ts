// Interactive-mode scenarios (plan 15.3), run by pty.test.ts on the sources and by pty-smoke.ts on a binary.
// Imports only Bun, node:* and the other PTY files.
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanEnv, start, type Session } from "./pty";

export interface Target {
  cmd: string[]; // the program, before its own arguments
  generate(dir: string): Promise<void>; // supernsh-icon-generator generate --cwd dir, as the flag path runs it
  tmp: string; // where temp copies go
}

const FIXTURE = join(import.meta.dir, "fixtures", "app");
const DOWN = "\x1b[B";
const RIGHT = "\x1b[C";
const CTRL_S = "\x13";
const ENTER = "\r";

async function copy(t: Target): Promise<string> {
  const dir = await mkdtemp(join(t.tmp, "icon-generator-pty-"));
  await cp(FIXTURE, dir, { recursive: true });
  return dir;
}

async function files(dir: string): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = join(e.parentPath, e.name);
    out.set(p.slice(dir.length + 1).replaceAll("\\", "/"), new Uint8Array(await readFile(p)));
  }
  return out;
}

export async function sameTree(a: string, b: string): Promise<void> {
  const [x, y] = await Promise.all([files(a), files(b)]);
  const names = [...new Set([...x.keys(), ...y.keys()])].sort();
  const differ = names.filter((n) => {
    const p = x.get(n);
    const q = y.get(n);
    return !p || !q || p.length !== q.length || p.some((v, i) => v !== q[i]);
  });
  if (differ.length > 0) throw new Error(`${a} and ${b} differ: ${differ.join(", ")}`);
}

async function session<T>(s: Session, body: (s: Session) => Promise<T>): Promise<T> {
  try {
    return await body(s);
  } finally {
    s.kill();
  }
}

async function exitCode(s: Session): Promise<number> {
  const code = await Promise.race([s.exited, Bun.sleep(30_000).then(() => -1)]);
  if (code === -1) throw new Error(`the program did not exit; the screen:\n${s.screen().join("\n")}`);
  return code;
}

function expect(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
}

// S1: Save with no changes on an empty output directory writes what generate writes.
export async function s1(t: Target): Promise<void> {
  const dir = await copy(t);
  await rm(join(dir, "assets", "icons"), { recursive: true });
  await session(start(t.cmd, { cwd: dir }), async (s) => {
    await s.waitFor("check:");
    s.send("s");
    await s.waitFor("Enter save and generate");
    s.send(ENTER);
    await s.waitFor("generate exited");
    s.send(ENTER);
    s.send("q");
    expect((await exitCode(s)) === 0, "S1: exit code");
  });
  await sameTree(dir, FIXTURE);
}

// S2: an edit, then Save, equals generate on the same config.
export async function s2(t: Target): Promise<void> {
  const dir = await copy(t);
  await session(start(t.cmd, { cwd: dir }), async (s) => {
    await s.waitFor("check:");
    s.send(DOWN.repeat(4) + RIGHT.repeat(3) + "q");
    await s.waitFor("Unsaved changes");
    s.send("\x1b");
    await s.waitFor((screen) => !screen.includes("Unsaved changes"));
    s.send(CTRL_S);
    await s.waitFor("Enter save and generate");
    s.send(ENTER);
    await s.waitFor("generate exited");
    s.send(ENTER);
    s.send("q");
    expect((await exitCode(s)) === 0, "S2: exit code");
  });
  const saved = JSON.parse(await readFile(join(dir, "icon-generator.json"), "utf8"));
  const want = JSON.parse(await readFile(join(FIXTURE, "icon-generator.json"), "utf8"));
  expect(Bun.deepEquals(saved, { ...want, mark: { size: 0.65 } }), `S2: saved ${JSON.stringify(saved)}`);
  const other = await copy(t);
  await writeFile(join(other, "icon-generator.json"), await readFile(join(dir, "icon-generator.json")));
  await t.generate(other);
  await sameTree(dir, other);
}

// S3: the layout follows resizes, down to the too-small screen and back.
export async function s3(t: Target): Promise<void> {
  const dir = await copy(t);
  await session(start(t.cmd, { cwd: dir, cols: 80, rows: 24 }), async (s) => {
    await s.waitFor("p problems");
    s.resize(50, 16);
    await s.waitFor("needs at least 60x20");
    s.resize(60, 20);
    await s.waitFor((x) => x.includes("Settings") && x.includes("s save  q quit") && !x.includes("p problems"));
    s.resize(120, 40);
    await s.waitFor("p problems");
    s.send("q");
    expect((await exitCode(s)) === 0, "S3: exit code");
  });
}

// The terminal driver's own view after the program: echo, canonical input and signals on.
function restored(raw: string, code: number): void {
  const after = raw.slice(raw.lastIndexOf("exit="));
  expect(after.startsWith(`exit=${code}`), `S4: ${after.slice(0, 10)}, want exit=${code}`);
  for (const flag of ["icanon", "echo", "isig"])
    expect(new RegExp(`(^|\\s)${flag}(\\s|$)`).test(after), `S4: stty shows -${flag} or no ${flag}:\n${after}`);
  const last = raw.lastIndexOf("\x1b[?2026l");
  for (const seq of ["\x1b[?1049l", "\x1b[?25h", "\x1b[?2004l"])
    expect(raw.lastIndexOf(seq) > last, `S4: no ${JSON.stringify(seq)} after the last frame`);
}

// S4: the terminal is restored after a quit and after SIGTERM (POSIX only: it reads stty).
export async function s4(t: Target): Promise<void> {
  const dir = await copy(t);
  const wrap = ["sh", "-c", '"$0" "$@"; echo "exit=$?"; stty -a', ...t.cmd];
  await session(start(wrap, { cwd: dir, cols: 100, rows: 30 }), async (s) => {
    await s.waitFor("Settings");
    s.send("q");
    await s.waitFor((_, raw) => /exit=\d+[\s\S]*(speed|baud)/.test(raw));
    await Bun.sleep(200);
    restored(s.raw(), 0);
  });
  await session(start(wrap, { cwd: dir, cols: 100, rows: 30 }), async (s) => {
    await s.waitFor("Settings");
    const child = Bun.spawnSync(["pgrep", "-P", String(s.pid)])
      .stdout.toString()
      .trim()
      .split("\n")[0];
    expect(!!child, "S4: no child of sh");
    process.kill(Number(child), "SIGTERM");
    await s.waitFor((_, raw) => /exit=\d+[\s\S]*(speed|baud)/.test(raw));
    await Bun.sleep(200);
    restored(s.raw(), 143);
  });
}

// S5: --graphics kitty sends the picture as a kitty image (POSIX only: ConPTY drops APC output).
export async function s5(t: Target): Promise<void> {
  const dir = await copy(t);
  await session(start([...t.cmd, "--graphics", "kitty"], { cwd: dir }), async (s) => {
    await s.waitFor("Settings");
    await s.waitFor((_, raw) => raw.includes("\x1b_Ga=T,f=100"));
    s.send("q");
    expect((await exitCode(s)) === 0, "S5: exit code");
  });
}

// S6: without a terminal, no command prints the usage and exits 2 at once; -i refuses.
export async function s6(t: Target): Promise<void> {
  const dir = await copy(t);
  for (const [args, first] of [
    [[], "no command"],
    [["-i"], "icon-generator: interactive mode needs a terminal"],
  ] as const) {
    const proc = Bun.spawn([...t.cmd, ...args], {
      cwd: dir,
      env: cleanEnv(),
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    const code = await Promise.race([proc.exited, Bun.sleep(5_000).then(() => -1)]);
    if (code === -1) proc.kill();
    const err = await new Response(proc.stderr).text();
    expect(code === 2, `S6 ${args.join(" ")}: exit ${code}`);
    expect(err.startsWith(first) && err.includes("usage:"), `S6 ${args.join(" ")}: stderr ${err.slice(0, 200)}`);
  }
}

export const SCENARIOS = { s1, s2, s3, s4, s5, s6 };
export const POSIX_ONLY = new Set(["s4", "s5"]);
