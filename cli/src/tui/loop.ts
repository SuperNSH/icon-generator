import type { Key } from "./keys";
import type { Screen } from "./screen";
import type { Term } from "./term";

export interface Program<S, E, F> {
  init: S;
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

export async function run<S, E, F>(
  _program: Program<S, E, F>,
  _term: Term,
  _leftover: string,
): Promise<{ code: number; state: S }> {
  throw new Error("not built");
}
