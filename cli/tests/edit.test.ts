import { expect, test } from "bun:test";
import {
  draftRules,
  formatConfig,
  ignorable,
  markPresets,
  resolveConfig,
  switchBackground,
  withEntry,
  withIgnore,
  withManaged,
  withOverride,
  withStop,
  type Config,
} from "../src/core";

const BASE: Config = { version: 1, source: "mark.svg", background: "#315bd6", mark: { size: 0.6 } };

const json = (c: Config) => JSON.parse(formatConfig(c)) as Record<string, any>;

test("withManaged(false) writes false; true removes the entry", () => {
  const off = withManaged(BASE, "windows", false);
  expect(json(off).platforms).toEqual({ windows: false });
  expect(json(withManaged(off, "windows", true)).platforms).toBeUndefined();
  expect(BASE.platforms).toBeUndefined();
});

test("withOverride(false) removes the entry; an empty override is dropped", () => {
  const sized = withEntry(BASE, "android", (e) => (e.size = 0.7));
  expect(json(sized).platforms).toEqual({ android: { size: 0.7 } });
  expect(json(withOverride(sized, "android", false)).platforms).toBeUndefined();
  expect(json(withOverride(BASE, "ios", true)).platforms).toBeUndefined();
});

test("withEntry then formatConfig drops a value equal to the inherited one", () => {
  const same = withEntry(BASE, "ios", (e) => {
    e.size = 0.6;
    e.offset = [0, 0];
  });
  expect(json(same).platforms).toBeUndefined();
});

test("switchBackground solid, linear, solid keeps the first colour", () => {
  const linear = switchBackground("#315bd6", "linear");
  if (typeof linear === "string") throw new Error("not a gradient");
  expect(linear.type).toBe("linear");
  expect(linear.stops[0]).toBe("#315bd6");
  expect(switchBackground(linear, "radial")).toEqual({ type: "radial", stops: linear.stops });
  expect(switchBackground(linear, "solid")).toBe("#315bd6");
  expect(withStop(linear, 1, "#000000")).toEqual({ ...linear, stops: ["#315bd6", "#000000"] });
  expect(withStop("#315bd6", 0, "#000000")).toBe("#000000");
});

test("withIgnore keeps the list sorted and removes", () => {
  const a = withIgnore(BASE, "gap-web-maskable", true);
  const b = withIgnore(a, "gap-ios-appearances", true);
  expect(b.ignore).toEqual(["gap-ios-appearances", "gap-web-maskable"]);
  expect(withIgnore(b, "gap-web-maskable", false).ignore).toEqual(["gap-ios-appearances"]);
});

test("ignorable lists warnings shown and already ignored, not errors", () => {
  const c = withIgnore(BASE, "gap-linux-sizes", true);
  const problems = draftRules(resolveConfig(c), null, null);
  const ids = ignorable(c, problems);
  expect(ids).toContain("gap-linux-sizes");
  expect(ids).toEqual([...ids].sort());
  for (const p of problems) if (p.severity === "error") expect(ids).not.toContain(p.id);
});

test("markPresets offers white, black and a tint", () => {
  const [w, b, tint] = markPresets("#315bd6");
  expect([w, b]).toEqual(["#ffffff", "#000000"]);
  expect(tint).toMatch(/^#[0-9a-f]{6}$/);
});
