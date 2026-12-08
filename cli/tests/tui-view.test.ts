import { expect, test } from "bun:test";
import { switchBackground, withConfig } from "../src/core";
import { fields, layout } from "../src/tui/fields";
import type { Screen } from "../src/tui/screen";
import type { State } from "../src/tui/state";
import { update } from "../src/tui/update";
import { command, view } from "../src/tui/view";
import { APP, ctrl, editing, press } from "./tui";

const SIZES = [
  { cols: 60, rows: 20 },
  { cols: 80, rows: 24 },
  { cols: 120, rows: 40 },
];

function line(scr: Screen, y: number): string {
  let s = "";
  for (let x = 0; x < scr.cols; x++) s += scr.cellText(x, y);
  return s;
}

function wide(size: { cols: number; rows: number }): State {
  let s = editing(size);
  s = { ...s, draft: withConfig(s.draft, (c) => void (c.background = switchBackground(c.background, "linear"))) };
  return s;
}

test("every row reachable with ↓ is drawn inside the settings panel", () => {
  for (const size of SIZES) {
    let s = wide(size);
    const L = layout(size);
    const opened = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const row = fields(s)[s.focus.row]!;
      if ((row.id === "platform.android" || row.id === "platform.windows") && !opened.has(row.id)) {
        opened.add(row.id);
        [s] = press(s, "enter");
      }
      const scr = view(s);
      const ys = [];
      for (let y = L.settings.y + 1; y < L.settings.y + L.settings.h - 1; y++)
        if (scr.cellText(1, y) === ">") ys.push(y);
      expect({ size, row: row.id, ys: ys.length }).toEqual({ size, row: row.id, ys: 1 });
      expect(line(scr, ys[0]!)).toContain(row.label);
      [s] = press(s, "down");
    }
    expect(opened.size).toBe(2);
  }
});

test("a long source path scrolls so the cursor and the text around it stay visible", () => {
  let [s] = press(editing({ cols: 60, rows: 20 }), "enter");
  const path = "assets/brand/logo-mark-final-日本.svg";
  [s] = press(s, ctrl("u"), ...path);
  let scr = view(s);
  const y = scr.cursor!.y;
  const text = line(scr, y);
  expect(text).toContain("…");
  expect(text).toContain("-日本.svg");
  expect(scr.cellText(scr.cursor!.x - 1, y)).toBe("g");
  [s] = press(s, "home");
  scr = view(s);
  expect(line(scr, y)).toContain("assets/brand");
  expect(scr.cellText(scr.cursor!.x, y)).toBe("a");
});

test("a text field's whole error is shown at 60x20", () => {
  let [s] = press(editing({ cols: 60, rows: 20 }), "enter");
  const error = "bad.svg: a tag is not closed at line 3, column 14 (expected </g>)";
  s = { ...s, edit: { ...s.edit!, error } };
  const scr = view(s);
  const all = Array.from({ length: scr.rows }, (_, y) => line(scr, y)).join("\n");
  for (const word of error.split(" ")) expect(all).toContain(word);
});

test("the equivalent command names a config that is not icon-generator.json", () => {
  const s = { ...editing(), start: APP + "/.." };
  expect(command(s, APP, APP + "/alt.json")).toBe("supernsh-icon-generator generate --cwd app --config alt.json");
  expect(command(s, APP, APP + "/icon-generator.json")).toBe("supernsh-icon-generator generate --cwd app");
});

test("a long completion list ends above the key row at 60x20", () => {
  let [s] = press(editing({ cols: 60, rows: 20 }), "enter");
  const items = Array.from({ length: 30 }, (_, i) => `${i % 2 ? "art" : "brand"}/mark-${i}.svg`);
  [s] = update(s, { kind: "completions", row: "source", items });
  const scr = view(s);
  expect(line(scr, scr.rows - 1)).toContain("Tab complete");
  const bottom = Array.from({ length: scr.rows }, (_, y) => line(scr, y)).findLastIndex((l) => l.includes("└──"));
  expect(bottom).toBeLessThan(scr.rows - 1);
  expect(line(scr, bottom - 1)).toContain("more");
});

function boxed(scr: Screen, w: number): boolean {
  const x = Math.floor((scr.cols - w) / 2);
  let top = -1;
  for (let y = 0; y < scr.rows; y++) {
    if (top < 0 && scr.cellText(x, y) === "┌" && scr.cellText(x + w - 1, y) === "┐") top = y;
    else if (top >= 0 && scr.cellText(x, y) === "└" && scr.cellText(x + w - 1, y) === "┘") return true;
  }
  return false;
}

test("every dialog fits at 60x20", () => {
  const size = { cols: 60, rows: 20 };
  const s = editing(size);
  const w = Math.min(72, size.cols - 4);
  const lines = Array.from({ length: 40 }, (_, i) => `wrote      assets/icons/file-${i}.png`);
  const [plan] = update(press(s, "down", "down", "down", "down", "right")[0], {
    kind: "save-plan",
    diskText: s.loadedText,
  });
  const dialogs: State["dialog"][] = [
    { kind: "help", top: 0 },
    plan.dialog,
    { kind: "saving", after: "stay" },
    { kind: "saved", lines, exitCode: 1, top: 0 },
    { kind: "failed", title: "Save failed", message: "icon-generator.json was not saved: EACCES ".repeat(5) },
    { kind: "quit", changes: 3, canSave: null },
  ];
  for (const dialog of dialogs)
    expect({ dialog: dialog?.kind, fits: boxed(view({ ...s, dialog }), w) }).toEqual({
      dialog: dialog?.kind,
      fits: true,
    });
  const err = {
    ...s,
    mode: { kind: "load-error" as const, errors: Array(30).fill("platforms.androd: unknown key"), cursor: 0 },
  };
  expect(line(view(err), size.rows - 3)).toContain("└");
});

test("the picture lies inside the preview area and goes while a dialog or the completion list covers it", () => {
  for (const size of SIZES) {
    let s: State = { ...editing(size), caps: { graphics: "kitty", truecolor: true } };
    [s] = update(s, { kind: "resize", ...size });
    const [, fx] = press(s, "]");
    const ask = fx.find((e) => e.kind === "preview");
    if (ask?.kind !== "preview") throw new Error("no preview asked");
    [s] = press(s, "]");
    const img = { width: ask.width, height: ask.height, data: new Uint8Array(ask.width * ask.height * 4) };
    [s] = update(s, { kind: "preview", gen: ask.gen, image: img, error: null });
    const area = layout(size).image;
    const p = view(s).picture!;
    expect(p.x >= area.x && p.y >= area.y && p.x + p.w <= area.x + area.w && p.y + p.h <= area.y + area.h).toBe(true);
    expect(view({ ...s, dialog: { kind: "help", top: 0 } }).picture).toBeNull();
    const field = { row: "source", text: "", cursor: 0, completions: ["a.svg", "b/"], error: null };
    expect(view({ ...s, edit: field }).picture).toBeNull();
  }
});

test("below 60x20 only the too-small text is drawn", () => {
  for (const size of [
    { cols: 59, rows: 20 },
    { cols: 60, rows: 19 },
  ]) {
    const scr = view(editing(size));
    const text = Array.from({ length: scr.rows }, (_, y) => line(scr, y)).join("\n");
    expect(text).toContain("needs at least 60x20");
    expect(text).not.toContain("Settings");
    expect(text).not.toContain(APP.slice(-10));
  }
});
