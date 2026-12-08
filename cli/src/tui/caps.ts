export type Graphics = "kitty" | "iterm2" | "blocks";
export interface Caps {
  graphics: Graphics;
  truecolor: boolean;
}
// What probe needs from the terminal: the raw stdin and the synchronous writer.
export interface RawTerm {
  write(s: string): void;
  onData(fn: (chunk: string) => void): () => void;
}
type Env = Record<string, string | undefined>;

export function decideCaps(_env: Env, _platform: string, _replies: string, _forced: Graphics | "auto"): Caps {
  throw new Error("not built");
}

export async function probe(
  _term: RawTerm,
  _env: Env,
  _platform: string,
  _forced: Graphics | "auto",
): Promise<{ caps: Caps; leftover: string }> {
  throw new Error("not built");
}
