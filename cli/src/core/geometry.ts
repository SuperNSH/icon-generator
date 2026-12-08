// Numbers of sections 2.3 and 3.4 of docs/plan.md live here and nowhere else.
import type { MarkMetrics, Platform, ResolvedPlacement, ResolvedPlatform } from "./types";

// Bumped by any change that alters composed SVG output; the committed outputs change in the same commit.
export const GEOMETRY = 2;

export const CANVAS: Record<Platform, number> = {
  android: 1024,
  ios: 1024,
  macos: 1024,
  windows: 1024,
  linux: 512,
  web: 1024,
};

export interface Body {
  x: number;
  y: number;
  side: number;
}

const PX_PER_DP = 1024 / 108;
export const ANDROID = {
  canvas: 1024,
  pxPerDp: PX_PER_DP,
  centre: 512,
  // 33 dp: the circle every launcher mask keeps.
  safeRadius: 33 * PX_PER_DP,
  // Half the 72 dp viewport.
  minMarkPx: 36 * PX_PER_DP,
  viewport: { x: 18 * PX_PER_DP, y: 18 * PX_PER_DP, side: 72 * PX_PER_DP },
};

// Squircle corner radius as a fraction of the body side (Apple's 185.4 of 824).
export const SQUIRCLE_RADIUS = 0.225;
export const IOS_EDGE_PX = 0.45 * 1024;
export const WEB_SAFE_PX = 0.4 * 1024;

export function bodyOf(p: Pick<ResolvedPlatform, "platform" | "inset">): Body {
  const c = CANVAS[p.platform];
  const i = p.inset * c;
  return { x: i, y: i, side: c - 2 * i };
}

// Default bodies, per platform (2.3).
export const BODY: Record<Platform, Body> = {
  android: ANDROID.viewport,
  ios: { x: 0, y: 0, side: 1024 },
  macos: { x: 100, y: 100, side: 824 },
  windows: { x: 64, y: 64, side: 896 },
  linux: { x: 50, y: 50, side: 412 },
  web: { x: 0, y: 0, side: 1024 },
};

export const WORST_CASE_METRICS: MarkMetrics = { reach: Math.SQRT2, box: [0, 0, 1, 1] };

// At most 3 decimals, trailing zeros removed, so output is stable across JS engines.
export function fmt(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
}

export function placeMark(
  body: Body,
  p: ResolvedPlacement,
  viewBox: [number, number, number, number],
): { transform: string; side: number; cx: number; cy: number } {
  const [vx, vy, vw, vh] = viewBox;
  const side = p.size * body.side;
  const cx = body.x + body.side / 2 + p.offset[0] * body.side;
  const cy = body.y + body.side / 2 + p.offset[1] * body.side;
  const k = side / Math.max(vw, vh);
  const tx = cx - (vx + vw / 2) * k;
  const ty = cy - (vy + vh / 2) * k;
  return { transform: `translate(${fmt(tx)} ${fmt(ty)}) scale(${fmt6(k)})`, side, cx, cy };
}

// Scale keeps 6 decimals: 3 would move a mark drawn in 1000-unit space by pixels.
function fmt6(n: number): string {
  return String(Math.round(n * 1e6) / 1e6);
}

// How far the painted mark gets from the body centre, in canvas px.
export function reachPx(metrics: MarkMetrics, platform: ResolvedPlatform): number {
  const bw = bodyOf(platform).side;
  return (metrics.reach * (platform.size * bw)) / 2 + Math.hypot(platform.offset[0], platform.offset[1]) * bw;
}

// Largest size keeping reachPx <= limitPx, floored to 0.01.
export function maxSize(metrics: MarkMetrics, platform: ResolvedPlatform, limitPx: number): number {
  const bw = bodyOf(platform).side;
  const s = (limitPx - Math.hypot(platform.offset[0], platform.offset[1]) * bw) / ((metrics.reach * bw) / 2);
  return Math.max(0, Math.floor(s * 100 + 1e-9) / 100);
}
