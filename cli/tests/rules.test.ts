import { describe, expect, test } from "bun:test";
import {
  ANDROID,
  analyticRules,
  applyIgnore,
  continuousRect,
  gapRules,
  nshRules,
  pixelRules,
  rasterizePath,
  resolveConfig,
  type NshIcon,
  type PixelTarget,
  type Problem,
} from "../src/core";
import { decoded, fill, image } from "./helpers";

const config = resolveConfig({ version: 1, source: "m.svg", background: "#315bd6", platforms: { linux: false } });
const expected: NshIcon = {
  android: { foreground: "i/android/foreground.png", background: "#315bd6", monochrome: "i/android/monochrome.png" },
  ios: "i/ios.png",
  macos: "i/macos.png",
  windows: "i/windows.png",
  web: "i/web.png",
};
const ids = (ps: Problem[]) => ps.map((p) => p.id);
const nsh = (icon: unknown) => nshRules(JSON.stringify({ name: "x", icon }), config, expected);

describe("nshRules", () => {
  test("passes the expected icon", () => expect(nsh(expected)).toEqual([]));
  test("missing, string, unknown keys, objects outside Android", () => {
    expect(ids(nshRules('{"name":"x"}', config, expected))).toEqual(["nsh-icon-missing"]);
    expect(ids(nsh("icon.png"))).toEqual(["nsh-icon-string"]);
    expect(ids(nsh({ ...expected, default: "a.png" }))).toEqual(["nsh-icon-unknown-key"]);
    expect(ids(nsh({ ...expected, ios: { foreground: "a.png", background: "#000000" } }))).toEqual([
      "nsh-icon-adaptive-outside-android",
      "nsh-icon-drift",
    ]);
  });
  test("Android: legacy PNG, malformed layers, no monochrome", () => {
    expect(ids(nsh({ ...expected, android: "a.png" }))).toContain("nsh-icon-android-png");
    expect(ids(nsh({ ...expected, android: { foreground: "f.png", background: "blue" } }))).toEqual([
      "nsh-icon-android-layers",
      "nsh-icon-android-no-monochrome",
      "nsh-icon-drift",
    ]);
    expect(ids(nsh({ ...expected, android: { background: "#000000", extra: 1 } }))).toEqual([
      "nsh-icon-android-layers",
      "nsh-icon-android-layers",
      "nsh-icon-android-no-monochrome",
      "nsh-icon-drift",
    ]);
  });
  test("managed platform missing, drift, shared Apple file", () => {
    const { web: _web, ...noWeb } = expected;
    expect(ids(nsh(noWeb))).toEqual(["nsh-icon-platform-missing"]);
    const drift = nsh({ ...expected, macos: "hand.png" });
    expect(ids(drift)).toEqual(["nsh-icon-drift"]);
    expect(drift[0]!.message).toContain('have "hand.png", want "i/macos.png"');
    expect(ids(nsh({ ...expected, macos: "i/ios.png" }))).toEqual(["nsh-icon-drift", "nsh-icon-shared-apple"]);
    // linux is unmanaged: any value is left alone.
    expect(nsh({ ...expected, linux: "whatever.png" })).toEqual([]);
  });
});

const target = (
  platform: PixelTarget["platform"],
  role: PixelTarget["role"] = "icon",
  managed = true,
): PixelTarget => ({
  platform,
  role,
  file: `${platform}.png`,
  managed,
  placement: null,
  metrics: null,
});
const inCircle = (cx: number, cy: number, r: number) => (x: number, y: number) => Math.hypot(x - cx, y - cy) <= r;

describe("pixelRules", () => {
  test("android-safe-zone at 1024 and scaled to 432, with s_max when managed", () => {
    const ok = fill(image(1024, 1024), inCircle(512, 512, 300), [255, 255, 255, 255]);
    expect(pixelRules(target("android", "foreground"), decoded(ok))).toEqual([]);
    const over = fill(image(1024, 1024), inCircle(512, 512, 330), [255, 255, 255, 255]);
    const t = {
      ...target("android", "foreground"),
      placement: config.platforms.android!,
      metrics: { reach: Math.SQRT2, box: [0, 0, 1, 1] as [number, number, number, number] },
    };
    const [p] = pixelRules(t, decoded(over));
    expect(p!.id).toBe("android-safe-zone");
    expect(p!.message).toContain("34.8 dp");
    expect(p!.fix).toContain("0.64 or less");
    const small = fill(image(432, 432), inCircle(216, 216, 130), [0, 0, 0, 255]);
    expect(ids(pixelRules(target("android", "monochrome"), decoded(small)))).toEqual([]);
    const smallOver = fill(image(432, 432), inCircle(216, 216, 136), [0, 0, 0, 255]);
    expect(ids(pixelRules(target("android", "monochrome"), decoded(smallOver)))).toEqual(["android-safe-zone"]);
  });

  test("an unmanaged platform's problem names a fix by hand, not generate alone", () => {
    const opaque = image(1024, 1024, [49, 91, 214, 255]);
    const [p] = pixelRules({ ...target("ios"), managed: false }, decoded(opaque, 6));
    expect(p!.fix).toBe(
      'flatten the PNG to RGB with no alpha channel, or remove "platforms.ios": false and run supernsh-icon-generator generate',
    );
    const [w] = pixelRules({ ...target("linux"), managed: false }, decoded(image(1024, 1024, [0, 0, 0, 0])));
    expect(w!.fix).toMatch(/^give 512 px, or remove "platforms.linux": false/);
    const [a] = nsh({ ...expected, linux: { foreground: "a.png" } });
    expect(a!.fix).toMatch(/^set "icon.linux" to a PNG path, or remove "platforms.linux": false/);
  });

  test("ios-alpha-channel: RGBA, grey+alpha, RGB with tRNS", () => {
    const opaque = image(1024, 1024, [49, 91, 214, 255]);
    expect(pixelRules(target("ios"), decoded(opaque, 2))).toEqual([]);
    for (const [ct, trns] of [
      [6, false],
      [4, false],
      [2, true],
    ] as const)
      expect(ids(pixelRules(target("ios"), decoded(opaque, ct, trns)))).toEqual(["ios-alpha-channel"]);
  });

  test("ios-prerounded: transparent corners", () => {
    const d = continuousRect(0, 0, 1024, 1024, 229);
    const mask = rasterizePath(d, 1024);
    const img = fill(
      image(1024, 1024),
      (x, y) => mask[Math.floor(y) * 1024 + Math.floor(x)] === 255,
      [49, 91, 214, 255],
    );
    expect(ids(pixelRules(target("ios", "icon", false), decoded(img, 2)))).toEqual(["ios-prerounded"]);
    expect(ids(pixelRules(target("ios", "icon", false), decoded(image(1024, 1024, [49, 91, 214, 255]), 2)))).toEqual(
      [],
    );
  });

  test("macos-full-bleed and macos-not-squircle against rasterizePath", () => {
    const mask = rasterizePath(continuousRect(100, 100, 824, 824, 185.4), 1024);
    const squircle = fill(
      image(1024, 1024),
      (x, y) => mask[Math.floor(y) * 1024 + Math.floor(x)] === 255,
      [1, 2, 3, 255],
    );
    expect(pixelRules(target("macos"), decoded(squircle))).toEqual([]);
    expect(ids(pixelRules(target("macos"), decoded(image(1024, 1024, [0, 0, 0, 255]))))).toEqual(["macos-full-bleed"]);
    const circle = fill(image(1024, 1024), inCircle(512, 512, 412), [0, 0, 0, 255]);
    expect(ids(pixelRules(target("macos"), decoded(circle)))).toEqual(["macos-not-squircle"]);
    const shifted = fill(
      image(1024, 1024),
      (x, y) => mask[Math.floor(y) * 1024 + Math.floor(x) - 10] === 255,
      [0, 0, 0, 255],
    );
    expect(ids(pixelRules(target("macos"), decoded(shifted)))).toEqual(["macos-not-squircle"]);
  });

  test("android-monochrome-colours ignores noise below alpha 128", () => {
    const img = fill(image(1024, 1024), inCircle(512, 512, 200), [255, 255, 255, 255]);
    fill(img, inCircle(512, 512, 10), [0, 0, 0, 100]);
    expect(pixelRules(target("android", "monochrome"), decoded(img))).toEqual([]);
    fill(img, inCircle(512, 512, 10), [0, 0, 0, 200]);
    expect(ids(pixelRules(target("android", "monochrome"), decoded(img)))).toEqual(["android-monochrome-colours"]);
  });

  test("unmanaged platforms downgrade to warnings except the hard failures", () => {
    const web = pixelRules(target("web", "icon", false), decoded(image(1024, 1024)));
    expect(web.map((p) => [p.id, p.severity])).toEqual([["web-transparent", "warn"]]);
    const ios = pixelRules(target("ios", "icon", false), decoded(image(512, 512, [0, 0, 0, 255])));
    expect(ios.map((p) => [p.id, p.severity])).toEqual([
      ["ios-size", "error"],
      ["ios-alpha-channel", "error"],
    ]);
  });
});

describe("analytic and gap rules", () => {
  test("predicted android-safe-zone only when asked", () => {
    const big = resolveConfig({
      version: 1,
      source: "m.svg",
      background: "#000",
      platforms: { android: { size: 0.7 } },
    });
    const square = { reach: 1.4142, box: [0, 0, 1, 1] as [number, number, number, number] };
    expect(ids(analyticRules(big, square))).not.toContain("android-safe-zone");
    expect(ids(analyticRules(big, square, { predictSafeZone: true }))).toContain("android-safe-zone");
    const fits = resolveConfig({
      version: 1,
      source: "m.svg",
      background: "#000",
      platforms: { android: { size: 0.6 } },
    });
    expect(ids(analyticRules(fits, square, { predictSafeZone: true }))).not.toContain("android-safe-zone");
    expect(ANDROID.safeRadius).toBeCloseTo(312.889, 3);
  });

  test("ignore silences warnings only", () => {
    const ps: Problem[] = [
      { id: "gap-linux-sizes", severity: "warn", message: "", fix: "" },
      { id: "web-transparent", severity: "error", message: "", fix: "" },
    ];
    expect(applyIgnore(ps, ["gap-linux-sizes", "web-transparent"])).toEqual({ shown: [ps[1]!], ignored: 1 });
  });

  test("gap-android-notification only with the capability or a push feature", () => {
    const has = (nsh: unknown) => ids(gapRules(config, nsh)).includes("gap-android-notification");
    expect(has(null)).toBe(false);
    expect(has({ capabilities: { clipboard: true } })).toBe(false);
    expect(has({ capabilities: { notifications: true } })).toBe(true);
    expect(has({ dependencies: { "nsh-extra": { version: "^0.8.0", features: ["push"] } } })).toBe(true);
    expect(has({ dependencies: { "nsh-extra": "^0.8.0" } })).toBe(false);
    expect(ids(gapRules(config, null))).toEqual([
      "gap-ios-appearances",
      "gap-macos-liquid-glass",
      "gap-windows-plate",
      "gap-web-maskable",
    ]);
  });
});
