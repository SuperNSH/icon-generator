import type { Image } from "../core";
import type { Caps } from "./caps";
import { halfBlocks, iterm2, kitty, kittyDelete, kittyPlace, to256 } from "./image";

// -1 default, 0..15 ANSI, TRUECOLOR | rgb.
export type Color = number;
export const TRUECOLOR = 0x1000000;
export interface Style {
  fg?: Color;
  bg?: Color;
  bold?: boolean;
  dim?: boolean;
  reverse?: boolean;
  underline?: boolean;
}
export interface Picture {
  x: number;
  y: number;
  w: number;
  h: number;
  img: Image;
}

export function rgb(value: number): Color {
  return TRUECOLOR | value;
}

const BOLD = 1;
const DIM = 2;
const REVERSE = 4;
const UNDERLINE = 8;
const PLAIN = /^[\x20-\x7e]*$/;
// C0, DEL and C1: an ESC in a cell would reach the terminal as an escape sequence.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;
const segmenter = new Intl.Segmenter();

function attrsOf(s?: Style): number {
  if (!s) return 0;
  return (s.bold ? BOLD : 0) | (s.dim ? DIM : 0) | (s.reverse ? REVERSE : 0) | (s.underline ? UNDERLINE : 0);
}

interface Cell {
  ch: string;
  w: number;
}

function cellsOf(s: string): Cell[] {
  if (PLAIN.test(s)) return Array.from(s, (ch) => ({ ch, w: 1 }));
  const out: Cell[] = [];
  for (const { segment } of segmenter.segment(s)) {
    const w = CONTROL.test(segment) ? 0 : Bun.stringWidth(segment);
    out.push(w === 0 ? { ch: "?", w: 1 } : { ch: segment, w: Math.min(w, 2) });
  }
  return out;
}

export function textWidth(s: string): number {
  return cellsOf(s).reduce((n, c) => n + c.w, 0);
}

export class Screen {
  // A wide character's second cell holds "".
  readonly chars: string[];
  readonly fg: Int32Array;
  readonly bg: Int32Array;
  readonly attrs: Uint8Array;
  cursor: { x: number; y: number } | null = null;
  // The kitty or iTerm2 picture; blocks mode draws cells instead.
  picture: Picture | null = null;

  constructor(
    readonly cols: number,
    readonly rows: number,
    readonly caps: Caps,
  ) {
    const n = cols * rows;
    this.chars = Array.from({ length: n }, () => " ");
    this.fg = new Int32Array(n).fill(-1);
    this.bg = new Int32Array(n).fill(-1);
    this.attrs = new Uint8Array(n);
  }

  // Writes s from (x, y) clipped to maxWidth columns (default: to the edge), "..." when cut; returns columns used.
  text(x: number, y: number, s: string, style?: Style, maxWidth = Infinity): number {
    if (y < 0 || y >= this.rows || x >= this.cols) return 0;
    const limit = Math.min(maxWidth, this.cols - x);
    if (limit <= 0) return 0;
    let cells = cellsOf(s);
    if (cells.reduce((n, c) => n + c.w, 0) > limit) {
      const room = limit >= 3 ? limit - 3 : limit;
      const kept: Cell[] = [];
      let used = 0;
      for (const c of cells) {
        if (used + c.w > room) break;
        kept.push(c);
        used += c.w;
      }
      // Without room for "...", a wide character cut in half becomes a space.
      cells = limit >= 3 ? [...kept, ...cellsOf("...")] : [...kept, ...cellsOf(" ".repeat(room - used))];
    }
    const fg = style?.fg ?? -1;
    const bg = style?.bg ?? -1;
    const a = attrsOf(style);
    let cx = x;
    for (const c of cells) {
      if (cx >= 0) this.put(cx, y, c.ch, c.w, fg, bg, a);
      cx += c.w;
    }
    return cx - x;
  }

  fill(x: number, y: number, w: number, h: number, style?: Style): void {
    const fg = style?.fg ?? -1;
    const bg = style?.bg ?? -1;
    const a = attrsOf(style);
    for (let yy = Math.max(0, y); yy < Math.min(this.rows, y + h); yy++)
      for (let xx = Math.max(0, x); xx < Math.min(this.cols, x + w); xx++) this.put(xx, yy, " ", 1, fg, bg, a);
  }

  // A border with title on the left and right on the right of the top edge; clears the inside.
  box(x: number, y: number, w: number, h: number, title?: string, right?: string, style?: Style): void {
    if (w < 2 || h < 2) return;
    this.fill(x + 1, y + 1, w - 2, h - 2, style?.bg === undefined ? undefined : { bg: style.bg });
    const line = "─".repeat(w - 2);
    this.text(x, y, `┌${line}┐`, style);
    this.text(x, y + h - 1, `└${line}┘`, style);
    for (let yy = y + 1; yy < y + h - 1; yy++) {
      this.text(x, yy, "│", style);
      this.text(x + w - 1, yy, "│", style);
    }
    let room = w - 2;
    if (right) {
      const r = ` ${right} `;
      const rw = textWidth(r);
      if (rw <= room) {
        this.text(x + w - 1 - rw, y, r, style);
        room -= rw;
      }
    }
    if (title && room > 2) this.text(x + 1, y, ` ${title} `, style, room);
  }

  // A picture over the rectangle; null clears it. In blocks mode it becomes cells at once.
  image(x: number, y: number, w: number, h: number, img: Image | null): void {
    if (!img) {
      this.picture = null;
      return;
    }
    if (this.caps.graphics === "blocks") {
      const rows = halfBlocks(img);
      for (let r = 0; r < Math.min(h, rows.length); r++) {
        const row = rows[r]!;
        for (let c = 0; c < Math.min(w, row.length); c++) {
          const cell = row[c]!;
          if (x + c >= 0 && x + c < this.cols && y + r >= 0 && y + r < this.rows)
            this.put(x + c, y + r, cell.ch, 1, cell.fg, cell.bg, 0);
        }
      }
      return;
    }
    const cx = Math.max(0, x);
    const cy = Math.max(0, y);
    const cw = Math.min(this.cols, x + w) - cx;
    const ch = Math.min(this.rows, y + h) - cy;
    if (cw <= 0 || ch <= 0) return;
    this.fill(cx, cy, cw, ch);
    this.picture = { x: cx, y: cy, w: cw, h: ch, img };
  }

  cellText(x: number, y: number): string {
    return this.chars[y * this.cols + x]!;
  }

  cellStyle(x: number, y: number): Style {
    const i = y * this.cols + x;
    const a = this.attrs[i]!;
    const s: Style = {};
    if (this.fg[i] !== -1) s.fg = this.fg[i];
    if (this.bg[i] !== -1) s.bg = this.bg[i];
    if (a & BOLD) s.bold = true;
    if (a & DIM) s.dim = true;
    if (a & REVERSE) s.reverse = true;
    if (a & UNDERLINE) s.underline = true;
    return s;
  }

  // Before cell (x, y) is written, the other half of a wide character over it becomes a space.
  private unwide(x: number, y: number): void {
    const i = y * this.cols + x;
    if (this.chars[i] === "" && x > 0) this.chars[i - 1] = " ";
    else if (x + 1 < this.cols && this.chars[i + 1] === "") this.chars[i + 1] = " ";
  }

  private put(x: number, y: number, ch: string, w: number, fg: number, bg: number, a: number): void {
    const i = y * this.cols + x;
    this.unwide(x, y);
    this.chars[i] = ch;
    this.fg[i] = fg;
    this.bg[i] = bg;
    this.attrs[i] = a;
    if (w !== 2) return;
    this.unwide(x + 1, y);
    this.chars[i + 1] = "";
    this.fg[i + 1] = fg;
    this.bg[i + 1] = bg;
    this.attrs[i + 1] = a;
  }
}

function colorSgr(c: number, bg: boolean, truecolor: boolean): string | null {
  if (c < 0) return null;
  if (c < 8) return String((bg ? 40 : 30) + c);
  if (c < 16) return String((bg ? 100 : 90) + c - 8);
  const v = c & 0xffffff;
  if (!truecolor) return `${bg ? 48 : 38};5;${to256(v)}`;
  return `${bg ? 48 : 38};2;${(v >> 16) & 255};${(v >> 8) & 255};${v & 255}`;
}

function sgr(fg: number, bg: number, a: number, truecolor: boolean): string {
  const p = ["0"];
  if (a & BOLD) p.push("1");
  if (a & DIM) p.push("2");
  if (a & UNDERLINE) p.push("4");
  if (a & REVERSE) p.push("7");
  for (const c of [colorSgr(fg, false, truecolor), colorSgr(bg, true, truecolor)]) if (c) p.push(c);
  return `\x1b[${p.join(";")}m`;
}

function cup(x: number, y: number): string {
  return `\x1b[${y + 1};${x + 1}H`;
}

function inside(p: Picture | null, x: number, y: number): boolean {
  return !!p && x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h;
}

function sameRect(a: Picture, b: Picture): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

// Runs closer than this many equal cells are written as one: a CUP costs about as much.
const GAP = 4;
const SKIP = 2;

// The bytes that turn the terminal showing prev (null: unknown, or another size) into next.
export function frame(prev: Screen | null, next: Screen): string {
  const full = !prev || prev.cols !== next.cols || prev.rows !== next.rows;
  const base = full ? new Screen(next.cols, next.rows, next.caps) : prev;
  const { cols, rows, caps } = next;
  const old = full ? null : prev.picture;
  const pic = next.picture;
  const samePic = !!old && !!pic && old.img === pic.img && sameRect(old, pic);
  const iterm = caps.graphics === "iterm2";
  // iTerm2: writing a cell erases the picture's pixels there, and a removed picture's cells are blank in both
  // buffers while the terminal still shows it.
  const skip = iterm ? pic : null;
  const force = iterm && !samePic ? old : null;
  const out: string[] = full ? ["\x1b[0m\x1b[2J"] : [];
  let pen = "";
  const mark = new Uint8Array(cols);
  for (let y = 0; y < rows; y++) {
    const row = y * cols;
    let any = false;
    for (let x = 0; x < cols; x++) {
      const i = row + x;
      if (inside(skip, x, y)) mark[x] = SKIP;
      else {
        const changed =
          base.chars[i] !== next.chars[i] ||
          base.fg[i] !== next.fg[i] ||
          base.bg[i] !== next.bg[i] ||
          base.attrs[i] !== next.attrs[i] ||
          inside(force, x, y);
        mark[x] = changed ? 1 : 0;
        any ||= changed;
      }
    }
    if (!any) continue;
    // A run never starts or ends inside a wide character.
    for (let x = 0; x < cols; x++) {
      if (mark[x] !== 1) continue;
      if (next.chars[row + x] === "" && x > 0 && mark[x - 1] === 0) mark[x - 1] = 1;
      if (x + 1 < cols && next.chars[row + x + 1] === "" && mark[x + 1] === 0) mark[x + 1] = 1;
    }
    let x = 0;
    while (x < cols) {
      if (mark[x] !== 1) {
        x++;
        continue;
      }
      const start = x;
      let end = x;
      for (let k = x + 1; k < cols && mark[k] !== SKIP; k++) {
        if (mark[k] === 1) {
          if (k - end - 1 >= GAP) break;
          end = k;
        }
      }
      out.push(cup(start, y));
      for (let k = start; k <= end; k++) {
        const i = row + k;
        if (next.chars[i] === "") continue;
        const p = sgr(next.fg[i]!, next.bg[i]!, next.attrs[i]!, caps.truecolor);
        if (p !== pen) out.push((pen = p));
        out.push(next.chars[i]!);
      }
      x = end + 1;
    }
  }
  if (pen) out.push("\x1b[0m");
  if (caps.graphics === "kitty") {
    if (pic && (full || !old || old.img !== pic.img))
      out.push(kittyDelete(true), cup(pic.x, pic.y), kitty(pic.img, pic.w, pic.h));
    else if (pic && old && !sameRect(old, pic)) out.push(cup(pic.x, pic.y), kittyPlace(pic.w, pic.h));
    else if (!pic && (full || old)) out.push(kittyDelete(false));
  }
  if (iterm && pic && !samePic) out.push(cup(pic.x, pic.y), "\x1b7", iterm2(pic.img, pic.w, pic.h), "\x1b8");
  const body = out.join("");
  const was = full ? null : prev.cursor;
  const now = next.cursor;
  const cursorSame = !full && (was === now || (!!was && !!now && was.x === now.x && was.y === now.y));
  if (!body && cursorSame) return "";
  let tail = "";
  if (now) tail = cup(now.x, now.y) + "\x1b[?25h";
  else if (full || was) tail = "\x1b[?25l";
  const head = body && was && !full ? "\x1b[?25l" : "";
  return `\x1b[?2026h${head}${body}${tail}\x1b[?2026l`;
}
