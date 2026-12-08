import { composeMarkProbe, type Assets, type MarkMetrics, type ResolvedConfig } from "../core";
import { render } from "./render";

const up = (n: number) => Math.ceil(n * 10000 - 1e-9) / 10000;
const down = (n: number) => Math.floor(n * 10000 + 1e-9) / 10000;

// Reach and painted box of the mark alone on 1024 (3.3); call initRenderer first.
export async function measureMark(assets: Assets, config: ResolvedConfig): Promise<MarkMetrics> {
  const size = 1024;
  const img = render(composeMarkProbe(assets, config.viewBox), size);
  const c = size / 2;
  let reach2 = 0;
  let x0 = size;
  let y0 = size;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (img.data[(y * size + x) * 4 + 3]! < 8) continue;
      const d2 = (x + 0.5 - c) ** 2 + (y + 0.5 - c) ** 2;
      if (d2 > reach2) reach2 = d2;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  if (x1 < 0) return { reach: 0, box: [0.5, 0.5, 0.5, 0.5] };
  return {
    reach: up(Math.sqrt(reach2) / c),
    box: [down(x0 / size), down(y0 / size), up((x1 + 1) / size), up((y1 + 1) / size)],
  };
}
