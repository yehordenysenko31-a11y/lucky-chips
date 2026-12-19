// A* pathfinding on a 0.5-tile grid over the casino map.
import { isBlocked, MAP_W, MAP_H } from './map';

const CELL = 0.5;
const GW = Math.ceil(MAP_W / CELL);
const GH = Math.ceil(MAP_H / CELL);
let grid: Uint8Array | null = null;

function buildGrid(): Uint8Array {
  if (grid) return grid;
  grid = new Uint8Array(GW * GH);
  for (let gy = 0; gy < GH; gy++)
    for (let gx = 0; gx < GW; gx++)
      grid[gy * GW + gx] = isBlocked((gx + 0.5) * CELL, (gy + 0.5) * CELL, 0.3) ? 1 : 0;
  return grid;
}

const idx = (gx: number, gy: number) => gy * GW + gx;
const cellOf = (x: number, y: number) => ({
  gx: Math.max(0, Math.min(GW - 1, Math.floor(x / CELL))),
  gy: Math.max(0, Math.min(GH - 1, Math.floor(y / CELL))),
});

/** Nearest free cell (spiral search) — used when the target is inside furniture. */
function nearestFree(gx: number, gy: number): { gx: number; gy: number } | null {
  const g = buildGrid();
  if (!g[idx(gx, gy)]) return { gx, gy };
  for (let r = 1; r <= 14; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        if (!g[idx(nx, ny)]) return { gx: nx, gy: ny };
      }
  return null;
}

/**
 * Path from (sx,sy) to (tx,ty) in tile coordinates, smoothed by line-of-sight.
 * Returns waypoints (excluding start), or [] if unreachable.
 */
export function findPath(sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] {
  const g = buildGrid();
  const s0 = cellOf(sx, sy), t0 = cellOf(tx, ty);
  const s = nearestFree(s0.gx, s0.gy), t = nearestFree(t0.gx, t0.gy);
  if (!s || !t) return [];
  const open = new Map<number, number>(); // idx -> f
  const came = new Map<number, number>();
  const gs = new Map<number, number>();
  const si = idx(s.gx, s.gy), ti = idx(t.gx, t.gy);
  const h = (i: number) => {
    const dx = (i % GW) - t.gx, dy = Math.floor(i / GW) - t.gy;
    return Math.hypot(dx, dy);
  };
  gs.set(si, 0); open.set(si, h(si));
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]] as const;
  let guard = 0;
  while (open.size && guard++ < 60000) {
    let cur = -1, best = Infinity;
    for (const [i, f] of open) if (f < best) { best = f; cur = i; }
    if (cur === ti) break;
    open.delete(cur);
    const cx = cur % GW, cy = Math.floor(cur / GW);
    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
      const ni = idx(nx, ny);
      if (g[ni]) continue;
      if (dx && dy && (g[idx(cx + dx, cy)] || g[idx(cx, cy + dy)])) continue; // no corner cutting
      const ng = (gs.get(cur) ?? Infinity) + cost;
      if (ng < (gs.get(ni) ?? Infinity)) {
        gs.set(ni, ng); came.set(ni, cur); open.set(ni, ng + h(ni));
      }
    }
  }
  if (!came.has(ti) && ti !== si) return [];
  const cells: number[] = [];
  let cur = ti;
  while (cur !== si) { cells.push(cur); cur = came.get(cur)!; if (cur === undefined) return []; }
  cells.reverse();
  let pts = cells.map(i => ({ x: ((i % GW) + 0.5) * CELL, y: (Math.floor(i / GW) + 0.5) * CELL }));
  // exact target if free
  if (!isBlocked(tx, ty, 0.28)) pts.push({ x: tx, y: ty });
  // line-of-sight smoothing
  const clear = (ax: number, ay: number, bx: number, by: number) => {
    const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.2);
    for (let i = 1; i < steps; i++) {
      const f = i / steps;
      if (isBlocked(ax + (bx - ax) * f, ay + (by - ay) * f, 0.26)) return false;
    }
    return true;
  };
  const smooth: { x: number; y: number }[] = [];
  let ax = sx, ay = sy;
  for (let i = 0; i < pts.length; i++) {
    const last = i === pts.length - 1;
    if (last || !clear(ax, ay, pts[i + 1].x, pts[i + 1].y)) {
      smooth.push(pts[i]); ax = pts[i].x; ay = pts[i].y;
    }
  }
  return smooth;
}
