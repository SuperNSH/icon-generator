// Shape paths (SVG path data, 3 decimals) and a pure-JS rasteriser for check's reference masks.
import { fmt } from "./geometry";

// Continuous-corner ("squircle") offsets as multiples of r: the PaintCode reconstruction of UIKit's curve.
const K = [1.52866483, 1.08849323, 0.86840689, 0.66993427, 0.065496, 0.37282392, 0.16906013];

export function continuousRect(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.min(radius, Math.min(w, h) / 2 / K[0]!);
  const [a, b, c, d, e, f, g] = K.map((k) => k * r) as [number, number, number, number, number, number, number];
  const R = x + w;
  const B = y + h;
  const p = (px: number, py: number) => `${fmt(px)} ${fmt(py)}`;
  return [
    `M${p(x + a, y)}`,
    `L${p(R - a, y)}`,
    `C${p(R - b, y)} ${p(R - c, y)} ${p(R - d, y + e)}`,
    `C${p(R - f, y + g)} ${p(R - g, y + f)} ${p(R - e, y + d)}`,
    `C${p(R, y + c)} ${p(R, y + b)} ${p(R, y + a)}`,
    `L${p(R, B - a)}`,
    `C${p(R, B - b)} ${p(R, B - c)} ${p(R - e, B - d)}`,
    `C${p(R - g, B - f)} ${p(R - f, B - g)} ${p(R - d, B - e)}`,
    `C${p(R - c, B)} ${p(R - b, B)} ${p(R - a, B)}`,
    `L${p(x + a, B)}`,
    `C${p(x + b, B)} ${p(x + c, B)} ${p(x + d, B - e)}`,
    `C${p(x + f, B - g)} ${p(x + g, B - f)} ${p(x + e, B - d)}`,
    `C${p(x, B - c)} ${p(x, B - b)} ${p(x, B - a)}`,
    `L${p(x, y + a)}`,
    `C${p(x, y + b)} ${p(x, y + c)} ${p(x + e, y + d)}`,
    `C${p(x + g, y + f)} ${p(x + f, y + g)} ${p(x + d, y + e)}`,
    `C${p(x + c, y)} ${p(x + b, y)} ${p(x + a, y)}`,
    "Z",
  ].join("");
}

export function roundedRect(x: number, y: number, w: number, h: number, radius: number): string {
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0) return `M${fmt(x)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`;
  const a = (ex: number, ey: number) => `A${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(ex)} ${fmt(ey)}`;
  return [
    `M${fmt(x + r)} ${fmt(y)}`,
    `H${fmt(x + w - r)}`,
    a(x + w, y + r),
    `V${fmt(y + h - r)}`,
    a(x + w - r, y + h),
    `H${fmt(x + r)}`,
    a(x, y + h - r),
    `V${fmt(y + r)}`,
    a(x + r, y),
    "Z",
  ].join("");
}

export function circle(cx: number, cy: number, r: number): string {
  return `M${fmt(cx - r)} ${fmt(cy)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(cx + r)} ${fmt(cy)}A${fmt(r)} ${fmt(r)} 0 1 1 ${fmt(cx - r)} ${fmt(cy)}Z`;
}

// AOSP config_icon_mask values in a 0..100 box; circle from core/res/res/values/config.xml, the rest from
// frameworks/base packages/overlays/IconShape{Squircle,RoundedRect,Teardrop}Overlay (android11-release).
export const ANDROID_MASKS = {
  circle: "M50 0A50 50,0,1,1 50,100A50 50,0,1,1 50,0Z",
  squircle: "M50,0 C10,0 0,10 0,50 0,90 10,100 50,100 90,100 100,90 100,50 100,10 90,0 50,0 Z",
  rounded:
    "M50,0L88,0 C94.4,0 100,5.4 100 12 L100,88 C100,94.6 94.6 100 88 100 L12,100 C5.4,100 0,94.6 0,88 L0 12 C0 5.4 5.4 0 12 0 L50,0 Z",
  teardrop:
    "M50,0 C77.6,0 100,22.4 100,50 L100,88 C100,94.6 94.6,100 88,100 L50,100 C22.4 100 0 77.6 0 50C0 22.4 22.4 0 50 0 Z",
} as const;
export type AndroidMask = keyof typeof ANDROID_MASKS;

interface Seg {
  cmd: string;
  args: number[];
}

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

function parsePath(d: string): Seg[] {
  const segs: Seg[] = [];
  const re = /([MLHVCSQTAZmlhvcsqtaz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
  let cmd = "";
  let args: number[] = [];
  const flush = () => {
    if (!cmd) return;
    const n = ARITY[cmd.toUpperCase()]!;
    if (n === 0) {
      segs.push({ cmd, args: [] });
      return;
    }
    for (let i = 0; i + n <= args.length; i += n) {
      // Extra pairs after M are implicit L.
      const c = i > 0 && cmd === "M" ? "L" : i > 0 && cmd === "m" ? "l" : cmd;
      segs.push({ cmd: c, args: args.slice(i, i + n) });
    }
  };
  let m: RegExpExecArray | null;
  while ((m = re.exec(d))) {
    if (m[1]) {
      flush();
      cmd = m[1];
      args = [];
    } else args.push(Number(m[2]));
  }
  flush();
  return segs;
}

// Absolute segments with H, V, S, T expanded; arcs kept.
function absolute(d: string): Seg[] {
  const out: Seg[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl: [number, number] | null = null;
  let lastQ: [number, number] | null = null;
  for (const { cmd, args } of parsePath(d)) {
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ax = (v: number) => (rel ? x + v : v);
    const ay = (v: number) => (rel ? y + v : v);
    let ctrl: [number, number] | null = null;
    let q: [number, number] | null = null;
    switch (C) {
      case "M":
        x = ax(args[0]!);
        y = ay(args[1]!);
        sx = x;
        sy = y;
        out.push({ cmd: "M", args: [x, y] });
        break;
      case "L":
      case "H":
      case "V": {
        const nx = C === "V" ? x : ax(args[0]!);
        const ny = C === "H" ? y : C === "V" ? ay(args[0]!) : ay(args[1]!);
        x = nx;
        y = ny;
        out.push({ cmd: "L", args: [x, y] });
        break;
      }
      case "C":
      case "S": {
        const c1: [number, number] =
          C === "C" ? [ax(args[0]!), ay(args[1]!)] : lastCtrl ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
        const o = C === "C" ? 2 : 0;
        const c2: [number, number] = [ax(args[o]!), ay(args[o + 1]!)];
        const e: [number, number] = [ax(args[o + 2]!), ay(args[o + 3]!)];
        out.push({ cmd: "C", args: [...c1, ...c2, ...e] });
        ctrl = c2;
        x = e[0];
        y = e[1];
        break;
      }
      case "Q":
      case "T": {
        const c1: [number, number] =
          C === "Q" ? [ax(args[0]!), ay(args[1]!)] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y];
        const o = C === "Q" ? 2 : 0;
        const e: [number, number] = [ax(args[o]!), ay(args[o + 1]!)];
        out.push({
          cmd: "C",
          args: [
            x + (2 / 3) * (c1[0] - x),
            y + (2 / 3) * (c1[1] - y),
            e[0] + (2 / 3) * (c1[0] - e[0]),
            e[1] + (2 / 3) * (c1[1] - e[1]),
            ...e,
          ],
        });
        q = c1;
        x = e[0];
        y = e[1];
        break;
      }
      case "A": {
        const e: [number, number] = [ax(args[5]!), ay(args[6]!)];
        out.push({ cmd: "A", args: [args[0]!, args[1]!, args[2]!, args[3]!, args[4]!, ...e] });
        x = e[0];
        y = e[1];
        break;
      }
      case "Z":
        out.push({ cmd: "Z", args: [] });
        x = sx;
        y = sy;
        break;
    }
    lastCtrl = ctrl;
    lastQ = q;
  }
  return out;
}

// Maps a path in a 0..100 box onto body (x, y, side).
export function maskPath(name: AndroidMask, body: { x: number; y: number; side: number }): string {
  const k = body.side / 100;
  const X = (v: number) => fmt(body.x + v * k);
  const Y = (v: number) => fmt(body.y + v * k);
  return absolute(ANDROID_MASKS[name])
    .map(({ cmd, args: a }) => {
      if (cmd === "Z") return "Z";
      if (cmd === "A")
        return `A${fmt(a[0]! * k)} ${fmt(a[1]! * k)} ${fmt(a[2]!)} ${a[3]} ${a[4]} ${X(a[5]!)} ${Y(a[6]!)}`;
      const pts: string[] = [];
      for (let i = 0; i < a.length; i += 2) pts.push(`${X(a[i]!)} ${Y(a[i + 1]!)}`);
      return cmd + pts.join(" ");
    })
    .join("");
}

type Pt = [number, number];

function flatten(d: string, tol: number): Pt[][] {
  const polys: Pt[][] = [];
  let cur: Pt[] = [];
  let x = 0;
  let y = 0;
  const close = () => {
    if (cur.length > 2) polys.push(cur);
    cur = [];
  };
  for (const { cmd, args: a } of absolute(d)) {
    if (cmd === "M") {
      close();
      x = a[0]!;
      y = a[1]!;
      cur.push([x, y]);
    } else if (cmd === "L") {
      x = a[0]!;
      y = a[1]!;
      cur.push([x, y]);
    } else if (cmd === "C") {
      const len =
        Math.hypot(a[0]! - x, a[1]! - y) +
        Math.hypot(a[2]! - a[0]!, a[3]! - a[1]!) +
        Math.hypot(a[4]! - a[2]!, a[5]! - a[3]!);
      // Chord error of a cubic falls with n^2; this keeps it under tol.
      const n = Math.max(1, Math.ceil(Math.sqrt(len / tol)));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        cur.push([
          u * u * u * x + 3 * u * u * t * a[0]! + 3 * u * t * t * a[2]! + t * t * t * a[4]!,
          u * u * u * y + 3 * u * u * t * a[1]! + 3 * u * t * t * a[3]! + t * t * t * a[5]!,
        ]);
      }
      x = a[4]!;
      y = a[5]!;
    } else if (cmd === "A") {
      for (const p of arcPoints(x, y, a, tol)) cur.push(p);
      x = a[5]!;
      y = a[6]!;
    } else {
      if (cur.length > 0) {
        x = cur[0]![0];
        y = cur[0]![1];
      }
      close();
    }
  }
  close();
  return polys;
}

// SVG endpoint arc to points (spec F.6.5).
function arcPoints(x1: number, y1: number, a: number[], tol: number): Pt[] {
  let rx = Math.abs(a[0]!);
  let ry = Math.abs(a[1]!);
  const phi = (a[2]! * Math.PI) / 180;
  const fa = a[3]! !== 0;
  const fs = a[4]! !== 0;
  const x2 = a[5]!;
  const y2 = a[6]!;
  if (rx === 0 || ry === 0) return [[x2, y2]];
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const co = (fa === fs ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * y1p) / ry;
  const cyp = (-co * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  const r = Math.max(rx, ry);
  const step = 2 * Math.acos(Math.max(-1, 1 - tol / r));
  const n = Math.max(2, Math.ceil(Math.abs(dt) / step));
  const pts: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const t = t1 + (dt * i) / n;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    pts.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  return pts;
}

// Nonzero fill of path d on a size x size grid, sampled at pixel centres: 255 inside, 0 outside.
export function rasterizePath(d: string, size: number): Uint8Array {
  const out = new Uint8Array(size * size);
  const edges: [number, number, number, number, number][] = [];
  for (const poly of flatten(d, 0.25)) {
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i]!;
      const [x1, y1] = poly[(i + 1) % poly.length]!;
      if (y0 === y1) continue;
      edges.push(y0 < y1 ? [x0, y0, x1, y1, 1] : [x1, y1, x0, y0, -1]);
    }
  }
  for (let row = 0; row < size; row++) {
    const sy = row + 0.5;
    const hits: [number, number][] = [];
    for (const [x0, y0, x1, y1, w] of edges) {
      if (sy < y0 || sy >= y1) continue;
      hits.push([x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0), w]);
    }
    hits.sort((p, q) => p[0] - q[0]);
    let wind = 0;
    for (let i = 0; i < hits.length - 1; i++) {
      wind += hits[i]![1];
      if (wind === 0) continue;
      const from = Math.max(0, Math.ceil(hits[i]![0] - 0.5));
      const to = Math.min(size - 1, Math.ceil(hits[i + 1]![0] - 0.5) - 1);
      for (let col = from; col <= to; col++) out[row * size + col] = 255;
    }
  }
  return out;
}
