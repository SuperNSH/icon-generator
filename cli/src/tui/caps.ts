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

// The kitty graphics query, then DA1: a terminal that answers DA1 and not the query has no kitty graphics.
const QUERY = "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[c";
const KITTY_OK = "\x1b_Gi=31;OK\x1b\\";
const TIMEOUT_MS = 500;

// Multiplexers and the Linux console: images would need passthrough, or unknown APC strings get printed.
function multiplexed(env: Env): boolean {
  const term = env.TERM ?? "";
  return !!(env.TMUX || env.STY || env.ZELLIJ) || /^(screen|tmux)/.test(term) || term === "linux";
}

function da1(replies: string): string[] | null {
  // oxlint-disable-next-line no-control-regex
  const m = /\x1b\[\?([\d;]*)c/.exec(replies);
  return m ? m[1]!.split(";") : null;
}

// Splits what the terminal sent into probe replies and everything else (keys typed meanwhile).
// rest is an incomplete sequence at the end.
export function scanReplies(s: string): { replies: string; leftover: string; rest: string } {
  let replies = "";
  let leftover = "";
  let i = 0;
  while (i < s.length) {
    const esc = s.indexOf("\x1b", i);
    if (esc < 0) {
      leftover += s.slice(i);
      break;
    }
    leftover += s.slice(i, esc);
    const k = s[esc + 1];
    if (k === undefined) return { replies, leftover, rest: s.slice(esc) };
    if (k === "_") {
      const end = s.indexOf("\x1b\\", esc + 2);
      if (end < 0) return { replies, leftover, rest: s.slice(esc) };
      replies += s.slice(esc, end + 2);
      i = end + 2;
    } else if (k === "[") {
      let j = esc + 2;
      while (j < s.length && !(s.charCodeAt(j) >= 0x40 && s.charCodeAt(j) <= 0x7e)) j++;
      if (j >= s.length) return { replies, leftover, rest: s.slice(esc) };
      const seq = s.slice(esc, j + 1);
      if (s[j] === "c" && /^[?>]/.test(s[esc + 2]!)) replies += seq;
      else leftover += seq;
      i = j + 1;
    } else {
      leftover += "\x1b";
      i = esc + 1;
    }
  }
  return { replies, leftover, rest: "" };
}

function graphicsFor(env: Env, replies: string, forced: Graphics | "auto"): Graphics {
  if (forced !== "auto") return forced;
  if (multiplexed(env)) return "blocks";
  // VS Code lists 4 in DA1 when terminal.integrated.enableImages is on; its kitty support is partial.
  if (env.TERM_PROGRAM === "vscode") return da1(replies)?.includes("4") ? "iterm2" : "blocks";
  if (replies.includes(KITTY_OK)) return "kitty";
  if (env.TERM_PROGRAM === "iTerm.app" || env.TERM_PROGRAM === "WezTerm" || env.LC_TERMINAL === "iTerm2")
    return "iterm2";
  return "blocks";
}

export function decideCaps(env: Env, platform: string, replies: string, forced: Graphics | "auto"): Caps {
  const graphics = graphicsFor(env, replies, forced);
  const truecolor =
    env.COLORTERM === "truecolor" || env.COLORTERM === "24bit" || platform === "win32" || graphics !== "blocks";
  return { graphics, truecolor };
}

// Writes the queries and reads replies until the DA1 answer or 500 ms; leftover is input that was not a reply.
export async function probe(
  term: RawTerm,
  env: Env,
  platform: string,
  forced: Graphics | "auto",
): Promise<{ caps: Caps; leftover: string }> {
  if (forced !== "auto" || multiplexed(env)) return { caps: decideCaps(env, platform, "", forced), leftover: "" };
  return new Promise((resolve) => {
    let buf = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop = () => {};
    const finish = () => {
      clearTimeout(timer);
      stop();
      const { replies, leftover, rest } = scanReplies(buf);
      resolve({ caps: decideCaps(env, platform, replies, forced), leftover: leftover + rest });
    };
    stop = term.onData((chunk) => {
      buf += chunk;
      if (da1(scanReplies(buf).replies)) finish();
    });
    timer = setTimeout(finish, TIMEOUT_MS);
    term.write(QUERY);
  });
}
