// The reducer: update(state, event) -> [state, effects]. Pure: every file and terminal touch is an effect.
import { join, resolve } from "node:path";
import { SCENE_IDS, composeAll, formatConfig, markPresets, readNshIcon, withIgnore, type Config } from "../core";
import { isHex } from "../core/color";
import { initialConfig } from "../commands/init";
import type { EngineEvent } from "./loop";
import type { Key } from "./keys";
import { commonPrefix } from "./discover";
import { configDiff, rewritesForm } from "./diff";
import { ACCENTS, PRESETS, derive, fields, isDirty, layout, newRows, storedPath, tooSmall, type Row } from "./fields";
import { EMPTY_CONFIG, type Effect, type Event, type State } from "./state";

type Out = [State, Effect[]];

export function update(s: State, ev: Event | EngineEvent): Out {
  const [next, fx] = handle(s, ev);
  return settle(next, fx);
}

function handle(s: State, ev: Event | EngineEvent): Out {
  switch (ev.kind) {
    case "keys": {
      let state = s;
      const fx: Effect[] = [];
      for (const k of ev.keys) {
        const [n, f] = onKey(state.status ? { ...state, status: "" } : state, k);
        state = n;
        fx.push(...f);
        if (f.some((e) => e.kind === "quit")) break;
      }
      return [state, fx];
    }
    case "resize":
      return [{ ...s, size: { cols: ev.cols, rows: ev.rows } }, []];
    case "eof":
      return [{ ...s, eof: true }, [{ kind: "quit", code: 0 }]];
    case "log":
      return [{ ...s, status: ev.text.split("\n")[0] ?? "" }, []];
    case "found":
      if (ev.dir) return [s, [{ kind: "load", dir: ev.dir, configPath: join(ev.dir, "icon-generator.json") }]];
      return [
        { ...s, picker: { start: ev.start, apps: ev.apps, stopped: ev.stopped }, mode: { kind: "pick", cursor: 0 } },
        [],
      ];
    case "loaded":
      return loaded(s, ev);
    case "source":
      return sourced(s, ev.source);
    case "preview":
      if (ev.gen < s.preview.want) return [s, []];
      return [{ ...s, preview: { ...s.preview, have: ev.gen, image: ev.image, error: ev.error } }, []];
    case "completions": {
      if (!s.edit || s.edit.row !== ev.row) return [s, []];
      const prefix = commonPrefix(ev.items);
      if (prefix.length > s.edit.text.length)
        return [{ ...s, edit: { ...s.edit, text: prefix, cursor: [...prefix].length, completions: null } }, []];
      return [{ ...s, edit: { ...s.edit, completions: ev.items } }, []];
    }
    case "save-plan":
      return [{ ...s, dialog: savePlan(s, ev.diskText) }, []];
    case "saved": {
      const after = s.dialog?.kind === "saving" ? s.dialog.after : "stay";
      const state: State = {
        ...s,
        saved: formatConfig(s.draft),
        loadedText: ev.text ?? s.loadedText,
        dialog: { kind: "saved", lines: ev.lines, exitCode: ev.exitCode, top: 0 },
      };
      return [state, after === "quit" ? [{ kind: "quit", code: 0 }] : []];
    }
    case "disk":
      return [{ ...s, disk: ev.summary }, []];
    case "failed": {
      const written = ev.written === null ? {} : { saved: formatConfig(s.draft), loadedText: ev.written };
      return [{ ...s, ...written, dialog: { kind: "failed", title: ev.title, message: ev.message } }, []];
    }
  }
}

function loaded(s: State, ev: Extract<Event, { kind: "loaded" }>): Out {
  const base: State = {
    ...s,
    app: ev.app,
    loadedText: ev.text,
    edit: null,
    dialog: null,
    focus: { pane: "settings", row: 0, top: 0, open: null },
  };
  if (ev.errors.length > 0) return [{ ...base, mode: { kind: "load-error", errors: ev.errors, cursor: 0 } }, []];
  if (!ev.config) return startNew(base);
  const state: State = {
    ...base,
    mode: { kind: "edit" },
    draft: ev.config,
    saved: formatConfig(ev.config),
    loadedText: ev.text,
    source: { kind: "loading", path: ev.config.source },
  };
  return [state, [loadSource(state, ev.config.source), check(state)]];
}

// nsh.json's "icon", when it is a PNG, is offered as the source with its own colours, as init does.
function startNew(s: State): Out {
  let icon: unknown;
  try {
    icon = s.app?.nshText ? readNshIcon(s.app.nshText).icon : undefined;
  } catch {
    icon = undefined;
  }
  const png = typeof icon === "string" && /\.png$/i.test(icon) ? icon : null;
  const draft: Config = png ? { ...EMPTY_CONFIG, source: png, mark: { color: "original" } } : EMPTY_CONFIG;
  const state: State = {
    ...s,
    mode: { kind: "new", cursor: 0 },
    draft,
    saved: null,
    source: png ? { kind: "loading", path: png } : { kind: "none" },
  };
  return [state, png ? [loadSource(state, png)] : []];
}

function check(s: State): Effect {
  return { kind: "check", dir: s.app!.dir, configPath: s.app!.configPath };
}

function saveEffect(s: State): Effect {
  return {
    kind: "save",
    dir: s.app!.dir,
    configPath: s.app!.configPath,
    text: formatConfig(s.draft),
    write: isDirty(s),
  };
}

function loadSource(s: State, path: string): Effect {
  return { kind: "source", dir: s.app!.dir, path, viewBox: s.draft.viewBox ?? null };
}

function sourced(s: State, source: State["source"]): Out {
  if (source.kind === "loading" || source.kind === "none") return [s, []];
  // The answer to a path typed in the source field: only a source that loads reaches the draft.
  if (s.edit?.row === "source") {
    if (source.path !== storedPath(s.app!.dir, s.edit.text)) return [s, []];
    if (source.kind === "error") return [{ ...s, edit: { ...s.edit, error: source.message } }, []];
    return [{ ...s, edit: null, source, draft: { ...s.draft, source: source.path } }, []];
  }
  if (source.path !== s.draft.source) return [s, []];
  return [{ ...s, source }, []];
}

function savePlan(s: State, diskText: string | null): State["dialog"] {
  const d = derive(s);
  const dirty = isDirty(s);
  const files =
    d.resolved && s.source.kind === "ok"
      ? [...composeAll(d.resolved, s.source.assets).map((j) => j.file), "icon-generator.lock.json"]
      : [];
  const nsh = d.resolved?.nshJson ?? "nsh.json";
  let disk: "same" | "changed" | "new" = "same";
  if (diskText === null) disk = "new";
  else if (diskText !== s.loadedText) disk = "changed";
  return {
    kind: "save",
    changes: dirty ? configDiff(diskText, formatConfig(s.draft)) : [],
    files,
    errors: d.shown.filter((p) => p.severity === "error").length,
    disk,
    rewrites: dirty && diskText !== null && rewritesForm(diskText),
    blocked: s.app?.nshText === null ? `nsh.json not found at ${nsh} (set "nshJson" in icon-generator.json)` : null,
    top: 0,
  };
}

// Why Save is refused now, or null.
export function saveRefusal(s: State): string | null {
  const d = derive(s);
  if (d.errors.length > 0) return `icon-generator.json would not parse: ${d.errors[0]}`;
  if (s.source.kind === "error") return `the source did not load: ${s.source.message}`;
  if (s.source.kind !== "ok") return "the source is still loading";
  return null;
}

const isCtrlC = (k: Key) => k.ctrl && k.name === "c";

function quit(s: State): Out {
  if (s.mode.kind === "edit" && isDirty(s)) {
    const changes = configDiff(s.saved, formatConfig(s.draft)).length;
    return [{ ...s, edit: null, dialog: { kind: "quit", changes, canSave: saveRefusal(s) } }, []];
  }
  return [s, [{ kind: "quit", code: 0 }]];
}

function onKey(s: State, k: Key): Out {
  if (tooSmall(s.size) && !s.edit && !s.dialog) {
    if (k.name === "q" || isCtrlC(k)) return quit(s);
    return [s, []];
  }
  if (s.edit) return editKey(s, k);
  if (s.dialog) return dialogKey(s, k);
  switch (s.mode.kind) {
    case "probing":
      return k.name === "q" || isCtrlC(k) ? [s, [{ kind: "quit", code: 0 }]] : [s, []];
    case "pick":
      return pickKey(s, s.mode.cursor, k);
    case "load-error":
      return loadErrorKey(s, s.mode.cursor, k);
    case "new":
      return newKey(s, s.mode.cursor, k);
    case "edit":
      return s.focus.pane === "problems" ? problemsKey(s, k) : settingsKey(s, k);
  }
}

function moveCursor(cursor: number, count: number, k: Key): number | null {
  if (k.name === "down" || (k.name === "tab" && !k.shift)) return (cursor + 1) % count;
  if (k.name === "up" || (k.name === "tab" && k.shift)) return (cursor - 1 + count) % count;
  if (k.name === "home") return 0;
  if (k.name === "end") return count - 1;
  return null;
}

function pickKey(s: State, cursor: number, k: Key): Out {
  const apps = s.picker?.apps ?? [];
  if (k.name === "q" || isCtrlC(k)) return [s, [{ kind: "quit", code: 0 }]];
  const moved = moveCursor(cursor, apps.length + 1, k);
  if (moved !== null) return [{ ...s, mode: { kind: "pick", cursor: moved } }, []];
  if (k.name !== "enter") return [s, []];
  const app = apps[cursor];
  if (app)
    return [
      { ...s, mode: { kind: "probing" } },
      [{ kind: "load", dir: app.dir, configPath: join(app.dir, "icon-generator.json") }],
    ];
  return [{ ...s, edit: { row: "pick.dir", text: "", cursor: 0, completions: null, error: null } }, []];
}

function loadErrorKey(s: State, cursor: number, k: Key): Out {
  const actions = ["r", "n", "q"];
  const moved = moveCursor(cursor, actions.length, k);
  if (moved !== null)
    return [{ ...s, mode: { kind: "load-error", errors: (s.mode as { errors: string[] }).errors, cursor: moved } }, []];
  const action = k.name === "enter" ? actions[cursor] : k.name;
  if (action === "q" || isCtrlC(k)) return [s, [{ kind: "quit", code: 0 }]];
  if (action === "r" && s.app) return [s, [{ kind: "load", dir: s.app.dir, configPath: s.app.configPath }]];
  if (action === "n") return startNew(s);
  return [s, []];
}

function openEdit(s: State, row: Row): State {
  const text = row.text?.initial ?? "";
  return { ...s, edit: { row: row.id, text, cursor: [...text].length, completions: null, error: null } };
}

function newKey(s: State, cursor: number, k: Key): Out {
  const rows = newRows(s);
  if (k.name === "q" || isCtrlC(k)) return [s, [{ kind: "quit", code: 0 }]];
  if (k.name === "escape") return s.picker ? [{ ...s, mode: { kind: "pick", cursor: 0 }, app: null }, []] : [s, []];
  const moved = moveCursor(cursor, rows.length, k);
  if (moved !== null) return [{ ...s, mode: { kind: "new", cursor: moved } }, []];
  const row = rows[cursor]!;
  if (row.id === "new.bg" && /^[1-8]$/.test(k.name))
    return [{ ...s, draft: { ...s.draft, background: PRESETS[Number(k.name) - 1]! } }, []];
  if (row.id === "new.color") {
    const pick: Record<string, string> = { w: "#ffffff", b: "#000000", o: "original" };
    if (k.name === "c" && isHex(s.draft.background)) pick.c = markPresets(s.draft.background)[2]!;
    const color = pick[k.name];
    if (color) return [{ ...s, draft: { ...s.draft, mark: { color } } }, []];
  }
  if (k.name !== "enter") return [s, []];
  if (row.id !== "new.continue") return [openEdit(s, row), []];
  if (s.source.kind !== "ok") return [{ ...s, status: "choose a source that loads" }, []];
  if (!isHex(s.draft.background)) return [{ ...s, status: "the background must be a colour like #315bd6" }, []];
  const dir = s.app!.dir;
  const color = s.draft.mark?.color ?? "#ffffff";
  let draft: Config;
  try {
    draft = initialConfig({ source: s.draft.source, background: s.draft.background, color }, dir, dir);
  } catch (e) {
    return [{ ...s, status: (e as Error).message }, []];
  }
  return [{ ...s, mode: { kind: "edit" }, draft, saved: null }, []];
}

function editKey(s: State, k: Key): Out {
  const e = s.edit!;
  if (k.name === "escape" || isCtrlC(k)) return [{ ...s, edit: null }, []];
  const chars = [...e.text];
  const put = (text: string[], cursor: number): Out => [
    { ...s, edit: { ...e, text: text.join(""), cursor, completions: null, error: null } },
    [],
  ];
  const path = e.row === "source" || e.row === "pick.dir";
  switch (k.name) {
    case "enter":
      return commit(s);
    case "tab":
      if (!path || k.shift) return [s, []];
      return [
        s,
        [
          {
            kind: "complete",
            row: e.row,
            dir: e.row === "pick.dir" ? s.start : s.app!.dir,
            text: e.text,
            dirsOnly: e.row === "pick.dir",
          },
        ],
      ];
    case "left":
      return [{ ...s, edit: { ...e, cursor: Math.max(0, e.cursor - 1) } }, []];
    case "right":
      return [{ ...s, edit: { ...e, cursor: Math.min(chars.length, e.cursor + 1) } }, []];
    case "home":
      return [{ ...s, edit: { ...e, cursor: 0 } }, []];
    case "end":
      return [{ ...s, edit: { ...e, cursor: chars.length } }, []];
    case "backspace":
      if (e.cursor === 0) return [s, []];
      return put([...chars.slice(0, e.cursor - 1), ...chars.slice(e.cursor)], e.cursor - 1);
    case "delete":
      return put([...chars.slice(0, e.cursor), ...chars.slice(e.cursor + 1)], e.cursor);
    case "paste": {
      const add = [...(k.text ?? "").replaceAll("\n", "")];
      return put([...chars.slice(0, e.cursor), ...add, ...chars.slice(e.cursor)], e.cursor + add.length);
    }
  }
  if (k.ctrl) {
    if (k.name === "a") return [{ ...s, edit: { ...e, cursor: 0 } }, []];
    if (k.name === "e") return [{ ...s, edit: { ...e, cursor: chars.length } }, []];
    if (k.name === "u") return put([], 0);
    return [s, []];
  }
  if (k.text && [...k.text].length === 1 && k.text >= " ")
    return put([...chars.slice(0, e.cursor), k.text, ...chars.slice(e.cursor)], e.cursor + 1);
  return [s, []];
}

function commit(s: State): Out {
  const e = s.edit!;
  if (e.row === "pick.dir") {
    if (e.text.trim() === "") return [s, []];
    return [
      { ...s, edit: null, mode: { kind: "probing" } },
      [{ kind: "discover", start: resolve(s.start, e.text.trim()), typed: true }],
    ];
  }
  if (e.row === "source") {
    if (e.text.trim() === "") return [{ ...s, edit: { ...e, error: "type the path of an .svg or .png" } }, []];
    return [
      { ...s, edit: { ...e, error: null }, status: "loading..." },
      [loadSource(s, storedPath(s.app!.dir, e.text))],
    ];
  }
  const rows = s.mode.kind === "new" ? newRows(s) : fields(s);
  const row = rows.find((r) => r.id === e.row);
  const result = row?.text?.apply?.(s.draft, e.text);
  if (result === undefined) return [{ ...s, edit: null }, []];
  if (typeof result === "string") return [{ ...s, edit: { ...e, error: result } }, []];
  return [{ ...s, edit: null, draft: result }, []];
}

function dialogKey(s: State, k: Key): Out {
  const d = s.dialog!;
  const close: Out = [{ ...s, dialog: null }, []];
  const scroll = (top: number): Out => [{ ...s, dialog: { ...d, top: Math.max(0, top) } as State["dialog"] }, []];
  switch (d.kind) {
    case "help":
      if (k.name === "up") return scroll(d.top - 1);
      if (k.name === "down") return scroll(d.top + 1);
      return k.name === "escape" || k.name === "?" || k.name === "q" || k.name === "enter" || isCtrlC(k)
        ? close
        : [s, []];
    case "save":
      if (k.name === "up") return scroll(d.top - 1);
      if (k.name === "down") return scroll(d.top + 1);
      if (k.name === "escape" || isCtrlC(k)) return close;
      if (k.name === "enter" && !d.blocked)
        return [{ ...s, dialog: { kind: "saving", after: "stay" } }, [saveEffect(s)]];
      return [s, []];
    case "saving":
      return [s, []];
    case "saved":
      if (k.name === "up") return scroll(d.top - 1);
      if (k.name === "down") return scroll(d.top + 1);
      return k.name === "enter" || k.name === "escape" || isCtrlC(k) ? close : [s, []];
    case "failed":
      return k.name === "enter" || k.name === "escape" || isCtrlC(k) ? close : [s, []];
    case "quit":
      if (k.name === "d" || isCtrlC(k)) return [s, [{ kind: "quit", code: 0 }]];
      if (k.name === "escape") return close;
      if (k.name === "s" && d.canSave === null)
        return [{ ...s, dialog: { kind: "saving", after: "quit" } }, [saveEffect(s)]];
      return [s, []];
  }
}

// Keys the editor and the problems list share.
function common(s: State, k: Key): Out | null {
  if (k.name === "q" || isCtrlC(k)) return quit(s);
  if (k.name === "?") return [{ ...s, dialog: { kind: "help", top: 0 } }, []];
  if (k.name === "s" && (k.ctrl || !k.shift)) {
    const refusal = saveRefusal(s);
    return refusal ? [{ ...s, status: refusal }, []] : [s, [{ kind: "read-config", configPath: s.app!.configPath }]];
  }
  if (k.ctrl) return [s, []];
  if (k.name === "[" || k.name === "]") return [shiftScene(s, k.name === "]" ? 1 : -1), []];
  if (k.name === "w") return [{ ...s, scene: { ...s.scene, tone: s.scene.tone === "light" ? "dark" : "light" } }, []];
  if (k.name === "a") return [{ ...s, scene: { ...s.scene, accent: (s.scene.accent + 1) % ACCENTS.length } }, []];
  return null;
}

function shiftScene(s: State, n: number): State {
  const list = derive(s).scenes;
  if (list.length === 0) return s;
  const i = Math.max(
    0,
    list.findIndex((x) => x.id === s.scene.id),
  );
  const next = list[(i + n + list.length) % list.length]!;
  return { ...s, scene: { ...s.scene, id: next.id, pinned: true } };
}

// Problems as the list shows them: those shown, then the ignored ones.
export function problemList(s: State) {
  const d = derive(s);
  return [...d.shown, ...d.ignored];
}

function problemsKey(s: State, k: Key): Out {
  const shared = common(s, k);
  if (shared) return shared;
  const list = problemList(s);
  const row = s.focus.row;
  const moved = pageMove(row, Math.max(1, list.length), k, layout(s.size).settings.h - 2);
  if (moved !== null) return [{ ...s, focus: { ...s.focus, row: moved } }, []];
  if (k.name === "escape") return [{ ...s, focus: { pane: "settings", row: 0, top: 0, open: s.focus.open } }, []];
  const p = list[row];
  if (!p) return [s, []];
  if (k.name === "i" && p.severity === "warn") {
    const on = !(s.draft.ignore ?? []).includes(p.id);
    return [{ ...s, draft: withIgnore(s.draft, p.id, on) }, []];
  }
  if (k.name === "enter" && p.platform) {
    const first = derive(s).scenes.find((x) => x.platform === p.platform);
    const scene = first ? { ...s.scene, id: first.id, pinned: true } : s.scene;
    return [{ ...s, scene, focus: { pane: "settings", row: 0, top: 0, open: s.focus.open } }, []];
  }
  return [s, []];
}

function pageMove(row: number, count: number, k: Key, page: number): number | null {
  if (k.name === "down") return Math.min(count - 1, row + 1);
  if (k.name === "up") return Math.max(0, row - 1);
  if (k.name === "pagedown") return Math.min(count - 1, row + page);
  if (k.name === "pageup") return Math.max(0, row - page);
  if (k.name === "home") return 0;
  if (k.name === "end") return count - 1;
  return null;
}

function settingsKey(s: State, k: Key): Out {
  const shared = common(s, k);
  if (shared) return shared;
  const rows = fields(s);
  const row = rows[s.focus.row];
  if (k.name === "p") return [{ ...s, focus: { ...s.focus, pane: "problems", row: 0 } }, []];
  const wraps = k.name === "tab" || k.name === "up" || k.name === "down";
  const moved = wraps
    ? moveCursor(s.focus.row, rows.length, k)
    : pageMove(s.focus.row, rows.length, k, layout(s.size).settings.h - 2);
  if (moved !== null) return [focusRow(s, rows, moved), []];
  if (!row) return [s, []];
  const set = (draft: Config): Out => [{ ...s, draft }, []];
  const steps: Record<string, number> = { left: -1, right: 1, "-": -1, "+": 1, "=": 1 };
  const step = steps[k.name];
  if (step !== undefined && row.step) return set(row.step(s.draft, k.shift ? step * 10 : step));
  if (k.name === " " && row.toggle) return set(row.toggle(s.draft));
  if ((k.name === "delete" || k.name === "backspace") && row.reset) return set(row.reset(s.draft));
  if (/^[1-8]$/.test(k.name) && row.id.startsWith("bg.stop.") && row.text?.apply) {
    const next = row.text.apply(s.draft, PRESETS[Number(k.name) - 1]!);
    return typeof next === "string" ? [s, []] : set(next);
  }
  if (k.name !== "enter") return [s, []];
  if (row.enter === "edit") return [openEdit(s, row), []];
  if (row.enter === "next" && row.step) return set(row.step(s.draft, 1));
  if (row.enter === "open" && row.platform) {
    // Opening one platform closes another, which can shift the rows above this one.
    const opened = { ...s, focus: { ...s.focus, open: s.focus.open === row.platform ? null : row.platform } };
    return [{ ...opened, focus: { ...opened.focus, row: fields(opened).findIndex((r) => r.id === row.id) } }, []];
  }
  return [s, []];
}

// Moving into another platform's rows shows that platform's first scene, unless [ or ] pinned one.
function focusRow(s: State, rows: Row[], n: number): State {
  const before = rows[s.focus.row]?.platform;
  const after = rows[n]?.platform;
  let scene = s.scene;
  if (after && after !== before) {
    const first = derive(s).scenes.find((x) => x.platform === after);
    if (first) scene = { ...scene, id: first.id, pinned: false };
  }
  return { ...s, scene, focus: { ...s.focus, row: n } };
}

// After every event: keep focus and scroll in range, keep a shown scene, and ask for a new picture when it changed.
function settle(s: State, fx: Effect[]): Out {
  if (s.mode.kind !== "edit" || tooSmall(s.size)) return [s, fx];
  const rows = fields(s);
  const L = layout(s.size);
  const visible = L.settings.h - 2;
  const row = Math.min(s.focus.row, rows.length - 1);
  let top = Math.min(s.focus.top, Math.max(0, rows.length - visible));
  if (row < top) top = row;
  if (row >= top + visible) top = row - visible + 1;
  let state: State = row !== s.focus.row || top !== s.focus.top ? { ...s, focus: { ...s.focus, row, top } } : s;
  const d = derive(state);
  if (d.scenes.length > 0 && !d.scenes.some((x) => x.id === state.scene.id)) {
    const order = SCENE_IDS.indexOf(state.scene.id);
    const next = d.scenes.find((x) => SCENE_IDS.indexOf(x.id) > order) ?? d.scenes[0]!;
    state = { ...state, scene: { ...state.scene, id: next.id } };
  }
  const scene = d.scenes.find((x) => x.id === state.scene.id);
  if (!scene || state.source.kind !== "ok") return [state, fx];
  const box = pixelBox(state, L.image.w, L.image.h);
  const k = Math.min(box.w / scene.width, box.h / scene.height);
  const width = Math.max(1, Math.round(scene.width * k));
  const height = Math.max(1, Math.round(scene.height * k));
  const key = [
    scene.id,
    state.scene.tone,
    state.scene.accent,
    formatConfig(state.draft),
    state.source.path,
    width,
    height,
    L.image.w,
    L.image.h,
    state.caps.graphics,
  ].join("\n");
  if (key === state.preview.key) return [state, fx];
  const want = state.preview.want + 1;
  return [
    { ...state, preview: { ...state.preview, want, key } },
    [...fx, { kind: "preview", gen: want, svg: scene.svg, width, height }],
  ];
}

// Pixels for the picture: images are scaled by the terminal from 16x32 per cell; half-blocks are 1x2 per cell.
export function pixelBox(s: State, cols: number, rows: number): { w: number; h: number } {
  if (s.caps.graphics === "blocks") return { w: cols, h: rows * 2 };
  return { w: Math.min(1024, cols * 16), h: rows * 32 };
}

// The cells a picture of this many pixels takes.
export function imageCells(s: State, img: { width: number; height: number }): { w: number; h: number } {
  if (s.caps.graphics === "blocks") return { w: img.width, h: Math.ceil(img.height / 2) };
  return { w: Math.ceil(img.width / 16), h: Math.ceil(img.height / 32) };
}
