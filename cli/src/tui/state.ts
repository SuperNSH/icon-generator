import type { Assets, Config, Image, MarkMetrics, Platform, SceneId } from "../core";
import type { Caps } from "./caps";
import type { Change } from "./diff";
import type { Found } from "./discover";

export type { Change, Found };

export interface App {
  dir: string; // generate's ctx.cwd: the config's directory
  configPath: string;
  nshText: string | null; // nsh.json as read, BOM removed; null when missing or unreadable
}

// A typed path that fails to load changes neither draft.source nor this: the field stays open with the error.
export type Source =
  | { kind: "none" }
  | { kind: "loading"; path: string }
  | { kind: "ok"; path: string; assets: Assets; metrics: MarkMetrics }
  | { kind: "error"; path: string; message: string };

export interface Picker {
  start: string;
  apps: Found[];
  stopped: boolean;
}

export type Mode =
  | { kind: "probing" }
  | { kind: "pick"; cursor: number }
  | { kind: "load-error"; errors: string[]; cursor: number }
  | { kind: "new"; cursor: number }
  | { kind: "edit" };

export interface TextEdit {
  row: string;
  text: string;
  cursor: number; // in code points
  completions: string[] | null; // shown under a path field after a second Tab
  error: string | null;
}

export type Dialog =
  | null
  | { kind: "help"; top: number }
  | {
      kind: "save";
      changes: Change[];
      files: string[];
      errors: number;
      disk: "same" | "changed" | "new";
      rewrites: boolean; // the file is not in formatConfig's form
      blocked: string | null; // generate would refuse: only Esc is offered
      top: number;
    }
  | { kind: "saving"; after: "stay" | "quit" }
  | { kind: "saved"; lines: string[]; exitCode: number; top: number }
  | { kind: "failed"; title: string; message: string }
  | { kind: "quit"; changes: number; canSave: string | null };

export interface State {
  size: { cols: number; rows: number };
  caps: Caps;
  start: string; // the directory interactive mode was started in
  eof: boolean; // stdin ended: interactive() says what was not saved
  picker: Picker | null; // set when the app was picked from a list, so Esc can go back
  mode: Mode;
  dialog: Dialog;
  app: App | null;
  draft: Config; // what Save writes, through formatConfig
  saved: string | null; // formatConfig() of the config as loaded or last saved; null before the first save
  loadedText: string | null; // the file's text when read or written; Save compares it with the disk
  source: Source;
  focus: { pane: "settings" | "problems"; row: number; top: number; open: Platform | null };
  edit: TextEdit | null;
  scene: { id: SceneId; pinned: boolean; tone: "light" | "dark"; accent: number };
  preview: { want: number; have: number; key: string; image: Image | null; error: string | null };
  disk: string; // check's summary line for the files on disk
  status: string; // one line of feedback, cleared by the next key
}

export type Event =
  | { kind: "found"; start: string; dir: string | null; apps: Found[]; stopped: boolean }
  | { kind: "loaded"; app: App; text: string | null; config: Config | null; errors: string[] }
  | { kind: "source"; source: Source }
  | { kind: "preview"; gen: number; image: Image | null; error: string | null }
  | { kind: "completions"; row: string; items: string[] }
  | { kind: "save-plan"; diskText: string | null }
  | { kind: "saved"; text: string | null; lines: string[]; exitCode: number }
  | { kind: "disk"; summary: string }
  | { kind: "failed"; title: string; message: string; written: string | null };

export type Effect =
  | { kind: "discover"; start: string; typed: boolean } // typed: a directory the user entered, never a picker
  | { kind: "load"; dir: string; configPath: string }
  | { kind: "source"; dir: string; path: string; viewBox: [number, number, number, number] | null }
  | { kind: "preview"; gen: number; svg: string; width: number; height: number }
  | { kind: "complete"; row: string; dir: string; text: string; dirsOnly: boolean }
  | { kind: "read-config"; configPath: string }
  | { kind: "save"; dir: string; configPath: string; text: string; write: boolean }
  | { kind: "check"; dir: string; configPath: string }
  | { kind: "quit"; code: number };

export const EMPTY_CONFIG: Config = { version: 1, source: "", background: "" };

export function initialState(size: { cols: number; rows: number }, caps: Caps, start: string): State {
  return {
    size,
    caps,
    start,
    eof: false,
    picker: null,
    mode: { kind: "probing" },
    dialog: null,
    app: null,
    draft: EMPTY_CONFIG,
    saved: null,
    loadedText: null,
    source: { kind: "none" },
    focus: { pane: "settings", row: 0, top: 0, open: null },
    edit: null,
    scene: { id: "android-masks", pinned: false, tone: "light", accent: 0 },
    preview: { want: 0, have: 0, key: "", image: null, error: null },
    disk: "",
    status: "",
  };
}
