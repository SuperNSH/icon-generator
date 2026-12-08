import { Resvg, initWasm } from "@resvg/resvg-wasm";
// A file import so bun build --compile embeds the wasm in the binary.
import wasmPath from "@resvg/resvg-wasm/index_bg.wasm" with { type: "file" };
import type { Image } from "../core";

let ready: Promise<void> | null = null;

export function initRenderer(): Promise<void> {
  ready ??= Bun.file(wasmPath)
    .arrayBuffer()
    .then((bytes) => initWasm(bytes));
  return ready;
}

// RGBA, unpremultiplied: resvg's pixels are tiny-skia's premultiplied buffer.
export function render(svg: string, size: number): Image {
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    font: { loadSystemFonts: false },
    shapeRendering: 2,
  });
  const out = resvg.render();
  const data = new Uint8Array(out.pixels);
  const { width, height } = out;
  out.free();
  resvg.free();
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]!;
    if (a === 255) continue;
    for (let c = 0; c < 3; c++) data[i + c] = a === 0 ? 0 : Math.min(255, Math.round((data[i + c]! * 255) / a));
  }
  return { width, height, data };
}
