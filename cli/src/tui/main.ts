import type { Out } from "../output";

export interface InteractiveOptions {
  start: string;
  configPath: string | null;
  graphics: "kitty" | "iterm2" | "blocks" | "auto";
}

export async function interactive(_opts: InteractiveOptions, out: Out): Promise<number> {
  out.stderr("interactive mode is not built yet");
  return 2;
}
