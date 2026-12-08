#!/usr/bin/env bun
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import pkg from "../package.json";
import { ConfigError, JsonError, LockError, MarkError } from "./core";
import * as check from "./commands/check";
import * as generate from "./commands/generate";
import * as init from "./commands/init";
import { Fatal, type Ctx } from "./commands/load";
import { fatalLine, type Format, type Out } from "./output";
import type { InteractiveOptions } from "./tui/main";

const USAGE = `usage: supernsh-icon-generator [command] [flags]

With no command in a terminal, or with -i, opens the interactive editor.

commands:
  init       write a starting icon-generator.json
             --source <file> --background <hex> --color <hex|original> --out <dir> --force
  generate   write every platform's icon, the lock and nsh.json "icon"
             --dry-run
  check      fail when icons are missing, stale or break a platform rule; never writes
             --deny-warnings

interactive mode:
  -i, --interactive     open the editor (also: the command "interactive")
  --graphics <mode>     auto (default), kitty, iterm2 or blocks

global flags:
  --cwd <dir>           the app directory (default: the current directory)
  --config <file>       default: <cwd>/icon-generator.json
  --format text|github  default: text (commands only)
  -h, --help
  -v, --version`;

const COMMANDS: Record<string, { run(args: string[], ctx: Ctx): Promise<number> }> = { init, generate, check };

const stdio: Out = {
  stdout: (s) => process.stdout.write(s + "\n"),
  stderr: (s) => process.stderr.write(s + "\n"),
};

export interface Io {
  // stdin and stdout are a terminal and TERM is not "dumb"; tests pass false.
  tty: boolean;
}

const GRAPHICS = ["auto", "kitty", "iterm2", "blocks"];

export async function main(argv: string[], out: Out = stdio, io: Io = { tty: false }): Promise<number> {
  let format: Format = "text";
  try {
    const { values, tokens } = parseArgs({
      args: argv,
      options: {
        cwd: { type: "string" },
        config: { type: "string" },
        format: { type: "string" },
        interactive: { type: "boolean", short: "i" },
        graphics: { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
      strict: false,
      allowPositionals: true,
      tokens: true,
    });
    if (values.version) {
      out.stdout(pkg.version);
      return 0;
    }
    if (values.help) {
      out.stdout(USAGE);
      return 0;
    }
    if (values.format !== undefined && values.format !== "text" && values.format !== "github") {
      out.stderr(`--format must be text or github\n\n${USAGE}`);
      return 2;
    }
    format = (values.format as Format | undefined) ?? "text";
    // Global flags are taken out; the rest goes to the command, which parses it strictly.
    const global = new Set(["cwd", "config", "format", "interactive", "graphics"]);
    const rest: string[] = [];
    let command: string | undefined;
    for (const t of tokens) {
      if (t.kind === "positional" && command === undefined) command = t.value;
      else if (t.kind === "option" && global.has(t.name)) continue;
      else if (t.kind === "option") rest.push(t.inlineValue ? `${t.rawName}=${t.value}` : t.rawName);
      else if (t.kind === "positional") rest.push(t.value);
    }
    const start = resolve(typeof values.cwd === "string" ? values.cwd : process.cwd());
    if (values.interactive === true || command === "interactive" || (command === undefined && io.tty)) {
      let refusal: string | null = null;
      if (command !== undefined && command !== "interactive") refusal = "-i takes no command";
      else if (rest.length > 0) refusal = `interactive mode takes no command flags: ${rest.join(" ")}`;
      else if (values.format !== undefined) refusal = "--format applies to init, generate and check";
      else if (values.graphics !== undefined && !GRAPHICS.includes(values.graphics as string))
        refusal = "--graphics must be auto, kitty, iterm2 or blocks";
      else if (!io.tty) refusal = "interactive mode needs a terminal; run init, generate or check instead";
      if (refusal) {
        out.stderr(`icon-generator: ${refusal}\n\n${USAGE}`);
        return 2;
      }
      const configPath = typeof values.config === "string" ? resolve(start, values.config) : null;
      const graphics = (values.graphics ?? "auto") as InteractiveOptions["graphics"];
      return await (await import("./tui/main")).interactive({ start, configPath, graphics }, out);
    }
    if (values.graphics !== undefined) {
      out.stderr(`icon-generator: --graphics applies to interactive mode\n\n${USAGE}`);
      return 2;
    }
    const cmd = command ? COMMANDS[command] : undefined;
    if (!cmd) {
      out.stderr(`${command ? `unknown command "${command}"` : "no command"}\n\n${USAGE}`);
      return 2;
    }
    const configPath =
      typeof values.config === "string" ? resolve(start, values.config) : join(start, "icon-generator.json");
    return await cmd.run(rest, { cwd: start, configPath, format, out });
  } catch (e) {
    if (
      e instanceof Fatal ||
      e instanceof ConfigError ||
      e instanceof MarkError ||
      e instanceof JsonError ||
      e instanceof LockError ||
      (e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")
    ) {
      const usage = (e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS") ? `\n\n${USAGE}` : "";
      out.stderr(fatalLine((e as Error).message, format) + usage);
      return 2;
    }
    out.stderr(fatalLine(e instanceof Error ? (e.stack ?? e.message) : String(e), format));
    return 2;
  }
}

if (import.meta.main)
  process.exit(
    await main(process.argv.slice(2), stdio, {
      tty: !!process.stdin.isTTY && !!process.stdout.isTTY && process.env.TERM !== "dumb",
    }),
  );
