import { describe, expect, test } from "bun:test";
import { embedMark, parseMark } from "../src/core";
import { fixtureText } from "./helpers";

const svg = (inner: string, attrs = 'viewBox="0 0 10 10"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;

describe("parseMark", () => {
  test("viewBox from the attribute, from width/height, or an error", () => {
    expect(parseMark(svg(""), "a.svg").viewBox).toEqual([0, 0, 10, 10]);
    expect(parseMark(svg("", 'viewBox="-5,-5 20 20"'), "a.svg").viewBox).toEqual([-5, -5, 20, 20]);
    expect(parseMark(svg("", 'width="48px" height="32"'), "a.svg").viewBox).toEqual([0, 0, 48, 32]);
    expect(() => parseMark(svg("", 'width="100%" height="100%"'), "a.svg")).toThrow(
      "the SVG has no viewBox and no numeric width/height",
    );
  });

  test("EasyQuran's mark: root fill moves onto a wrapper", async () => {
    const m = parseMark(await fixtureText("nsh/../marks/color.svg"), "color.svg");
    expect(m.viewBox).toEqual([0, 0, 64, 64]);
    const eq = parseMark(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 64 64" fill="currentColor">\n  <path id="open-pages" d="M6 13Z"/>\n</svg>\n',
      "open-pages.svg",
    );
    expect(eq.inner).toBe('<g fill="currentColor"><path id="open-pages" d="M6 13Z"/></g>');
    expect(eq.ids).toEqual(["open-pages"]);
  });

  test('a ">" inside a quoted attribute does not end the tag', () => {
    const m = parseMark(svg('<circle data-x="a>b" aria-label=\'c > d\' cx="5" cy="5" r="5"/>'), "q.svg");
    expect(m.inner).toContain('cx="5"');
    expect(m.inner).toContain("r=");
  });

  test("refusals name the reason", async () => {
    expect(() => parseMark(svg("<text>A</text>"), "t.svg")).toThrow("convert the text to outlines");
    expect(() => parseMark(svg("<script>x()</script>"), "s.svg")).toThrow("<script>");
    expect(() => parseMark(svg("<foreignObject/>"), "f.svg")).toThrow("<foreignObject>");
    expect(() => parseMark(svg('<image href="https://x/a.png"/>'), "e.svg")).toThrow("points outside the file");
    expect(() => parseMark(svg('<style>@import "x.css";</style>'), "e.svg")).toThrow("@import");
    expect(() => parseMark(svg('<rect fill="url(http://x/#a)"/>'), "e.svg")).toThrow("url(");
    expect(() => parseMark('<!DOCTYPE svg [<!ENTITY a "b">]>' + svg(""), "d.svg")).toThrow("DOCTYPE");
    const text = await fixtureText("marks/text.svg");
    const external = await fixtureText("marks/external.svg");
    expect(() => parseMark(text, "text.svg")).toThrow("text.svg: <text>");
    expect(() => parseMark(external, "external.svg")).toThrow("outside the file");
    expect(() => parseMark("<g/>", "g.svg")).toThrow("not <svg>");
  });

  test("keeps data: images, drops editor namespaces, xlink:href becomes href", () => {
    const m = parseMark(
      svg(
        '<sodipodi:namedview id="nv"><inkscape:grid/></sodipodi:namedview><image inkscape:label="x" xlink:href="data:image/png;base64,AAAA"/>',
      ),
      "a.svg",
    );
    expect(m.inner).toBe('<image href="data:image/png;base64,AAAA"/>');
    expect(m.ids).toEqual([]);
  });
});

describe("embedMark", () => {
  test("prefixes ids and every reference to them", async () => {
    const m = parseMark(await fixtureText("marks/gradient-defs.svg"), "g.svg");
    const out = embedMark(m, "p-");
    expect(m.ids.sort()).toEqual(["dot", "g"]);
    expect(out).toContain('id="p-g"');
    expect(out).toContain('id="p-dot"');
    expect(out).toContain("#p-dot { fill: url(#p-g); }");
    expect(out).toContain('fill="url(#p-g)"');
    expect(out.match(/href="#p-dot"/g)!.length).toBe(2);
    expect(out).not.toMatch(/[" (]#(dot|g)\b/);
  });
});
