import { KeyParser, type Key } from "./keys";
import { frame, type Screen } from "./screen";
import type { Term } from "./term";

export interface Program<S, E, F> {
  init: S;
  // Queued when the loop starts, after the first frame.
  start?: F[];
  update(state: S, event: E | EngineEvent): [S, F[]];
  view(state: S): Screen;
  perform(effect: F, dispatch: (event: E) => void): Promise<void> | void;
  // The exit code when this effect means quit.
  quit(effect: F): number | null;
  // Queued effects with the same non-null key replace each other (latest wins).
  coalesce(effect: F): string | null;
}

export type EngineEvent =
  | { kind: "keys"; keys: Key[] }
  | { kind: "resize"; cols: number; rows: number }
  | { kind: "eof" }
  | { kind: "log"; text: string };

// A lone ESC is the Escape key once this long passes without the rest of a sequence.
const ESC_MS = 50;
// A second Ctrl+C this soon after the first ends the program whatever is on screen.
const CTRL_C_MS = 1000;
export const FORCED_QUIT = 130;

// Events in, frames out; effects run one at a time after the frame that caused them is written.
export function run<S, E, F>(
  program: Program<S, E, F>,
  term: Term,
  leftover: string,
): Promise<{ code: number; state: S }> {
  return new Promise((resolve) => {
    const parser = new KeyParser();
    const queue: F[] = [];
    let state = program.init;
    let prev: Screen | null = null;
    let done = false;
    let busy = false;
    let escTimer: ReturnType<typeof setTimeout> | undefined;
    let lastCtrlC = -Infinity;

    const finish = (code: number) => {
      done = true;
      clearTimeout(escTimer);
      term.close();
      resolve({ code, state });
    };
    const draw = () => {
      const next = program.view(state);
      const out = frame(prev, next);
      if (out) term.write(out);
      prev = next;
    };
    // False when an effect asked to quit.
    const enqueue = (effects: F[]): boolean => {
      for (const f of effects) {
        const code = program.quit(f);
        if (code !== null) {
          finish(code);
          return false;
        }
        const key = program.coalesce(f);
        const at = key === null ? -1 : queue.findIndex((q) => program.coalesce(q) === key);
        if (at >= 0) queue[at] = f;
        else queue.push(f);
      }
      return true;
    };
    const pump = async () => {
      if (busy) return;
      busy = true;
      while (!done && queue.length > 0) {
        const f = queue.shift()!;
        try {
          await program.perform(f, dispatch);
        } catch (e) {
          dispatch({ kind: "log", text: e instanceof Error ? (e.stack ?? e.message) : String(e) });
        }
      }
      busy = false;
    };
    function dispatch(event: E | EngineEvent) {
      if (done) return;
      const [next, effects] = program.update(state, event);
      state = next;
      if (!enqueue(effects)) return;
      draw();
      void pump();
    }
    const keys = (ks: Key[]) => {
      for (let i = 0; i < ks.length; i++) {
        if (!ks[i]!.ctrl || ks[i]!.name !== "c") continue;
        const now = Date.now();
        if (now - lastCtrlC < CTRL_C_MS) {
          if (i > 0) dispatch({ kind: "keys", keys: ks.slice(0, i) });
          if (!done) finish(FORCED_QUIT);
          return;
        }
        lastCtrlC = now;
      }
      if (ks.length > 0) dispatch({ kind: "keys", keys: ks });
    };
    const feed = (chunk: string) => {
      clearTimeout(escTimer);
      keys(parser.feed(chunk));
      if (parser.pending && !done) escTimer = setTimeout(() => keys(parser.flush()), ESC_MS);
    };

    term.onData(feed);
    term.onEnd(() => dispatch({ kind: "eof" }));
    term.onResize((cols, rows) => {
      prev = null;
      dispatch({ kind: "resize", cols, rows });
    });
    term.onLog((text) => dispatch({ kind: "log", text }));
    draw();
    if (!enqueue(program.start ?? [])) return;
    if (leftover) feed(leftover);
    void pump();
  });
}
