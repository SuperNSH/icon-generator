// Builds interactive-mode states from the fixture app, for the update and view tests.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig, type Config } from "../src/core";
import type { Key } from "../src/tui/keys";
import { initialState, type Effect, type State } from "../src/tui/state";
import { update } from "../src/tui/update";
import { fixture } from "./helpers";

export const APP = fixture("app");
const text = readFileSync(join(APP, "icon-generator.json"), "utf8");
const nshText = readFileSync(join(APP, "nsh.json"), "utf8");
const mark = readFileSync(join(APP, "mark.svg"), "utf8");
const lock = JSON.parse(readFileSync(join(APP, "assets/icons/icon-generator.lock.json"), "utf8"));

export function key(name: string, mods: Partial<Key> = {}): Key {
  return { name, ctrl: false, alt: false, shift: false, ...([...name].length === 1 ? { text: name } : {}), ...mods };
}

export const ctrl = (name: string) => key(name, { ctrl: true });

// Each string is one key: a single character, or a name such as "down" or "enter".
export function press(s: State, ...keys: (string | Key)[]): [State, Effect[]] {
  return update(s, { kind: "keys", keys: keys.map((k) => (typeof k === "string" ? key(k) : k)) });
}

export function editing(size = { cols: 80, rows: 24 }, config?: Config): State {
  const r = parseConfig(JSON.parse(text));
  if ("errors" in r) throw new Error("fixture config");
  let s = initialState(size, { graphics: "blocks", truecolor: true }, APP, null);
  [s] = update(s, {
    kind: "loaded",
    app: { dir: APP, configPath: join(APP, "icon-generator.json"), nshText },
    text,
    config: config ?? r.config,
    errors: [],
  });
  [s] = update(s, {
    kind: "source",
    source: {
      kind: "ok",
      path: "mark.svg",
      assets: { source: { kind: "svg", path: "mark.svg", text: mark } },
      metrics: lock.mark,
    },
  });
  return s;
}
