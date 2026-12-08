import { describe, expect, test } from "bun:test";
import type { Caps } from "../src/tui/caps";
import { frame, rgb, Screen, type Style } from "../src/tui/screen";
import { image } from "./helpers";
import { Vt } from "./vt";

const TRUE: Caps = { graphics: "blocks", truecolor: true };

function shown(s: Screen): string[] {
  const out: string[] = [];
  for (let y = 0; y < s.rows; y++) {
    let line = "";
    for (let x = 0; x < s.cols; x++) line += s.cellText(x, y);
    out.push(line);
  }
  return out;
}

function vtStyle(s: Style): { fg: number; bg: number; attrs: number } {
  const attrs = (s.bold ? 1 : 0) | (s.dim ? 2 : 0) | (s.reverse ? 4 : 0) | (s.underline ? 8 : 0);
  return { fg: s.fg ?? -1, bg: s.bg ?? -1, attrs };
}

function expectShows(vt: Vt, s: Screen): void {
  expect(vt.lines()).toEqual(shown(s));
  for (let y = 0; y < s.rows; y++)
    for (let x = 0; x < s.cols; x++)
      if (s.cellText(x, y) !== "") expect([x, y, vt.style(x, y)]).toEqual([x, y, vtStyle(s.cellStyle(x, y))]);
}

// Deterministic pseudo-random numbers, so a failing case can be replayed.
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = ["a", "bc", "中", "文字", "é", " ", "x\x1by", "\x9b", "━", "│", "e\u0301", "\t", "..."];
const STYLES: Style[] = [
  {},
  { fg: 1 },
  { bg: 4, bold: true },
  { reverse: true },
  { fg: 9, dim: true, underline: true },
  { fg: rgb(0x315bd6), bg: rgb(0x202020) },
];

type Op = (s: Screen) => void;

function randomOp(r: () => number, cols: number, rows: number): Op {
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
  const x = Math.floor(r() * (cols + 2)) - 1;
  const y = Math.floor(r() * rows);
  const style = pick(STYLES);
  const kind = r();
  if (kind < 0.7) {
    const s = Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(PIECES)).join("");
    const max = r() < 0.3 ? Math.floor(r() * 6) : undefined;
    return (scr) => scr.text(x, y, s, style, max);
  }
  if (kind < 0.85) {
    const w = Math.floor(r() * 6);
    const h = Math.floor(r() * 3);
    return (scr) => scr.fill(x, y, w, h, style);
  }
  const w = 2 + Math.floor(r() * 10);
  const h = 2 + Math.floor(r() * 4);
  return (scr) => scr.box(x, y, w, h, "Title", pick(["", "[ ]"]), style);
}

function build(ops: Op[], cols: number, rows: number, caps = TRUE): Screen {
  const s = new Screen(cols, rows, caps);
  for (const op of ops) op(s);
  return s;
}

describe("frame", () => {
  test("a first frame clears and paints the whole screen", () => {
    const s = build([(x) => x.text(2, 1, "hello", { fg: 2 }), (x) => x.text(0, 3, "中x")], 12, 4);
    const out = frame(null, s);
    expect(out.startsWith("\x1b[?2026h\x1b[0m\x1b[2J")).toBe(true);
    expect(out.endsWith("\x1b[?2026l")).toBe(true);
    const vt = new Vt(12, 4);
    vt.write("garbage everywhere ".repeat(3));
    vt.write(out);
    expectShows(vt, s);
  });

  test("an unchanged screen writes nothing", () => {
    const s = build([(x) => x.text(0, 0, "same")], 10, 3);
    expect(frame(s, build([(x) => x.text(0, 0, "same")], 10, 3))).toBe("");
    expect(frame(s, s)).toBe("");
  });

  test("replaying any diff over the previous screen gives the next one", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rng(seed);
      const cols = 6 + Math.floor(r() * 20);
      const rows = 2 + Math.floor(r() * 5);
      const caps = { graphics: "blocks" as const, truecolor: r() < 0.5 };
      const ops: Op[] = [];
      const vt = new Vt(cols, rows);
      let prev: Screen | null = null;
      for (let step = 0; step < 6; step++) {
        for (let k = 0; k < 1 + Math.floor(r() * 5); k++) ops.push(randomOp(r, cols, rows));
        const next = build(ops, cols, rows, caps);
        vt.write(frame(prev, next));
        if (caps.truecolor) expectShows(vt, next);
        else expect([seed, vt.lines()]).toEqual([seed, shown(next)]);
        prev = next;
      }
    }
  });

  test("the last column is written without scrolling, wide characters included", () => {
    const vt = new Vt(5, 2);
    const a = build([(s) => s.text(0, 1, "abcde")], 5, 2);
    vt.write("\x1b[?7l" + frame(null, a));
    const b = build([(s) => s.text(0, 1, "abc中")], 5, 2);
    expect(b.cellText(3, 1)).toBe("中");
    expect(b.cellText(4, 1)).toBe("");
    vt.write(frame(a, b));
    expect(vt.lines()).toEqual(["     ", "abc中"]);
    const c = build([(s) => s.text(0, 1, "abcde"), (s) => s.text(4, 1, "中")], 5, 2);
    expect(shown(c)[1]).toBe("abcd ");
  });

  test("writing over half of a wide character blanks the other half", () => {
    const s = new Screen(6, 1, TRUE);
    s.text(0, 0, "中文");
    s.text(1, 0, "x");
    expect(shown(s)).toEqual([" x文  "]);
    s.text(2, 0, "y");
    expect(shown(s)).toEqual([" xy   "]);
  });

  test("control characters never reach the terminal", () => {
    const s = new Screen(20, 1, TRUE);
    s.text(0, 0, "a\x1b[31mb\x07c\x9bd\x00");
    expect(shown(s)[0]!.trimEnd()).toBe("a?[31mb?c?d?");
    const out = frame(null, s);
    expect(out).not.toContain("\x07");
    expect(out).not.toContain("\x9b");
    expect(out).not.toContain("\x1b[31m");
  });

  test("text cut at maxWidth ends in ...", () => {
    const s = new Screen(20, 1, TRUE);
    expect(s.text(0, 0, "abcdefgh", {}, 6)).toBe(6);
    expect(shown(s)[0]!.trimEnd()).toBe("abc...");
  });

  test("colours fall back to 256 without truecolor", () => {
    const s = new Screen(4, 1, { graphics: "blocks", truecolor: false });
    s.text(0, 0, "x", { fg: rgb(0xff0000), bg: rgb(0x000000) });
    const out = frame(null, s);
    expect(out).toContain("38;5;196");
    expect(out).toContain("48;5;16");
    expect(out).not.toContain("38;2;");
  });

  test("the cursor is shown only while a text field has it", () => {
    const a = new Screen(10, 3, TRUE);
    const b = new Screen(10, 3, TRUE);
    b.cursor = { x: 3, y: 1 };
    const shownOut = frame(a, b);
    expect(shownOut.endsWith("\x1b[2;4H\x1b[?25h\x1b[?2026l")).toBe(true);
    const c = new Screen(10, 3, TRUE);
    expect(frame(b, c)).toContain("\x1b[?25l");
    expect(frame(null, c)).toContain("\x1b[?25l");
  });
});

describe("pictures", () => {
  const ITERM: Caps = { graphics: "iterm2", truecolor: true };
  const KITTY: Caps = { graphics: "kitty", truecolor: true };
  const pic = image(4, 4, [200, 10, 10, 255]);

  test("iTerm2: cells under a picture are not written, and are all written when it goes", () => {
    const a = build([(s) => s.text(0, 0, "abcdefghij")], 10, 4, ITERM);
    const vt = new Vt(10, 4);
    vt.write(frame(null, a));
    const b = build([(s) => s.text(0, 0, "ABCDEFGHIJ"), (s) => s.image(2, 0, 3, 2, pic)], 10, 4, ITERM);
    // Mark the picture's cells; the frame must leave them alone.
    vt.write("\x1b[1;3H###\x1b[2;3H###");
    const out = frame(a, b);
    expect(out).toContain("\x1b]1337;File=inline=1;");
    expect(out).toContain("\x1b[1;3H\x1b7");
    vt.write(out);
    expect(vt.lines()[0]).toBe("AB###FGHIJ");
    expect(vt.lines()[1]).toBe("  ###     ");
    expect(frame(b, build([(s) => s.text(0, 0, "ABCDEFGHIJ"), (s) => s.image(2, 0, 3, 2, pic)], 10, 4, ITERM))).toBe(
      "",
    );
    const c = build([(s) => s.text(0, 0, "ABCDEFGHIJ")], 10, 4, ITERM);
    vt.write(frame(b, c));
    expect(vt.lines()).toEqual(shown(c));
  });

  test("iTerm2: a moved picture rewrites its old cells", () => {
    const a = build([(s) => s.image(0, 0, 2, 2, pic)], 6, 3, ITERM);
    const b = build([(s) => s.image(3, 0, 2, 2, pic)], 6, 3, ITERM);
    const vt = new Vt(6, 3);
    vt.write(frame(null, a));
    vt.write("\x1b[1;1H##\x1b[2;1H##");
    vt.write(frame(a, b));
    expect(vt.lines()[0]!.slice(0, 2)).toBe("  ");
    expect(vt.lines()[1]!.slice(0, 2)).toBe("  ");
  });

  test("kitty: transmit when the picture changes, place when it moves, delete when it goes", () => {
    const a = build([(s) => s.image(1, 1, 3, 2, pic)], 10, 4, KITTY);
    const first = frame(null, a);
    expect(first).toContain("\x1b_Ga=d,d=I,i=1,q=2\x1b\\\x1b[2;2H\x1b_Ga=T,f=100,i=1,p=1,c=3,r=2,C=1,q=2");
    const same = build([(s) => s.image(1, 1, 3, 2, pic)], 10, 4, KITTY);
    expect(frame(a, same)).toBe("");
    const moved = build([(s) => s.image(2, 1, 3, 2, pic)], 10, 4, KITTY);
    const place = frame(a, moved);
    expect(place).toContain("\x1b[2;3H\x1b_Ga=p,i=1,p=1,c=3,r=2,C=1,q=2\x1b\\");
    expect(place).not.toContain("a=T");
    const other = build([(s) => s.image(2, 1, 3, 2, image(4, 4, [0, 0, 0, 255]))], 10, 4, KITTY);
    expect(frame(moved, other)).toContain("a=T,");
    const gone = build([], 10, 4, KITTY);
    expect(frame(other, gone)).toContain("\x1b_Ga=d,d=i,i=1,q=2\x1b\\");
  });

  test("blocks: a picture becomes half-block cells", () => {
    const img = image(2, 3, [10, 20, 30, 255]);
    img.data.set([1, 2, 3, 255], 4);
    const s = build([(x) => x.image(1, 0, 2, 2, img)], 5, 3);
    expect(s.picture).toBeNull();
    expect(s.cellText(1, 0)).toBe("▀");
    expect(s.cellStyle(2, 0)).toEqual({ fg: rgb(0x010203), bg: rgb(0x0a141e) });
    expect(s.cellStyle(1, 1)).toEqual({ fg: rgb(0x0a141e), bg: rgb(0x202020) });
  });
});
