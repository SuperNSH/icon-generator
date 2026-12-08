import { expect, test } from "bun:test";
import { configDiff, rewritesForm } from "../src/tui/diff";

const OLD =
  '{ "version": 1, "source": "mark.svg", "background": "#315bd6", "mark": { "color": "#000000" }, "platforms": { "android": { "size": 0.66 } } }';
const NEW = `{
  "version": 1,
  "source": "mark.svg",
  "background": { "type": "linear", "stops": ["#315bd6", "#ffffff"] },
  "ignore": ["gap-linux-sizes"],
  "platforms": { "android": { "size": 0.7 } }
}
`;

test("added, removed and changed leaves; arrays are leaves", () => {
  expect(configDiff(OLD, NEW)).toEqual([
    { op: "-", path: "background", from: '"#315bd6"' },
    { op: "+", path: "background.type", to: '"linear"' },
    { op: "+", path: "background.stops", to: '["#315bd6","#ffffff"]' },
    { op: "-", path: "mark.color", from: '"#000000"' },
    { op: "+", path: "ignore", to: '["gap-linux-sizes"]' },
    { op: "~", path: "platforms.android.size", from: "0.66", to: "0.7" },
  ]);
});

test("a new file is all additions; a file that does not parse is replaced whole", () => {
  expect(configDiff(null, '{ "version": 1, "source": "a.svg" }').map((c) => c.op + c.path)).toEqual([
    "+version",
    "+source",
  ]);
  expect(configDiff("{ nope", NEW)).toEqual([expect.objectContaining({ op: "~", path: "icon-generator.json" })]);
});

test("rewritesForm says when the file is not in formatConfig's form", () => {
  expect(rewritesForm(OLD)).toBe(true);
  expect(rewritesForm('{\n  "version": 1,\n  "source": "a.svg",\n  "background": "#315bd6"\n}\n')).toBe(false);
});
