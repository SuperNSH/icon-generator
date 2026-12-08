import { writeSync } from "node:fs";
import { format } from "node:util";
import { fatalLine } from "../output";
import { probe, type Caps, type Graphics } from "./caps";

export interface Term {
  cols: number;
  rows: number;
  caps: Caps;
  write(s: string): void;
  onData(fn: (chunk: string) => void): void;
  onEnd(fn: () => void): void;
  onResize(fn: (cols: number, rows: number) => void): void;
  onLog(fn: (text: string) => void): void;
  // Idempotent and synchronous, so it also works from an exit handler.
  close(): void;
}

// Ctrl+Break is a signal on Windows even in raw mode, and its default ends the process with no exit event.
const SIGNALS: Partial<Record<NodeJS.Signals, number>> = {
  SIGINT: 130,
  SIGTERM: 143,
  SIGHUP: 129,
  ...(process.platform === "win32" ? { SIGBREAK: 149 } : {}),
};
const SIGNAL_NAMES = Object.keys(SIGNALS) as NodeJS.Signals[];
const CONSOLE = ["log", "info", "warn", "error", "debug"] as const;
const RESIZE_DEBOUNCE_MS = 100;
const WIN32_SIZE_POLL_MS = 250;
const DRAIN_MS = 100;

// Synchronous, so a frame is whole on screen before slow work starts and the restore never lands before it.
function writeAll(fd: number, s: string): void {
  const bytes = Buffer.from(s, "utf8");
  let off = 0;
  while (off < bytes.length) {
    try {
      off += writeSync(fd, bytes, off, bytes.length - off);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EAGAIN") throw e;
    }
  }
}

function crashText(e: unknown): string {
  // Bun on macOS cannot poll a /dev/tty given as stdin (`-i < /dev/tty`).
  if ((e as NodeJS.ErrnoException | null)?.syscall === "kqueue")
    return "interactive mode cannot read this stdin (macOS cannot poll /dev/tty); run it without redirecting stdin";
  return e instanceof Error ? (e.stack ?? e.message) : String(e);
}

function windowSize(): [number, number] {
  const out = process.stdout;
  // columns and rows are refreshed only on SIGWINCH, which Windows consoles do not always raise.
  const [cols, rows] = out.getWindowSize?.() ?? [out.columns, out.rows];
  return [cols || 80, rows || 24];
}

export async function openTerm(opts: { graphics: Graphics | "auto" }): Promise<{ term: Term; leftover: string }> {
  const stdin = process.stdin;
  let closed = false;
  let caps: Caps = { graphics: "blocks", truecolor: false };
  let dataFn: ((chunk: string) => void) | null = null;
  let early = "";
  let endFn: (() => void) | null = null;
  let resizeFn: ((cols: number, rows: number) => void) | null = null;
  let logFn: ((text: string) => void) | null = null;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let probing: Promise<unknown> | null = null;
  const saved = CONSOLE.map((name) => console[name]);
  const [cols, rows] = windowSize();

  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(resizeTimer);
    clearInterval(pollTimer);
    let s = caps.graphics === "kitty" ? "\x1b_Ga=d,d=A,q=2\x1b\\" : "";
    s += "\x1b[0m\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[?1049l";
    try {
      writeAll(1, s);
    } catch {
      // stdout is gone (the terminal closed): nothing to restore on it.
    }
    stdin.off("data", onData);
    stdin.off("end", onEnd);
    process.stdout.off("resize", scheduleResize);
    for (const sig of SIGNAL_NAMES) process.off(sig, onSignal);
    process.off("uncaughtException", onCrash);
    process.off("unhandledRejection", onCrash);
    process.off("exit", close);
    CONSOLE.forEach((name, i) => (console[name] = saved[i]!));
    try {
      stdin.setRawMode(false);
    } catch {
      // as above
    }
    stdin.pause();
  };
  // An exit during the probe first lets the probe read the terminal's reply, which would otherwise reach the shell.
  const afterProbe = (fn: () => void) => {
    if (!probing) return fn();
    void Promise.race([probing, new Promise((r) => setTimeout(r, DRAIN_MS))]).then(fn);
  };
  const onSignal = (sig: NodeJS.Signals) =>
    afterProbe(() => {
      close();
      process.exit(SIGNALS[sig]);
    });
  const onCrash = (e: unknown) =>
    afterProbe(() => {
      close();
      writeAll(2, fatalLine(crashText(e), "text") + "\n");
      process.exit(2);
    });
  const resized = () => {
    const [c, r] = windowSize();
    if (c === term.cols && r === term.rows) return;
    term.cols = c;
    term.rows = r;
    resizeFn?.(c, r);
  };
  function scheduleResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resized, RESIZE_DEBOUNCE_MS);
  }
  function checkSize() {
    const [c, r] = windowSize();
    if (c !== term.cols || r !== term.rows) scheduleResize();
  }
  function onData(chunk: string) {
    // A Windows console reports a resize through input records only.
    if (process.platform === "win32") checkSize();
    if (dataFn) dataFn(chunk);
    else early += chunk;
  }
  function onEnd() {
    endFn?.();
  }

  for (const sig of SIGNAL_NAMES) process.on(sig, onSignal);
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);
  process.on("exit", close);
  try {
    stdin.setRawMode(true);
  } catch {
    // libuv's raw VT mode fails on a Windows console without VT input; nothing has been changed yet.
    closed = true;
    for (const sig of SIGNAL_NAMES) process.off(sig, onSignal);
    process.off("uncaughtException", onCrash);
    process.off("unhandledRejection", onCrash);
    process.off("exit", close);
    writeAll(
      2,
      fatalLine(
        "interactive mode needs a terminal with VT input (Windows 10 1809 or later, or Windows Terminal)",
        "text",
      ) + "\n",
    );
    process.exit(2);
  }
  stdin.setEncoding("utf8");
  stdin.on("data", onData);
  stdin.on("end", onEnd);
  stdin.resume();
  const term: Term = {
    cols,
    rows,
    caps,
    write: (s) => writeAll(1, s),
    onData(fn) {
      dataFn = fn;
      if (early) fn(early);
      early = "";
    },
    onEnd(fn) {
      endFn = fn;
    },
    onResize(fn) {
      resizeFn = fn;
    },
    onLog(fn) {
      logFn = fn;
    },
    close,
  };
  // The probe runs on the alternate screen, so whatever a terminal prints for an unknown APC goes with it.
  writeAll(1, "\x1b[?1049h");
  const pending = probe(
    {
      write: term.write,
      onData(fn) {
        dataFn = fn;
        if (early) fn(early);
        early = "";
        return () => (dataFn = null);
      },
    },
    process.env,
    process.platform,
    opts.graphics,
  );
  probing = pending;
  const probed = await pending;
  probing = null;
  caps = probed.caps;
  term.caps = caps;
  writeAll(1, "\x1b[?25l\x1b[?7l\x1b[?2004h");
  // A library that logs would write over the screen.
  for (const name of CONSOLE) console[name] = (...args: unknown[]) => logFn?.(format(...args));
  process.stdout.on("resize", scheduleResize);
  // libuv may not see a console or ConPTY resize until input arrives, so Windows also polls.
  if (process.platform === "win32") pollTimer = setInterval(checkSize, WIN32_SIZE_POLL_MS);
  const leftover = probed.leftover + early;
  early = "";
  return { term, leftover };
}
