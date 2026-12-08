// name: the character for printable keys (text holds it too), "enter", "tab", "backspace", "delete", "escape",
// "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "paste" (text: the pasted text).
export interface Key {
  name: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  text?: string;
}

const PASTE_END = "\x1b[201~";
const CSI_LETTERS: Record<string, string> = { A: "up", B: "down", C: "right", D: "left", H: "home", F: "end" };
const CSI_TILDE: Record<string, string> = {
  "1": "home",
  "7": "home",
  "4": "end",
  "8": "end",
  "3": "delete",
  "5": "pageup",
  "6": "pagedown",
};

function key(name: string, mods: Partial<Key> = {}): Key {
  return { name, ctrl: false, alt: false, shift: false, ...mods };
}

// CSI modifier parameter: 1 + (shift 1 | alt 2 | ctrl 4).
function modifiers(param: string | undefined): Partial<Key> {
  const m = Math.max(0, Number(param ?? 1) - 1);
  return { shift: (m & 1) !== 0, alt: (m & 2) !== 0, ctrl: (m & 4) !== 0 };
}

// Pasted text keeps newlines and drops every other control character.
function cleanPaste(s: string): string {
  // oxlint-disable-next-line no-control-regex
  return s.replace(/\r\n?/g, "\n").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
}

// Turns terminal input into keys. Escape sequences may arrive split across chunks; a lone ESC waits for flush().
export class KeyParser {
  private buf = "";
  private paste: string | null = null;

  feed(chunk: string): Key[] {
    this.buf += chunk;
    return this.parse(false);
  }

  // Called when no more bytes came for a while: what is left is keys, not the start of a sequence.
  flush(): Key[] {
    return this.parse(true);
  }

  // A lone ESC or a cut sequence is waiting for more bytes or flush().
  get pending(): boolean {
    return this.paste === null && this.buf.length > 0;
  }

  private parse(final: boolean): Key[] {
    const keys: Key[] = [];
    let i = 0;
    const s = this.buf;
    while (i < s.length) {
      if (this.paste !== null) {
        const end = s.indexOf(PASTE_END, i);
        if (end < 0) {
          // Waits for the end marker, keeping a possibly split one in the buffer.
          const keep = Math.max(i, s.length - PASTE_END.length + 1);
          this.paste += s.slice(i, keep);
          i = keep;
          break;
        }
        keys.push(key("paste", { text: cleanPaste(this.paste + s.slice(i, end)) }));
        this.paste = null;
        i = end + PASTE_END.length;
        continue;
      }
      const c = s[i]!;
      if (c !== "\x1b") {
        const cp = s.codePointAt(i)!;
        const ch = cp > 0xffff ? s.slice(i, i + 2) : c;
        i += ch.length;
        const k = this.plain(ch, cp);
        if (k) keys.push(k);
        continue;
      }
      const n = this.sequence(s, i, keys);
      if (n >= 0) {
        i = n;
        continue;
      }
      if (!final) break;
      // An incomplete sequence at flush: Escape, then the rest as keys.
      keys.push(key("escape"));
      i++;
    }
    this.buf = s.slice(i);
    return keys;
  }

  private plain(ch: string, cp: number): Key | null {
    if (ch === "\r" || ch === "\n") return key("enter");
    if (ch === "\t") return key("tab");
    if (ch === "\x7f" || ch === "\b") return key("backspace");
    if (cp === 0) return key(" ", { ctrl: true });
    if (cp < 27) return key(String.fromCharCode(cp + 96), { ctrl: true });
    if (cp < 32 || (cp >= 0x80 && cp <= 0x9f)) return null;
    return key(ch, { text: ch });
  }

  // Parses the sequence at s[i] (an ESC); returns the index after it, or -1 when more bytes are needed.
  private sequence(s: string, i: number, keys: Key[]): number {
    const k = s[i + 1];
    if (k === undefined) return -1;
    if (k === "[") {
      let j = i + 2;
      while (j < s.length && !(s.charCodeAt(j) >= 0x40 && s.charCodeAt(j) <= 0x7e)) j++;
      if (j >= s.length) return -1;
      const k2 = this.csi(s.slice(i + 2, j), s[j]!);
      if (k2) keys.push(k2);
      return j + 1;
    }
    if (k === "O") {
      const f = s[i + 2];
      if (f === undefined) return -1;
      const name = CSI_LETTERS[f];
      if (name) keys.push(key(name));
      return i + 3;
    }
    // A kitty graphics reply that came after the probe gave up.
    if (k === "_") {
      const end = s.indexOf("\x1b\\", i + 2);
      return end < 0 ? -1 : end + 2;
    }
    // No key uses Alt: ESC then anything else is Escape, then that key.
    keys.push(key("escape"));
    return i + 1;
  }

  private csi(params: string, final: string): Key | null {
    // Replies (DA1 "?", DA2 ">"), focus reports, win32-input-mode records: not keys.
    if (/^[?<>=]/.test(params)) return null;
    const parts = params.split(";");
    const name = CSI_LETTERS[final];
    if (name) return key(name, modifiers(parts[1]));
    if (final === "Z") return key("tab", { shift: true });
    if (final === "~") {
      if (parts[0] === "200") {
        this.paste = "";
        return null;
      }
      const tilde = CSI_TILDE[parts[0] ?? ""];
      return tilde ? key(tilde, modifiers(parts[1])) : null;
    }
    return null;
  }
}
