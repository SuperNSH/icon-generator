// Drives a program in a pseudo-terminal and keeps a VT model of its screen. Imports only Bun, node:* and vt.ts,
// so pty-smoke.ts runs on a smoke runner without node_modules.
import { Vt } from "./vt";

type Check = string | RegExp | ((screen: string, raw: string) => boolean);

export interface Session {
  send(keys: string): void;
  resize(cols: number, rows: number): void;
  // On the screen model (or, given a function, the screen and every byte written); default 60 s.
  waitFor(what: Check, timeoutMs?: number): Promise<void>;
  screen(): string[];
  raw(): string;
  pid: number;
  exited: Promise<number>;
  kill(): void;
}

// Variables that would make the capability probe pick something other than the terminal's own answer.
const DROP = ["COLORTERM", "TERM_PROGRAM", "LC_TERMINAL", "KITTY_WINDOW_ID", "TMUX", "STY", "ZELLIJ", "WT_SESSION"];

export function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !DROP.includes(k)) env[k] = v;
  return { ...env, TERM: "xterm-256color", ...extra };
}

function matches(what: Check, screen: string, raw: string): boolean {
  if (typeof what === "string") return screen.includes(what);
  if (what instanceof RegExp) return what.test(screen);
  return what(screen, raw);
}

export function start(
  cmd: string[],
  opts: { cwd: string; cols?: number; rows?: number; env?: Record<string, string> },
): Session {
  const cols = opts.cols ?? 80;
  const rows = opts.rows ?? 24;
  const vt = new Vt(cols, rows);
  const decoder = new TextDecoder();
  let raw = "";
  let answered = 0;
  let wake: (() => void)[] = [];
  const proc = Bun.spawn(cmd, {
    cwd: opts.cwd,
    env: cleanEnv(opts.env),
    terminal: {
      cols,
      rows,
      data(term, bytes) {
        const s = decoder.decode(bytes, { stream: true });
        raw += s;
        vt.write(s);
        // Answer each primary device attributes query, so the probe returns at once.
        const asked = raw.split("\x1b[c").length - 1;
        for (; answered < asked; answered++) term.write("\x1b[?62;22c");
        const w = wake;
        wake = [];
        for (const f of w) f();
      },
    },
  });
  const screen = () => vt.lines();
  const session: Session = {
    send: (keys) => proc.terminal!.write(keys),
    resize(c, r) {
      vt.resize(c, r);
      proc.terminal!.resize(c, r);
    },
    async waitFor(what, timeoutMs = 60_000) {
      const end = Date.now() + timeoutMs;
      while (!matches(what, screen().join("\n"), raw)) {
        const left = end - Date.now();
        if (left <= 0) throw new Error(`timed out waiting for ${String(what)}; the screen:\n${screen().join("\n")}`);
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, Math.min(left, 250));
          wake.push(() => {
            clearTimeout(t);
            resolve();
          });
        });
      }
    },
    screen,
    raw: () => raw,
    pid: proc.pid,
    exited: proc.exited,
    kill() {
      try {
        proc.kill();
      } catch {
        // already gone
      }
      proc.terminal?.close();
    },
  };
  return session;
}
