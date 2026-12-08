// The SVG documents the CLI rasterises and the demo previews. One skeleton for every document (4.7).
import { ANDROID, CANVAS, SQUIRCLE_RADIUS, bodyOf, fmt, placeMark, type Body } from "./geometry";
import { circle, continuousRect, roundedRect } from "./shapes";
import { embedMark, parseMark } from "./svg";
import type { Assets, OutputJob, Paint, Platform, ResolvedConfig, ResolvedPlatform } from "./types";
import { PLATFORMS } from "./types";

interface MarkSource {
  viewBox: [number, number, number, number];
  markup: (prefix: string) => string;
}

function markSource(assets: Assets, viewBox: [number, number, number, number] | null): MarkSource {
  const a = assets.source;
  if (a.kind === "png")
    return {
      viewBox: viewBox ?? [0, 0, a.width, a.height],
      markup: () => `<image width="${a.width}" height="${a.height}" href="data:image/png;base64,${a.base64}"/>`,
    };
  const mark = parseMark(a.text, a.path);
  return { viewBox: viewBox ?? mark.viewBox, markup: (prefix) => embedMark(mark, prefix) };
}

function stops(s: { color: string; at: number }[]): string {
  return s.map((x) => `<stop offset="${fmt(x.at)}" stop-color="${x.color}"/>`).join("");
}

// Returns [defs, fill] for a paint over body b.
function paint(p: Paint, b: Body, id: string): [string, string] {
  if (p.kind === "solid") return ["", p.color];
  const cx = b.x + b.side / 2;
  const cy = b.y + b.side / 2;
  if (p.kind === "linear") {
    const a = (p.angle * Math.PI) / 180;
    const dx = Math.sin(a);
    const dy = -Math.cos(a);
    const half = (Math.abs(b.side * dx) + Math.abs(b.side * dy)) / 2;
    return [
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(cx - dx * half)}" y1="${fmt(cy - dy * half)}" x2="${fmt(cx + dx * half)}" y2="${fmt(cy + dy * half)}">${stops(p.stops)}</linearGradient>`,
      `url(#${id})`,
    ];
  }
  return [
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(b.x + p.center[0] * b.side)}" cy="${fmt(b.y + p.center[1] * b.side)}" r="${fmt(p.radius * b.side)}">${stops(p.stops)}</radialGradient>`,
    `url(#${id})`,
  ];
}

function shapeElement(p: ResolvedPlatform, b: Body, fill: string): string {
  switch (p.shape) {
    case "square":
      return `<rect x="${fmt(b.x)}" y="${fmt(b.y)}" width="${fmt(b.side)}" height="${fmt(b.side)}" fill="${fill}"/>`;
    case "squircle":
      return `<path d="${continuousRect(b.x, b.y, b.side, b.side, SQUIRCLE_RADIUS * b.side)}" fill="${fill}"/>`;
    case "rounded":
      return `<path d="${roundedRect(b.x, b.y, b.side, b.side, p.radius * b.side)}" fill="${fill}"/>`;
    case "circle":
      return `<path d="${circle(b.x + b.side / 2, b.y + b.side / 2, b.side / 2)}" fill="${fill}"/>`;
    default:
      return "";
  }
}

interface DocParts {
  size: number;
  defs: string[];
  body: string | null;
  mark: string | null;
}

function document({ size, defs, body, mark }: DocParts): string {
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`,
  ];
  const d = defs.filter(Boolean);
  if (d.length > 0) lines.push(`  <defs>${d.join("")}</defs>`);
  if (body !== null) lines.push(`  ${body}`);
  if (mark !== null) lines.push(`  ${mark}`);
  lines.push("</svg>");
  return lines.join("\n") + "\n";
}

// Tint and V clip are split across two groups: a filter on the transformed group would take its region in mark units.
function markGroup(
  src: MarkSource,
  size: number,
  body: Body,
  p: ResolvedPlatform,
  color: string,
  pre: string,
): { defs: string[]; g: string } {
  const placed = placeMark(body, p, src.viewBox);
  const [vx, vy, vw, vh] = src.viewBox;
  const defs = [`<clipPath id="${pre}v"><rect x="${vx}" y="${vy}" width="${vw}" height="${vh}"/></clipPath>`];
  let open: string;
  if (color === "original") open = `<g id="${pre}mark" color="#000000">`;
  else {
    defs.push(
      `<filter id="${pre}tint" filterUnits="userSpaceOnUse" x="0" y="0" width="${size}" height="${size}" color-interpolation-filters="sRGB"><feFlood flood-color="${color}"/><feComposite in2="SourceAlpha" operator="in"/></filter>`,
    );
    open = `<g id="${pre}mark" filter="url(#${pre}tint)" color="${color}">`;
  }
  return {
    defs,
    g: `${open}<g transform="${placed.transform}" clip-path="url(#${pre}v)">${src.markup(`${pre}m-`)}</g></g>`,
  };
}

function iconJob(src: MarkSource, p: ResolvedPlatform, pre: string): OutputJob {
  const size = CANVAS[p.platform];
  const b = bodyOf(p);
  const [bgDefs, fill] = paint(p.background, b, `${pre}bg`);
  const shape = shapeElement(p, b, fill);
  const m = markGroup(src, size, b, p, p.color, pre);
  // A mark larger than a shaped plate is cut at the plate's edge, as the platforms' own masks would.
  const clip = shape !== "" && !(p.shape === "square" && b.x <= 0 && b.side >= size);
  if (clip) m.defs.push(`<clipPath id="${pre}plate">${shapeElement(p, b, "#000000")}</clipPath>`);
  return {
    id: p.platform,
    platform: p.platform,
    file: `${p.platform}.png`,
    size,
    // iOS rejects any alpha channel (ITMS-90717); web icons are opaque so installs do not fill them.
    alpha: p.platform !== "ios" && p.platform !== "web",
    svg: document({
      size,
      defs: [bgDefs, ...m.defs],
      body: shape ? `<g id="${pre}body">${shape}</g>` : null,
      mark: clip ? `<g clip-path="url(#${pre}plate)">${m.g}</g>` : m.g,
    }),
  };
}

function androidJobs(src: MarkSource, p: ResolvedPlatform, pre: string): OutputJob[] {
  const size = ANDROID.canvas;
  const b = ANDROID.viewport;
  const fg = markGroup(src, size, b, p, p.color, pre);
  const mono = markGroup(src, size, b, p, "#ffffff", pre);
  const jobs: OutputJob[] = [
    {
      id: "android-foreground",
      platform: "android",
      file: "android/foreground.png",
      size,
      alpha: true,
      svg: document({ size, defs: fg.defs, body: null, mark: fg.g }),
    },
    {
      id: "android-monochrome",
      platform: "android",
      file: "android/monochrome.png",
      size,
      alpha: true,
      svg: document({ size, defs: mono.defs, body: null, mark: mono.g }),
    },
  ];
  if (p.background.kind !== "solid") {
    // The whole canvas, not just the viewport: parallax shows the bleed.
    const full = { x: 0, y: 0, side: size };
    const [defs, fill] = paint(p.background, full, `${pre}bg`);
    jobs.push({
      id: "android-background",
      platform: "android",
      file: "android/background.png",
      size,
      alpha: false,
      svg: document({
        size,
        defs: [defs],
        body: `<g id="${pre}body"><rect x="0" y="0" width="${size}" height="${size}" fill="${fill}"/></g>`,
        mark: null,
      }),
    });
  }
  return jobs;
}

export function composePlatform(
  config: ResolvedConfig,
  assets: Assets,
  platform: Platform,
  opts: { idPrefix?: string } = {},
): OutputJob[] {
  const p = config.platforms[platform];
  if (!p) return [];
  const src = markSource(assets, config.viewBox);
  const pre = opts.idPrefix ?? "";
  return platform === "android" ? androidJobs(src, p, pre) : [iconJob(src, p, pre)];
}

export function composeAll(config: ResolvedConfig, assets: Assets): OutputJob[] {
  return PLATFORMS.flatMap((p) => composePlatform(config, assets, p));
}

// The mark alone on 1024, filling the canvas: what measureMark renders to find reach and box (3.3).
export function composeMarkProbe(assets: Assets, viewBox: [number, number, number, number] | null): string {
  const src = markSource(assets, viewBox);
  const p: ResolvedPlatform = {
    platform: "ios",
    size: 1,
    offset: [0, 0],
    background: { kind: "solid", color: "#000000" },
    color: "original",
    shape: "none",
    inset: 0,
    radius: 0,
  };
  const m = markGroup(src, 1024, { x: 0, y: 0, side: 1024 }, p, "original", "");
  return document({ size: 1024, defs: m.defs, body: null, mark: m.g });
}
