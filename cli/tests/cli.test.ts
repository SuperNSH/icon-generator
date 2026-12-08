import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { copyFile, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { main, type Io } from "../src/cli";
import { initialConfig } from "../src/commands/init";
import { formatConfig, readNshIcon } from "../src/core";
import { sha256Hex } from "../src/io/hash";
import { fixture, tmpCopy } from "./helpers";

// Each generate renders eight PNGs; a slow CI runner takes over bun's 5 s default for two of them.
setDefaultTimeout(60_000);

async function run(...argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return runIo({ tty: false }, ...argv);
}

async function runIo(io: Io, ...argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, io);
  return { code, stdout: out.join("\n"), stderr: err.join("\n") };
}

async function json(path: string): Promise<Record<string, any>> {
  return JSON.parse(await readFile(path, "utf8"));
}

async function setJson(path: string, edit: (j: Record<string, any>) => void): Promise<void> {
  const j = await json(path);
  edit(j);
  await writeFile(path, JSON.stringify(j, null, 2) + "\n");
}

async function listing(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = join(e.parentPath, e.name);
    const s = await stat(p);
    out.push(`${p} ${s.size} ${s.mtimeMs}`);
  }
  return out.sort();
}

const ICONS = "assets/icons";

// Copies a hand-made PNG over an output and fixes its hash in the lock, so only the pixel rule speaks.
async function swap(app: string, bad: string, output: string): Promise<void> {
  await copyFile(fixture("bad", bad), join(app, ICONS, output));
  const bytes = new Uint8Array(await readFile(join(app, ICONS, output)));
  await setJson(join(app, ICONS, "icon-generator.lock.json"), (l) => {
    l.outputs[output].sha256 = sha256Hex(bytes);
  });
}

function problemIds(stdout: string): string[] {
  return [...stdout.matchAll(/^(?:error|warn)\s+(\S+)/gm)].map((m) => m[1]!);
}

describe("init", () => {
  test("writes a config parseConfig accepts, and refuses to overwrite", async () => {
    const app = await tmpCopy("app");
    await rm(join(app, "icon-generator.json"));
    const r = await run("init", "--cwd", app, "--source", "mark.svg", "--background", "#315bd6");
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("wrote icon-generator.json; next: supernsh-icon-generator generate");
    expect(await json(join(app, "icon-generator.json"))).toEqual({
      version: 1,
      source: "mark.svg",
      background: "#315bd6",
    });
    expect((await run("init", "--cwd", app, "--source", "mark.svg", "--background", "#315bd6")).code).toBe(2);
    expect((await run("init", "--cwd", app, "--source", "mark.svg", "--background", "#315bd6", "--force")).code).toBe(
      0,
    );
  });

  test("needs --background; a source from nsh.json keeps its colours", async () => {
    const app = await tmpCopy("app");
    await rm(join(app, "icon-generator.json"));
    expect((await run("init", "--cwd", app, "--source", "mark.svg")).code).toBe(2);
    await copyFile(fixture("marks/logo.png"), join(app, "logo.png"));
    await setJson(join(app, "nsh.json"), (n) => void (n.icon = "logo.png"));
    expect((await run("init", "--cwd", app, "--background", "#ffffff")).code).toBe(0);
    expect(await json(join(app, "icon-generator.json"))).toEqual({
      version: 1,
      source: "logo.png",
      background: "#ffffff",
      mark: { color: "original" },
    });
  });

  test("initialConfig is what init writes", async () => {
    const app = await tmpCopy("app");
    await rm(join(app, "icon-generator.json"));
    await run("init", "--cwd", app, "--source", "mark.svg", "--background", "#315bd6", "--color", "#000000");
    const opts = { source: "mark.svg", background: "#315bd6", color: "#000000" };
    expect(formatConfig(initialConfig(opts, app, app))).toBe(await readFile(join(app, "icon-generator.json"), "utf8"));
  });

  test("a white mark on a white plate is an error, not a warning", async () => {
    const app = await tmpCopy("app");
    await setJson(join(app, "icon-generator.json"), (c) => void (c.background = "#ffffff"));
    const r = await run("generate", "--cwd", app);
    expect(r.code).toBe(1);
    expect(problemIds(r.stdout)).toContain("mark-invisible");
  });
});

describe("generate and check", () => {
  test("generate twice changes no byte; check passes and never writes", async () => {
    const app = await tmpCopy("app");
    await rm(join(app, ICONS), { recursive: true });
    const first = await run("generate", "--cwd", app);
    expect(first.code).toBe(0);
    expect(first.stdout.match(/^wrote /gm)!.length).toBe(7);
    const before = await listing(app);
    const second = await run("generate", "--cwd", app);
    expect(second.code).toBe(0);
    expect(second.stdout).not.toMatch(/^(wrote|updated|removed)/m);
    expect(second.stdout.match(/^unchanged /gm)!.length).toBe(7);
    expect(await listing(app)).toEqual(before);
    // The committed fixture is what generate writes now.
    for (const f of ["nsh.json", `${ICONS}/icon-generator.lock.json`, `${ICONS}/ios.png`])
      expect(await readFile(join(app, f))).toEqual(await readFile(fixture("app", f)));
    const check = await run("check", "--cwd", app);
    expect([check.code, check.stdout]).toEqual([
      0,
      'icon-generator: nsh.json and 8 files are current (5 ignored by icon-generator.json "ignore")',
    ]);
    expect(await listing(app)).toEqual(before);
  });

  const breaks: [string, (app: string) => Promise<void>, string[]][] = [
    ["delete ios.png", (app) => rm(join(app, ICONS, "ios.png")), ["output-missing", "nsh-icon-file-missing"]],
    [
      "append a byte to web.png",
      async (app) =>
        writeFile(
          join(app, ICONS, "web.png"),
          Buffer.concat([await readFile(join(app, ICONS, "web.png")), Buffer.from([0])]),
        ),
      ["output-modified"],
    ],
    [
      "edit the background",
      (app) => setJson(join(app, "icon-generator.json"), (c) => void (c.background = "#000000")),
      ["stale-inputs", "nsh-icon-drift"],
    ],
    [
      "hand-edit icon.macos",
      (app) => setJson(join(app, "nsh.json"), (n) => void (n.icon.macos = "assets/icons/ios.png")),
      ["nsh-icon-shared-apple", "nsh-icon-drift", "macos-full-bleed"],
    ],
    [
      "icon as a string",
      (app) => setJson(join(app, "nsh.json"), (n) => void (n.icon = "assets/icons/ios.png")),
      ["nsh-icon-string"],
    ],
    [
      "add icon.default",
      (app) => setJson(join(app, "nsh.json"), (n) => void (n.icon.default = "x.png")),
      ["nsh-icon-unknown-key"],
    ],
    ["ios.png with an alpha channel", (app) => swap(app, "ios-rgba.png", "ios.png"), ["ios-alpha-channel"]],
    ["a full-bleed macos.png", (app) => swap(app, "macos-square.png", "macos.png"), ["macos-full-bleed"]],
    [
      "a foreground past the safe circle",
      (app) => swap(app, "android-overflow.png", "android/foreground.png"),
      ["android-safe-zone"],
    ],
    ["web.png with transparency", (app) => swap(app, "web-alpha.png", "web.png"), ["web-transparent"]],
    ["a 1024 linux.png", (app) => swap(app, "linux-1024.png", "linux.png"), ["linux-too-large"]],
    [
      "lock geometry 0",
      (app) => setJson(join(app, ICONS, "icon-generator.lock.json"), (l) => void (l.geometry = 0)),
      ["stale-geometry"],
    ],
  ];
  for (const [name, breakIt, ids] of breaks)
    test(`check fails: ${name}`, async () => {
      const app = await tmpCopy("app");
      await breakIt(app);
      const r = await run("check", "--cwd", app);
      expect(r.code).toBe(1);
      expect(problemIds(r.stdout)).toEqual(ids);
    });

  test("solid → linear writes the background layer; back to solid removes it", async () => {
    const app = await tmpCopy("app");
    const cfg = join(app, "icon-generator.json");
    await setJson(cfg, (c) => void (c.background = { type: "linear", stops: ["#315bd6", "#0b1f5c"] }));
    expect((await run("generate", "--cwd", app)).code).toBe(0);
    expect((await stat(join(app, ICONS, "android/background.png"))).isFile()).toBe(true);
    expect((readNshIcon(await readFile(join(app, "nsh.json"), "utf8")).icon as any).android.background).toBe(
      "assets/icons/android/background.png",
    );
    await setJson(cfg, (c) => void (c.background = "#315bd6"));
    const r = await run("generate", "--cwd", app);
    expect(r.stdout).toContain("removed    assets/icons/android/background.png");
    expect(await stat(join(app, ICONS, "android/background.png")).catch(() => null)).toBeNull();
    expect(await readFile(join(app, "nsh.json"))).toEqual(await readFile(fixture("app/nsh.json")));
  });

  test("an unmanaged platform keeps its nsh.json key; its old output is removed", async () => {
    const app = await tmpCopy("app");
    await setJson(join(app, "nsh.json"), (n) => void (n.icon.web = "hand/web.png"));
    await setJson(join(app, "icon-generator.json"), (c) => {
      c.platforms = { web: false };
      c.ignore = c.ignore.filter((id: string) => id !== "gap-web-maskable");
    });
    const r = await run("generate", "--cwd", app);
    expect(r.stdout).toContain("removed    assets/icons/web.png");
    expect((await json(join(app, "nsh.json"))).icon.web).toBe("hand/web.png");
    // The hand-made file is missing: generate reports it as check does, with a fix generate cannot make.
    expect([r.code, problemIds(r.stdout)]).toEqual([1, ["nsh-icon-file-missing"]]);
    const c = await run("check", "--cwd", app);
    expect(problemIds(c.stdout)).toEqual(["nsh-icon-file-missing"]);
    expect(c.stdout).toContain('fix: give the path of an existing PNG, or remove "platforms.web": false');
  });

  test("a platform set to false keeps the generated file nsh.json still names", async () => {
    const app = await tmpCopy("app");
    await setJson(join(app, "icon-generator.json"), (c) => void (c.platforms = { windows: false }));
    const r = await run("generate", "--cwd", app);
    expect(r.code).toBe(0);
    expect(r.stdout).not.toMatch(/^removed/m);
    expect((await json(join(app, "nsh.json"))).icon.windows).toBe("assets/icons/windows.png");
    expect(await readFile(join(app, ICONS, "windows.png"))).toEqual(
      await readFile(fixture("app", ICONS, "windows.png")),
    );
    expect((await run("check", "--cwd", app)).code).toBe(0);
  });

  test("a lock naming a file outside out is refused, and generate removes nothing", async () => {
    const app = await tmpCopy("app");
    await setJson(join(app, ICONS, "icon-generator.lock.json"), (l) => {
      l.outputs["../../nsh.json"] = l.outputs["web.png"];
    });
    expect(problemIds((await run("check", "--cwd", app)).stdout)).toContain("lock-invalid");
    const r = await run("generate", "--cwd", app);
    expect(r.stdout).not.toMatch(/^removed/m);
    expect(await readFile(join(app, "nsh.json"))).toEqual(await readFile(fixture("app/nsh.json")));
  });

  test("a UTF-8 BOM in nsh.json and the config is read and kept", async () => {
    const app = await tmpCopy("app");
    const bom = async (f: string, edit = (t: string) => t) =>
      writeFile(join(app, f), "\uFEFF" + edit(await readFile(join(app, f), "utf8")));
    await bom("nsh.json");
    await bom("icon-generator.json");
    expect((await run("check", "--cwd", app)).code).toBe(0);
    // A new background changes nsh.json's "icon", so generate rewrites the file.
    await bom("icon-generator.json", (t) => t.slice(1).replace("#315bd6", "#000000"));
    const r = await run("generate", "--cwd", app);
    expect([r.stderr, r.stdout]).toEqual(["", expect.stringContaining('updated    nsh.json "icon"')]);
    const text = await readFile(join(app, "nsh.json"), "utf8");
    expect(text.startsWith("\uFEFF{")).toBe(true);
    expect(JSON.parse(text.slice(1)).icon.android.background).toBe("#000000");
  });

  test("--format github prints annotations", async () => {
    const app = await tmpCopy("app");
    await rm(join(app, ICONS, "ios.png"));
    const r = await run("check", "--cwd", app, "--format", "github");
    expect(r.code).toBe(1);
    expect(r.stdout).toMatch(/^::error file=[^,]*ios\.png,title=output-missing::/m);
  });

  test("--deny-warnings fails on a warning", async () => {
    const app = await tmpCopy("app");
    await setJson(join(app, "icon-generator.json"), (c) => (c.ignore = []));
    expect((await run("check", "--cwd", app)).code).toBe(0);
    expect((await run("check", "--cwd", app, "--deny-warnings")).code).toBe(1);
  });
});

describe("exit 2", () => {
  test("missing config, invalid config (every error), a <text> source, unknown flag or command", async () => {
    const app = await tmpCopy("app");
    const cfg = join(app, "icon-generator.json");
    const missing = await run("check", "--cwd", app, "--config", "nope.json");
    expect([missing.code, missing.stderr]).toEqual([
      2,
      "icon-generator: no config at nope.json; run supernsh-icon-generator init",
    ]);
    await writeFile(cfg, '{ "version": 2, "background": 3 }');
    const invalid = await run("generate", "--cwd", app);
    expect(invalid.code).toBe(2);
    expect(invalid.stderr.split("\n").length).toBe(3);
    await writeFile(join(app, "mark.svg"), await readFile(fixture("marks/text.svg")));
    await writeFile(cfg, '{ "version": 1, "source": "mark.svg", "background": "#000" }');
    const text = await run("generate", "--cwd", app);
    expect([text.code, text.stderr]).toEqual([2, expect.stringContaining("mark.svg: <text>")]);
    expect((await run("check", "--cwd", app, "--bogus")).code).toBe(2);
    expect((await run("frobnicate")).code).toBe(2);
    expect((await run("--version")).stdout).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe("interactive mode", () => {
  test("never opens without a terminal, and refuses flags that do not apply", async () => {
    const TERMINAL = "icon-generator: interactive mode needs a terminal; run init, generate or check instead";
    for (const argv of [["-i"], ["--interactive"], ["interactive"]]) {
      const r = await run(...argv);
      expect([r.code, r.stderr.split("\n")[0]]).toEqual([2, TERMINAL]);
      expect(r.stderr).toContain("usage:");
    }
    const none = await run();
    expect([none.code, none.stderr.split("\n")[0]]).toEqual([2, "no command"]);
    const tty = { tty: true };
    expect((await run("--graphics", "kitty", "check")).stderr).toContain("--graphics applies to interactive mode");
    expect((await run("--graphics", "kitty", "check")).code).toBe(2);
    const sixel = await runIo(tty, "-i", "--graphics", "sixel");
    expect([sixel.code, sixel.stderr]).toEqual([2, expect.stringContaining("--graphics must be")]);
    const cmd = await runIo(tty, "-i", "generate");
    expect([cmd.code, cmd.stderr]).toEqual([2, expect.stringContaining("-i takes no command")]);
    const format = await runIo(tty, "--format", "github");
    expect([format.code, format.stderr]).toEqual([2, expect.stringContaining("--format applies to")]);
  });
});
