// The tests match escape sequences byte for byte.
/* oxlint-disable no-control-regex */
import { expect, test } from "bun:test";
import { decode } from "fast-png";
import type { Image } from "../src/core";
import { halfBlocks, iterm2, kitty, kittyDelete, kittyPlace, to256 } from "../src/tui/image";
import { rgb } from "../src/tui/screen";

// Random pixels: PNG cannot compress them, so the size cap is reached.
function noise(w: number, h: number): Image {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, i + 65536));
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: w, height: h, data };
}

test("halfBlocks: upper pixel in front, lower behind, the odd row over the panel colour", () => {
  const img: Image = { width: 2, height: 3, data: new Uint8Array(24) };
  for (let i = 0; i < 6; i++) img.data.set([i * 10, i * 20, i * 30, 255], i * 4);
  const rows = halfBlocks(img);
  expect(rows.length).toBe(2);
  expect(rows[0]).toEqual([
    { ch: "▀", fg: rgb(0x000000), bg: rgb(0x14283c) },
    { ch: "▀", fg: rgb(0x0a141e), bg: rgb(0x1e3c5a) },
  ]);
  expect(rows[1]!.map((c) => c.bg)).toEqual([rgb(0x202020), rgb(0x202020)]);
  expect(rows[1]![1]!.fg).toBe(rgb(0x326496));
});

test("kitty: chunks of at most 4096 bytes, keys on the first, q=2 on every one", () => {
  const out = kitty(noise(60, 60), 10, 5);
  const chunks = [...out.matchAll(/\x1b_G([^;]*);([^\x1b]*)\x1b\\/g)];
  expect(chunks.length).toBeGreaterThan(2);
  expect(chunks.map((c) => c[0]).join("")).toBe(out);
  expect(chunks[0]![1]).toBe("a=T,f=100,i=1,p=1,c=10,r=5,C=1,q=2,m=1");
  for (const c of chunks.slice(1, -1)) expect(c[1]).toBe("m=1,q=2");
  expect(chunks.at(-1)![1]).toBe("m=0,q=2");
  for (const c of chunks.slice(0, -1)) expect(c[2]!.length).toBe(4096);
  expect(chunks.at(-1)![2]!.length % 4).toBe(0);
  const png = decode(Buffer.from(chunks.map((c) => c[2]).join(""), "base64"));
  expect([png.width, png.height, png.channels]).toEqual([60, 60, 3]);
  expect(kitty(noise(2, 2), 1, 1)).toMatch(/^\x1b_Ga=T,[^;]*,m=0;[^\x1b]+\x1b\\$/);
});

test("kitty: placing and deleting carry q=2", () => {
  expect(kittyPlace(3, 2)).toBe("\x1b_Ga=p,i=1,p=1,c=3,r=2,C=1,q=2\x1b\\");
  expect(kittyDelete(true)).toBe("\x1b_Ga=d,d=I,i=1,q=2\x1b\\");
  expect(kittyDelete(false)).toBe("\x1b_Ga=d,d=i,i=1,q=2\x1b\\");
});

test("iterm2: a noisy 1024 px picture stays under 1,000,000 bytes at the same cell size", () => {
  const out = iterm2(noise(1024, 1024), 40, 20);
  expect(out.length).toBeLessThanOrEqual(1_000_000);
  const m = /^\x1b\]1337;File=inline=1;size=(\d+);width=40;height=20;preserveAspectRatio=1:([A-Za-z0-9+/=]+)\x07$/.exec(
    out,
  );
  expect(m).not.toBeNull();
  const bytes = Buffer.from(m![2]!, "base64");
  expect(bytes.length).toBe(Number(m![1]));
  expect(decode(bytes).width).toBeLessThan(1024);
  const small = iterm2(noise(8, 8), 2, 1);
  expect(decode(Buffer.from(small.slice(small.indexOf(":") + 1, -1), "base64")).width).toBe(8);
});

test("to256: xterm's cube levels and grey ramp", () => {
  expect(to256(0x000000)).toBe(16);
  expect(to256(0xffffff)).toBe(231);
  expect(to256(0x808080)).toBe(244);
  expect(to256(0xff0000)).toBe(196);
  expect(to256(0x5f87af)).toBe(67);
  expect(to256(0x121212)).toBe(233);
});
