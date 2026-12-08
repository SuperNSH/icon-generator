import type { Caps, Graphics } from "./caps";

export interface Term {
  cols: number;
  rows: number;
  caps: Caps;
  write(s: string): void;
  onData(fn: (chunk: string) => void): void;
  onEnd(fn: () => void): void;
  onResize(fn: (cols: number, rows: number) => void): void;
  onLog(fn: (text: string) => void): void;
  close(): void;
}

export async function openTerm(_opts: { graphics: Graphics | "auto" }): Promise<{ term: Term; leftover: string }> {
  throw new Error("not built");
}
