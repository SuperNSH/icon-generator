import { isAbsolute, relative } from "node:path";
import { toPosix, type Problem } from "./core";

export type Format = "text" | "github";

export interface Out {
  stdout(s: string): void;
  stderr(s: string): void;
}

export function fileLine(verb: string, path: string, size?: number): string {
  const v = verb.padEnd(10);
  if (size === undefined) return `${v} ${path}`;
  return `${v} ${path.padEnd(38)} ${size}x${size}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function summary(problems: Problem[], ignored: number): string {
  const errors = problems.filter((p) => p.severity === "error").length;
  const warns = problems.length - errors;
  const parts: string[] = [];
  if (errors > 0) parts.push(plural(errors, "error"));
  if (warns > 0) parts.push(plural(warns, "warning"));
  const note = `${ignored} ignored by icon-generator.json "ignore"`;
  if (parts.length === 0) return ignored > 0 ? note : "no problems";
  return parts.join(", ") + (ignored > 0 ? ` (${note})` : "");
}

// GitHub annotations want paths from the repository root.
function githubPath(file: string, cwd: string): string {
  const ws = process.env.GITHUB_WORKSPACE;
  const abs = isAbsolute(file) ? file : `${cwd}/${file}`;
  return toPosix(ws ? relative(ws, abs) : relative(process.cwd(), abs));
}

function escapeData(s: string): string {
  return s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function escapeProp(s: string): string {
  return escapeData(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

export function problemLines(problems: Problem[], format: Format, cwd: string): string[] {
  if (format === "github")
    return problems.map((p) => {
      const kind = p.severity === "error" ? "error" : "warning";
      const file = p.file ? `file=${escapeProp(githubPath(p.file, cwd))},` : "";
      return `::${kind} ${file}title=${escapeProp(p.id)}::${escapeData(`${p.message} ${p.fix}`)}`;
    });
  const width = Math.max(0, ...problems.map((p) => p.id.length));
  return problems.flatMap((p) => [
    `${p.severity.padEnd(6)} ${p.id.padEnd(width)}  ${p.message}`,
    `${" ".repeat(7)}fix: ${p.fix}`,
  ]);
}

export function fatalLine(message: string, format: Format): string {
  return format === "github" ? `::error title=icon-generator::${escapeData(message)}` : `icon-generator: ${message}`;
}
