import { expect, test } from "bun:test";
import { run, type EngineEvent, type Program } from "../src/tui/loop";
import { Screen } from "../src/tui/screen";
import type { Term } from "../src/tui/term";

function fakeTerm() {
  let data: (s: string) => void = () => {};
  let end: () => void = () => {};
  let resize: (c: number, r: number) => void = () => {};
  const t: {
    writes: string[];
    closes: number;
    send(s: string): void;
    end(): void;
    resize(c: number, r: number): void;
    term: Term;
  } = {
    writes: [],
    closes: 0,
    send: (s: string) => data(s),
    end: () => end(),
    resize: (c: number, r: number) => resize(c, r),
    term: {
      cols: 20,
      rows: 3,
      caps: { graphics: "blocks", truecolor: true },
      write: (s: string) => t.writes.push(s),
      onData: (fn: (s: string) => void) => (data = fn),
      onEnd: (fn: () => void) => (end = fn),
      onResize: (fn: (c: number, r: number) => void) => (resize = fn),
      onLog: () => {},
      close: () => t.closes++,
    } as Term,
  };
  return t;
}

type Ev = { kind: "done"; n: number };
type Fx = { kind: "work"; n: number; key: string | null } | { kind: "boom" } | { kind: "quit"; code: number };
interface St {
  events: string[];
  n: number;
}

function program(perform: Program<St, Ev, Fx>["perform"]): Program<St, Ev, Fx> {
  return {
    init: { events: [], n: 0 },
    update(s, e: Ev | EngineEvent) {
      const label = e.kind === "keys" ? e.keys.map((k) => k.name).join(",") : e.kind;
      const st = { ...s, events: [...s.events, label] };
      if (e.kind !== "keys") return [st, []];
      const fx: Fx[] = [];
      for (const k of e.keys) {
        if (k.name === "q") fx.push({ kind: "quit", code: 3 });
        if (k.name === "p") fx.push({ kind: "work", n: ++st.n, key: "preview" });
        if (k.name === "w") fx.push({ kind: "work", n: ++st.n, key: null });
        if (k.name === "x") fx.push({ kind: "boom" });
      }
      return [st, fx];
    },
    view(s) {
      const scr = new Screen(20, 3, { graphics: "blocks", truecolor: true });
      scr.text(0, 0, String(s.events.length));
      return scr;
    },
    perform,
    quit: (f) => (f.kind === "quit" ? f.code : null),
    coalesce: (f) => (f.kind === "work" ? f.key : null),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("one chunk of keys is one event and one frame; leftover comes first", async () => {
  const t = fakeTerm();
  const done = run(
    program(() => {}),
    t.term,
    "a",
  );
  const frames = t.writes.length;
  t.send("\x1b[C\x1b[C\x1b[C\x1b[C\x1b[C");
  expect(t.writes.length).toBe(frames + 1);
  t.send("q");
  const { code, state } = await done;
  expect(code).toBe(3);
  expect(state.events).toEqual(["a", "right,right,right,right,right", "q"]);
  expect(t.closes).toBe(1);
});

test("effects run one at a time, and queued ones with the same key keep only the newest", async () => {
  const t = fakeTerm();
  const ran: number[] = [];
  let active = 0;
  let most = 0;
  let release: () => void = () => {};
  const done = run(
    program(async (f) => {
      if (f.kind !== "work") return;
      active++;
      most = Math.max(most, active);
      ran.push(f.n);
      if (f.n === 1) await new Promise<void>((r) => (release = r));
      active--;
    }),
    t.term,
    "",
  );
  t.send("p");
  await tick();
  t.send("p");
  t.send("w");
  t.send("p");
  t.send("p");
  await tick();
  expect(ran).toEqual([1]);
  release();
  await tick();
  await tick();
  expect(ran).toEqual([1, 5, 3]);
  expect(most).toBe(1);
  t.send("q");
  await done;
});

test("a throwing effect is logged and the loop goes on; end of input is eof", async () => {
  const t = fakeTerm();
  const done = run(
    program((f) => {
      if (f.kind === "boom") throw new Error("kaput");
    }),
    t.term,
    "",
  );
  t.send("x");
  await tick();
  t.end();
  t.send("q");
  const { state } = await done;
  expect(state.events[0]).toBe("x");
  expect(state.events[1]).toBe("log");
  expect(state.events.slice(2)).toEqual(["eof", "q"]);
  expect(t.closes).toBe(1);
  t.send("x");
  expect(t.closes).toBe(1);
});

test("two Ctrl+C within a second quit with 130 even when an effect never ends", async () => {
  const t = fakeTerm();
  const done = run(
    program(() => new Promise<void>(() => {})),
    t.term,
    "",
  );
  t.send("w");
  await tick();
  t.send("\x03");
  t.send("\x03");
  const { code, state } = await done;
  expect(code).toBe(130);
  expect(state.events).toEqual(["w", "c"]);
  expect(t.closes).toBe(1);
});

test("a lone ESC arrives after 50 ms; a resize repaints in full", async () => {
  const t = fakeTerm();
  const done = run(
    program(() => {}),
    t.term,
    "",
  );
  t.send("\x1b");
  await new Promise((r) => setTimeout(r, 80));
  t.resize(30, 5);
  expect(t.writes.at(-1)).toContain("\x1b[2J");
  t.send("q");
  expect((await done).state.events).toEqual(["escape", "resize", "q"]);
});
