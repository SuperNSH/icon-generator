import { describe, expect, test } from "bun:test";
import { formatConfig, parseConfig, resolveConfig, type Config } from "../src/core";
import { ConfigError } from "../src/core/config";

function errors(json: unknown): ConfigError[] {
  const r = parseConfig(json);
  return "errors" in r ? r.errors : [];
}

function ok(json: unknown): Config {
  const r = parseConfig(json);
  if ("errors" in r) throw new Error(r.errors.map((e) => e.message).join("\n"));
  return r.config;
}

const base = { version: 1, source: "logo.svg", background: "#315bd6" };

describe("parseConfig", () => {
  test("a range error names the pointer, the value and the range", () => {
    const [e] = errors({ ...base, platforms: { android: { size: 1.4 } } });
    expect(e!.path).toBe("/platforms/android/size");
    expect(e!.message).toBe(
      "platforms.android.size: 1.4 is outside 0.2..1 (the mark box as a fraction of the icon body)",
    );
  });

  test("every error is listed, not just the first", () => {
    const es = errors({ version: 2, background: "blue", mark: { size: 0 } });
    expect(es.map((e) => e.path).sort()).toEqual(["/background", "/mark/size", "/source", "/version"]);
  });

  test("an unknown key suggests the near one", () => {
    const [e] = errors({ ...base, backgroud: "#fff" });
    expect(e!.path).toBe("/backgroud");
    expect(e!.message).toContain('did you mean "background"?');
    expect(errors({ ...base, platforms: { android: { shape: "circle" } } })[0]!.path).toBe("/platforms/android/shape");
  });

  test("paths: absolute refused, out stays inside the app", () => {
    expect(errors({ ...base, source: "/abs/logo.svg" })[0]!.path).toBe("/source");
    expect(errors({ ...base, source: "C:\\logo.svg" })[0]!.path).toBe("/source");
    expect(errors({ ...base, out: "../icons" })[0]!.path).toBe("/out");
    expect(errors({ ...base, source: "logo.gif" })[0]!.path).toBe("/source");
    expect(errors({ ...base, source: "../web/logo.SVG" })).toEqual([]);
    expect(errors({ ...base, nshJson: "app/nsh.json", out: "app/icons" })).toEqual([]);
  });

  test("ignore takes warning ids only", () => {
    expect(errors({ ...base, ignore: ["gap-linux-sizes"] })).toEqual([]);
    expect(errors({ ...base, ignore: ["ios-alpha-channel"] })[0]!.message).toContain("only warnings");
    expect(errors({ ...base, ignore: ["nope"] })[0]!.path).toBe("/ignore/0");
  });

  test("gradients and viewBox", () => {
    expect(errors({ ...base, background: { type: "linear", stops: ["#000"] } })[0]!.path).toBe("/background/stops");
    expect(errors({ ...base, background: { type: "conic", stops: [] } })[0]!.path).toBe("/background/type");
    expect(errors({ ...base, viewBox: [0, 0, 0, 10] })[0]!.path).toBe("/viewBox");
  });
});

describe("resolveConfig", () => {
  test("platform beats mark beats default", () => {
    const r = resolveConfig(
      ok({ ...base, mark: { size: 0.5, color: "#ABC" }, platforms: { ios: { size: 0.7 }, web: { color: "#000" } } }),
    );
    expect(r.platforms.ios!.size).toBe(0.7);
    expect(r.platforms.macos!.size).toBe(0.5);
    expect(r.platforms.macos!.color).toBe("#aabbcc");
    expect(r.platforms.web!.color).toBe("#000000");
    expect(resolveConfig(ok(base)).platforms.android!.size).toBe(0.64);
    expect(resolveConfig(ok(base)).platforms.windows!.shape).toBe("rounded");
  });

  test("false platforms resolve as absent", () => {
    const r = resolveConfig(ok({ ...base, platforms: { macos: false } }));
    expect("macos" in r.platforms).toBe(false);
    expect(Object.keys(r.platforms)).toEqual(["android", "ios", "windows", "linux", "web"]);
  });

  test("bare stops are spread evenly", () => {
    const r = resolveConfig(ok({ ...base, background: { type: "linear", stops: ["#000", "#888", "#fff"] } }));
    expect(r.platforms.ios!.background).toEqual({
      kind: "linear",
      angle: 180,
      stops: [
        { color: "#000000", at: 0 },
        { color: "#888888", at: 0.5 },
        { color: "#ffffff", at: 1 },
      ],
    });
  });
});

describe("formatConfig", () => {
  test("drops defaults and is a fixed point", () => {
    const messy = {
      platforms: { android: { size: 0.8116 }, windows: { shape: "rounded", size: 0.7 }, ios: {} },
      mark: { color: "#FFF", offset: [0, 0] },
      out: "./assets/icons",
      background: { type: "linear", angle: 180, stops: ["#000", { color: "#FFF", at: 1 }] },
      source: "../web/logo.svg",
      version: 1,
    };
    const text = formatConfig(ok(messy));
    expect(text).toBe(`{
  "version": 1,
  "source": "../web/logo.svg",
  "background": {
    "type": "linear",
    "stops": ["#000000", { "color": "#ffffff", "at": 1 }]
  },
  "platforms": {
    "android": {
      "size": 0.8116
    }
  }
}
`);
    expect(formatConfig(ok(JSON.parse(text)))).toBe(text);
  });

  test("keeps a platform value that equals the default but not what it inherits", () => {
    const text = formatConfig(ok({ ...base, mark: { size: 0.7 }, platforms: { android: { size: 0.64 } } }));
    expect(JSON.parse(text).platforms.android.size).toBe(0.64);
  });

  test("EasyQuran's config is already canonical", () => {
    const eq = {
      version: 1,
      source: "../web/src/lib/assets/open-pages.svg",
      background: "#315bd6",
      platforms: { android: { size: 0.8116 } },
    };
    expect(formatConfig(ok(eq))).toBe(JSON.stringify(eq, null, 2) + "\n");
  });
});
