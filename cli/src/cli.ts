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

const USAGE = `usage: supernsh-icon-generator <command> [flags]

commands:
  init       write a starting icon-generator.json
             --source <file> --background <hex> --color <hex|original> --out <dir> --force
  generate   write every platform's icon, the lock and nsh.json "icon"
             --dry-run
  check      fail when icons are missing, stale or break a platform rule; never writes
             --deny-warnings

global flags:
  --cwd <dir>           the app directory (default: the current directory)
  --config <file>       default: <cwd>/icon-generator.json
  --format text|github  default: text
  -h, --help
  -v, --version`;

const COMMANDS: Record<string, { run(args: string[], ctx: Ctx): Promise<number> }> = { init, generate, check };

const stdio: Out = {
  stdout: (s) => process.stdout.write(s + "\n"),
  stderr: (s) => process.stderr.write(s + "\n"),
};

export async function main(argv: string[], out: Out = stdio): Promise<number> {
  let format: Format = "text";
  try {
    const { values, tokens } = parseArgs({
      args: argv,
      options: {
        cwd: { type: "string" },
        config: { type: "string" },
        format: { type: "string" },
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
    const global = new Set(["cwd", "config", "format"]);
    const rest: string[] = [];
    let command: string | undefined;
    for (const t of tokens) {
      if (t.kind === "positional" && command === undefined) command = t.value;
      else if (t.kind === "option" && global.has(t.name)) continue;
      else if (t.kind === "option") rest.push(t.inlineValue ? `${t.rawName}=${t.value}` : t.rawName);
      else if (t.kind === "positional") rest.push(t.value);
    }
    const cmd = command ? COMMANDS[command] : undefined;
    if (!cmd) {
      out.stderr(`${command ? `unknown command "${command}"` : "no command"}\n\n${USAGE}`);
      return 2;
    }
    const cwd = resolve(typeof values.cwd === "string" ? values.cwd : process.cwd());
    const configPath =
      typeof values.config === "string" ? resolve(cwd, values.config) : join(cwd, "icon-generator.json");
    return await cmd.run(rest, { cwd, configPath, format, out });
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

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
