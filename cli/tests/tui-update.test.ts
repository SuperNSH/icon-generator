import { expect, test } from "bun:test";
import { formatConfig } from "../src/core";
import { derive, fields } from "../src/tui/fields";
import { update } from "../src/tui/update";
import { ctrl, editing, key, press } from "./tui";

const focused = (s: ReturnType<typeof editing>) => fields(s)[s.focus.row]!.id;

test("↓ x4 reaches mark.size; steps from default, ten steps, clamping and reset", () => {
  let [s] = press(editing(), "down", "down", "down", "down");
  expect(focused(s)).toBe("mark.size");
  [s] = press(s, "right");
  expect(s.draft.mark?.size).toBe(0.63);
  [s] = press(s, "right");
  expect(s.draft.mark?.size).toBe(0.64);
  [s] = press(s, key("right", { shift: true }));
  expect(s.draft.mark?.size).toBe(0.74);
  [s] = press(s, ...Array(5).fill(key("right", { shift: true })));
  expect(s.draft.mark?.size).toBe(1);
  [s] = press(s, "delete");
  expect(s.draft.mark?.size).toBeUndefined();
});

test("Space unmanages Windows; its scenes go and a shown Windows scene moves on", () => {
  let s = editing();
  s = { ...s, scene: { ...s.scene, id: "windows-taskbar", pinned: true } };
  const row = fields(s).findIndex((r) => r.id === "platform.windows");
  [s] = update(s, { kind: "keys", keys: [] });
  s = { ...s, focus: { ...s.focus, row } };
  [s] = press(s, " ");
  expect(JSON.parse(formatConfig(s.draft)).platforms).toEqual({ windows: false });
  expect(derive(s).scenes.some((x) => x.platform === "windows")).toBe(false);
  expect(s.scene.id).toBe("linux-dash");
});

test("Enter opens Android; → on its size writes the override", () => {
  let s = editing();
  const row = fields(s).findIndex((r) => r.id === "platform.android");
  s = { ...s, focus: { ...s.focus, row } };
  [s] = press(s, "enter", "down");
  expect(focused(s)).toBe("android.size");
  [s] = press(s, "right");
  expect(s.draft.platforms?.android).toEqual({ size: 0.65 });
});

test("a draft change asks for one new picture; an old picture is dropped", () => {
  const s = editing();
  const want = s.preview.want;
  const [s1, fx] = press(s, "down", "down", "down", "down", "right");
  expect(fx.filter((e) => e.kind === "preview")).toEqual([expect.objectContaining({ gen: want + 1 })]);
  const [s2] = update(s1, { kind: "preview", gen: want, image: null, error: "old" });
  expect(s2.preview.error).toBeNull();
});

test("quit: clean quits; dirty asks; d, Esc, Ctrl+C and save-and-quit", () => {
  expect(press(editing(), "q")[1]).toEqual([{ kind: "quit", code: 0 }]);
  const [dirty] = press(editing(), "down", "down", "down", "down", "right");
  const [asked, none] = press(dirty, "q");
  expect([asked.dialog?.kind, none]).toEqual(["quit", []]);
  expect(press(asked, "d")[1]).toEqual([{ kind: "quit", code: 0 }]);
  expect(press(asked, "escape")[0].dialog).toBeNull();
  const [saving, fx] = press(asked, "s");
  expect(saving.dialog).toEqual({ kind: "saving", after: "quit" });
  expect(fx).toEqual([expect.objectContaining({ kind: "save", text: formatConfig(dirty.draft), write: true })]);
  // Ctrl+C: cancels the text field, then asks, then quits.
  const [field] = press(dirty, "enter");
  expect(field.edit?.row).toBe("mark.size");
  const [c1] = press(field, ctrl("c"));
  expect([c1.edit, c1.dialog]).toEqual([null, null]);
  const [c2] = press(c1, ctrl("c"));
  expect(c2.dialog?.kind).toBe("quit");
  expect(press(c2, ctrl("c"))[1]).toEqual([{ kind: "quit", code: 0 }]);
  // No s when the source failed to load.
  const broken = { ...dirty, source: { kind: "error" as const, path: "mark.svg", message: "cannot read" } };
  const [q] = press(broken, "q");
  expect(q.dialog).toMatchObject({ kind: "quit", canSave: expect.stringContaining("cannot read") });
  expect(press(q, "s")[1]).toEqual([]);
});

test("save: refused with a broken source; a clean draft saves without writing; a failed write stays dirty", () => {
  const broken = { ...editing(), source: { kind: "error" as const, path: "mark.svg", message: "cannot read" } };
  const [r, rfx] = press(broken, "s");
  expect([rfx, r.status]).toEqual([[], expect.stringContaining("the source did not load")]);
  const clean = editing();
  const [, read] = press(clean, ctrl("s"));
  expect(read).toEqual([{ kind: "read-config", configPath: clean.app!.configPath }]);
  let [s] = update(clean, { kind: "save-plan", diskText: clean.loadedText });
  expect(s.dialog).toMatchObject({ kind: "save", changes: [], disk: "same" });
  expect(press(s, "enter")[1]).toEqual([
    expect.objectContaining({ kind: "save", text: formatConfig(clean.draft), write: false }),
  ]);
  [s] = press(clean, "down", "down", "down", "down", "right");
  [s] = update(s, { kind: "save-plan", diskText: clean.loadedText });
  expect(s.dialog).toMatchObject({
    kind: "save",
    changes: [{ op: "+", path: "mark.size", to: "0.63" }],
    rewrites: true,
  });
  [s] = press(s, "enter");
  [s] = update(s, { kind: "failed", title: "Save failed", message: "not saved", written: null });
  expect(formatConfig(s.draft)).not.toBe(s.saved);
  expect(s.dialog?.kind).toBe("failed");
});

test("i in the problems list unignores gap-ios-appearances", () => {
  let [s] = press(editing(), "p");
  const list = [...derive(s).shown, ...derive(s).ignored];
  s = { ...s, focus: { ...s.focus, row: list.findIndex((p) => p.id === "gap-ios-appearances") } };
  [s] = press(s, "i");
  expect(s.draft.ignore).not.toContain("gap-ios-appearances");
  expect(formatConfig(s.draft)).not.toBe(s.saved);
});

test("text field: typing, Backspace, Ctrl+U, Esc; a source path loads before it is kept", () => {
  let [s] = press(editing(), "enter");
  expect(s.edit?.row).toBe("source");
  [s] = press(s, ctrl("u"), "a", "r", "t", "/", "x", "backspace", "l", ".", "s", "v", "g");
  expect(s.edit?.text).toBe("art/l.svg");
  expect(press(s, "escape")[0].draft.source).toBe("mark.svg");
  const [loading, fx] = press(s, "enter");
  expect(fx).toEqual([{ kind: "source", dir: s.app!.dir, path: "art/l.svg", viewBox: null }]);
  const [failed] = update(loading, {
    kind: "source",
    source: { kind: "error", path: "art/l.svg", message: "cannot read" },
  });
  expect([failed.draft.source, failed.edit?.error, failed.source.kind]).toEqual(["mark.svg", "cannot read", "ok"]);
});

test("a new config over an unparsable file is not 'changed on disk' when the file did not change", () => {
  const app = editing().app!;
  let [s] = update(editing(), { kind: "loaded", app, text: "{", config: null, errors: ["not valid JSON"] });
  [s] = press(s, "n");
  expect(s.mode.kind).toBe("new");
  // As after Continue: the form's config in the editor.
  s = { ...s, mode: { kind: "edit" }, draft: editing().draft, source: editing().source };
  [s] = update(s, { kind: "save-plan", diskText: "{" });
  expect(s.dialog).toMatchObject({ kind: "save", disk: "same" });
});

test("eof quits", () => {
  expect(update(editing(), { kind: "eof" })[1]).toEqual([{ kind: "quit", code: 0 }]);
});
