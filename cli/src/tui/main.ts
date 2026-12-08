import { dirname } from "node:path";
import { formatConfig } from "../core";
import { initRenderer } from "../io/render";
import type { Out } from "../output";
import type { Graphics } from "./caps";
import { perform } from "./effects";
import { FORCED_QUIT, run, type Program } from "./loop";
import { initialState, type Effect, type Event, type State } from "./state";
import { openTerm } from "./term";
import { update } from "./update";
import { view } from "./view";

export interface InteractiveOptions {
  start: string;
  configPath: string | null;
  graphics: Graphics | "auto";
}

export async function interactive(opts: InteractiveOptions, out: Out): Promise<number> {
  // Before the terminal changes: measuring and the preview need it, and a failure here leaves nothing to restore.
  await initRenderer();
  const { term, leftover } = await openTerm({ graphics: opts.graphics });
  const opening: Effect = opts.configPath
    ? { kind: "load", dir: dirname(opts.configPath), configPath: opts.configPath }
    : { kind: "discover", start: opts.start, typed: false };
  const program: Program<State, Event, Effect> = {
    init: initialState({ cols: term.cols, rows: term.rows }, term.caps, opts.start),
    start: [opening],
    update,
    view,
    perform,
    quit: (e) => (e.kind === "quit" ? e.code : null),
    coalesce: (e) => (e.kind === "preview" || e.kind === "complete" ? e.kind : null),
  };
  const { code, state } = await run(program, term, leftover);
  // After "save and quit" the outcome belongs in the scrollback.
  if (state.dialog?.kind === "saved") for (const line of state.dialog.lines) out.stdout(line);
  if (
    (state.eof || code === FORCED_QUIT) &&
    state.app &&
    state.mode.kind === "edit" &&
    formatConfig(state.draft) !== state.saved
  )
    out.stderr(`icon-generator: unsaved changes in ${state.app.configPath} were not saved`);
  return code;
}
