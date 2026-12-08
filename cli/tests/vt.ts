// A VT screen model: what a terminal shows after the bytes a program wrote. Imports nothing.
// Cursor movement, erase, SGR, autowrap (?7) with a pending-wrap column, the alternate screen (?1049);
// APC, OSC and DCS strings skipped.

export interface VtStyle {
  fg: number; // -1 default, 0..255 indexed, 0x1000000 | rgb
  bg: number;
  attrs: number; // 1 bold, 2 dim, 4 reverse, 8 underline
}

const TRUE = 0x1000000;
const BLANK: VtStyle = { fg: -1, bg: -1, attrs: 0 };
const segmenter = new Intl.Segmenter();

export class Vt {
  x = 0;
  y = 0;
  cursorVisible = true;
  private chars: string[][] = [];
  private styles: VtStyle[][] = [];
  private pen: VtStyle = { ...BLANK };
  private autowrap = true;
  private wrapPending = false;
  private saved = { x: 0, y: 0 };
  private pending = "";
  private main: { chars: string[][]; styles: VtStyle[][]; x: number; y: number } | null = null;

  constructor(
    public cols: number,
    public rows: number,
  ) {
    for (let y = 0; y < rows; y++) this.blankRow(y);
  }

  write(s: string): void {
    const buf = this.pending + s;
    this.pending = "";
    let i = 0;
    while (i < buf.length) {
      const c = buf[i]!;
      if (c === "\x1b") {
        const n = this.escape(buf, i);
        if (n < 0) {
          this.pending = buf.slice(i);
          return;
        }
        i = n;
      } else if (c === "\r") {
        this.x = 0;
        this.wrapPending = false;
        i++;
      } else if (c === "\n") {
        this.lineFeed();
        i++;
      } else if (c === "\b") {
        this.x = Math.max(0, this.x - 1);
        this.wrapPending = false;
        i++;
      } else if (c < " " || c === "\x7f") i++;
      else {
        let j = i;
        while (j < buf.length && buf[j]! >= " " && buf[j] !== "\x7f") j++;
        for (const { segment } of segmenter.segment(buf.slice(i, j))) this.print(segment);
        i = j;
      }
    }
  }

  resize(cols: number, rows: number): void {
    const chars = this.chars;
    const styles = this.styles;
    this.cols = cols;
    this.rows = rows;
    this.chars = [];
    this.styles = [];
    for (let y = 0; y < rows; y++) {
      this.blankRow(y);
      for (let x = 0; x < cols; x++) {
        if (y < chars.length && x < chars[y]!.length) {
          this.chars[y]![x] = chars[y]![x]!;
          this.styles[y]![x] = styles[y]![x]!;
        }
      }
    }
    this.x = Math.min(this.x, cols - 1);
    this.y = Math.min(this.y, rows - 1);
  }

  lines(): string[] {
    return this.chars.map((row) => row.join(""));
  }

  cell(x: number, y: number): string {
    return this.chars[y]![x]!;
  }

  style(x: number, y: number): VtStyle {
    return this.styles[y]![x]!;
  }

  private blankRow(y: number): void {
    this.chars[y] = Array.from({ length: this.cols }, () => " ");
    this.styles[y] = Array.from({ length: this.cols }, () => ({ ...BLANK, bg: this.pen.bg }));
  }

  // Returns the index after the sequence, or -1 when it is incomplete.
  private escape(buf: string, i: number): number {
    const k = buf[i + 1];
    if (k === undefined) return -1;
    if (k === "[") {
      let j = i + 2;
      while (j < buf.length && !(buf.charCodeAt(j) >= 0x40 && buf.charCodeAt(j) <= 0x7e)) j++;
      if (j >= buf.length) return -1;
      this.csi(buf.slice(i + 2, j), buf[j]!);
      return j + 1;
    }
    if (k === "]") {
      for (let j = i + 2; j < buf.length; j++) {
        if (buf[j] === "\x07") return j + 1;
        if (buf[j] === "\x1b" && buf[j + 1] === "\\") return j + 2;
      }
      return -1;
    }
    if (k === "_" || k === "P" || k === "^" || k === "X") {
      const j = buf.indexOf("\x1b\\", i + 2);
      return j < 0 ? -1 : j + 2;
    }
    if (k === "(" || k === ")") return i + 3 <= buf.length ? i + 3 : -1;
    if (k === "7") this.saved = { x: this.x, y: this.y };
    if (k === "8") {
      this.x = this.saved.x;
      this.y = this.saved.y;
      this.wrapPending = false;
    }
    return i + 2;
  }

  private csi(params: string, final: string): void {
    const priv = /^[?<>=]/.test(params) ? params[0] : "";
    const nums = (priv ? params.slice(1) : params).split(";").map((p) => (p === "" ? 0 : Number(p)));
    const n = Math.max(1, nums[0] ?? 0);
    this.wrapPending = false;
    const clampX = (x: number) => Math.min(this.cols - 1, Math.max(0, x));
    const clampY = (y: number) => Math.min(this.rows - 1, Math.max(0, y));
    if (priv === "?") {
      if (final === "h" || final === "l") {
        for (const m of nums) {
          if (m === 7) this.autowrap = final === "h";
          if (m === 25) this.cursorVisible = final === "h";
          if (m === 1049) this.alternate(final === "h");
        }
      }
      return;
    }
    if (priv) return;
    switch (final) {
      case "H":
      case "f":
        this.y = clampY((nums[0] || 1) - 1);
        this.x = clampX((nums[1] || 1) - 1);
        break;
      case "A":
        this.y = clampY(this.y - n);
        break;
      case "B":
        this.y = clampY(this.y + n);
        break;
      case "C":
        this.x = clampX(this.x + n);
        break;
      case "D":
        this.x = clampX(this.x - n);
        break;
      case "G":
        this.x = clampX(n - 1);
        break;
      case "d":
        this.y = clampY(n - 1);
        break;
      case "J":
        this.eraseDisplay(nums[0] ?? 0);
        break;
      case "K":
        this.eraseLine(nums[0] ?? 0);
        break;
      case "X":
        this.erase(this.y, this.x, Math.min(this.cols, this.x + n));
        break;
      case "m":
        this.sgr(nums);
        break;
    }
  }

  // ?1049: the main screen and cursor are kept while the alternate screen shows, and come back after.
  private alternate(on: boolean): void {
    if (on && !this.main) {
      this.main = { chars: this.chars, styles: this.styles, x: this.x, y: this.y };
      this.chars = [];
      this.styles = [];
      for (let y = 0; y < this.rows; y++) this.blankRow(y);
    } else if (!on && this.main) {
      ({ chars: this.chars, styles: this.styles, x: this.x, y: this.y } = this.main);
      this.main = null;
    }
  }

  private sgr(nums: number[]): void {
    for (let i = 0; i < nums.length; i++) {
      const p = nums[i]!;
      if (p === 0) this.pen = { ...BLANK };
      else if (p === 1) this.pen.attrs |= 1;
      else if (p === 2) this.pen.attrs |= 2;
      else if (p === 4) this.pen.attrs |= 8;
      else if (p === 7) this.pen.attrs |= 4;
      else if (p === 22) this.pen.attrs &= ~3;
      else if (p === 24) this.pen.attrs &= ~8;
      else if (p === 27) this.pen.attrs &= ~4;
      else if (p >= 30 && p <= 37) this.pen.fg = p - 30;
      else if (p >= 90 && p <= 97) this.pen.fg = p - 82;
      else if (p === 39) this.pen.fg = -1;
      else if (p >= 40 && p <= 47) this.pen.bg = p - 40;
      else if (p >= 100 && p <= 107) this.pen.bg = p - 92;
      else if (p === 49) this.pen.bg = -1;
      else if (p === 38 || p === 48) {
        let c: number;
        if (nums[i + 1] === 5) {
          c = nums[i + 2] ?? 0;
          i += 2;
        } else {
          c = TRUE | ((nums[i + 2] ?? 0) << 16) | ((nums[i + 3] ?? 0) << 8) | (nums[i + 4] ?? 0);
          i += 4;
        }
        if (p === 38) this.pen.fg = c;
        else this.pen.bg = c;
      }
    }
  }

  private erase(y: number, from: number, to: number): void {
    for (let x = from; x < to; x++) {
      this.chars[y]![x] = " ";
      this.styles[y]![x] = { ...BLANK, bg: this.pen.bg };
    }
  }

  private eraseLine(mode: number): void {
    if (mode === 0) this.erase(this.y, this.x, this.cols);
    else if (mode === 1) this.erase(this.y, 0, this.x + 1);
    else this.erase(this.y, 0, this.cols);
  }

  private eraseDisplay(mode: number): void {
    if (mode === 0) {
      this.eraseLine(0);
      for (let y = this.y + 1; y < this.rows; y++) this.erase(y, 0, this.cols);
    } else if (mode === 1) {
      this.eraseLine(1);
      for (let y = 0; y < this.y; y++) this.erase(y, 0, this.cols);
    } else for (let y = 0; y < this.rows; y++) this.erase(y, 0, this.cols);
  }

  private lineFeed(): void {
    this.wrapPending = false;
    if (this.y < this.rows - 1) {
      this.y++;
      return;
    }
    this.chars.shift();
    this.styles.shift();
    this.blankRow(this.rows - 1);
  }

  private set(x: number, y: number, ch: string): void {
    const row = this.chars[y]!;
    if (row[x] === "" && x > 0) row[x - 1] = " ";
    else if (x + 1 < this.cols && row[x + 1] === "") row[x + 1] = " ";
    row[x] = ch;
    this.styles[y]![x] = { ...this.pen };
  }

  private print(g: string): void {
    const w = Math.min(2, Bun.stringWidth(g));
    if (w === 0) return;
    if (this.wrapPending) {
      this.x = 0;
      this.lineFeed();
    }
    if (w === 2 && this.x === this.cols - 1) {
      if (!this.autowrap) return;
      this.x = 0;
      this.lineFeed();
    }
    this.set(this.x, this.y, g);
    if (w === 2) this.set(this.x + 1, this.y, "");
    this.x += w;
    if (this.x >= this.cols) {
      this.x = this.cols - 1;
      this.wrapPending = this.autowrap;
    }
  }
}
