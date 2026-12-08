// Every file read, render and command run the editor does; update.ts stays pure.
import { basename, join } from "node:path";
import {
  ConfigError,
  JsonError,
  LockError,
  MarkError,
  parseConfig,
  parseMark,
  type Image,
  type ResolvedConfig,
} from "../core";
import * as check from "../commands/check";
import * as generate from "../commands/generate";
import { Fatal, splitBom, type Ctx } from "../commands/load";
import { loadAssets, readIfExists, writeIfChanged } from "../io/files";
import { measureMark } from "../io/measure";
import { render } from "../io/render";
import { fileLine } from "../output";
import { completions, findBelow, findUp } from "./discover";
import type { Effect, Event } from "./state";

// Behind the picture; scenes are opaque except their rounded wallpaper corners.
const PANEL = [0x20, 0x20, 0x20];

function messageOf(e: unknown): string {
  if (e instanceof WebAssembly.RuntimeError)
    return `the renderer failed (${e.message}); quit and run supernsh-icon-generator generate`;
  return e instanceof Error ? e.message : String(e);
}

function known(e: unknown): boolean {
  return (
    e instanceof Fatal ||
    e instanceof ConfigError ||
    e instanceof MarkError ||
    e instanceof JsonError ||
    e instanceof LockError ||
    typeof (e as { code?: unknown }).code === "string"
  );
}

async function readText(path: string): Promise<string | null> {
  const bytes = await readIfExists(path);
  // Keeps a BOM, so Save can write it back.
  return bytes ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) : null;
}

function capture(dir: string, configPath: string): { ctx: Ctx; lines: string[] } {
  const lines: string[] = [];
  const push = (s: string) => void lines.push(...s.split("\n"));
  return { ctx: { cwd: dir, configPath, format: "text", out: { stdout: push, stderr: push } }, lines };
}

async function diskSummary(dir: string, configPath: string): Promise<string> {
  const { ctx, lines } = capture(dir, configPath);
  try {
    await check.run([], ctx);
  } catch (e) {
    return `check failed: ${messageOf(e)}`;
  }
  const last = lines.at(-1) ?? "";
  if (last.startsWith("icon-generator: ")) return "no problems";
  return last.replace(' ignored by icon-generator.json "ignore"', " ignored");
}

export function flatten(img: Image): Image {
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = img.data[i + 3]! / 255;
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(img.data[i + c]! * a + PANEL[c]! * (1 - a));
    data[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data };
}

async function load(dir: string, configPath: string): Promise<Event> {
  let nshPath = join(dir, "nsh.json");
  const app = { dir, configPath, nshText: null as string | null };
  let raw: string | null;
  try {
    raw = await readText(configPath);
  } catch (e) {
    return { kind: "loaded", app, text: null, config: null, errors: [messageOf(e)] };
  }
  let config = null;
  const errors: string[] = [];
  if (raw !== null) {
    try {
      const r = parseConfig(JSON.parse(splitBom(raw)[1]));
      if ("errors" in r) errors.push(...r.errors.map((e) => e.message));
      else {
        config = r.config;
        nshPath = join(dir, r.config.nshJson ?? "nsh.json");
      }
    } catch (e) {
      errors.push(`${basename(configPath)} is not valid JSON: ${messageOf(e)}`);
    }
  }
  const nsh = await readText(nshPath).catch(() => null);
  if (nsh !== null) {
    try {
      JSON.parse(splitBom(nsh)[1]);
      app.nshText = splitBom(nsh)[1];
    } catch {
      app.nshText = null;
    }
  }
  return { kind: "loaded", app, text: raw, config, errors };
}

export async function perform(effect: Effect, dispatch: (event: Event) => void): Promise<void> {
  switch (effect.kind) {
    case "discover": {
      const up = await findUp(effect.start);
      if (up || effect.typed)
        return dispatch({ kind: "found", start: effect.start, dir: up ?? effect.start, apps: [], stopped: false });
      const { apps, stopped } = await findBelow(effect.start);
      return dispatch({ kind: "found", start: effect.start, dir: null, apps, stopped });
    }
    case "load":
      return dispatch(await load(effect.dir, effect.configPath));
    case "source":
      try {
        const config = { source: effect.path, viewBox: effect.viewBox } as ResolvedConfig;
        const assets = await loadAssets(config, effect.dir);
        if (assets.source.kind === "svg") parseMark(assets.source.text, effect.path);
        const metrics = await measureMark(assets, config);
        return dispatch({ kind: "source", source: { kind: "ok", path: effect.path, assets, metrics } });
      } catch (e) {
        return dispatch({ kind: "source", source: { kind: "error", path: effect.path, message: messageOf(e) } });
      }
    case "preview":
      try {
        const image = flatten(render(effect.svg, effect.width));
        return dispatch({ kind: "preview", gen: effect.gen, image, error: null });
      } catch (e) {
        return dispatch({ kind: "preview", gen: effect.gen, image: null, error: messageOf(e) });
      }
    case "complete":
      return dispatch({
        kind: "completions",
        row: effect.row,
        items: await completions(effect.dir, effect.text, { dirsOnly: effect.dirsOnly }),
      });
    case "read-config":
      return dispatch({ kind: "save-plan", diskText: await readText(effect.configPath).catch(() => null) });
    case "check":
      return dispatch({ kind: "disk", summary: await diskSummary(effect.dir, effect.configPath) });
    case "save":
      return save(effect, dispatch);
    case "quit":
      return;
  }
}

async function save(effect: Extract<Effect, { kind: "save" }>, dispatch: (event: Event) => void): Promise<void> {
  const name = basename(effect.configPath);
  let written: string | null = null;
  const head: string[] = [];
  if (effect.write) {
    try {
      const old = await readText(effect.configPath).catch(() => null);
      const text = (old === null ? "" : splitBom(old)[0]) + effect.text;
      const changed = await writeIfChanged(effect.configPath, new TextEncoder().encode(text));
      head.push(fileLine(changed ? "wrote" : "unchanged", name));
      written = text;
    } catch (e) {
      const message = `${name} was not saved: ${messageOf(e)}`;
      return dispatch({ kind: "failed", title: "Not saved", message, written: null });
    }
  }
  const { ctx, lines } = capture(effect.dir, effect.configPath);
  let code: number;
  try {
    code = await generate.run([], ctx);
  } catch (e) {
    // Every error ends the "saving" dialog: no key gets out of it while it is open.
    const why = known(e) || !(e instanceof Error) ? messageOf(e) : (e.stack ?? e.message);
    const message = written
      ? `${name} was saved; generate failed: ${why}. Fix it and save again, or run supernsh-icon-generator generate`
      : `generate failed: ${why}`;
    return dispatch({ kind: "failed", title: "Generate failed", message, written });
  }
  dispatch({ kind: "disk", summary: await diskSummary(effect.dir, effect.configPath) });
  dispatch({ kind: "saved", text: written, lines: [...head, ...lines], exitCode: code });
}
