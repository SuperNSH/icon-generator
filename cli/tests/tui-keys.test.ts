import { expect, test } from "bun:test";
import { KeyParser, type Key } from "../src/tui/keys";

function names(keys: Key[]): string[] {
  return keys.map((k) => `${k.ctrl ? "C-" : ""}${k.alt ? "A-" : ""}${k.shift ? "S-" : ""}${k.name}`);
}

function parse(...chunks: string[]): string[] {
  const p = new KeyParser();
  return names(chunks.flatMap((c) => p.feed(c)));
}

test("printable ASCII and UTF-8 characters carry their text", () => {
  const keys = new KeyParser().feed("aZ é中😀");
  expect(keys.map((k) => k.text)).toEqual(["a", "Z", " ", "é", "中", "😀"]);
  expect(keys.every((k) => !k.ctrl && !k.alt)).toBe(true);
});

test("control keys", () => {
  expect(parse("\r\t\x7f\x08\x1b[3~\x1b[Z")).toEqual(["enter", "tab", "backspace", "backspace", "delete", "S-tab"]);
  expect(parse("\x01\x03\x13\x15")).toEqual(["C-a", "C-c", "C-s", "C-u"]);
});

test("arrows in CSI and SS3 forms, with modifiers", () => {
  expect(parse("\x1b[A\x1b[B\x1bOC\x1bOD")).toEqual(["up", "down", "right", "left"]);
  expect(parse("\x1b[1;2C\x1b[1;5D\x1b[1;3A")).toEqual(["S-right", "C-left", "A-up"]);
});

test("Home, End, PgUp and PgDn in their forms", () => {
  expect(parse("\x1b[H\x1bOH\x1b[1~\x1b[7~")).toEqual(["home", "home", "home", "home"]);
  expect(parse("\x1b[F\x1bOF\x1b[4~\x1b[8~")).toEqual(["end", "end", "end", "end"]);
  expect(parse("\x1b[5~\x1b[6~")).toEqual(["pageup", "pagedown"]);
});

test("a sequence split across chunks is one key", () => {
  expect(parse("\x1b[", "1;2C")).toEqual(["S-right"]);
  expect(parse("\x1b", "[A")).toEqual(["up"]);
  expect(parse("\x1bO", "B")).toEqual(["down"]);
});

test("ESC then a key is Escape and that key, never Alt", () => {
  expect(parse("\x1bq")).toEqual(["escape", "q"]);
  expect(parse("\x1b\x13")).toEqual(["escape", "C-s"]);
  expect(parse("\x1b\x1b")).toEqual(["escape"]);
  const p = new KeyParser();
  expect(names(p.feed("\x1b\x1b"))).toEqual(["escape"]);
  expect(p.pending).toBe(true);
  expect(names(p.flush())).toEqual(["escape"]);
});

test("a lone ESC is a key only after flush", () => {
  const p = new KeyParser();
  expect(p.feed("\x1b")).toEqual([]);
  expect(p.pending).toBe(true);
  expect(names(p.flush())).toEqual(["escape"]);
  expect(p.pending).toBe(false);
  expect(names(p.feed("\x1b["))).toEqual([]);
  expect(names(p.flush())).toEqual(["escape", "["]);
});

test("bracketed paste is one key, even split, with newlines and escapes", () => {
  const p = new KeyParser();
  const keys = [
    ...p.feed("x\x1b[200~line one\r\nline\x1b[A two\x07\ttab"),
    ...p.feed("\x1b[20"),
    ...p.flush(),
    ...p.feed("1~y"),
  ];
  expect(names(keys)).toEqual(["x", "paste", "y"]);
  expect(keys[1]!.text).toBe("line one\nline[A twotab");
});

test("focus reports, win32-input-mode records and late probe replies are dropped", () => {
  expect(parse("\x1b[I\x1b[O\x1b[65;30;97;1;0;1_a")).toEqual(["a"]);
  expect(parse("\x1b[?62;22c\x1b[>1;10;0cb")).toEqual(["b"]);
  expect(parse("\x1b_Gi=31;OK\x1b\\c")).toEqual(["c"]);
  expect(parse("\x1b_Gi=31;", "OK\x1b\\d")).toEqual(["d"]);
});
