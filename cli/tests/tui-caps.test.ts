import { describe, expect, test } from "bun:test";
import { decideCaps, probe, scanReplies, type RawTerm } from "../src/tui/caps";

const OK = "\x1b_Gi=31;OK\x1b\\";
const DA1 = "\x1b[?62;22c";

describe("decideCaps", () => {
  const cases: [string, Record<string, string>, string, string, string][] = [
    ["kitty reply and DA1", {}, OK + DA1, "auto", "kitty"],
    ["DA1 only", {}, DA1, "auto", "blocks"],
    ["no replies", {}, "", "auto", "blocks"],
    ["iTerm2 by TERM_PROGRAM", { TERM_PROGRAM: "iTerm.app" }, DA1, "auto", "iterm2"],
    ["iTerm2 by LC_TERMINAL", { LC_TERMINAL: "iTerm2" }, "", "auto", "iterm2"],
    ["WezTerm", { TERM_PROGRAM: "WezTerm" }, DA1, "auto", "iterm2"],
    ["WezTerm with kitty on", { TERM_PROGRAM: "WezTerm" }, OK + DA1, "auto", "kitty"],
    ["VS Code with images", { TERM_PROGRAM: "vscode" }, "\x1b[?62;4c", "auto", "iterm2"],
    ["VS Code without images", { TERM_PROGRAM: "vscode" }, "\x1b[?64;22c", "auto", "blocks"],
    ["VS Code, 4 only in DA2", { TERM_PROGRAM: "vscode" }, "\x1b[>4;1c\x1b[?64;22c", "auto", "blocks"],
    ["tmux with a kitty reply", { TMUX: "/tmp/tmux" }, OK + DA1, "auto", "blocks"],
    ["screen TERM", { TERM: "screen-256color", TERM_PROGRAM: "iTerm.app" }, "", "auto", "blocks"],
    ["Linux console", { TERM: "linux" }, OK, "auto", "blocks"],
    ["zellij", { ZELLIJ: "0" }, OK, "auto", "blocks"],
    ["forced wins", { TMUX: "x" }, "", "kitty", "kitty"],
    ["forced blocks", { TERM_PROGRAM: "iTerm.app" }, OK, "blocks", "blocks"],
    ["replies out of order", {}, DA1 + OK, "auto", "kitty"],
  ];
  for (const [name, env, replies, forced, want] of cases)
    test(name, () => expect(decideCaps(env, "darwin", replies, forced as "auto").graphics).toBe(want as "kitty"));

  test("truecolor", () => {
    expect(decideCaps({}, "linux", "", "auto").truecolor).toBe(false);
    expect(decideCaps({ COLORTERM: "truecolor" }, "linux", "", "auto").truecolor).toBe(true);
    expect(decideCaps({ COLORTERM: "24bit" }, "linux", "", "auto").truecolor).toBe(true);
    expect(decideCaps({}, "win32", "", "auto").truecolor).toBe(true);
    expect(decideCaps({}, "linux", OK, "auto").truecolor).toBe(true);
  });
});

test("scanReplies keeps keys typed during the probe", () => {
  expect(scanReplies("a" + OK + "\x1b[Ab" + DA1 + "\x1b")).toEqual({
    replies: OK + DA1,
    leftover: "a\x1b[Ab",
    rest: "\x1b",
  });
});

function fakeTerm(): RawTerm & { written: string[]; send(s: string): void; listeners: number } {
  let fn: ((s: string) => void) | null = null;
  const t = {
    written: [] as string[],
    listeners: 0,
    write(s: string) {
      t.written.push(s);
    },
    onData(f: (s: string) => void) {
      fn = f;
      t.listeners++;
      return () => {
        fn = null;
        t.listeners--;
      };
    },
    send(s: string) {
      fn?.(s);
    },
  };
  return t;
}

describe("probe", () => {
  test("replies split across reads end the probe at DA1", async () => {
    const t = fakeTerm();
    const p = probe(t, {}, "linux", "auto");
    expect(t.written.join("")).toBe("\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[c");
    t.send("x\x1b_Gi=31;");
    t.send("OK\x1b\\\x1b[?62;");
    t.send("22cq");
    const { caps, leftover } = await p;
    expect(caps).toEqual({ graphics: "kitty", truecolor: true });
    expect(leftover).toBe("xq");
    expect(t.listeners).toBe(0);
  });

  test("no answer gives up after 500 ms with half-blocks", async () => {
    const t = fakeTerm();
    const started = Date.now();
    const p = probe(t, {}, "linux", "auto");
    t.send("\x1b[B");
    const { caps, leftover } = await p;
    expect(Date.now() - started).toBeGreaterThanOrEqual(450);
    expect(caps.graphics).toBe("blocks");
    expect(leftover).toBe("\x1b[B");
  });

  test("a forced mode or a multiplexer writes nothing", async () => {
    const t = fakeTerm();
    expect((await probe(t, {}, "linux", "iterm2")).caps.graphics).toBe("iterm2");
    expect((await probe(t, { TMUX: "1" }, "linux", "auto")).caps.graphics).toBe("blocks");
    expect(t.written).toEqual([]);
  });
});
