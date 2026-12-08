import { expect, test } from "bun:test";
import { ANDROID, BODY, continuousRect, maxSize, placeMark, reachPx, resolveConfig } from "../src/core";

const resolved = resolveConfig({
  version: 1,
  source: "a.svg",
  background: "#000000",
  platforms: { android: { size: 0.8116 } },
});

test("EasyQuran parity: a 64 box at Android 0.8116 is a 554 px box at (235, 235)", () => {
  const p = placeMark(BODY.android, resolved.platforms.android!, [0, 0, 64, 64]);
  expect(Math.round(p.side)).toBe(554);
  expect(Math.round(p.cx - p.side / 2)).toBe(235);
  expect(p.transform).toBe("translate(234.974 234.974) scale(8.657067)");
});

test("reachPx and maxSize round trip", () => {
  const metrics = { reach: Math.SQRT2, box: [0, 0, 1, 1] as [number, number, number, number] };
  const a = resolved.platforms.android!;
  const s = maxSize(metrics, a, ANDROID.safeRadius);
  expect(s).toBe(0.64);
  expect(reachPx(metrics, { ...a, size: s })).toBeLessThanOrEqual(ANDROID.safeRadius);
  expect(reachPx(metrics, { ...a, size: s + 0.01 })).toBeGreaterThan(ANDROID.safeRadius);
  const eq = { reach: 1.0063, box: [0.0937, 0.2031, 0.9063, 0.7891] as [number, number, number, number] };
  expect(reachPx(eq, a)).toBeCloseTo(278.8, 1);
  expect(maxSize(eq, a, ANDROID.safeRadius)).toBe(0.91);
});

test("continuous rect for the 824 body", () => {
  const d = continuousRect(100, 100, 824, 824, 0.225 * 824);
  expect(d.startsWith(`M${Math.round((100 + 1.52866483 * 185.4) * 1000) / 1000} 100`)).toBe(true);
  for (const n of d.match(/-?\d+(\.\d+)?/g)!) expect((n.split(".")[1] ?? "").length).toBeLessThanOrEqual(3);
});
