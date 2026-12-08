// Mirrors of committed files (cli/tests/demo-mirror.test.ts keeps them equal). No imports: bun and cli's tsc read this file too.
type Box = [number, number, number, number];

// examples/demo/icon-source.svg
export const DEMO_MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">\n  <rect x="4" y="4" width="26" height="26" rx="6" fill="#ffffff"/>\n  <rect x="34" y="4" width="26" height="26" rx="6" fill="#ffd166"/>\n  <rect x="4" y="34" width="26" height="26" rx="6" fill="#06d6a0"/>\n  <circle cx="47" cy="47" r="13" fill="#ef476f"/>\n</svg>\n';

// examples/demo/icon-generator.json
export const DEMO_CONFIG: {
  version: 1;
  source: string;
  background: { type: "linear"; angle: number; stops: string[] };
} = {
  version: 1,
  source: "icon-source.svg",
  background: { type: "linear", angle: 135, stops: ["#4f46e5", "#0ea5e9"] },
};

// examples/demo/assets/icons/icon-generator.lock.json "mark"
export const DEMO_METRICS: { reach: number; box: Box } = { reach: 1.1602, box: [0.0625, 0.0625, 0.9375, 0.9375] };

// Presets with metrics measured by the CLI, so rules on them are exact.
export const WIDE_MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 64"><rect x="0" y="16" width="128" height="32" rx="16"/></svg>';
export const WIDE_METRICS: { reach: number; box: Box } = { reach: 0.9995, box: [0, 0.375, 1, 0.625] };
export const SQUARE_MARK =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64"/></svg>';
export const SQUARE_METRICS: { reach: number; box: Box } = { reach: 1.4129, box: [0, 0, 1, 1] };
