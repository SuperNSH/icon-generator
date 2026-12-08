import { describe, expect, test } from "bun:test";
import { buildNshIcon, patchNshJson, readNshIcon, resolveConfig, type NshIcon } from "../src/core";
import { JsonError } from "../src/core/nshjson";
import { fixtureText } from "./helpers";

const ICON: NshIcon = {
  android: {
    foreground: "assets/icons/android/foreground.png",
    background: "#315bd6",
    monochrome: "assets/icons/android/monochrome.png",
  },
  ios: "assets/icons/ios.png",
  macos: "assets/icons/macos.png",
  windows: "assets/icons/windows.png",
  linux: "assets/icons/linux.png",
  web: "assets/icons/web.png",
};

function changedLines(a: string, b: string): string[] {
  const al = a.split("\n");
  const bl = b.split("\n");
  return bl.filter((l, i) => al[i] !== l || !al.includes(l));
}

describe("patchNshJson", () => {
  test("EasyQuran's nsh.json patched with its own icon is byte-identical", async () => {
    const text = await fixtureText("nsh/easyquran.json");
    const { icon } = readNshIcon(text);
    const r = patchNshJson(text, icon as NshIcon);
    expect(r.changed).toBe(false);
    expect(r.text).toBe(text);
  });

  test("new paths change only the icon lines", async () => {
    const text = await fixtureText("nsh/easyquran.json");
    const { span } = readNshIcon(text);
    const r = patchNshJson(text, ICON);
    expect(r.changed).toBe(true);
    expect(r.text.slice(0, span![0])).toBe(text.slice(0, span![0]));
    expect(r.text.endsWith(text.slice(span![1]))).toBe(true);
    expect(r.text).toContain(`  "icon": {
    "android": {
      "foreground": "assets/icons/android/foreground.png",
      "background": "#315bd6",
      "monochrome": "assets/icons/android/monochrome.png"
    },
    "ios": "assets/icons/ios.png",`);
    expect(changedLines(text, r.text).every((l) => l.includes("assets/icons") || l.trim() === "")).toBe(true);
  });

  test("a string icon becomes the object", async () => {
    const r = patchNshJson(await fixtureText("nsh/string.json"), { ios: "i.png" });
    expect(r.text).toBe(`{
  "name": "Fixture",
  "id": "dev.supernsh.fixture",
  "icon": {
    "ios": "i.png"
  },
  "entry": "App.tsx"
}
`);
  });

  test("an absent icon goes after build, else version, else id, else first", async () => {
    expect(patchNshJson(await fixtureText("nsh/none.json"), { web: "w.png" }).text).toContain(`  "build": 3,
  "icon": {
    "web": "w.png"
  },
  "entry"`);
    expect(patchNshJson('{\n  "id": "x"\n}\n', { web: "w.png" }).text).toBe(
      '{\n  "id": "x",\n  "icon": {\n    "web": "w.png"\n  }\n}\n',
    );
    expect(patchNshJson('{\n  "name": "x"\n}', { web: "w.png" }).text).toBe(
      '{\n  "icon": {\n    "web": "w.png"\n  },\n  "name": "x"\n}',
    );
    expect(patchNshJson("{}", { web: "w.png" }).text).toBe('{\n  "icon": {\n    "web": "w.png"\n  }\n}');
  });

  test("CRLF, tabs and a missing trailing newline are kept", async () => {
    const crlf = patchNshJson(await fixtureText("nsh/crlf.json"), ICON).text;
    expect(crlf.replace(/\r\n/g, "")).not.toContain("\n");
    expect(crlf).toContain('"version": "1.0.0",\r\n  "icon": {\r\n    "android": {\r\n      "foreground"');
    const tabs = patchNshJson(await fixtureText("nsh/tabs.json"), { ios: "i.png" }).text;
    expect(tabs).toBe(
      '{\n\t"name": "Fixture",\n\t"id": "dev.supernsh.tabs",\n\t"icon": {\n\t\t"ios": "i.png"\n\t},\n\t"entry": "App.tsx"\n}',
    );
  });

  test("invalid JSON reports line and column", () => {
    try {
      patchNshJson('{\n  "a": 1,\n  "b": }', {});
      throw new Error("no error");
    } catch (e) {
      expect(e).toBeInstanceOf(JsonError);
      expect([(e as JsonError).line, (e as JsonError).column]).toEqual([3, 8]);
    }
    expect(() => readNshIcon('{"a": 1,}')).toThrow("1:9");
  });
});

describe("buildNshIcon", () => {
  test("unmanaged platform keys are kept as they are", async () => {
    const config = resolveConfig({
      version: 1,
      source: "m.svg",
      background: "#000",
      platforms: { web: false, android: false },
    });
    const existing = readNshIcon(await fixtureText("nsh/object.json")).icon;
    expect(buildNshIcon(config, { nshDir: ".", outDir: "assets/icons" }, existing)).toEqual({
      android: "assets/icon.png",
      ios: "assets/icons/ios.png",
      macos: "assets/icons/macos.png",
      windows: "assets/icons/windows.png",
      linux: "assets/icons/linux.png",
      web: "custom/web.png",
    });
  });

  test("paths are relative to nsh.json's directory; a gradient gives the background PNG", () => {
    const config = resolveConfig({
      version: 1,
      source: "m.svg",
      background: { type: "linear", stops: ["#000", "#fff"] },
    });
    const icon = buildNshIcon(config, { nshDir: "app", outDir: "app/icons" }, undefined);
    expect(icon.android).toEqual({
      foreground: "icons/android/foreground.png",
      background: "icons/android/background.png",
      monochrome: "icons/android/monochrome.png",
    });
    expect(Object.keys(icon)).toEqual(["android", "ios", "macos", "windows", "linux", "web"]);
  });
});
