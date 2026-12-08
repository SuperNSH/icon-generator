// view(state) -> Screen: every screen and dialog of plan 7.2, drawn into a cell buffer.
import { homedir } from "node:os";
import { basename, relative } from "node:path";
import { toPosix, type Problem } from "../core";
import { Screen, TRUECOLOR, textWidth, type Style } from "./screen";
import { derive, fields, isDirty, layout, newRows, tooSmall, MIN, PRESETS, type Rect, type Row } from "./fields";
import { imageCells, problemList } from "./update";
import type { State, TextEdit } from "./state";

const RED: Style = { fg: 1 };
const YELLOW: Style = { fg: 3 };
const DIM: Style = { dim: true };
const HOME = homedir();

function swatch(hex: string): Style {
  return { fg: TRUECOLOR | parseInt(hex.slice(1).replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3"), 16) };
}

export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      if (line && textWidth(line) + 1 + textWidth(word) > width) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
      while (textWidth(line) > width) {
        out.push(line.slice(0, width));
        line = line.slice(width);
      }
    }
    out.push(line);
  }
  return out;
}

export function tilde(path: string): string {
  return HOME && (path === HOME || path.startsWith(HOME + "/")) ? "~" + path.slice(HOME.length) : path;
}

// The command a user would run instead: the commands do not search, so it names the directory.
export function command(s: State, dir: string, configPath?: string): string {
  const rel = toPosix(relative(s.start, dir));
  let cmd = rel ? `supernsh-icon-generator generate --cwd ${rel}` : "supernsh-icon-generator generate";
  const name = configPath ? basename(configPath) : "icon-generator.json";
  if (name !== "icon-generator.json") cmd += ` --config ${name}`;
  return cmd;
}

// The config's file name, which --config can change.
function configName(s: State): string {
  return s.app ? basename(s.app.configPath) : "icon-generator.json";
}

function cutLeft(s: string, width: number): string {
  if (textWidth(s) <= width) return s;
  return "…" + s.slice(s.length - width + 1);
}

export function view(s: State): Screen {
  const scr = new Screen(s.size.cols, s.size.rows, s.caps);
  if (tooSmall(s.size)) {
    const lines = wrap(
      `icon-generator needs at least ${MIN.cols}x${MIN.rows}; this terminal is ${s.size.cols}x${s.size.rows}. Make the window larger, or press q to quit.`,
      Math.max(10, s.size.cols - 2),
    );
    const y0 = Math.max(0, Math.floor((s.size.rows - lines.length) / 2));
    lines.forEach((l, i) => scr.text(1, y0 + i, l));
    return scr;
  }
  header(scr, s);
  let hint = "";
  switch (s.mode.kind) {
    case "probing":
      scr.text(1, 2, "Looking for the app...", DIM);
      hint = " q quit";
      break;
    case "pick":
      hint = pick(scr, s, s.mode.cursor);
      break;
    case "load-error":
      hint = loadError(scr, s, s.mode.errors, s.mode.cursor);
      break;
    case "new":
      hint = newConfig(scr, s, s.mode.cursor);
      break;
    case "edit":
      hint = s.focus.pane === "problems" ? problems(scr, s) : editor(scr, s);
      break;
  }
  if (s.dialog) hint = dialog(scr, s);
  if (s.edit && !s.dialog) hint = editHint(s);
  else if (s.status) hint = " " + s.status;
  scr.text(0, s.size.rows - 1, hint, s.status && !s.edit ? YELLOW : DIM);
  return scr;
}

function header(scr: Screen, s: State): void {
  const cols = s.size.cols;
  let middle = "";
  let state = "";
  if (s.mode.kind === "pick" && s.picker) middle = `no nsh.json in ${tilde(s.picker.start)} or above`;
  else if (s.mode.kind === "new" && s.app) {
    middle = tilde(s.app.dir);
    state = "new icon-generator.json";
  } else if (s.app) {
    middle = tilde(s.app.configPath);
    if (s.mode.kind === "edit") {
      if (s.saved === null) state = "new";
      else state = isDirty(s) ? "modified" : "saved";
    }
  }
  const check = s.disk && s.mode.kind === "edit" ? `check: ${s.disk}` : "";
  const fixed = textWidth(" icon-generator  ") + (state ? textWidth(state) + 2 : 0);
  const room = cols - fixed - 1;
  const showCheck = check && textWidth(check) + 2 + Math.min(textWidth(middle), 20) <= room;
  const pathRoom = showCheck ? room - textWidth(check) - 2 : room;
  let x = scr.text(0, 0, " icon-generator  ", { bold: true });
  x += scr.text(x, 0, cutLeft(middle, Math.max(4, pathRoom)));
  if (state) scr.text(x + 2, 0, state, state === "modified" ? YELLOW : DIM);
  if (showCheck) scr.text(cols - textWidth(check) - 1, 0, check, /error/.test(check) ? RED : DIM);
}

function summaryOf(s: State): string {
  const d = derive(s);
  const errors = d.shown.filter((p) => p.severity === "error").length;
  const warns = d.shown.length - errors;
  const parts: string[] = [];
  if (errors) parts.push(`${errors} error${errors === 1 ? "" : "s"}`);
  if (warns) parts.push(`${warns} warning${warns === 1 ? "" : "s"}`);
  const text = parts.join(", ") || "no problems";
  return d.ignored.length ? `${text} (${d.ignored.length} ignored)` : text;
}

function severity(p: Problem): Style {
  return p.severity === "error" ? RED : YELLOW;
}

function label(row: Row): string {
  if (row.checkbox !== undefined) return `${row.checkbox ? "[x]" : "[ ]"} ${row.label}`.padEnd(13);
  const l = (row.indent ? "    " : "") + row.label;
  return l.padEnd(Math.max(12, textWidth(l) + (row.indent ? 0 : 1)));
}

function editor(scr: Screen, s: State): string {
  const L = layout(s.size);
  const rows = fields(s);
  const { x, y, w, h } = L.settings;
  scr.box(x, y, w, h, "Settings", s.focus.top > 0 ? `↑ ${s.focus.top} more` : undefined);
  const visible = h - 2;
  const below = rows.length - s.focus.top - visible;
  if (below > 0) {
    const t = ` ↓ ${below} more `;
    scr.text(x + w - 1 - textWidth(t), y + h - 1, t);
  }
  const inner = w - 2;
  let editY = -1;
  for (let i = 0; i < visible; i++) {
    const row = rows[s.focus.top + i];
    if (!row) break;
    const ry = y + 1 + i;
    const focused = s.focus.top + i === s.focus.row;
    if (focused) editY = ry;
    drawRow(scr, s, row, x + 1, ry, inner, focused);
  }
  preview(scr, s, L);
  strip(scr, s, L.strip, L.small);
  if (s.edit?.error && editY >= 0) scr.text(x + 13, editY + 1, s.edit.error, RED, inner - 12);
  if (s.edit && editY >= 0) completionsBox(scr, s, x + 12, editY + 1);
  if (L.small) return " ↑↓ move  ←→ change  Enter edit  s save  q quit  ? help";
  return " ↑↓ move  ←→ change  Enter edit  [ ] scene  p problems  s save  q quit  ? help";
}

function drawRow(scr: Screen, s: State, row: Row, x: number, y: number, width: number, focused: boolean): void {
  const base: Style = focused ? { reverse: true } : {};
  scr.fill(x, y, width, 1, base);
  const lab = label(row);
  let cx = x + scr.text(x, y, (focused ? ">" : " ") + lab, base, width);
  const room = x + width - cx;
  if (s.edit && focused) return textField(scr, cx, y, room, s.edit);
  const style: Style = { ...base, ...(row.error ? RED : {}), ...(row.dim ? DIM : {}) };
  if (row.slider !== undefined) {
    const valueW = Math.max(6, textWidth(row.value) + 1);
    const sw = Math.max(8, room - valueW - 1);
    const filled = Math.round(Math.min(1, Math.max(0, row.slider)) * sw);
    scr.text(cx, y, "━".repeat(filled), base);
    scr.text(cx + filled, y, "─".repeat(sw - filled), { ...base, dim: true });
    cx += sw + 1;
    scr.text(cx, y, row.value, style, x + width - cx);
    return;
  }
  cx += scr.text(cx, y, row.value, style, room);
  if (row.swatch && x + width - cx >= 3) scr.text(cx + 1, y, "██", swatch(row.swatch));
}

// The part of a field's text around the cursor, with "…" where it is cut, so the cursor is always on screen.
function textField(scr: Screen, x: number, y: number, room: number, e: TextEdit): void {
  const chars = [...e.text];
  const w = chars.map((c) => textWidth(c));
  const sum = (a: number, b: number) => w.slice(a, b).reduce((n, v) => n + v, 0);
  const lead = (start: number) => (start > 0 ? 1 : 0);
  const cutRight = (start: number) =>
    lead(start) + sum(start, chars.length) + (e.cursor === chars.length ? 1 : 0) > room;
  let start = 0;
  while (start < e.cursor && lead(start) + sum(start, e.cursor) + 1 + (cutRight(start) ? 1 : 0) > room) start++;
  const limit = room - (cutRight(start) ? 1 : 0);
  let out = start > 0 ? "…" : "";
  let used = lead(start);
  for (let i = start; i < chars.length && used + w[i]! <= limit; i++) {
    out += chars[i];
    used += w[i]!;
  }
  if (cutRight(start)) out += "…";
  scr.text(x, y, out, { underline: true }, room);
  scr.cursor = { x: x + lead(start) + sum(start, e.cursor), y };
}

function completionsBox(scr: Screen, s: State, x: number, y: number): void {
  const items = s.edit?.completions;
  if (!items) return;
  const head = items[0]?.replace(/[^/\\]*\/?$/, "") ?? "";
  // Borders and a "more" line: the box ends above the key row.
  const max = Math.max(1, s.size.rows - y - 4);
  const shown = items.slice(0, max).map((i) => i.slice(head.length));
  if (items.length > max) shown.push(`${items.length - max} more`);
  const w = Math.min(s.size.cols - x - 1, Math.max(30, ...shown.map((l) => textWidth(l) + 4)));
  scr.box(x, y, w, shown.length + 2, head || "./");
  shown.forEach((l, i) => scr.text(x + 2, y + 1 + i, l, {}, w - 3));
}

function covered(s: State): boolean {
  return s.dialog !== null || !!s.edit?.completions;
}

function preview(scr: Screen, s: State, L: ReturnType<typeof layout>): void {
  const d = derive(s);
  const i = d.scenes.findIndex((x) => x.id === s.scene.id);
  const scene = d.scenes[i];
  const title = scene ? `Preview ${i + 1}/${d.scenes.length}  ${scene.title}` : "Preview";
  scr.box(L.preview.x, L.preview.y, L.preview.w, L.preview.h, title, "[ ]");
  const area = L.image;
  // The field's own row has room for only the start of its error.
  if (s.edit?.error) return void message(scr, area, s.edit.error, RED);
  if (s.source.kind === "error") return void message(scr, area, s.source.message, RED);
  if (s.source.kind !== "ok") return void message(scr, area, "loading the source...", DIM);
  if (!scene) return void message(scr, area, "no platform is managed", DIM);
  if (s.preview.error) message(scr, area, s.preview.error, RED);
  else if (s.preview.image && !covered(s)) {
    const c = imageCells(s, s.preview.image);
    const w = Math.min(c.w, area.w);
    const h = Math.min(c.h, area.h);
    scr.image(area.x + Math.floor((area.w - w) / 2), area.y + Math.floor((area.h - h) / 2), w, h, s.preview.image);
  }
  const note = wrap(scene.note, L.note.w);
  note.slice(0, L.note.h).forEach((l, j) => scr.text(L.note.x, L.note.y + j, l, DIM));
  if (scene.gap && note.length < L.note.h) scr.text(L.note.x, L.note.y + note.length, scene.gap, YELLOW);
}

function message(scr: Screen, area: Rect, text: string, style: Style): void {
  wrap(text, area.w)
    .slice(0, area.h)
    .forEach((l, i) => scr.text(area.x, area.y + i, l, style));
}

function strip(scr: Screen, s: State, r: Rect, small: boolean): void {
  const right = small ? "p: list" : "p: open list";
  scr.text(0, r.y, ` Problems  ${summaryOf(s)}`, {}, r.w - textWidth(right) - 2);
  scr.text(r.w - textWidth(right) - 1, r.y, right, DIM);
  const shown = derive(s).shown;
  const width = Math.max(0, ...shown.slice(0, r.h - 1).map((p) => p.id.length));
  shown.slice(0, r.h - 1).forEach((p, i) => {
    const x = scr.text(1, r.y + 1 + i, p.severity === "error" ? "error" : "warn ", severity(p));
    scr.text(x + 2, r.y + 1 + i, `${p.id.padEnd(width)}  ${p.message}`, {}, r.w - x - 3);
  });
}

function problems(scr: Screen, s: State): string {
  const L = layout(s.size);
  const list = problemList(s);
  const ignoredFrom = derive(s).shown.length;
  const box = { x: 0, y: 1, w: s.size.cols, h: L.settings.h };
  scr.box(box.x, box.y, box.w, box.h, `Problems  ${summaryOf(s)}`);
  const lines: { text: string; style: Style; item: number; first: boolean }[] = [];
  list.forEach((p, item) => {
    if (item >= ignoredFrom) {
      lines.push({ text: `ignored  ${p.id}`, style: DIM, item, first: true });
      return;
    }
    lines.push({
      text: `${p.severity === "error" ? "error" : "warn "} ${p.id}`,
      style: severity(p),
      item,
      first: true,
    });
    for (const l of wrap(p.message, box.w - 10)) lines.push({ text: `      ${l}`, style: {}, item, first: false });
    for (const l of wrap(`fix: ${p.fix}`, box.w - 10))
      lines.push({ text: `      ${l}`, style: DIM, item, first: false });
  });
  if (list.length === 0) lines.push({ text: "no problems", style: DIM, item: -1, first: true });
  const visible = box.h - 2;
  const first = lines.findIndex((l) => l.item === s.focus.row);
  const last = lines.findLastIndex((l) => l.item === s.focus.row);
  const top = Math.max(0, Math.min(first, last - visible + 1));
  lines.slice(top, top + visible).forEach((l, i) => {
    const focused = l.item === s.focus.row && l.first;
    const style = focused ? { ...l.style, reverse: true } : l.style;
    scr.text(1, box.y + 1 + i, (focused ? ">" : " ") + l.text, style, box.w - 2);
  });
  return " ↑↓ move  i ignore/unignore (warnings)  Enter show scene  Esc back  s save";
}

function screenBox(scr: Screen, s: State, title: string): Rect {
  const r = { x: 0, y: 1, w: s.size.cols, h: s.size.rows - 3 };
  scr.box(r.x, r.y, r.w, r.h, title);
  return { x: 2, y: 2, w: r.w - 4, h: r.h - 2 };
}

function pick(scr: Screen, s: State, cursor: number): string {
  const p = s.picker!;
  const r = screenBox(scr, s, "Pick the app");
  let y = r.y;
  scr.text(r.x, y++, `Apps under ${tilde(p.start)} (nsh.json, 3 levels down):`, {}, r.w);
  y++;
  const nameW = Math.min(30, Math.max(0, ...p.apps.map((a) => textWidth(toPosix(relative(p.start, a.dir))) + 3)));
  const maxApps = Math.max(1, r.h - 9);
  const first = Math.max(0, Math.min(cursor - maxApps + 1, p.apps.length - maxApps));
  p.apps.slice(first, first + maxApps).forEach((a, i) => {
    const focused = first + i === cursor;
    const name = (toPosix(relative(p.start, a.dir)) + "/").padEnd(nameW);
    const st: Style = focused ? { reverse: true } : {};
    const x = scr.text(r.x, y, `${focused ? ">" : " "} ${name}`, st, r.w);
    scr.text(r.x + x + 1, y++, a.hasConfig ? "icon-generator.json" : "no config yet", DIM, r.w - x - 1);
  });
  y++;
  const other = cursor === p.apps.length;
  if (s.edit?.row === "pick.dir") {
    const x = r.x + scr.text(r.x, y, "> Directory: ");
    textField(scr, x, y, r.x + r.w - x, s.edit);
    if (s.edit.error) scr.text(x, y + 1, s.edit.error, RED, r.w - x);
    completionsBox(scr, s, x, y + 1);
  } else scr.text(r.x, y, `${other ? ">" : " "} Other directory...`, other ? { reverse: true } : {}, r.w);
  y += 2;
  if (p.stopped) {
    for (const l of wrap("searched 2,000 directories; pick Other directory... or start nearer the app", r.w))
      scr.text(r.x, y++, l, YELLOW);
    y++;
  }
  const app = p.apps[cursor];
  if (app && !s.edit) {
    scr.text(r.x, y++, "The commands do not search: the equivalent is", DIM, r.w);
    scr.text(r.x, y++, `  ${command(s, app.dir)}`, DIM, r.w);
  }
  return " ↑↓ move  Enter open  q quit";
}

function loadError(scr: Screen, s: State, errors: string[], cursor: number): string {
  const r = screenBox(scr, s, `${configName(s)} has errors`);
  let y = r.y;
  for (const e of errors) for (const l of wrap(e, r.w)) if (y < r.y + r.h - 6) scr.text(r.x, y++, l, RED);
  y++;
  for (const l of wrap(
    "Fix the file and press r to read it again, or start a new config: the file is only replaced when you save.",
    r.w,
  ))
    scr.text(r.x, y++, l);
  y++;
  ["r read again", "n new config", "q quit"].forEach((t, i) =>
    scr.text(r.x, y++, `${i === cursor ? ">" : " "} ${t}`, i === cursor ? { reverse: true } : {}),
  );
  return " r read again  n new config  q quit";
}

function newConfig(scr: Screen, s: State, cursor: number): string {
  const r = screenBox(scr, s, "New icon-generator.json");
  const rows = newRows(s);
  let y = r.y;
  const why =
    s.loadedText === null
      ? `No ${configName(s)} next to nsh.json.`
      : `${configName(s)} does not parse; Save replaces it.`;
  scr.text(r.x, y++, `${why} Nothing is written until Save.`, {}, r.w);
  y++;
  rows.forEach((row, i) => {
    if (row.id === "new.continue") y++;
    const focused = i === cursor;
    const st: Style = focused ? { reverse: true } : {};
    let x =
      r.x + scr.text(r.x, y, `${focused ? ">" : " "} ${row.label.padEnd(row.id === "new.continue" ? 0 : 13)}`, st, r.w);
    if (s.edit && focused) {
      textField(scr, x, y, r.x + r.w - x, s.edit);
      if (s.edit.error) scr.text(x, ++y, s.edit.error, RED, r.x + r.w - x);
      completionsBox(scr, s, x, y + 1);
    } else {
      x += scr.text(x, y, row.value, row.error ? RED : {}, r.x + r.w - x);
      if (row.swatch) x += scr.text(x + 1, y, "██", swatch(row.swatch)) + 1;
      if (row.id === "new.bg") {
        const small = r.w < 70;
        const px = small ? r.x + 16 : x + 3;
        if (small) y++;
        let cx = px + scr.text(px, y, "presets 1-8:", DIM);
        for (const p of PRESETS) cx += scr.text(cx + 1, y, "██", swatch(p)) + 1;
      }
      if (row.id === "new.color")
        scr.text(x + 3, y, "w white  b black  c contrast  o original", DIM, r.x + r.w - x - 3);
    }
    y++;
  });
  if (s.source.kind === "error" && !s.edit) scr.text(r.x + 2, y++, s.source.message, RED, r.w - 2);
  y++;
  for (const l of wrap(
    'The mark must be an .svg or .png. A PNG "icon" in nsh.json is offered as the source with its own colours, like init does.',
    r.w,
  ))
    scr.text(r.x, y++, l, DIM);
  y++;
  for (const l of wrap("There is no default background: a white plate under a white mark is a blank icon.", r.w))
    scr.text(r.x, y++, l, DIM);
  return " Tab next  Enter edit/continue  Esc back  q quit";
}

function editHint(s: State): string {
  const e = s.edit!;
  if (e.row === "source") return " Tab complete  Enter use  Esc cancel  (.svg, .png and directories)";
  if (e.row === "pick.dir") return " Tab complete  Enter open  Esc cancel";
  return " Enter keep  Esc cancel  Ctrl+U clear";
}

interface Line {
  text: string;
  style?: Style;
}

function dialog(scr: Screen, s: State): string {
  const d = s.dialog!;
  const name = configName(s);
  const w = Math.min(72, s.size.cols - 4);
  const inner = w - 4;
  const lines: Line[] = [];
  // Wrapped lines keep the first line's indent, as generate's "fix:" lines need.
  const add = (text: string, style?: Style) => {
    const pad = " ".repeat(text.length - text.trimStart().length);
    for (const l of wrap(text.trimStart(), inner - pad.length))
      lines.push(style ? { text: pad + l, style } : { text: pad + l });
  };
  let title = "";
  let top = 0;
  let hint = "";
  switch (d.kind) {
    case "help":
      title = "Keys";
      top = d.top;
      for (const [k, v] of HELP) lines.push({ text: `${k.padEnd(15)}${v}` });
      lines.push({ text: "" });
      add("In a text field: Enter keeps, Esc cancels, Tab completes a path, Ctrl+U clears.");
      hint = " ↑↓ scroll  Esc close";
      break;
    case "save": {
      title = "Save";
      top = d.top;
      if (d.blocked) {
        add(d.blocked, RED);
        add(`Nothing is written. Set "nshJson" in ${name}, or pick the app's directory.`);
        hint = " Esc back";
        break;
      }
      if (d.changes.length === 0) add(`${name}: no changes (not rewritten)`);
      else {
        lines.push({ text: name });
        const pw = Math.min(28, Math.max(...d.changes.map((c) => c.path.length)) + 1);
        for (const c of d.changes) {
          const v = c.op === "~" ? `${c.from} -> ${c.to}` : (c.to ?? c.from ?? "");
          lines.push({ text: `  ${c.op} ${c.path.padEnd(pw)} ${v}` });
        }
      }
      if (d.disk === "changed") add(`${name} changed on disk since it was opened; saving replaces it.`, YELLOW);
      if (d.rewrites) add(`also rewrites ${name} in canonical form (key order, defaults left out)`, DIM);
      lines.push({ text: "" });
      const out = derive(s).resolved?.out ?? "assets/icons";
      add(`then generate writes, under ${out}/:`);
      add("  " + d.files.join("  "));
      add('and updates nsh.json "icon" if it differs.');
      if (d.errors > 0) {
        lines.push({ text: "" });
        const ids = derive(s)
          .shown.filter((p) => p.severity === "error")
          .map((p) => p.id);
        add(
          `${d.errors} error${d.errors === 1 ? " stays" : "s stay"}: ${ids.join(", ")}. generate writes the files and exits 1, as it does on the command line.`,
          RED,
        );
      }
      lines.push({ text: "" });
      lines.push({ text: "Enter save and generate    Esc back" });
      hint = " Enter save and generate  Esc back";
      break;
    }
    case "saving":
      title = "Save";
      lines.push({ text: "Generating..." });
      hint = " Generating...";
      break;
    case "saved":
      title = "Saved";
      top = d.top;
      // The outcome first: generate's own lines can be longer than the dialog.
      add(`generate exited ${d.exitCode}: the same run as`, d.exitCode === 0 ? undefined : RED);
      if (s.app) add(`  ${command(s, s.app.dir, s.app.configPath)}`);
      lines.push({ text: "" });
      for (const l of d.lines) add(l, l.startsWith("error") ? RED : undefined);
      lines.push({ text: "" });
      lines.push({ text: "Enter close" });
      hint = " Enter close";
      break;
    case "failed":
      title = d.title;
      add(d.message, RED);
      lines.push({ text: "" });
      lines.push({ text: "Enter close" });
      hint = " Enter close";
      break;
    case "quit":
      title = "Unsaved changes";
      add(`${name} has ${d.changes} change${d.changes === 1 ? "" : "s"}.`);
      lines.push({ text: "" });
      if (d.canSave === null) lines.push({ text: "s save and quit   d discard and quit" });
      else {
        add(`Save is not offered: ${d.canSave}`, YELLOW);
        lines.push({ text: "d discard and quit" });
      }
      lines.push({ text: "Esc keep editing" });
      hint =
        d.canSave === null ? " s save and quit  d discard and quit  Esc keep editing" : " d discard  Esc keep editing";
      break;
  }
  const maxH = s.size.rows - 2;
  const h = Math.min(maxH, lines.length + 3);
  const x = Math.floor((s.size.cols - w) / 2);
  const y = Math.max(1, Math.floor((s.size.rows - h) / 2));
  const visible = h - 3;
  const first = Math.min(top, Math.max(0, lines.length - visible));
  scr.box(x, y, w, h, title, lines.length > visible ? `${first + 1}-${first + visible}/${lines.length}` : undefined);
  lines.slice(first, first + visible).forEach((l, i) => scr.text(x + 2, y + 1 + i, l.text, l.style ?? {}, inner));
  return hint;
}

const HELP: [string, string][] = [
  ["Tab / ↓", "next field"],
  ["Shift+Tab / ↑", "previous field"],
  ["←  →  -  +", "change by a step"],
  ["Shift+← →", "ten steps"],
  ["Enter", "edit text, toggle, open a platform"],
  ["Space", "toggle (managed, original colours)"],
  ["Del / Bksp", "back to the inherited value"],
  ["1-8", "background preset (on a colour field)"],
  ["[  ]", "previous / next scene"],
  ["w", "light / dark wallpaper"],
  ["a", "next accent (themed icons, Windows plate)"],
  ["p", "problems list; i ignores a warning there"],
  ["Ctrl+S  s", "save and generate"],
  ["q  Ctrl+C", "quit (asks when there are unsaved changes)"],
  ["Ctrl+C Ctrl+C", "quit now, discarding changes"],
  ["?", "this help"],
];
