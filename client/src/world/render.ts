// Isometric 2.5D canvas renderer for Lucky Chips Grand Casino.
// Detailed procedural interiors: marble with veins, carpets, wood, felt,
// chandeliers, columns, night-city windows, neon, slot cabinets, tables.
import { ROOMS, OBJECTS, WALLS, DOORS, MAP_W, MAP_H, type WorldObject, type Room } from './map';

export interface View { cx: number; cy: number; zoom: number; w: number; h: number }
export const TW = 64, TH = 32; // tile diamond at zoom 1

export function proj(v: View, x: number, y: number, z = 0) {
  return {
    x: v.w / 2 + ((x - y) - (v.cx - v.cy)) * (TW / 2) * v.zoom,
    y: v.h / 2 + ((x + y) - (v.cx + v.cy)) * (TH / 2) * v.zoom - z * TH * v.zoom,
  };
}
export function unproj(v: View, sx: number, sy: number) {
  const dx = (sx - v.w / 2) / ((TW / 2) * v.zoom) + (v.cx - v.cy);
  const dy = (sy - v.h / 2) / ((TH / 2) * v.zoom) + (v.cx + v.cy);
  return { x: (dx + dy) / 2, y: (dy - dx) / 2 };
}

const rnd = (seed: number) => { const s = Math.sin(seed * 127.1) * 43758.5453; return s - Math.floor(s); };
function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return hex || '#888';
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v =>
    Math.max(0, Math.min(255, Math.round(v * f))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
function poly(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], fill: string) {
  ctx.fillStyle = fill; ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath(); ctx.fill();
}
function diamond(ctx: CanvasRenderingContext2D, v: View, x: number, y: number, w: number, h: number, fill: string) {
  poly(ctx, [proj(v, x, y), proj(v, x + w, y), proj(v, x + w, y + h), proj(v, x, y + h)], fill);
}
/** Iso box: footprint x,y,w,h, height z tiles. Returns top-face centre. */
function box(ctx: CanvasRenderingContext2D, v: View, x: number, y: number, w: number, h: number, z: number,
  top: string, left: string, right: string) {
  const a = proj(v, x, y, z), b = proj(v, x + w, y, z), c = proj(v, x + w, y + h, z), d = proj(v, x, y + h, z);
  const c0 = proj(v, x + w, y + h), d0 = proj(v, x, y + h), b0 = proj(v, x + w, y);
  poly(ctx, [d, c, c0, d0], left);
  poly(ctx, [b, c, c0, b0], right);
  poly(ctx, [a, b, c, d], top);
  return proj(v, x + w / 2, y + h / 2, z);
}
function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
}
function shadow(ctx: CanvasRenderingContext2D, v: View, o: WorldObject) {
  const c = proj(v, o.x + o.w / 2, o.y + o.h / 2);
  ellipse(ctx, c.x, c.y + 2 * v.zoom, o.w * TW * 0.30 * v.zoom, o.h * TH * 0.42 * v.zoom, 'rgba(0,0,0,.35)');
}
// Labels are queued during object drawing and flushed once per frame:
// only objects near the player get a caption, nearest first, and any
// caption that would overlap an already-placed one is dropped.
let labelPlayer = { x: 52, y: 67 };
let labelView = { w: 1200, h: 800 };
let labelQueue: { x: number; y: number; text: string; size: number; color: string; dist: number }[] = [];
let currentObj: WorldObject | null = null;
function label(_ctx: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, color = '#f5e7c1') {
  if (!currentObj) return;
  const d = Math.hypot(currentObj.x + currentObj.w / 2 - labelPlayer.x, currentObj.y + currentObj.h / 2 - labelPlayer.y);
  if (d > 8.5) return; // far tables stay unlabelled
  labelQueue.push({ x, y, text, size, color, dist: d });
}
function flushLabels(ctx: CanvasRenderingContext2D) {
  labelQueue.sort((a, b) => a.dist - b.dist);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (const l of labelQueue.slice(0, 7)) {
    ctx.font = `700 ${l.size}px Georgia, serif`;
    const w = ctx.measureText(l.text).width + 14, h = l.size * 1.75;
    const rect = { x: Math.max(4, Math.min(labelView.w - w - 4, l.x - w / 2)), y: Math.max(4, l.y - h / 2), w, h };
    if (placed.some(r => rect.x < r.x + r.w + 4 && rect.x + rect.w + 4 > r.x && rect.y < r.y + r.h + 3 && rect.y + rect.h + 3 > r.y)) continue;
    placed.push(rect);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
    ctx.fillStyle = 'rgba(12,9,16,.82)';
    ctx.beginPath(); ctx.roundRect(rect.x, rect.y, w, h, h / 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.strokeStyle = 'rgba(201,164,74,.55)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = l.color; ctx.fillText(l.text, rect.x + w / 2, rect.y + h / 2 + 1);
    ctx.restore();
  }
  labelQueue = [];
}

/* ---------------- floors ---------------- */
// 10.2 materials per hall — large slabs / long planks / calm carpet,
// no random scratches: detail lives at slab scale, not per-tile noise.
const FLOOR_BASE: Record<Room['floor'], [string, string]> = {
  'marble-light': ['#d6cdb8', '#cbc0a8'],       // entrance: polished light marble
  'marble-dark-gold': ['#2e2a26', '#282420'],   // hall: dark marble, gold veins
  'carpet-emerald': ['#0e3d2a', '#0c3524'],     // gaming: emerald carpet
  'parquet-dark': ['#3a2412', '#33200f'],       // poker: dark parquet
  'arcade-dark': ['#17122a', '#141020'],        // slots: dark with inlays
  'parquet': ['#6b4423', '#5f3c1e'],            // billiard: wood parquet
  'wood-natural': ['#5a3a22', '#52341e'],       // bar: natural wood
  'stone-light': ['#bcb2a0', '#b0a48e'],        // boutique: light stone
  'black-marble': ['#14141a', '#101016'],       // VIP
};
// per-room colour temperature wash (warm gold / cool blue / emerald)
const ROOM_TINT: Record<string, string> = {
  entrance: 'rgba(255,196,110,.10)', hall: 'rgba(255,210,140,.12)', gaming: 'rgba(80,255,190,.05)',
  poker: 'rgba(255,120,110,.06)', slots: 'rgba(200,120,255,.09)', billiard: 'rgba(120,255,180,.06)',
  bar: 'rgba(110,180,255,.08)', gallery: 'rgba(255,220,170,.10)', vip: 'rgba(212,175,55,.07)',
};
export function drawFloors(ctx: CanvasRenderingContext2D, v: View) {
  // backdrop: night city around the casino, never a black void
  const bg = ctx.createLinearGradient(0, 0, 0, v.h);
  bg.addColorStop(0, '#0a1024'); bg.addColorStop(0.55, '#10101e'); bg.addColorStop(1, '#0c0a14');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, v.w, v.h);
  // distant skyline silhouettes with lit windows (screen-space, parallax-free)
  for (let layer = 0; layer < 2; layer++) {
    const baseY = v.h * (0.30 + layer * 0.16);
    const bw = 54 - layer * 16;
    for (let i = -1; i < v.w / bw + 1; i++) {
      const seed = i * 37 + layer * 101;
      const bh = (60 + rnd(seed) * 150) * (1 - layer * 0.25);
      ctx.fillStyle = layer ? 'rgba(16,18,34,.92)' : 'rgba(10,12,26,.85)';
      ctx.fillRect(i * bw + rnd(seed + 1) * 8, baseY - bh, bw * 0.86, bh + v.h * 0.2);
      ctx.fillStyle = 'rgba(255,214,140,.75)';
      for (let wy = 0; wy < 7; wy++) for (let wx = 0; wx < 3; wx++)
        if (rnd(seed + wy * 13 + wx * 7) > 0.55)
          ctx.fillRect(i * bw + 6 + wx * bw * 0.28, baseY - bh + 8 + wy * 15, 4, 6);
    }
  }
  // plaza ground plane under the building so the camera never shows void
  diamond(ctx, v, -14, -14, MAP_W + 28, MAP_H + 28, '#14121e');
  diamond(ctx, v, -6, -6, MAP_W + 12, MAP_H + 12, '#191624');
  const plazaGlow = ctx.createRadialGradient(v.w / 2, v.h / 2, 60, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.75);
  plazaGlow.addColorStop(0, 'rgba(255,196,110,.10)'); plazaGlow.addColorStop(1, 'rgba(0,0,0,.35)');
  ctx.fillStyle = plazaGlow; ctx.fillRect(0, 0, v.w, v.h);
  for (const r of ROOMS) {
    const [c1, c2] = FLOOR_BASE[r.floor];
    const marble = r.floor.includes('marble') || r.floor === 'stone-light';
    const parquet = r.floor.includes('parquet');
    for (let ty = r.y; ty < r.y + r.h; ty++)
      for (let tx = r.x; tx < r.x + r.w; tx++) {
        const p = proj(v, tx + 0.5, ty + 0.5);
        if (p.x < -90 || p.y < -70 || p.x > v.w + 90 || p.y > v.h + 70) continue;
        if (marble) {
          // 2x2 polished slabs: calm checker, grout only on slab seams
          const sx = Math.floor((tx - r.x) / 2), sy = Math.floor((ty - r.y) / 2);
          diamond(ctx, v, tx, ty, 1, 1, (sx + sy) % 2 ? c1 : c2);
          ctx.strokeStyle = r.floor === 'marble-light' || r.floor === 'stone-light'
            ? 'rgba(120,108,84,.55)' : 'rgba(0,0,0,.55)';
          ctx.lineWidth = Math.max(1, 1.4 * v.zoom);
          if ((tx - r.x) % 2 === 0) { const a = proj(v, tx, ty), b = proj(v, tx, ty + 1);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
          if ((ty - r.y) % 2 === 0) { const a = proj(v, tx, ty), b = proj(v, tx + 1, ty);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
          // one smooth vein per slab (drawn once, spans the whole slab)
          if ((tx - r.x) % 2 === 0 && (ty - r.y) % 2 === 0 && rnd(sx * 17 + sy * 41 + r.x) > 0.38) {
            const seed = sx * 131 + sy * 197 + r.x * 7;
            const a = proj(v, tx + 0.15 + rnd(seed) * 0.5, ty + 0.1);
            const b = proj(v, tx + 1.2 + rnd(seed + 1) * 0.7, ty + 1.9);
            ctx.strokeStyle = r.floor === 'marble-dark-gold' || r.floor === 'black-marble'
              ? 'rgba(212,175,55,.34)' : 'rgba(140,128,104,.40)';
            ctx.lineWidth = Math.max(1, 1.6 * v.zoom); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(a.x, a.y);
            ctx.bezierCurveTo(a.x + 26 * v.zoom, a.y + 10 * v.zoom, b.x - 30 * v.zoom, b.y - 14 * v.zoom, b.x, b.y);
            ctx.stroke();
            ctx.strokeStyle = 'rgba(255,244,214,.16)';
            ctx.beginPath(); ctx.moveTo(a.x + 3 * v.zoom, a.y + 2 * v.zoom);
            ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2, b.x, b.y); ctx.stroke();
          }
          // soft polished sheen, sparse
          if ((sx * 3 + sy * 5) % 7 === 0 && (tx - r.x) % 2 === 0 && (ty - r.y) % 2 === 0) {
            const g = proj(v, tx + 1, ty + 1);
            ellipse(ctx, g.x, g.y, 34 * v.zoom, 13 * v.zoom, 'rgba(255,240,210,.07)');
          }
        } else if (parquet) {
          // herringbone: alternating plank direction per 1x1 block
          diamond(ctx, v, tx, ty, 1, 1, (tx + ty) % 2 ? c1 : c2);
          ctx.strokeStyle = 'rgba(20,11,4,.6)'; ctx.lineWidth = Math.max(1, 1.2 * v.zoom);
          for (const f of [0.25, 0.5, 0.75]) {
            const a = (tx + ty) % 2 ? proj(v, tx, ty + f) : proj(v, tx + f, ty);
            const b = (tx + ty) % 2 ? proj(v, tx + 1, ty + f) : proj(v, tx + f, ty + 1);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
          ctx.strokeStyle = 'rgba(230,190,130,.13)';
          const ga = proj(v, tx + 0.15, ty + 0.38), gb = proj(v, tx + 0.85, ty + 0.38);
          ctx.beginPath(); ctx.moveTo(ga.x, ga.y); ctx.lineTo(gb.x, gb.y); ctx.stroke();
        } else if (r.floor === 'wood-natural') {
          // long natural planks along x, staggered joints every 3 tiles
          const row = Math.floor((ty - r.y) * 2);
          diamond(ctx, v, tx, ty, 1, 1, row % 2 ? c1 : c2);
          ctx.strokeStyle = 'rgba(24,13,5,.65)'; ctx.lineWidth = Math.max(1, 1.3 * v.zoom);
          for (const f of [0, 0.5]) { const a = proj(v, tx, ty + f), b = proj(v, tx + 1, ty + f);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
          if ((tx - r.x + row) % 3 === 0) { const a = proj(v, tx, ty), b = proj(v, tx, ty + 0.5);
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
          ctx.strokeStyle = 'rgba(235,195,140,.14)';
          const ga = proj(v, tx + 0.06, ty + 0.26), gb = proj(v, tx + 0.94, ty + 0.26);
          ctx.beginPath(); ctx.moveTo(ga.x, ga.y);
          ctx.quadraticCurveTo((ga.x + gb.x) / 2, (ga.y + gb.y) / 2 + 2 * v.zoom, gb.x, gb.y); ctx.stroke();
        } else if (r.floor === 'arcade-dark') {
          diamond(ctx, v, tx, ty, 1, 1, (tx + ty) % 2 ? c1 : c2);
          // decorative inlay: thin diamond every 4 tiles, neon fleck grid
          if ((tx - r.x) % 4 === 2 && (ty - r.y) % 4 === 2) {
            const g = proj(v, tx + 0.5, ty + 0.5);
            ctx.strokeStyle = 'rgba(190,130,255,.34)'; ctx.lineWidth = Math.max(1, 1.6 * v.zoom);
            ctx.beginPath();
            ctx.moveTo(g.x, g.y - 22 * v.zoom); ctx.lineTo(g.x + 44 * v.zoom, g.y);
            ctx.lineTo(g.x, g.y + 22 * v.zoom); ctx.lineTo(g.x - 44 * v.zoom, g.y);
            ctx.closePath(); ctx.stroke();
            ctx.strokeStyle = 'rgba(212,175,55,.28)';
            ctx.beginPath();
            ctx.moveTo(g.x, g.y - 13 * v.zoom); ctx.lineTo(g.x + 26 * v.zoom, g.y);
            ctx.lineTo(g.x, g.y + 13 * v.zoom); ctx.lineTo(g.x - 26 * v.zoom, g.y);
            ctx.closePath(); ctx.stroke();
          }
        } else {
          // emerald carpet: calm pile, large faint medallion every 4 tiles
          diamond(ctx, v, tx, ty, 1, 1, (Math.floor((tx - r.x) / 2) + Math.floor((ty - r.y) / 2)) % 2 ? c1 : c2);
          if ((tx - r.x) % 4 === 1 && (ty - r.y) % 4 === 1) {
            const g = proj(v, tx + 1, ty + 1);
            ctx.strokeStyle = 'rgba(212,175,55,.20)'; ctx.lineWidth = Math.max(1, 1.6 * v.zoom);
            ctx.beginPath(); ctx.ellipse(g.x, g.y, 52 * v.zoom, 26 * v.zoom, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.ellipse(g.x, g.y, 34 * v.zoom, 17 * v.zoom, 0, 0, Math.PI * 2); ctx.stroke();
          }
        }
      }
    // gold inlay border
    ctx.strokeStyle = 'rgba(212,175,55,.55)'; ctx.lineWidth = Math.max(1, 2 * v.zoom);
    ctx.beginPath();
    const pts = [proj(v, r.x + 0.4, r.y + 0.4), proj(v, r.x + r.w - 0.4, r.y + 0.4),
      proj(v, r.x + r.w - 0.4, r.y + r.h - 0.4), proj(v, r.x + 0.4, r.y + r.h - 0.4)];
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.stroke();
    // colour-temperature wash per hall
    diamond(ctx, v, r.x, r.y, r.w, r.h, ROOM_TINT[r.id] ?? 'rgba(255,210,140,.06)');
  }
  // rugs under objects layer (flat)
  for (const o of OBJECTS) if (o.kind === 'rug') {
    diamond(ctx, v, o.x, o.y, o.w, o.h, o.c1 ?? '#5c1220');
    ctx.strokeStyle = o.c2 ?? '#d4af37'; ctx.lineWidth = Math.max(1, 2.4 * v.zoom);
    ctx.beginPath();
    const pts = [proj(v, o.x + 0.3, o.y + 0.3), proj(v, o.x + o.w - 0.3, o.y + 0.3),
      proj(v, o.x + o.w - 0.3, o.y + o.h - 0.3), proj(v, o.x + 0.3, o.y + o.h - 0.3)];
    pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.stroke();
    const c = proj(v, o.x + o.w / 2, o.y + o.h / 2);
    ctx.strokeStyle = 'rgba(212,175,55,.5)';
    ctx.beginPath(); ctx.ellipse(c.x, c.y, o.w * 13 * v.zoom, o.h * 6.5 * v.zoom, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(212,175,55,.35)';
    ctx.beginPath();
    const inner = [proj(v, o.x + 0.75, o.y + 0.75), proj(v, o.x + o.w - 0.75, o.y + 0.75),
      proj(v, o.x + o.w - 0.75, o.y + o.h - 0.75), proj(v, o.x + 0.75, o.y + o.h - 0.75)];
    inner.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.stroke();
    for (const [mx, my] of [[o.x + 1.6, o.y + 1.6], [o.x + o.w - 1.6, o.y + 1.6], [o.x + 1.6, o.y + o.h - 1.6], [o.x + o.w - 1.6, o.y + o.h - 1.6]] as const) {
      const mp = proj(v, mx, my);
      ctx.beginPath();
      ctx.moveTo(mp.x, mp.y - 8 * v.zoom); ctx.lineTo(mp.x + 16 * v.zoom, mp.y);
      ctx.lineTo(mp.x, mp.y + 8 * v.zoom); ctx.lineTo(mp.x - 16 * v.zoom, mp.y);
      ctx.closePath(); ctx.stroke();
    }
  }
}

/* ---------------- walls ---------------- */
export function drawWalls(ctx: CanvasRenderingContext2D, v: View, front: boolean, player: { x: number; y: number }, chars: { x: number; y: number }[] = []) {
  for (const r of ROOMS) {
    const edges: { x: number; y: number; w: number; h: number; back: boolean }[] = [
      { x: r.x, y: r.y - 0.45, w: r.w, h: 0.45, back: true },
      { x: r.x - 0.45, y: r.y, w: 0.45, h: r.h, back: true },
      { x: r.x, y: r.y + r.h, w: r.w, h: 0.45, back: false },
      { x: r.x + r.w, y: r.y, w: 0.45, h: r.h, back: false },
    ];
    for (const e of edges) {
      if (e.back === front) continue;
      // split by doors
      const horiz = e.w > e.h;
      const len = horiz ? e.w : e.h;
      for (let i = 0; i < len; i += 1) {
        const px = horiz ? e.x + i : e.x, py = horiz ? e.y : e.y + i;
        const mid = horiz ? px + 0.5 : py + 0.5;
        const fixed = horiz ? (e.back ? r.y : r.y + r.h) : (e.back ? r.x : r.x + r.w);
        const isDoor = DOORS.some(d => d.horiz === horiz && Math.abs((horiz ? d.y : d.x) - fixed) < 0.01 &&
          mid >= (horiz ? d.x : d.y) && mid < (horiz ? d.x : d.y) + d.len);
        const c = proj(v, px + (horiz ? 0.5 : 0.2), py + (horiz ? 0.2 : 0.5));
        if (c.x < -140 || c.y < -200 || c.x > v.w + 140 || c.y > v.h + 140) continue;
        if (isDoor) {
          if (e.back) { // architrave over door
            box(ctx, v, px, py, horiz ? 1 : 0.45, horiz ? 0.45 : 1, 2.9, shade(r.wall, 1.2), shade(r.wall, 0.8), shade(r.wall, 0.65));
            // only lintel: overlay doorway opening by drawing from z=2.2
            const a = proj(v, px, py, 2.9), b = proj(v, px + (horiz ? 1 : 0.45), py + (horiz ? 0.45 : 1), 2.9);
            ctx.strokeStyle = '#d4af37'; ctx.lineWidth = Math.max(1, 2 * v.zoom);
            ctx.beginPath(); ctx.moveTo(a.x, a.y + 22 * v.zoom); ctx.lineTo(b.x, b.y + 22 * v.zoom); ctx.stroke();
          }
          continue;
        }
        const height = e.back ? 2.9 : 0.34;
        // front walls must never slice through a character (player or NPC):
        // fade any segment close to a character standing behind it
        const nearPlayer = !e.back && [player, ...chars].some(ch =>
          Math.abs(ch.x - (px + 0.5)) < 2.6 && Math.abs(ch.y - (py + 0.5)) < 2.6 &&
          ch.x + ch.y < px + py + 1.6);
        ctx.save();
        if (nearPlayer) ctx.globalAlpha = 0.16;
        box(ctx, v, px, py, horiz ? 1 : 0.45, horiz ? 0.45 : 1, height,
          shade(r.wall, 1.35), shade(r.wall, 0.92), shade(r.wall, 0.72));
        if (e.back) {
          // wall panelling: inset rectangle per tile + skirting shadow
          const pa = proj(v, px + (horiz ? 0.14 : 0.45), py + (horiz ? 0.45 : 0.14), 1.15);
          const pb = proj(v, px + (horiz ? 0.86 : 0.45), py + (horiz ? 0.45 : 0.86), 1.15);
          ctx.strokeStyle = 'rgba(201,164,74,.28)'; ctx.lineWidth = 1.2 * v.zoom;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
          ctx.lineTo(pb.x, pb.y - 52 * v.zoom); ctx.lineTo(pa.x, pa.y - 52 * v.zoom);
          ctx.closePath(); ctx.stroke();
          ctx.fillStyle = 'rgba(0,0,0,.28)';
          const sa = proj(v, px + (horiz ? 0 : 0.45), py + (horiz ? 0.45 : 0), 0.22);
          const sb = proj(v, px + (horiz ? 1 : 0.45), py + (horiz ? 0.45 : 1), 0.22);
          ctx.beginPath();
          ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y);
          ctx.lineTo(sb.x, sb.y + 7 * v.zoom); ctx.lineTo(sa.x, sa.y + 7 * v.zoom);
          ctx.closePath(); ctx.fill();
          // wainscot + gold trim + sconce glow every 4 tiles
          const a = proj(v, px, py + (horiz ? 0.45 : 0), 0.9);
          const b = proj(v, px + (horiz ? 1 : 0), py + (horiz ? 0.45 : 1), 0.9);
          ctx.strokeStyle = 'rgba(212,175,55,.65)'; ctx.lineWidth = Math.max(1, 1.6 * v.zoom);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          // crown moulding under ceiling + corner pilaster
          const ca = proj(v, px, py + (horiz ? 0.45 : 0), 2.78);
          const cb = proj(v, px + (horiz ? 1 : 0), py + (horiz ? 0.45 : 1), 2.78);
          ctx.strokeStyle = 'rgba(212,175,55,.8)'; ctx.lineWidth = Math.max(1, 2.6 * v.zoom);
          ctx.beginPath(); ctx.moveTo(ca.x, ca.y); ctx.lineTo(cb.x, cb.y); ctx.stroke();
          ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = Math.max(1, 1.4 * v.zoom);
          ctx.beginPath(); ctx.moveTo(ca.x, ca.y + 5 * v.zoom); ctx.lineTo(cb.x, cb.y + 5 * v.zoom); ctx.stroke();
          const i2 = horiz ? px : py;
          if (Math.round(i2) % 4 === 0) {
            const s = proj(v, px + (horiz ? 0.5 : 0.45), py + (horiz ? 0.45 : 0.5), 2.0);
            const g = ctx.createRadialGradient(s.x, s.y, 1, s.x, s.y, 34 * v.zoom);
            g.addColorStop(0, 'rgba(255,214,140,.55)'); g.addColorStop(1, 'rgba(255,214,140,0)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, 34 * v.zoom, 0, Math.PI * 2); ctx.fill();
            ellipse(ctx, s.x, s.y, 3.4 * v.zoom, 4.6 * v.zoom, '#ffe2a8');
          }
        }
        ctx.restore();
      }
    }
  }
  void WALLS;
}

/* ---------------- objects ---------------- */
function chips(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, seed: number) {
  const cols = ['#c0392b', '#2456c8', '#1d7a44', '#15161c', '#d4af37'];
  for (let s = 0; s < 3; s++) {
    const cx = x + (rnd(seed + s) - 0.5) * 46 * z, cy = y + (rnd(seed + s + 9) - 0.5) * 16 * z;
    for (let i = 0; i < 4; i++)
      ellipse(ctx, cx, cy - i * 2.4 * z, 5.2 * z, 2.6 * z, cols[(seed + s + i) % cols.length]);
  }
}
function chairAt(ctx: CanvasRenderingContext2D, v: View, x: number, y: number, color: string, faceUp = true) {
  const z = v.zoom;
  const p = proj(v, x, y);
  ellipse(ctx, p.x, p.y + 3 * z, 15 * z, 7 * z, 'rgba(0,0,0,.42)');
  // legs
  ctx.strokeStyle = '#241407'; ctx.lineWidth = 3 * z; ctx.lineCap = 'round';
  for (const dx of [-10, 10]) {
    ctx.beginPath(); ctx.moveTo(p.x + dx * z, p.y - 12 * z); ctx.lineTo(p.x + dx * 1.12 * z, p.y + 2 * z); ctx.stroke();
  }
  // seat cushion with piping
  const sg = ctx.createRadialGradient(p.x - 5 * z, p.y - 20 * z, 3, p.x, p.y - 14 * z, 20 * z);
  sg.addColorStop(0, shade(color, 1.35)); sg.addColorStop(1, shade(color, 0.72));
  ellipse(ctx, p.x, p.y - 13 * z, 16 * z, 8.5 * z, sg as any);
  ctx.strokeStyle = 'rgba(201,164,74,.65)'; ctx.lineWidth = 1.3 * z;
  ctx.beginPath(); ctx.ellipse(p.x, p.y - 13 * z, 16 * z, 8.5 * z, 0, 0, Math.PI * 2); ctx.stroke();
  // curved backrest (bezier shell) with tuft buttons
  const by = faceUp ? p.y - 16 * z : p.y - 44 * z;
  const bg2 = ctx.createLinearGradient(p.x - 16 * z, 0, p.x + 16 * z, 0);
  bg2.addColorStop(0, shade(color, 0.55)); bg2.addColorStop(0.45, shade(color, 1.18)); bg2.addColorStop(1, shade(color, 0.5));
  ctx.fillStyle = bg2;
  ctx.beginPath();
  ctx.moveTo(p.x - 16 * z, by);
  ctx.bezierCurveTo(p.x - 18 * z, by - 26 * z, p.x - 9 * z, by - 36 * z, p.x, by - 36 * z);
  ctx.bezierCurveTo(p.x + 9 * z, by - 36 * z, p.x + 18 * z, by - 26 * z, p.x + 16 * z, by);
  ctx.quadraticCurveTo(p.x, by - 7 * z, p.x - 16 * z, by);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(201,164,74,.75)'; ctx.lineWidth = 1.6 * z; ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  for (const [bx, byy] of [[-7, -24], [7, -24], [0, -15]] as const) {
    ctx.beginPath(); ctx.arc(p.x + bx * z, by + byy * z, 1.9 * z, 0, Math.PI * 2); ctx.fill();
  }
}
function chairs(ctx: CanvasRenderingContext2D, v: View, o: WorldObject, n: number, color = '#4a2c17') {
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0.5 : i / (n - 1);
    chairAt(ctx, v, o.x + 0.6 + f * (o.w - 1.2), o.y + o.h + 0.75, color);
  }
  // dealer chair behind the table
  chairAt(ctx, v, o.x + o.w / 2, o.y - 0.55, shade(color, 0.85), false);
}
function gameTable(ctx: CanvasRenderingContext2D, v: View, o: WorldObject, time: number) {
  shadow(ctx, v, o);
  const felt = o.c1 ?? '#0d5c3a';
  // pedestal + rim
  box(ctx, v, o.x + 0.5, o.y + 0.5, o.w - 1, o.h - 1, 0.62, '#2c1a0e', '#1d1108', '#170d06');
  const c = proj(v, o.x + o.w / 2, o.y + o.h / 2, 0.78);
  const rx = o.w * TW * 0.30 * v.zoom, ry = o.h * TH * 0.52 * v.zoom;
  ellipse(ctx, c.x, c.y + 7 * v.zoom, rx, ry, '#241407');
  ellipse(ctx, c.x, c.y + 3 * v.zoom, rx, ry, '#4a2c17');
  // brass foot rail + table number plaque
  ctx.strokeStyle = 'rgba(201,164,74,.8)'; ctx.lineWidth = 2.2 * v.zoom;
  ctx.beginPath(); ctx.ellipse(c.x, c.y + 6 * v.zoom, rx * 0.97, ry * 0.97, 0, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  const grad = ctx.createRadialGradient(c.x - rx * 0.3, c.y - ry * 0.4, 6, c.x, c.y, rx);
  grad.addColorStop(0, shade(felt, 1.4)); grad.addColorStop(0.7, felt); grad.addColorStop(1, shade(felt, 0.62));
  if (o.kind === 'durak') {
    // square card table with inlaid corners
    const a = proj(v, o.x + 0.15, o.y + 0.15, 0.8), b = proj(v, o.x + o.w - 0.15, o.y + 0.15, 0.8);
    const cc = proj(v, o.x + o.w - 0.15, o.y + o.h - 0.15, 0.8), d = proj(v, o.x + 0.15, o.y + o.h - 0.15, 0.8);
    poly(ctx, [a, b, cc, d], grad as any);
    ctx.strokeStyle = 'rgba(201,164,74,.85)'; ctx.lineWidth = 2 * v.zoom;
    ctx.beginPath(); [a, b, cc, d].forEach((pt, i) => i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y));
    ctx.closePath(); ctx.stroke();
  } else if (o.kind === 'blackjack') {
    // semicircular felt, dealer side flat
    ctx.fillStyle = grad as any;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y - ry * 0.28, rx * 0.94, ry * 1.05, 0, 0.06 * Math.PI, 0.94 * Math.PI);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(245,231,193,.75)'; ctx.lineWidth = 1.4 * v.zoom;
    for (let i = 0; i < 5; i++) {
      const a = (0.18 + i * 0.16) * Math.PI;
      ellipse(ctx, c.x + Math.cos(a) * rx * 0.66, c.y - ry * 0.28 + Math.sin(a) * ry * 0.72, 11 * v.zoom, 6 * v.zoom, 'rgba(245,231,193,.20)');
    }
    ctx.fillStyle = 'rgba(245,231,193,.9)';
    ctx.font = `700 ${10 * v.zoom}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('BLACKJACK PAYS 3 TO 2', c.x, c.y - ry * 0.34);
  } else if (o.kind === 'dice') {
    // craps-style rails with chip grooves
    ellipse(ctx, c.x, c.y, rx * 0.92, ry * 0.90, grad as any);
    ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 7 * v.zoom;
    ctx.beginPath(); ctx.ellipse(c.x, c.y, rx * 0.96, ry * 0.95, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(245,231,193,.8)'; ctx.lineWidth = 1.4 * v.zoom;
    ctx.beginPath(); ctx.ellipse(c.x, c.y, rx * 0.55, ry * 0.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(245,231,193,.9)';
    ctx.font = `900 ${13 * v.zoom}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.fillText('PASS LINE', c.x, c.y + ry * 0.62);
  } else {
    ellipse(ctx, c.x, c.y, rx * 0.92, ry * 0.90, grad as any);
  }
  ctx.strokeStyle = 'rgba(212,175,55,.75)'; ctx.lineWidth = Math.max(1, 1.8 * v.zoom);
  ctx.beginPath(); ctx.ellipse(c.x, c.y, rx * 0.80, ry * 0.76, 0, 0, Math.PI * 2); ctx.stroke();
  const z = v.zoom;
  if (o.kind === 'roulette') {
    const wx = c.x - rx * 0.42, wy = c.y;
    ellipse(ctx, wx, wy + 3 * z, 30 * z, 16 * z, '#241207');
    ellipse(ctx, wx, wy, 30 * z, 16 * z, '#6b4423');
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + time * 0.25;
      ellipse(ctx, wx + Math.cos(a) * 23 * z, wy + Math.sin(a) * 12 * z, 4.6 * z, 2.6 * z,
        i === 0 ? '#1d7a44' : i % 2 ? '#15161c' : '#b91c1c');
    }
    ellipse(ctx, wx, wy, 9 * z, 5 * z, '#d4af37');
    const ba = time * 0.9;
    ellipse(ctx, wx + Math.cos(ba) * 26 * z, wy + Math.sin(ba) * 13.5 * z, 3 * z, 3 * z, '#f8f4e8');
    // betting grid
    ctx.strokeStyle = 'rgba(245,231,193,.8)'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(c.x + rx * 0.05 + i * 13 * z, c.y - ry * 0.45);
      ctx.lineTo(c.x + rx * 0.05 + i * 13 * z, c.y + ry * 0.45); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(c.x + rx * 0.02, c.y - ry * 0.45 + i * ry * 0.45);
      ctx.lineTo(c.x + rx * 0.72, c.y - ry * 0.45 + i * ry * 0.45); ctx.stroke();
    }
  } else if (o.kind === 'blackjack' || o.kind === 'durak' || o.kind === 'hilo' || o.kind === 'poker-table') {
    // cards on felt
    for (let i = 0; i < 5; i++) {
      const cx = c.x + (rnd(o.seed! + i) - 0.5) * rx * 1.15;
      const cy = c.y + (rnd(o.seed! + i + 20) - 0.5) * ry * 0.9;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate((rnd(o.seed! + i + 40) - 0.5) * 0.7);
      ctx.fillStyle = '#f8f4e8';
      ctx.beginPath(); ctx.roundRect(-8 * z, -11 * z, 16 * z, 22 * z, 2.5 * z); ctx.fill();
      ctx.fillStyle = i % 2 ? '#b91c1c' : '#15161c';
      ctx.font = `700 ${11 * z}px Georgia, serif`; ctx.textAlign = 'center';
      ctx.fillText(['A', 'K', 'Q', '10', '7'][i], 0, 4 * z);
      ctx.restore();
    }
    if (o.kind === 'poker-table') {
      ellipse(ctx, c.x, c.y, 20 * z, 10 * z, 'rgba(212,175,55,.25)');
    }
  } else if (o.kind === 'dice') {
    for (let i = 0; i < 2; i++) {
      const dx = c.x + (i - 0.5) * 34 * z, dy = c.y + (i ? 5 : -5) * z;
      ctx.fillStyle = '#f8f4e8';
      ctx.beginPath(); ctx.roundRect(dx - 10 * z, dy - 10 * z, 20 * z, 20 * z, 4 * z); ctx.fill();
      ctx.fillStyle = '#b91c1c';
      for (const [px, py] of [[-5, -5], [5, 5], [0, 0], [5, -5], [-5, 5]] as const)
        if (i === 0 || px !== 0) { ctx.beginPath(); ctx.arc(dx + px * z, dy + py * z, 2.2 * z, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  chips(ctx, c.x + rx * 0.35, c.y + ry * 0.35, z, o.seed ?? 1);
  chairs(ctx, v, o, Math.min(5, o.seats ?? 4));
  if (o.label && v.zoom > 0.55) label(ctx, c.x, c.y - ry - 16 * z, o.label, Math.max(10, 12.5 * z));
}

/** Suit/dress silhouette on a hanger — boutique garment sprite. */
function garment(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, color: string, dress: boolean) {
  ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 1.8 * z; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y - 4 * z, 3.4 * z, Math.PI, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 11 * z, y + 7 * z); ctx.moveTo(x, y); ctx.lineTo(x + 11 * z, y + 7 * z); ctx.stroke();
  const g = ctx.createLinearGradient(x - 12 * z, 0, x + 12 * z, 0);
  g.addColorStop(0, shade(color, 0.55)); g.addColorStop(0.45, shade(color, 1.25)); g.addColorStop(1, shade(color, 0.5));
  ctx.fillStyle = g;
  ctx.beginPath();
  if (dress) {
    ctx.moveTo(x - 7 * z, y + 6 * z);
    ctx.bezierCurveTo(x - 5 * z, y + 16 * z, x - 13 * z, y + 26 * z, x - 14 * z, y + 38 * z);
    ctx.quadraticCurveTo(x, y + 43 * z, x + 14 * z, y + 38 * z);
    ctx.bezierCurveTo(x + 13 * z, y + 26 * z, x + 5 * z, y + 16 * z, x + 7 * z, y + 6 * z);
    ctx.quadraticCurveTo(x, y + 10 * z, x - 7 * z, y + 6 * z);
  } else {
    ctx.moveTo(x - 12 * z, y + 7 * z);
    ctx.lineTo(x - 14 * z, y + 30 * z); ctx.lineTo(x - 9 * z, y + 31 * z);
    ctx.lineTo(x - 8 * z, y + 40 * z); ctx.lineTo(x + 8 * z, y + 40 * z);
    ctx.lineTo(x + 9 * z, y + 31 * z); ctx.lineTo(x + 14 * z, y + 30 * z);
    ctx.lineTo(x + 12 * z, y + 7 * z);
    ctx.quadraticCurveTo(x, y + 12 * z, x - 12 * z, y + 7 * z);
  }
  ctx.closePath(); ctx.fill();
  // lapels / neckline + buttons
  ctx.fillStyle = 'rgba(248,244,232,.92)';
  ctx.beginPath();
  ctx.moveTo(x - 4.5 * z, y + 7 * z); ctx.lineTo(x + 4.5 * z, y + 7 * z); ctx.lineTo(x, y + 19 * z);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c9a44a';
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x, y + (23 + i * 6) * z, 1.5 * z, 0, Math.PI * 2); ctx.fill(); }
}

export function drawObject(ctx: CanvasRenderingContext2D, v: View, o: WorldObject, time: number, alpha = 1) {
  const c = proj(v, o.x + o.w / 2, o.y + o.h / 2);
  if (c.x < -260 || c.y < -300 || c.x > v.w + 260 || c.y > v.h + 260) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const z = v.zoom;
  switch (o.kind) {
    case 'rug': break;
    case 'roulette': case 'blackjack': case 'durak': case 'dice': case 'hilo': case 'poker-table':
      gameTable(ctx, v, o, time); break;
    case 'billiard-table': {
      shadow(ctx, v, o);
      box(ctx, v, o.x + 0.4, o.y + 0.4, o.w - 0.8, o.h - 0.8, 0.72, '#4a2c17', '#33200f', '#261708');
      const t = box(ctx, v, o.x, o.y, o.w, o.h, 0.86, shade(o.c1 ?? '#0d5c3a', 1.05), '#3a2412', '#2c1a0e');
      // cushions + pockets + balls
      ctx.strokeStyle = shade(o.c1 ?? '#0d5c3a', 0.6); ctx.lineWidth = 7 * z;
      ctx.beginPath();
      const pts = [proj(v, o.x + 0.35, o.y + 0.35, 0.87), proj(v, o.x + o.w - 0.35, o.y + 0.35, 0.87),
        proj(v, o.x + o.w - 0.35, o.y + o.h - 0.35, 0.87), proj(v, o.x + 0.35, o.y + o.h - 0.35, 0.87)];
      pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.closePath(); ctx.stroke();
      for (const [px, py] of [[0.2, 0.2], [0.5, 0.12], [0.8, 0.2], [0.2, 0.8], [0.5, 0.88], [0.8, 0.8]] as const) {
        const p = proj(v, o.x + o.w * px, o.y + o.h * py, 0.88);
        ellipse(ctx, p.x, p.y, 9 * z, 6 * z, '#0a0a0a');
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 1.4 * z;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 9 * z, 6 * z, 0, 0, Math.PI * 2); ctx.stroke();
      }
      const ballCols = ['#f2c230', '#2456c8', '#d42a2a', '#6b2fa0', '#f07d18', '#1d7a44', '#8a2b2b', '#15161c'];
      for (let i = 0; i < 10; i++) {
        const bx = o.x + o.w * (0.62 + (i % 4) * 0.055), by = o.y + o.h * (0.42 + Math.floor(i / 4) * 0.09 - (i % 4) * 0.02);
        const p = proj(v, bx, by, 0.90);
        ellipse(ctx, p.x, p.y + 2 * z, 6 * z, 3.4 * z, 'rgba(0,0,0,.35)');
        const g = ctx.createRadialGradient(p.x - 2 * z, p.y - 3 * z, 1, p.x, p.y, 7 * z);
        g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, ballCols[i % 8]); g.addColorStop(1, shade(ballCols[i % 8], 0.5));
        ellipse(ctx, p.x, p.y, 6.4 * z, 6.4 * z, g as any);
      }
      const cue = proj(v, o.x + o.w * 0.25, o.y + o.h * 0.5, 0.90);
      ellipse(ctx, cue.x, cue.y, 6.4 * z, 6.4 * z, '#f8f4e8');
      if (o.label && z > 0.55) label(ctx, t.x, t.y - o.h * TH * 0.55 * z - 14 * z, o.label, Math.max(10, 12.5 * z));
      break;
    }
    case 'slot': {
      shadow(ctx, v, o);
      const col = o.c1 ?? '#b8860b';
      const top = box(ctx, v, o.x, o.y, o.w, o.h, 2.0, shade(col, 0.85), shade(col, 0.55), shade(col, 0.42));
      const f = proj(v, o.x + o.w / 2, o.y + o.h, 1.55);
      const wpx = o.w * TW * 0.34 * z, hpx = 74 * z;
      // glowing screen
      const g = ctx.createLinearGradient(f.x, f.y - hpx / 2, f.x, f.y + hpx / 2);
      g.addColorStop(0, '#1a1030'); g.addColorStop(1, shade(col, 0.5));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(f.x - wpx / 2, f.y - hpx / 2, wpx, hpx, 8 * z); ctx.fill();
      ctx.strokeStyle = o.c2 ?? '#ffd76a'; ctx.lineWidth = 2 * z; ctx.stroke();
      // reels
      for (let i = 0; i < 3; i++) {
        const rx = f.x - wpx * 0.32 + i * wpx * 0.32;
        ctx.fillStyle = '#f8f4e8';
        ctx.beginPath(); ctx.roundRect(rx - wpx * 0.13, f.y - hpx * 0.30, wpx * 0.26, hpx * 0.42, 4 * z); ctx.fill();
        ctx.fillStyle = ['#b8860b', '#b91c1c', '#2456c8'][(i + (o.seed ?? 0)) % 3];
        ctx.font = `900 ${17 * z}px Georgia, serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(['7', '★', '◆'][(i + (o.seed ?? 0)) % 3], rx, f.y - hpx * 0.09);
      }
      // marquee lights
      for (let i = 0; i < 7; i++) {
        const on = Math.sin(time * 4 + i * 1.3 + (o.seed ?? 0)) > 0;
        ellipse(ctx, f.x - wpx * 0.42 + i * wpx * 0.14, f.y - hpx * 0.44, 3 * z, 3 * z, on ? '#ffe9a8' : '#8a6d1f');
      }
      ctx.fillStyle = '#ffd76a'; ctx.font = `800 ${10.5 * z}px Georgia, serif`; ctx.textAlign = 'center';
      ctx.fillText((o.label ?? '').toUpperCase(), f.x, f.y + hpx * 0.34);
      // lever + stool
      ctx.strokeStyle = '#c0c0c8'; ctx.lineWidth = 3 * z;
      ctx.beginPath(); ctx.moveTo(f.x + wpx * 0.56, f.y - hpx * 0.2); ctx.lineTo(f.x + wpx * 0.66, f.y - hpx * 0.48); ctx.stroke();
      ellipse(ctx, f.x + wpx * 0.67, f.y - hpx * 0.50, 6 * z, 6 * z, '#b91c1c');
      const st = proj(v, o.x + o.w / 2, o.y + o.h + 0.8);
      ellipse(ctx, st.x, st.y, 13 * z, 6.5 * z, '#5c1220');
      ellipse(ctx, st.x, st.y - 8 * z, 13 * z, 6.5 * z, '#7f1d2d');
      void top;
      break;
    }
    case 'terminal': {
      shadow(ctx, v, o);
      const col = o.c1 ?? '#0e7490';
      const mines = (o.label ?? '').includes('Мины');
      box(ctx, v, o.x, o.y, o.w, o.h, 1.85, shade(col, 0.8), shade(col, 0.52), shade(col, 0.4));
      const f = proj(v, o.x + o.w / 2, o.y + o.h, 1.42);
      const wpx = o.w * TW * 0.36 * z, hpx = 82 * z;
      const g = ctx.createLinearGradient(f.x, f.y - hpx / 2, f.x, f.y + hpx / 2);
      g.addColorStop(0, '#0a1626'); g.addColorStop(1, shade(col, 0.55));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(f.x - wpx / 2, f.y - hpx / 2, wpx, hpx, 9 * z); ctx.fill();
      ctx.strokeStyle = o.c2 ?? '#7dd3fc'; ctx.lineWidth = 2.2 * z; ctx.stroke();
      if (mines) {
        // 5x4 mine grid, a few revealed numbers and one mine
        for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 5; gx++) {
          const cxp = f.x - wpx * 0.34 + gx * wpx * 0.17, cyp = f.y - hpx * 0.30 + gy * hpx * 0.17;
          const revealed = (gx * 7 + gy * 3 + (o.seed ?? 0)) % 5 === 0;
          ctx.fillStyle = revealed ? '#123a2e' : '#1d3a52';
          ctx.beginPath(); ctx.roundRect(cxp - wpx * 0.07, cyp - hpx * 0.07, wpx * 0.14, hpx * 0.14, 3 * z); ctx.fill();
          if (revealed) { ctx.fillStyle = '#7dd87d'; ctx.font = `800 ${11 * z}px Georgia, serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(String((gx + gy) % 3 + 1), cxp, cyp); }
        }
        const mp = { x: f.x + wpx * 0.34, y: f.y - hpx * 0.30 };
        ellipse(ctx, mp.x, mp.y, 7 * z, 7 * z, '#15161c');
        ctx.strokeStyle = '#c0c0c8'; ctx.lineWidth = 2 * z;
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4;
          ctx.beginPath(); ctx.moveTo(mp.x - Math.cos(a) * 9 * z, mp.y - Math.sin(a) * 9 * z);
          ctx.lineTo(mp.x + Math.cos(a) * 9 * z, mp.y + Math.sin(a) * 9 * z); ctx.stroke(); }
      } else {
        // big gold coin, eagle side up, motion arcs
        const cg = ctx.createRadialGradient(f.x - 10 * z, f.y - hpx * 0.28, 3, f.x, f.y - hpx * 0.12, 30 * z);
        cg.addColorStop(0, '#ffe9a8'); cg.addColorStop(0.6, '#d4af37'); cg.addColorStop(1, '#8a6d1f');
        ellipse(ctx, f.x, f.y - hpx * 0.12, 27 * z, 27 * z, cg as any);
        ctx.strokeStyle = '#8a6d1f'; ctx.lineWidth = 2.4 * z;
        ctx.beginPath(); ctx.arc(f.x, f.y - hpx * 0.12, 21 * z, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#7a5c14'; ctx.font = `900 ${20 * z}px Georgia, serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('♠', f.x, f.y - hpx * 0.12);
        ctx.strokeStyle = 'rgba(255,215,106,.7)'; ctx.lineWidth = 2 * z;
        for (const rr of [34, 42]) { ctx.beginPath();
          ctx.arc(f.x, f.y - hpx * 0.12, rr * z, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke(); }
      }
      ctx.fillStyle = o.c2 ?? '#ffd76a'; ctx.font = `800 ${11 * z}px Georgia, serif`; ctx.textAlign = 'center';
      ctx.fillText((o.label ?? '').toUpperCase(), f.x, f.y + hpx * 0.40);
      const st = proj(v, o.x + o.w / 2, o.y + o.h + 0.8);
      ellipse(ctx, st.x, st.y, 13 * z, 6.5 * z, '#33200f');
      ellipse(ctx, st.x, st.y - 9 * z, 13 * z, 6.5 * z, shade(col, 0.9));
      ctx.strokeStyle = '#c0c0c8'; ctx.lineWidth = 3 * z;
      ctx.beginPath(); ctx.moveTo(st.x, st.y - 2 * z); ctx.lineTo(st.x, st.y - 8 * z); ctx.stroke();
      break;
    }
    case 'sofa': case 'armchair': {
      shadow(ctx, v, o);
      const col = o.c1 ?? '#5c1220';
      const variant = (o.seed ?? 0) % 3; // 0 classic, 1 wingback, 2 low lounge
      const backZ = o.kind === 'armchair' ? (variant === 1 ? 1.55 : 1.25) : 1.15;
      // tapered wooden legs
      ctx.strokeStyle = '#241407'; ctx.lineWidth = 4 * z; ctx.lineCap = 'round';
      for (const [lx, ly] of [[o.x + 0.25, o.y + o.h - 0.1], [o.x + o.w - 0.25, o.y + o.h - 0.1],
                              [o.x + 0.25, o.y + 0.35], [o.x + o.w - 0.25, o.y + 0.35]] as const) {
        const lp = proj(v, lx, ly, 0.28), fp = proj(v, lx, ly);
        ctx.beginPath(); ctx.moveTo(lp.x, lp.y); ctx.lineTo(fp.x + (lx < o.x + o.w / 2 ? -2 : 2) * z, fp.y); ctx.stroke();
        ellipse(ctx, fp.x, fp.y, 4 * z, 2 * z, '#d4af37');
      }
      // base frame + front rail with seam
      box(ctx, v, o.x + 0.08, o.y + 0.12, o.w - 0.16, o.h - 0.2, 0.52,
        shade(col, 0.92), shade(col, 0.72), shade(col, 0.55));
      // backrest: curved top rail (bezier silhouette) with tuft buttons
      const bl = proj(v, o.x + 0.1, o.y + 0.18, 0.5), br = proj(v, o.x + o.w - 0.1, o.y + 0.18, 0.5);
      const topY = Math.min(bl.y, br.y) - (backZ - 0.5) * TH * z;
      const bg3 = ctx.createLinearGradient(bl.x, 0, br.x, 0);
      bg3.addColorStop(0, shade(col, 0.58)); bg3.addColorStop(0.45, shade(col, 1.16)); bg3.addColorStop(1, shade(col, 0.5));
      ctx.fillStyle = bg3;
      ctx.beginPath();
      ctx.moveTo(bl.x, bl.y);
      ctx.bezierCurveTo(bl.x - 4 * z, topY + 16 * z, bl.x + (br.x - bl.x) * 0.3, topY - (variant === 1 ? 10 : 2) * z,
        (bl.x + br.x) / 2, topY);
      ctx.bezierCurveTo(bl.x + (br.x - bl.x) * 0.7, topY - (variant === 1 ? 10 : 2) * z, br.x + 4 * z, topY + 16 * z, br.x, br.y);
      ctx.quadraticCurveTo((bl.x + br.x) / 2, Math.max(bl.y, br.y) - 8 * z, bl.x, bl.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(212,175,55,.6)'; ctx.lineWidth = 1.6 * z; ctx.stroke();
      // back cushions with seams + buttons
      const n = Math.max(1, Math.round(o.w / 1.5));
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const cxp = bl.x + (br.x - bl.x) * f, cyp = topY + (Math.max(bl.y, br.y) - topY) * 0.52;
        const cw = (br.x - bl.x) / n * 0.42;
        const cg = ctx.createRadialGradient(cxp - cw * 0.3, cyp - 12 * z, 3, cxp, cyp, cw * 1.5);
        cg.addColorStop(0, shade(col, 1.34)); cg.addColorStop(1, shade(col, 0.78));
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.roundRect(cxp - cw, cyp - 20 * z, cw * 2, 38 * z, 10 * z); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1.2 * z; ctx.stroke();
        ctx.fillStyle = 'rgba(0,0,0,.4)';
        ctx.beginPath(); ctx.arc(cxp, cyp - 2 * z, 2.4 * z, 0, Math.PI * 2); ctx.fill();
      }
      // seat cushions: plump iso diamonds with piping, no circles
      for (let i = 0; i < n; i++) {
        const cx0 = o.x + 0.42 + i * ((o.w - 0.84) / n), cw0 = (o.w - 0.84) / n;
        const a = proj(v, cx0 + 0.05, o.y + 0.42, 0.60), b = proj(v, cx0 + cw0 - 0.05, o.y + 0.42, 0.60);
        const c2 = proj(v, cx0 + cw0 - 0.05, o.y + o.h - 0.14, 0.60), d = proj(v, cx0 + 0.05, o.y + o.h - 0.14, 0.60);
        const mid = proj(v, cx0 + cw0 / 2, o.y + o.h / 2 + 0.1, 0.66);
        const sg3 = ctx.createRadialGradient(mid.x - 8 * z, mid.y - 6 * z, 3, mid.x, mid.y, cw0 * 22 * z);
        sg3.addColorStop(0, shade(col, 1.38)); sg3.addColorStop(1, shade(col, 0.82));
        ctx.fillStyle = sg3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mid.x, mid.y - 12 * z, b.x, b.y);
        ctx.quadraticCurveTo(mid.x + cw0 * 10 * z, mid.y + 4 * z, c2.x, c2.y);
        ctx.quadraticCurveTo(mid.x, mid.y + 13 * z, d.x, d.y);
        ctx.quadraticCurveTo(mid.x - cw0 * 10 * z, mid.y + 4 * z, a.x, a.y);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(212,175,55,.5)'; ctx.lineWidth = 1.3 * z; ctx.stroke();
      }
      // rolled armrests with scroll front
      for (const sgn of [0, 1]) {
        const ax0 = sgn ? o.x + o.w - 0.44 : o.x;
        box(ctx, v, ax0, o.y + 0.1, 0.44, o.h - 0.16, 0.88,
          shade(col, 1.08), shade(col, 0.8), shade(col, 0.62));
        const rp = proj(v, ax0 + 0.22, o.y + o.h - 0.12, 0.92);
        const rg = ctx.createRadialGradient(rp.x - 4 * z, rp.y - 6 * z, 2, rp.x, rp.y, 15 * z);
        rg.addColorStop(0, shade(col, 1.4)); rg.addColorStop(1, shade(col, 0.7));
        ellipse(ctx, rp.x, rp.y, 13 * z, 11 * z, rg as any);
        ctx.strokeStyle = 'rgba(212,175,55,.65)'; ctx.lineWidth = 1.4 * z;
        ctx.beginPath(); ctx.ellipse(rp.x, rp.y, 8 * z, 6.5 * z, 0, 0, Math.PI * 2); ctx.stroke();
        ellipse(ctx, rp.x, rp.y, 3 * z, 2.6 * z, shade(col, 0.55));
      }
      break;
    }
    case 'plant': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      box(ctx, v, o.x + 0.25, o.y + 0.25, o.w - 0.5, o.h - 0.5, 0.55, '#8a6d1f', '#6b5216', '#54400f');
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 + (o.seed ?? 0);
        const len = (34 + rnd((o.seed ?? 1) + i) * 26) * z;
        const sway = Math.sin(time * 0.8 + i) * 2.5 * z;
        ctx.strokeStyle = i % 2 ? '#1d7a44' : '#14532d';
        ctx.lineWidth = 4.5 * z; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 16 * z);
        ctx.quadraticCurveTo(p.x + Math.cos(a) * len * 0.6, p.y - 16 * z - len * 0.75,
          p.x + Math.cos(a) * len + sway, p.y - 16 * z - len * 0.45);
        ctx.stroke();
      }
      break;
    }
    case 'column': {
      shadow(ctx, v, o);
      const base = o.c1 && o.c1 !== '#14141c' ? o.c1 : '#e9dfc8';
      const cx0 = o.x + o.w / 2, cy0 = o.y + o.h / 2;
      // stepped square plinth (iso boxes) + torus rings
      box(ctx, v, o.x - 0.22, o.y - 0.22, o.w + 0.44, o.h + 0.44, 0.20, shade(base, 0.95), shade(base, 0.72), shade(base, 0.58));
      box(ctx, v, o.x - 0.10, o.y - 0.10, o.w + 0.20, o.h + 0.20, 0.42, shade(base, 1.05), shade(base, 0.8), shade(base, 0.65));
      const p = proj(v, cx0, cy0);
      const wpx = o.w * TW * 0.30 * z, topZ = 3.05, botZ = 0.42;
      const topP = proj(v, cx0, cy0, topZ), botP = proj(v, cx0, cy0, botZ);
      // tapered shaft with cylindrical gradient + marble veins
      const g = ctx.createLinearGradient(p.x - wpx, 0, p.x + wpx, 0);
      g.addColorStop(0, shade(base, 0.62)); g.addColorStop(0.32, shade(base, 1.22));
      g.addColorStop(0.62, shade(base, 1.02)); g.addColorStop(1, shade(base, 0.58));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p.x - wpx, botP.y);
      ctx.lineTo(p.x - wpx * 0.84, topP.y);
      ctx.quadraticCurveTo(p.x, topP.y - 7 * z, p.x + wpx * 0.84, topP.y);
      ctx.lineTo(p.x + wpx, botP.y);
      ctx.quadraticCurveTo(p.x, botP.y + 8 * z, p.x - wpx, botP.y);
      ctx.closePath(); ctx.fill();
      // fluting following the taper
      ctx.lineWidth = 1.3 * z;
      for (let i = -3; i <= 3; i++) {
        const f = i / 3.6;
        ctx.strokeStyle = i === 0 ? 'rgba(255,250,235,.5)' : 'rgba(90,80,60,.42)';
        ctx.beginPath();
        ctx.moveTo(p.x + f * wpx * 0.94, botP.y - 4 * z);
        ctx.quadraticCurveTo(p.x + f * wpx * 0.88, (botP.y + topP.y) / 2, p.x + f * wpx * 0.78, topP.y + 5 * z);
        ctx.stroke();
      }
      // base torus + gold neck ring
      ellipse(ctx, p.x, botP.y - 2 * z, wpx * 1.12, wpx * 0.34, shade(base, 0.8));
      ellipse(ctx, p.x, botP.y - 8 * z, wpx * 1.02, wpx * 0.30, '#d4af37');
      ellipse(ctx, p.x, botP.y - 13 * z, wpx * 0.98, wpx * 0.28, shade(base, 1.02));
      // capital: echinus flare, gold abacus slab (iso box), volutes
      ellipse(ctx, p.x, topP.y + 4 * z, wpx * 1.02, wpx * 0.30, '#d4af37');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p.x - wpx * 0.84, topP.y + 2 * z);
      ctx.bezierCurveTo(p.x - wpx * 1.25, topP.y - 12 * z, p.x - wpx * 1.18, topP.y - 20 * z, p.x - wpx * 1.05, topP.y - 24 * z);
      ctx.lineTo(p.x + wpx * 1.05, topP.y - 24 * z);
      ctx.bezierCurveTo(p.x + wpx * 1.18, topP.y - 20 * z, p.x + wpx * 1.25, topP.y - 12 * z, p.x + wpx * 0.84, topP.y + 2 * z);
      ctx.quadraticCurveTo(p.x, topP.y + 9 * z, p.x - wpx * 0.84, topP.y + 2 * z);
      ctx.closePath(); ctx.fill();
      for (const sgn of [-1, 1]) {
        ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 2.6 * z;
        ctx.beginPath(); ctx.arc(p.x + sgn * wpx * 0.92, topP.y - 15 * z, 5.5 * z, 0, Math.PI * 1.6); ctx.stroke();
      }
      box(ctx, v, cx0 - o.w * 0.72, cy0 - o.h * 0.72, o.w * 1.44, o.h * 1.44, topZ + 0.62,
        shade(base, 1.08), shade(base, 0.82), shade(base, 0.66));
      break;
    }
    case 'fountain': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      // octagonal marble basin with rim moulding
      const basin = (yy: number, rx: number, ry: number, fill: string) => {
        ctx.fillStyle = fill; ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          const px = p.x + Math.cos(a) * rx, py = yy + Math.sin(a) * ry;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath(); ctx.fill();
      };
      basin(p.y + 4 * z, o.w * 18 * z, o.h * 9 * z, '#2e2a22');
      basin(p.y - 4 * z, o.w * 18 * z, o.h * 9 * z, '#57503f');
      basin(p.y - 9 * z, o.w * 16.6 * z, o.h * 8.2 * z, '#6e6650');
      // glowing transparent water
      const wg = ctx.createRadialGradient(p.x, p.y - 12 * z, 6, p.x, p.y - 12 * z, o.w * 15 * z);
      wg.addColorStop(0, 'rgba(168,230,255,.95)'); wg.addColorStop(0.55, 'rgba(56,150,205,.92)'); wg.addColorStop(1, 'rgba(13,74,120,.95)');
      ellipse(ctx, p.x, p.y - 11 * z, o.w * 15.4 * z, o.h * 7.6 * z, wg as any);
      const uw = ctx.createRadialGradient(p.x, p.y - 12 * z, 2, p.x, p.y - 12 * z, o.w * 13 * z);
      uw.addColorStop(0, 'rgba(140,225,255,.5)'); uw.addColorStop(1, 'rgba(140,225,255,0)');
      ctx.fillStyle = uw; ctx.beginPath(); ctx.arc(p.x, p.y - 12 * z, o.w * 13 * z, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 3; i++) {
        const r = ((time * 0.3 + i / 3) % 1);
        ctx.strokeStyle = `rgba(210,245,255,${0.6 * (1 - r)})`; ctx.lineWidth = 1.8 * z;
        ctx.beginPath(); ctx.ellipse(p.x, p.y - 11 * z, o.w * 15 * r * z, o.h * 7.4 * r * z, 0, 0, Math.PI * 2); ctx.stroke();
      }
      // pedestal, two tiers, golden statue figure
      ctx.fillStyle = '#57503f';
      ctx.beginPath();
      ctx.moveTo(p.x - 13 * z, p.y - 12 * z); ctx.lineTo(p.x - 6 * z, p.y - 52 * z);
      ctx.lineTo(p.x + 6 * z, p.y - 52 * z); ctx.lineTo(p.x + 13 * z, p.y - 12 * z);
      ctx.closePath(); ctx.fill();
      ellipse(ctx, p.x, p.y - 54 * z, 34 * z, 14 * z, '#6e6650');
      ellipse(ctx, p.x, p.y - 58 * z, 30 * z, 12 * z, 'rgba(120,205,245,.95)');
      ctx.fillStyle = '#57503f'; ctx.fillRect(p.x - 4 * z, p.y - 92 * z, 8 * z, 34 * z);
      ellipse(ctx, p.x, p.y - 94 * z, 19 * z, 8 * z, '#6e6650');
      ellipse(ctx, p.x, p.y - 97 * z, 16 * z, 6.5 * z, 'rgba(150,220,250,.95)');
      // statue: draped figure holding a sphere
      const sg2 = ctx.createLinearGradient(p.x - 10 * z, 0, p.x + 10 * z, 0);
      sg2.addColorStop(0, '#8a6d1f'); sg2.addColorStop(0.5, '#e8c96a'); sg2.addColorStop(1, '#8a6d1f');
      ctx.fillStyle = sg2;
      ctx.beginPath();
      ctx.moveTo(p.x - 9 * z, p.y - 98 * z);
      ctx.bezierCurveTo(p.x - 11 * z, p.y - 122 * z, p.x - 6 * z, p.y - 134 * z, p.x, p.y - 136 * z);
      ctx.bezierCurveTo(p.x + 6 * z, p.y - 134 * z, p.x + 11 * z, p.y - 122 * z, p.x + 9 * z, p.y - 98 * z);
      ctx.quadraticCurveTo(p.x, p.y - 103 * z, p.x - 9 * z, p.y - 98 * z);
      ctx.closePath(); ctx.fill();
      ellipse(ctx, p.x, p.y - 142 * z, 6 * z, 7.5 * z, '#e8c96a');
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 4.5 * z; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x + 5 * z, p.y - 130 * z); ctx.quadraticCurveTo(p.x + 17 * z, p.y - 138 * z, p.x + 19 * z, p.y - 150 * z); ctx.stroke();
      ellipse(ctx, p.x + 20 * z, p.y - 154 * z, 6.5 * z, 6.5 * z, '#ffe9a8');
      // arcing jets from both tiers with droplet sparkle
      ctx.strokeStyle = 'rgba(200,240,255,.8)'; ctx.lineWidth = 2.2 * z;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const ex = p.x + Math.cos(a) * o.w * 14.2 * z, ey = p.y - 11 * z + Math.sin(a) * o.h * 6.9 * z;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 96 * z);
        ctx.quadraticCurveTo((p.x + ex) / 2, p.y - 132 * z, ex, ey);
        ctx.stroke();
        const drop = (time * 0.9 + i / 10) % 1;
        ellipse(ctx, p.x + (ex - p.x) * drop, p.y - 96 * z + (ey - (p.y - 96 * z)) * drop * drop - Math.sin(drop * Math.PI) * 26 * z,
          2.4 * z, 3.2 * z, 'rgba(225,250,255,.95)');
      }
      break;
    }
    case 'chandelier': {
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 4.55);
      const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 120 * z);
      glow.addColorStop(0, 'rgba(255,222,150,.34)'); glow.addColorStop(1, 'rgba(255,222,150,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, 120 * z, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(212,175,55,.8)'; ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 110 * z); ctx.lineTo(p.x, p.y - 8 * z); ctx.stroke();
      ellipse(ctx, p.x, p.y - 112 * z, 15 * z, 5.5 * z, '#8a6d1f');
      ellipse(ctx, p.x, p.y - 116 * z, 9 * z, 3.6 * z, '#d4af37');
      for (let i = 0; i < 6; i++) { const bx = p.x + (i - 2.5) * 5 * z;
        ellipse(ctx, bx, p.y - 104 * z + Math.abs(i - 2.5) * 3 * z, 2 * z, 3 * z, 'rgba(220,240,255,.85)'); }
      for (const [ry, rr, n] of [[0, 42, 12], [-22, 27, 8], [-38, 14, 6]] as const) {
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2.4 * z;
        ctx.beginPath(); ctx.ellipse(p.x, p.y + ry * z, rr * z, rr * 0.36 * z, 0, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + time * 0.05;
          const cx = p.x + Math.cos(a) * rr * z, cy = p.y + ry * z + Math.sin(a) * rr * 0.36 * z;
          const flick = 0.75 + Math.sin(time * 6 + i * 2.1) * 0.25;
          ellipse(ctx, cx, cy - 5 * z, 3.4 * z * flick, 5.4 * z * flick, '#ffe9a8');
          ctx.strokeStyle = 'rgba(220,240,255,.75)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 9 * z); ctx.stroke();
          ellipse(ctx, cx, cy + 11 * z, 2.2 * z, 3.4 * z, 'rgba(220,240,255,.9)');
        }
      }
      break;
    }
    case 'lamp': {
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 2.35);
      const glow = ctx.createRadialGradient(p.x, p.y + 16 * z, 2, p.x, p.y + 16 * z, 74 * z);
      glow.addColorStop(0, 'rgba(190,255,210,.30)'); glow.addColorStop(1, 'rgba(190,255,210,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y + 16 * z, 74 * z, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(20,20,20,.7)'; ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 52 * z); ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.fillStyle = '#14532d';
      ctx.beginPath();
      ctx.moveTo(p.x - 30 * z, p.y + 14 * z); ctx.lineTo(p.x - 10 * z, p.y - 6 * z);
      ctx.lineTo(p.x + 10 * z, p.y - 6 * z); ctx.lineTo(p.x + 30 * z, p.y + 14 * z);
      ctx.closePath(); ctx.fill();
      ellipse(ctx, p.x, p.y + 14 * z, 30 * z, 8 * z, '#ffe9a8');
      break;
    }
    case 'bar-counter': {
      shadow(ctx, v, o);
      const dark = o.c1 === '#0c0c10';
      box(ctx, v, o.x, o.y, o.w, o.h, 1.05, dark ? '#1c1c24' : '#4a2c17', dark ? '#101016' : '#33200f', dark ? '#0a0a0e' : '#261708');
      box(ctx, v, o.x - 0.18, o.y - 0.18, o.w + 0.36, o.h + 0.36, 1.18,
        dark ? '#26262f' : '#e8e0cc', dark ? '#17171f' : '#c9bfa4', dark ? '#101016' : '#a89a7c');
      // brass rail + glasses
      const a = proj(v, o.x, o.y + o.h + 0.25, 0.35), b = proj(v, o.x + o.w, o.y + o.h + 0.25, 0.35);
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 3 * z; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      for (let i = 0; i < Math.floor(o.w / 1.6); i++) {
        const p = proj(v, o.x + 0.9 + i * 1.6, o.y + o.h / 2, 1.2);
        ctx.fillStyle = 'rgba(190,230,255,.75)';
        ctx.beginPath(); ctx.roundRect(p.x - 3.4 * z, p.y - 11 * z, 6.8 * z, 11 * z, 2 * z); ctx.fill();
        ellipse(ctx, p.x, p.y - 11 * z, 3.4 * z, 1.6 * z, ['#c04a7a', '#ffd76a', '#7dd87d', '#ff9a5c'][i % 4]);
      }
      if (o.label && z > 0.55) {
        const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 1.2);
        label(ctx, p.x, p.y - 30 * z, o.label, Math.max(10, 12.5 * z));
      }
      break;
    }
    case 'shelf': {
      const a = proj(v, o.x, o.y + o.h, 2.15), b = proj(v, o.x + o.w, o.y + o.h, 2.15);
      ctx.strokeStyle = '#3a2412'; ctx.lineWidth = 5 * z;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(a.x, a.y + 34 * z); ctx.lineTo(b.x, b.y + 34 * z); ctx.stroke();
      const cols = ['#7dd87d', '#c04a7a', '#ffd76a', '#7dd3fc', '#ff9a5c', '#b91c1c'];
      for (let i = 0; i < Math.floor(o.w * 1.7); i++) {
        const f = i / (o.w * 1.7);
        const px = a.x + (b.x - a.x) * f, py = a.y + (b.y - a.y) * f - (i % 2 ? 0 : -34 * z);
        ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath(); ctx.roundRect(px - 3.4 * z, py - 22 * z, 6.8 * z, 22 * z, 2.4 * z); ctx.fill();
        ctx.fillRect(px - 1.4 * z, py - 30 * z, 2.8 * z, 9 * z);
        ctx.fillStyle = 'rgba(255,255,255,.5)';
        ctx.fillRect(px - 2.4 * z, py - 20 * z, 1.6 * z, 16 * z);
      }
      break;
    }
    case 'bar-stool': case 'cafe-table': case 'armchair': {
      shadow(ctx, v, o);
      if (o.kind === 'cafe-table') {
        const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
        ctx.strokeStyle = '#241407'; ctx.lineWidth = 3.4 * z; ctx.lineCap = 'round';
        for (const dx of [-11, 11]) { ctx.beginPath();
          ctx.moveTo(p.x + dx * 0.7 * z, p.y - 24 * z); ctx.lineTo(p.x + dx * z, p.y); ctx.stroke(); }
        ctx.fillStyle = '#2c2c34'; ctx.fillRect(p.x - 2.4 * z, p.y - 26 * z, 4.8 * z, 26 * z);
        ellipse(ctx, p.x, p.y, 14 * z, 6 * z, '#1c1c22');
        // menu card + candle on top
        ctx.fillStyle = '#f6f1e4';
        ctx.beginPath(); ctx.roundRect(p.x - 3 * z, p.y - 44 * z, 7 * z, 11 * z, 1.5 * z); ctx.fill();
        ellipse(ctx, p.x + 12 * z, p.y - 36 * z, 3 * z, 4.4 * z, '#ffe2a8');
        ellipse(ctx, p.x, p.y - 28 * z, o.w * 17 * z, o.h * 8.5 * z, '#d8d0bc');
        ellipse(ctx, p.x, p.y - 30 * z, o.w * 17 * z, o.h * 8.5 * z, o.c1 ?? '#e8e4da');
        ellipse(ctx, p.x - 8 * z, p.y - 34 * z, 4 * z, 2.4 * z, '#c04a7a');
        ellipse(ctx, p.x + 9 * z, p.y - 31 * z, 4 * z, 2.4 * z, '#ffd76a');
      } else if (o.kind === 'bar-stool') {
        const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
        ctx.strokeStyle = '#c0c0c8'; ctx.lineWidth = 3 * z;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - 30 * z); ctx.stroke();
        ellipse(ctx, p.x, p.y, 12 * z, 5 * z, '#8a8a94');
        ellipse(ctx, p.x, p.y - 33 * z, 15 * z, 7.5 * z, shade(o.c1 ?? '#7f1d2d', 0.7));
        ellipse(ctx, p.x, p.y - 37 * z, 15 * z, 7.5 * z, o.c1 ?? '#7f1d2d');
      }
      break;
    }
    case 'vitrine': {
      shadow(ctx, v, o);
      const col = o.c1 ?? '#2b3a55';
      box(ctx, v, o.x, o.y, o.w, o.h, 0.5, '#2c2118', '#1d150e', '#170f08');
      const a = proj(v, o.x, o.y + o.h, 0.5), b = proj(v, o.x + o.w, o.y + o.h, 0.5);
      const hpx = 86 * z;
      const g = ctx.createLinearGradient(a.x, a.y - hpx, b.x, b.y);
      g.addColorStop(0, shade(col, 1.25)); g.addColorStop(1, shade(col, 0.55));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.fill();
      // glass sheen + shelves with goods
      ctx.fillStyle = 'rgba(200,230,255,.16)';
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * 0.12, a.y - hpx); ctx.lineTo(a.x + (b.x - a.x) * 0.34, a.y - hpx);
      ctx.lineTo(a.x + (b.x - a.x) * 0.20, a.y); ctx.lineTo(a.x + (b.x - a.x) * 0.02, a.y);
      ctx.closePath(); ctx.fill();
      for (let s = 0; s < 2; s++) {
        const yy = -hpx * (0.38 + s * 0.34);
        ctx.strokeStyle = 'rgba(212,175,55,.8)'; ctx.lineWidth = 2 * z;
        ctx.beginPath(); ctx.moveTo(a.x + 6 * z, a.y + yy + (b.y - a.y) * 0); ctx.lineTo(b.x - 6 * z, b.y + yy); ctx.stroke();
        for (let i = 0; i < 5; i++) {
          const f = 0.1 + i * 0.2;
          const px = a.x + (b.x - a.x) * f, py = a.y + (b.y - a.y) * f + yy;
          garment(ctx, px, py - 21 * z, z * 0.92, ['#23232c', '#e8e4da', '#5c1220', '#123a5c', '#0e2c1f'][(i + s * 2 + (o.seed ?? 0)) % 5], (i + s) % 2 === 0);
        }
      }
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2.4 * z;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.stroke();
      if (o.label && z > 0.5) label(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2 - hpx - 16 * z, o.label, Math.max(10, 12.5 * z));
      break;
    }
    case 'mannequin': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      ellipse(ctx, p.x, p.y, 13 * z, 6 * z, '#2c2c34');
      ctx.strokeStyle = '#8a8a94'; ctx.lineWidth = 3 * z;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - 30 * z); ctx.stroke();
      const col = o.c1 ?? '#2b3a55';
      const g = ctx.createLinearGradient(p.x - 16 * z, 0, p.x + 16 * z, 0);
      g.addColorStop(0, shade(col, 0.6)); g.addColorStop(0.45, shade(col, 1.2)); g.addColorStop(1, shade(col, 0.55));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p.x - 15 * z, p.y - 78 * z);
      ctx.quadraticCurveTo(p.x - 19 * z, p.y - 48 * z, p.x - 11 * z, p.y - 30 * z);
      ctx.lineTo(p.x + 11 * z, p.y - 30 * z);
      ctx.quadraticCurveTo(p.x + 19 * z, p.y - 48 * z, p.x + 15 * z, p.y - 78 * z);
      ctx.quadraticCurveTo(p.x, p.y - 86 * z, p.x - 15 * z, p.y - 78 * z);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f2ede2';
      ctx.beginPath();
      ctx.moveTo(p.x - 6 * z, p.y - 80 * z); ctx.lineTo(p.x + 6 * z, p.y - 80 * z); ctx.lineTo(p.x, p.y - 58 * z);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = o.c2 ?? '#d4af37';
      ctx.fillRect(p.x - 2 * z, p.y - 78 * z, 4 * z, 22 * z);
      ellipse(ctx, p.x, p.y - 90 * z, 6 * z, 8 * z, '#d8d0bc');
      break;
    }
    case 'wheel': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      box(ctx, v, o.x + 0.6, o.y + 0.8, o.w - 1.2, o.h - 1.2, 0.7, '#3a2412', '#2c1a0e', '#1d1108');
      const cy = p.y - 86 * z, R = 52 * z;
      const cols = ['#b91c1c', '#15161c', '#d4af37', '#1d7a44', '#2456c8', '#7c3aed'];
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2 + time * 0.12, a1 = ((i + 1) / 12) * Math.PI * 2 + time * 0.12;
        ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath(); ctx.moveTo(p.x, cy);
        ctx.arc(p.x, cy, R, a0, a1); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 5 * z;
      ctx.beginPath(); ctx.arc(p.x, cy, R, 0, Math.PI * 2); ctx.stroke();
      ellipse(ctx, p.x, cy, 13 * z, 13 * z, '#d4af37');
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath();
      ctx.moveTo(p.x - 8 * z, cy - R - 14 * z); ctx.lineTo(p.x + 8 * z, cy - R - 14 * z); ctx.lineTo(p.x, cy - R + 2 * z);
      ctx.closePath(); ctx.fill();
      if (o.label && z > 0.5) label(ctx, p.x, cy - R - 30 * z, o.label, Math.max(10, 12.5 * z));
      break;
    }
    case 'screen': case 'neon': case 'painting': case 'window': {
      const a = proj(v, o.x, o.y + o.h, 2.55), b = proj(v, o.x + o.w, o.y + o.h, 2.55);
      const hpx = (o.kind === 'window' ? 76 : o.kind === 'neon' ? 30 : 52) * z;
      if (o.kind === 'window') {
        const g = ctx.createLinearGradient(0, a.y - hpx, 0, a.y);
        g.addColorStop(0, '#0a1230'); g.addColorStop(0.7, '#16264d'); g.addColorStop(1, '#2a1a3a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
        ctx.closePath(); ctx.fill();
        // city skyline + lit windows + moon
        for (let i = 0; i < 14; i++) {
          const f = i / 14, bw = (b.x - a.x) / 14;
          const bh = (18 + rnd((o.seed ?? 1) + i) * 42) * z;
          const bx = a.x + (b.x - a.x) * f, by = a.y + (b.y - a.y) * f;
          ctx.fillStyle = '#0d1526';
          ctx.fillRect(bx, by - bh, bw * 0.92, bh);
          ctx.fillStyle = 'rgba(255,214,140,.9)';
          for (let wy = 0; wy < 4; wy++) for (let wx = 0; wx < 2; wx++)
            if (rnd((o.seed ?? 1) + i * 17 + wy * 3 + wx) > 0.45)
              ctx.fillRect(bx + 2 * z + wx * bw * 0.42, by - bh + 4 * z + wy * 9 * z, 3 * z, 4 * z);
        }
        ellipse(ctx, a.x + (b.x - a.x) * 0.78, a.y - hpx * 0.8, 9 * z, 9 * z, '#f5efdc');
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2.4 * z;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
        ctx.closePath(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.lineTo((a.x + b.x) / 2, (a.y + b.y) / 2 - hpx); ctx.stroke();
      } else if (o.kind === 'neon') {
        ctx.font = `900 ${Math.max(11, 19 * z)}px Georgia, serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = o.c1 ?? '#ffd76a'; ctx.shadowBlur = 18 * z;
        ctx.fillStyle = o.c1 ?? '#ffd76a';
        ctx.fillText(o.label ?? '', (a.x + b.x) / 2, (a.y + b.y) / 2 - hpx * 0.4);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = o.c1 ?? '#ffd76a'; ctx.lineWidth = 1.6 * z;
        const tw = ctx.measureText(o.label ?? '').width;
        ctx.beginPath();
        ctx.moveTo((a.x + b.x) / 2 - tw / 2, (a.y + b.y) / 2 - hpx * 0.4 + 15 * z);
        ctx.lineTo((a.x + b.x) / 2 + tw / 2, (a.y + b.y) / 2 - hpx * 0.4 + 15 * z);
        ctx.stroke();
      } else if (o.kind === 'painting') {
        const g = ctx.createLinearGradient(a.x, a.y - hpx, b.x, b.y);
        g.addColorStop(0, shade(o.c1 ?? '#7c2d12', 1.5)); g.addColorStop(1, shade(o.c1 ?? '#7c2d12', 0.5));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
        ctx.closePath(); ctx.fill();
        ellipse(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2 - hpx * 0.55, 16 * z, 11 * z, 'rgba(255,233,168,.85)');
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 4 * z;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
        ctx.closePath(); ctx.stroke();
      } else {
        const g = ctx.createLinearGradient(a.x, a.y - hpx, b.x, b.y);
        g.addColorStop(0, shade(o.c1 ?? '#123a5c', 1.5)); g.addColorStop(1, shade(o.c1 ?? '#123a5c', 0.6));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2.4 * z; ctx.stroke();
        ctx.font = `900 ${Math.max(10, 16 * z)}px Georgia, serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = '#ffd76a'; ctx.shadowBlur = 12 * z;
        ctx.fillStyle = '#ffe9a8';
        { const tw = Math.abs(b.x - a.x) * 0.92; let fs = parseFloat((ctx.font.match(/(\d+(?:\.\d+)?)px/) ?? [])[1] ?? '14');
        while (fs > 7 && ctx.measureText(o.label ?? '').width > tw) { fs -= 1;
          ctx.font = ctx.font.replace(/\d+(?:\.\d+)?px/, fs + 'px'); }
        ctx.fillText(o.label ?? '', (a.x + b.x) / 2, (a.y + b.y) / 2 - hpx * 0.52); }
        ctx.shadowBlur = 0;
        for (let i = 0; i < 5; i++) {
          const f = 0.14 + i * 0.18;
          ctx.fillStyle = 'rgba(245,231,193,.85)';
          ctx.fillRect(a.x + (b.x - a.x) * f - 14 * z, a.y + (b.y - a.y) * f - hpx * 0.30, 28 * z, 3.4 * z);
        }
      }
      break;
    }
    case 'desk': {
      shadow(ctx, v, o);
      // panelled front with gold inlay + stone counter
      box(ctx, v, o.x, o.y, o.w, o.h, 1.0, '#5a3a1c', '#3a2412', '#2c1a0e');
      const fa = proj(v, o.x + 0.3, o.y + o.h, 0.78), fb = proj(v, o.x + o.w - 0.3, o.y + o.h, 0.78);
      ctx.strokeStyle = 'rgba(212,175,55,.55)'; ctx.lineWidth = 1.6 * z;
      ctx.beginPath(); ctx.moveTo(fa.x, fa.y); ctx.lineTo(fb.x, fb.y);
      ctx.lineTo(fb.x, fb.y + 26 * z); ctx.lineTo(fa.x, fa.y + 26 * z); ctx.closePath(); ctx.stroke();
      box(ctx, v, o.x - 0.15, o.y - 0.15, o.w + 0.3, o.h + 0.3, 1.12, '#e8e0cc', '#c9bfa4', '#a89a7c');
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 1.14);
      // two monitors with glowing screens + keyboards
      for (const sgn of [-1, 1]) {
        const mx = p.x + sgn * o.w * 11 * z, my = p.y - 6 * z;
        ctx.fillStyle = '#14141c';
        ctx.beginPath(); ctx.roundRect(mx - 17 * z, my - 34 * z, 34 * z, 24 * z, 3 * z); ctx.fill();
        const scr = ctx.createLinearGradient(mx, my - 34 * z, mx, my - 10 * z);
        scr.addColorStop(0, '#123a5c'); scr.addColorStop(1, '#0e2a1e');
        ctx.fillStyle = scr;
        ctx.beginPath(); ctx.roundRect(mx - 14.5 * z, my - 31.5 * z, 29 * z, 19 * z, 2 * z); ctx.fill();
        ctx.fillStyle = 'rgba(160,225,255,.85)';
        for (let i = 0; i < 3; i++) ctx.fillRect(mx - 11 * z, my - (28 - i * 6) * z, (16 - i * 3) * z, 2.2 * z);
        ctx.fillStyle = '#2c2c34'; ctx.fillRect(mx - 2 * z, my - 10 * z, 4 * z, 7 * z);
        ellipse(ctx, mx, my - 2 * z, 9 * z, 3.4 * z, '#1c1c22');
        ctx.fillStyle = '#23232c';
        ctx.beginPath(); ctx.roundRect(mx - 15 * z, my + 3 * z, 30 * z, 7 * z, 2 * z); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.35)';
        for (let i = 0; i < 6; i++) ctx.fillRect(mx - 13 * z + i * 4.6 * z, my + 5 * z, 3 * z, 2 * z);
      }
      // phone, documents, desk lamp, bell
      const ph = proj(v, o.x + o.w * 0.78, o.y + o.h * 0.72, 1.14);
      ctx.fillStyle = '#1c1c22';
      ctx.beginPath(); ctx.roundRect(ph.x - 9 * z, ph.y - 6 * z, 18 * z, 9 * z, 3 * z); ctx.fill();
      ctx.strokeStyle = '#3a3a44'; ctx.lineWidth = 3.4 * z; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ph.x - 9 * z, ph.y - 7 * z); ctx.quadraticCurveTo(ph.x, ph.y - 12 * z, ph.x + 9 * z, ph.y - 7 * z); ctx.stroke();
      ellipse(ctx, ph.x + 13 * z, ph.y - 2 * z, 4 * z, 3 * z, '#d4af37');
      const doc = proj(v, o.x + o.w * 0.24, o.y + o.h * 0.74, 1.14);
      ctx.save(); ctx.translate(doc.x, doc.y); ctx.rotate(-0.18);
      ctx.fillStyle = '#f6f1e4'; ctx.fillRect(-13 * z, -8 * z, 26 * z, 16 * z);
      ctx.fillStyle = 'rgba(60,50,30,.6)';
      for (let i = 0; i < 3; i++) ctx.fillRect(-10 * z, (-5 + i * 4.4) * z, (20 - i * 4) * z, 1.8 * z);
      ctx.restore();
      const lampP = proj(v, o.x + o.w * 0.5, o.y + 0.32, 1.14);
      ctx.strokeStyle = '#8a6d1f'; ctx.lineWidth = 3 * z;
      ctx.beginPath(); ctx.moveTo(lampP.x, lampP.y); ctx.quadraticCurveTo(lampP.x + 8 * z, lampP.y - 22 * z, lampP.x + 15 * z, lampP.y - 27 * z); ctx.stroke();
      const lg = ctx.createRadialGradient(lampP.x + 17 * z, lampP.y - 26 * z, 1, lampP.x + 17 * z, lampP.y - 26 * z, 30 * z);
      lg.addColorStop(0, 'rgba(255,226,168,.75)'); lg.addColorStop(1, 'rgba(255,226,168,0)');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(lampP.x + 17 * z, lampP.y - 26 * z, 30 * z, 0, Math.PI * 2); ctx.fill();
      ellipse(ctx, lampP.x + 17 * z, lampP.y - 27 * z, 7 * z, 5 * z, '#ffe2a8');
      if (o.label && z > 0.5) label(ctx, p.x, p.y - 52 * z, o.label, Math.max(10, 12 * z));
      break;
    }
    case 'cue-rack': {
      shadow(ctx, v, o);
      box(ctx, v, o.x, o.y, o.w, o.h, 1.9, '#4a2c17', '#33200f', '#261708');
      for (let i = 0; i < 5; i++) {
        const p = proj(v, o.x + o.w / 2, o.y + 0.5 + i * (o.h - 1) / 4, 0.2);
        ctx.strokeStyle = i % 2 ? '#c98a3a' : '#8a5a2a'; ctx.lineWidth = 3.4 * z; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x - 8 * z, p.y); ctx.lineTo(p.x + 10 * z, p.y - 58 * z); ctx.stroke();
        ellipse(ctx, p.x + 10 * z, p.y - 58 * z, 3 * z, 3 * z, '#7dd3fc');
      }
      break;
    }
    case 'rope': {
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      ellipse(ctx, p.x, p.y, 10 * z, 5 * z, '#8a6d1f');
      ctx.fillStyle = '#d4af37'; ctx.fillRect(p.x - 2.4 * z, p.y - 40 * z, 4.8 * z, 40 * z);
      ellipse(ctx, p.x, p.y - 43 * z, 6 * z, 6 * z, '#ffd76a');
      ctx.strokeStyle = o.c1 ?? '#8e2f3f'; ctx.lineWidth = 5 * z; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 38 * z);
      ctx.quadraticCurveTo(p.x + 26 * z, p.y - 26 * z, p.x + 52 * z, p.y - 38 * z);
      ctx.stroke();
      break;
    }
    case 'trophy': {
      shadow(ctx, v, o);
      box(ctx, v, o.x, o.y, o.w, o.h, 0.9, '#2c2118', '#1d150e', '#170f08');
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 0.92);
      for (let i = -1; i <= 1; i++) {
        const cx = p.x + i * 24 * z, cy = p.y - 26 * z - (i === 0 ? 12 * z : 0);
        ctx.fillStyle = '#d4af37';
        ctx.beginPath();
        ctx.moveTo(cx - 11 * z, cy - 16 * z); ctx.lineTo(cx + 11 * z, cy - 16 * z);
        ctx.quadraticCurveTo(cx + 9 * z, cy + 4 * z, cx, cy + 8 * z);
        ctx.quadraticCurveTo(cx - 9 * z, cy + 4 * z, cx - 11 * z, cy - 16 * z);
        ctx.fill();
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 3 * z;
        ctx.beginPath(); ctx.arc(cx - 13 * z, cy - 9 * z, 6 * z, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx + 13 * z, cy - 9 * z, 6 * z, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
        ctx.fillRect(cx - 2.4 * z, cy + 8 * z, 4.8 * z, 10 * z);
        ctx.fillRect(cx - 9 * z, cy + 18 * z, 18 * z, 4.4 * z);
      }
      break;
    }
    case 'piano': {
      shadow(ctx, v, o);
      box(ctx, v, o.x, o.y, o.w, o.h, 0.95, '#14141c', '#0c0c12', '#08080c');
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 0.97);
      ctx.fillStyle = '#f8f4e8';
      ctx.save(); ctx.translate(p.x, p.y + 8 * z); ctx.rotate(-0.32);
      ctx.fillRect(-52 * z, -6 * z, 104 * z, 12 * z);
      ctx.fillStyle = '#14141c';
      for (let i = 0; i < 14; i++) if (i % 7 !== 3) ctx.fillRect(-50 * z + i * 7.4 * z, -6 * z, 4 * z, 7.4 * z);
      ctx.restore();
      ellipse(ctx, p.x + 30 * z, p.y - 18 * z, 5 * z, 7 * z, '#ffe9a8');
      break;
    }
    case 'barber-chair': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      ellipse(ctx, p.x, p.y, 16 * z, 8 * z, '#8a8a94');
      ctx.fillStyle = '#274156';
      ctx.beginPath(); ctx.roundRect(p.x - 16 * z, p.y - 52 * z, 32 * z, 34 * z, 8 * z); ctx.fill();
      ellipse(ctx, p.x, p.y - 20 * z, 18 * z, 9 * z, '#31536e');
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.roundRect(p.x - 16 * z, p.y - 52 * z, 32 * z, 34 * z, 8 * z); ctx.stroke();
      break;
    }
    case 'tattoo-bed': {
      shadow(ctx, v, o);
      box(ctx, v, o.x, o.y, o.w, o.h, 0.62, '#23232c', '#17171f', '#101016');
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 0.64);
      ellipse(ctx, p.x - o.w * 12 * z, p.y, 13 * z, 7 * z, '#e8e4da');
      ctx.strokeStyle = 'rgba(232,121,249,.7)'; ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, o.w * 14 * z, o.h * 7 * z, 0, 0, Math.PI * 2); ctx.stroke();
      break;
    }
    case 'glass-door': {
      // tall glass entrance doors, gold frames, logo, city glow behind
      const a = proj(v, o.x, o.y + o.h, 0), b = proj(v, o.x + o.w, o.y + o.h, 0);
      const hpx = 150 * z;
      const g = ctx.createLinearGradient(0, a.y - hpx, 0, a.y);
      g.addColorStop(0, 'rgba(20,32,64,.92)'); g.addColorStop(0.6, 'rgba(38,52,96,.88)'); g.addColorStop(1, 'rgba(70,50,80,.9)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.fill();
      // skyline + street lights seen through glass
      for (let i = 0; i < 16; i++) {
        const f = i / 16, bx = a.x + (b.x - a.x) * f, by = a.y + (b.y - a.y) * f;
        const bh = (26 + rnd(i * 41) * 70) * z;
        ctx.fillStyle = 'rgba(8,10,24,.85)';
        ctx.fillRect(bx, by - bh, (b.x - a.x) / 16 * 0.9, bh);
        ctx.fillStyle = 'rgba(255,214,140,.9)';
        for (let wy = 0; wy < 4; wy++) if (rnd(i * 17 + wy) > 0.5)
          ctx.fillRect(bx + 3 * z, by - bh + 6 * z + wy * 13 * z, 3.4 * z, 5 * z);
      }
      // glass sheen diagonals
      ctx.fillStyle = 'rgba(200,230,255,.14)';
      for (const f of [0.08, 0.52]) {
        ctx.beginPath();
        ctx.moveTo(a.x + (b.x - a.x) * f, a.y - hpx);
        ctx.lineTo(a.x + (b.x - a.x) * (f + 0.14), a.y - hpx);
        ctx.lineTo(a.x + (b.x - a.x) * (f + 0.02), a.y);
        ctx.lineTo(a.x + (b.x - a.x) * (f - 0.1), a.y);
        ctx.closePath(); ctx.fill();
      }
      // gold frames: outer, mullions, door split, handles
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 4 * z;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.stroke();
      ctx.lineWidth = 2.4 * z;
      for (const f of [0.25, 0.5, 0.75]) {
        ctx.beginPath();
        ctx.moveTo(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
        ctx.lineTo(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f - hpx);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - hpx * 0.72); ctx.lineTo(b.x, b.y - hpx * 0.72); ctx.stroke();
      for (const f of [0.46, 0.54]) {
        const hx = a.x + (b.x - a.x) * f, hy = a.y + (b.y - a.y) * f;
        ctx.strokeStyle = '#e8c96a'; ctx.lineWidth = 4.5 * z; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(hx, hy - hpx * 0.30); ctx.lineTo(hx, hy - hpx * 0.52); ctx.stroke();
      }
      // logo above doors
      ctx.font = `900 ${Math.max(13, 24 * z)}px Georgia, serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.shadowColor = '#ffd76a'; ctx.shadowBlur = 20 * z;
      ctx.fillStyle = '#ffe9a8';
      ctx.fillText('♠ LUCKY CHIPS ♠', (a.x + b.x) / 2, (a.y + b.y) / 2 - hpx - 22 * z);
      ctx.shadowBlur = 0;
      break;
    }
    case 'statue': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      const dark = o.c1 === '#14141c';
      box(ctx, v, o.x + 0.12, o.y + 0.12, o.w - 0.24, o.h - 0.24, 0.85,
        dark ? '#26262f' : '#57503f', dark ? '#17171f' : '#403a2c', dark ? '#101016' : '#332d20');
      const g = ctx.createLinearGradient(p.x - 14 * z, 0, p.x + 14 * z, 0);
      g.addColorStop(0, '#6e6650'); g.addColorStop(0.5, '#cfc7b2'); g.addColorStop(1, '#57503f');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p.x - 12 * z, p.y - 26 * z);
      ctx.bezierCurveTo(p.x - 15 * z, p.y - 62 * z, p.x - 8 * z, p.y - 82 * z, p.x, p.y - 85 * z);
      ctx.bezierCurveTo(p.x + 8 * z, p.y - 82 * z, p.x + 15 * z, p.y - 62 * z, p.x + 12 * z, p.y - 26 * z);
      ctx.quadraticCurveTo(p.x, p.y - 32 * z, p.x - 12 * z, p.y - 26 * z);
      ctx.closePath(); ctx.fill();
      // drape folds
      ctx.strokeStyle = 'rgba(60,54,40,.55)'; ctx.lineWidth = 1.6 * z;
      for (const dx of [-7, -2.5, 2.5, 7]) {
        ctx.beginPath();
        ctx.moveTo(p.x + dx * z, p.y - 78 * z);
        ctx.quadraticCurveTo(p.x + dx * 1.5 * z, p.y - 52 * z, p.x + dx * 1.3 * z, p.y - 30 * z);
        ctx.stroke();
      }
      ellipse(ctx, p.x, p.y - 93 * z, 7.5 * z, 9 * z, '#cfc7b2');
      ctx.strokeStyle = '#b8b09a'; ctx.lineWidth = 5 * z; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x + 6 * z, p.y - 78 * z);
      ctx.quadraticCurveTo(p.x + 20 * z, p.y - 84 * z, p.x + 23 * z, p.y - 98 * z); ctx.stroke();
      const glow = ctx.createRadialGradient(p.x + 24 * z, p.y - 104 * z, 1, p.x + 24 * z, p.y - 104 * z, 26 * z);
      glow.addColorStop(0, 'rgba(255,233,168,.95)'); glow.addColorStop(1, 'rgba(255,233,168,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x + 24 * z, p.y - 104 * z, 26 * z, 0, Math.PI * 2); ctx.fill();
      ellipse(ctx, p.x + 24 * z, p.y - 104 * z, 6 * z, 6 * z, '#ffe9a8');
      break;
    }
    case 'clock': {
      const p = proj(v, o.x + o.w / 2, o.y + o.h, 2.6);
      const R = 24 * z;
      const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, R * 2.2);
      glow.addColorStop(0, 'rgba(255,233,168,.28)'); glow.addColorStop(1, 'rgba(255,233,168,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, R * 2.2, 0, Math.PI * 2); ctx.fill();
      ellipse(ctx, p.x, p.y, R, R, '#f5efdc');
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 4 * z;
      ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#241a10';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.beginPath(); ctx.arc(p.x + Math.cos(a) * R * 0.82, p.y + Math.sin(a) * R * 0.82, i % 3 ? 1.6 * z : 2.6 * z, 0, Math.PI * 2); ctx.fill();
      }
      const mins = time / 60, hrs = time / 3600 + 10.2;
      ctx.strokeStyle = '#241a10'; ctx.lineCap = 'round';
      ctx.lineWidth = 4 * z;
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(hrs / 12 * Math.PI * 2 - Math.PI / 2) * R * 0.5, p.y + Math.sin(hrs / 12 * Math.PI * 2 - Math.PI / 2) * R * 0.5); ctx.stroke();
      ctx.lineWidth = 2.6 * z;
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(mins / 60 * Math.PI * 2 - Math.PI / 2) * R * 0.76, p.y + Math.sin(mins / 60 * Math.PI * 2 - Math.PI / 2) * R * 0.76); ctx.stroke();
      break;
    }
    case 'clothes-rack': {
      shadow(ctx, v, o);
      const a = proj(v, o.x, o.y + o.h / 2), b = proj(v, o.x + o.w, o.y + o.h / 2);
      const hpx = 88 * z;
      ctx.strokeStyle = '#8a8a94'; ctx.lineWidth = 4 * z; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x, a.y - hpx); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.stroke();
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 3.4 * z;
      ctx.beginPath(); ctx.moveTo(a.x, a.y - hpx); ctx.lineTo(b.x, b.y - hpx); ctx.stroke();
      const palette = ['#23232c', '#5c1220', '#e8e4da', '#123a5c', '#0e2c1f', '#3d0a4a', '#8a6d1f', '#274156'];
      const n = 7;
      for (let i = 0; i < n; i++) {
        const f = 0.07 + (i / (n - 1)) * 0.86;
        const px = a.x + (b.x - a.x) * f, py = a.y + (b.y - a.y) * f - hpx;
        garment(ctx, px, py + 5 * z, z * 1.25, palette[(i + (o.seed ?? 0)) % palette.length], i % 2 === 1);
      }
      break;
    }
    case 'shoe-shelf': case 'watch-case': {
      shadow(ctx, v, o);
      box(ctx, v, o.x, o.y, o.w, o.h, 0.55, '#2c2118', '#1d150e', '#170f08');
      const a = proj(v, o.x, o.y + o.h, 0.55), b = proj(v, o.x + o.w, o.y + o.h, 0.55);
      const hpx = 62 * z;
      const g = ctx.createLinearGradient(a.x, a.y - hpx, b.x, b.y);
      g.addColorStop(0, 'rgba(30,26,40,.96)'); g.addColorStop(1, 'rgba(16,13,24,.96)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.fill();
      for (let shelf = 0; shelf < 2; shelf++) {
        const yy = -hpx * (0.34 + shelf * 0.4);
        ctx.strokeStyle = 'rgba(201,164,74,.85)'; ctx.lineWidth = 2 * z;
        ctx.beginPath(); ctx.moveTo(a.x + 5 * z, a.y + yy); ctx.lineTo(b.x - 5 * z, b.y + yy); ctx.stroke();
        for (let i = 0; i < 6; i++) {
          const f = 0.09 + i * 0.165;
          const px = a.x + (b.x - a.x) * f, py = a.y + (b.y - a.y) * f + yy;
          if (o.kind === 'shoe-shelf') {
            // shoe silhouette pair
            ctx.fillStyle = ['#15161c', '#5c1220', '#e8e4da', '#8a5a2a', '#123a5c', '#0e2c1f'][(i + shelf * 3) % 6];
            ctx.beginPath();
            ctx.moveTo(px - 13 * z, py - 2 * z);
            ctx.quadraticCurveTo(px - 12 * z, py - 13 * z, px - 2 * z, py - 12 * z);
            ctx.quadraticCurveTo(px + 9 * z, py - 10 * z, px + 14 * z, py - 4 * z);
            ctx.lineTo(px + 14 * z, py - 1 * z); ctx.lineTo(px - 13 * z, py - 1 * z);
            ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#c9a44a'; ctx.fillRect(px - 13 * z, py - 2.4 * z, 27 * z, 2 * z);
          } else {
            // watch on stand
            ctx.strokeStyle = '#8a8a94'; ctx.lineWidth = 2.4 * z;
            ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 12 * z); ctx.stroke();
            ellipse(ctx, px, py - 19 * z, 8.5 * z, 8.5 * z, '#f5efdc');
            ctx.strokeStyle = i % 2 ? '#c9a44a' : '#c0c0c8'; ctx.lineWidth = 3 * z;
            ctx.beginPath(); ctx.arc(px, py - 19 * z, 8.5 * z, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = '#241a10'; ctx.lineWidth = 1.8 * z;
            ctx.beginPath(); ctx.moveTo(px, py - 19 * z); ctx.lineTo(px + 4 * z, py - 23 * z); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(px, py - 19 * z); ctx.lineTo(px - 3 * z, py - 14 * z); ctx.stroke();
          }
        }
      }
      ctx.fillStyle = 'rgba(200,230,255,.13)';
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * 0.14, a.y - hpx); ctx.lineTo(a.x + (b.x - a.x) * 0.36, a.y - hpx);
      ctx.lineTo(a.x + (b.x - a.x) * 0.2, a.y); ctx.lineTo(a.x + (b.x - a.x) * 0.02, a.y);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 2.4 * z;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.stroke();
      break;
    }
    case 'mirror': {
      const a = proj(v, o.x, o.y + o.h, 0.2), b = proj(v, o.x + o.w, o.y + o.h, 0.2);
      const hpx = 104 * z;
      const g = ctx.createLinearGradient(a.x, a.y - hpx, b.x, b.y);
      g.addColorStop(0, '#9fc4de'); g.addColorStop(0.5, '#d9ecf7'); g.addColorStop(1, '#7fa8c4');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath();
      ctx.moveTo(a.x + (b.x - a.x) * 0.2, a.y - hpx); ctx.lineTo(a.x + (b.x - a.x) * 0.5, a.y - hpx);
      ctx.lineTo(a.x + (b.x - a.x) * 0.25, a.y); ctx.lineTo(a.x, a.y);
      ctx.closePath(); ctx.fill();
      // warm bulb frame
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 3.4 * z;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x, b.y - hpx); ctx.lineTo(a.x, a.y - hpx);
      ctx.closePath(); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const f = i / 5;
        ellipse(ctx, a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f - hpx - 3 * z, 3.2 * z, 3.2 * z, '#ffe9a8');
      }
      break;
    }
    case 'fitting-room': {
      shadow(ctx, v, o);
      box(ctx, v, o.x, o.y, o.w, o.h, 2.3, '#3a2a3a', '#2a1e2a', '#1e1520');
      const a = proj(v, o.x, o.y + o.h, 2.3), b = proj(v, o.x + o.w, o.y + o.h, 2.3);
      // velvet curtain with folds
      for (let i = 0; i < 9; i++) {
        const f0 = i / 9, f1 = (i + 1) / 9;
        ctx.fillStyle = i % 2 ? '#47101c' : '#5c1626';
        ctx.beginPath();
        ctx.moveTo(a.x + (b.x - a.x) * f0, a.y + (b.y - a.y) * f0);
        ctx.lineTo(a.x + (b.x - a.x) * f1, a.y + (b.y - a.y) * f1);
        ctx.lineTo(a.x + (b.x - a.x) * f1, a.y + (b.y - a.y) * f1 + 66 * z);
        ctx.quadraticCurveTo(a.x + (b.x - a.x) * (f0 + f1) / 2, a.y + (b.y - a.y) * (f0 + f1) / 2 + 74 * z,
          a.x + (b.x - a.x) * f0, a.y + (b.y - a.y) * f0 + 66 * z);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = '#c9a44a'; ctx.lineWidth = 3 * z;
      ctx.beginPath(); ctx.moveTo(a.x - 4 * z, a.y - 2 * z); ctx.lineTo(b.x + 4 * z, b.y - 2 * z); ctx.stroke();
      if (o.label) label(ctx, (a.x + b.x) / 2, (a.y + b.y) / 2 - 20 * z, o.label, Math.max(10, 11.5 * z));
      break;
    }
    case 'signpost': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      ctx.fillStyle = '#2c2118'; ctx.fillRect(p.x - 3 * z, p.y - 62 * z, 6 * z, 62 * z);
      ellipse(ctx, p.x, p.y, 12 * z, 6 * z, '#1d150e');
      ellipse(ctx, p.x, p.y - 66 * z, 5.5 * z, 5.5 * z, '#e8c96a');
      if (o.label) label(ctx, p.x, p.y - 84 * z, o.label, Math.max(10, 11.5 * z));
      break;
    }
    case 'waiter-tray': break;
    default: break;
  }
  ctx.restore();
}

/* ---- static sprite cache: furniture rendered once to offscreen canvas ---- */
const CACHE_KINDS = new Set(['sofa', 'armchair', 'plant', 'column', 'desk', 'trophy', 'piano',
  'barber-chair', 'tattoo-bed', 'cue-rack', 'rope', 'bar-stool', 'cafe-table', 'statue',
  'clothes-rack', 'shoe-shelf', 'watch-case', 'mirror', 'fitting-room', 'signpost']);
const spriteCache = new Map<string, HTMLCanvasElement>();
let cacheBypass = false;
function drawObjectCached(ctx: CanvasRenderingContext2D, v: View, o: WorldObject, time: number, alpha: number) {
  if (cacheBypass || !CACHE_KINDS.has(o.kind) || typeof document === 'undefined') {
    drawObject(ctx, v, o, time, alpha); return;
  }
  const key = `${o.kind}|${o.c1 ?? ''}|${o.c2 ?? ''}|${(o.seed ?? 0) % 7}|${o.w.toFixed(1)}x${o.h.toFixed(1)}`;
  let spr = spriteCache.get(key);
  const S = 2; // cache supersample
  if (!spr) {
    if (spriteCache.size > 220) spriteCache.clear();
    spr = document.createElement('canvas');
    spr.width = 640; spr.height = 560;
    const c2 = spr.getContext('2d')!;
    const fake: View = { cx: o.x + o.w / 2, cy: o.y + o.h / 2, zoom: S, w: 640, h: 640 };
    cacheBypass = true;
    const prevObj = currentObj; currentObj = null; // no labels in sprites
    drawObject(c2, fake, o, 0, 1);
    currentObj = prevObj;
    cacheBypass = false;
    spriteCache.set(key, spr);
  }
  const c = proj(v, o.x + o.w / 2, o.y + o.h / 2);
  const scale = v.zoom / S;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(spr, c.x - 320 * scale, c.y - 320 * scale, 640 * scale, 560 * scale);
  ctx.restore();
  // proximity label still queued for cached furniture with captions
  if (o.label && (o.kind === 'desk' || o.kind === 'signpost' || o.kind === 'fitting-room')) {
    currentObj = o;
    label(ctx, c.x, c.y - 120 * v.zoom, o.label, Math.max(10, 11.5 * v.zoom));
    currentObj = null;
  }
}

/* ---- lighting pass: warm pools of light, screen blend ---- */
function drawLighting(ctx: CanvasRenderingContext2D, v: View, time: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const pool = (x: number, y: number, z: number, r: number, color: string, a: number) => {
    const p = proj(v, x, y, z);
    if (p.x < -r || p.y < -r || p.x > v.w + r || p.y > v.h + r) return;
    const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r);
    g.addColorStop(0, color.replace('A', String(a)));
    g.addColorStop(1, color.replace('A', '0'));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  };
  for (const o of OBJECTS) {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    switch (o.kind) {
      case 'chandelier': pool(cx, cy, 3.4, 190 * v.zoom, 'rgba(255,205,120,A)', 0.20 + Math.sin(time * 2.3 + cx) * 0.015); break;
      case 'lamp': pool(cx, cy, 1.6, 120 * v.zoom, 'rgba(170,255,205,A)', 0.13); break;
      case 'neon': pool(cx, cy, 2.2, 110 * v.zoom, 'rgba(255,190,120,A)', 0.10); break;
      case 'slot': pool(cx, cy + 0.6, 1.2, 62 * v.zoom, 'rgba(255,170,220,A)', 0.07); break;
      case 'fountain': pool(cx, cy, 0.6, 170 * v.zoom, 'rgba(110,205,255,A)', 0.16); break;
      case 'roulette': case 'blackjack': case 'poker-table':
        pool(cx, cy, 1.4, 105 * v.zoom, 'rgba(255,220,160,A)', 0.09); break;
      case 'glass-door': pool(cx, cy - 1, 1.8, 200 * v.zoom, 'rgba(150,190,255,A)', 0.12); break;
      case 'statue': pool(cx + 0.4, cy, 2.6, 70 * v.zoom, 'rgba(255,233,168,A)', 0.12); break;
      default: break;
    }
  }
  ctx.restore();
  // gentle top-down darkness so light pools read as night casino
  ctx.fillStyle = 'rgba(4,4,12,.16)';
  ctx.fillRect(0, 0, v.w, v.h);
}

export interface SceneEntity {
  x: number; y: number; depth?: number;
  draw: (ctx: CanvasRenderingContext2D, sx: number, sy: number, zoom: number) => void;
}

/** Full scene: floors, back walls, depth-sorted objects+entities, front walls. */
export function drawScene(ctx: CanvasRenderingContext2D, v: View, entities: SceneEntity[],
  opts: { time: number; player: { x: number; y: number }; route?: { x: number; y: number }[];
    selectedId?: string | null }) {
  labelPlayer = opts.player;
  labelView = { w: v.w, h: v.h };
  labelQueue = [];
  drawFloors(ctx, v);
  drawWalls(ctx, v, false, opts.player);
  if (opts.route && opts.route.length) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,215,106,.9)'; ctx.lineWidth = Math.max(2, 3.4 * v.zoom);
    ctx.setLineDash([10 * v.zoom, 8 * v.zoom]); ctx.lineDashOffset = -opts.time * 40;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const start = proj(v, opts.player.x, opts.player.y);
    ctx.moveTo(start.x, start.y);
    for (const p of opts.route) { const s = proj(v, p.x, p.y); ctx.lineTo(s.x, s.y); }
    ctx.stroke();
    const end = opts.route[opts.route.length - 1];
    const e = proj(v, end.x, end.y);
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffd76a';
    ctx.beginPath(); ctx.ellipse(e.x, e.y, 14 * v.zoom, 7 * v.zoom, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  type Item = { depth: number; fn: () => void };
  const items: Item[] = [];
  for (const o of OBJECTS) {
    if (o.kind === 'rug') continue;
    // depth by the FRONT footprint corner for floor objects so characters
    // behind a table are occluded by it and characters in front draw over it;
    // centre depth made walls/tables slice through NPCs (owner report)
    const wallDecor = o.tall && !o.solid;
    const depth = (wallDecor ? o.x + o.w / 2 + o.y + o.h / 2 : o.x + o.w + o.y + o.h)
      + (o.kind === 'chandelier' || o.kind === 'lamp' ? 6 : 0);
    // fade tall objects standing between camera and player
    const occludes = o.tall && (o.x + o.w / 2 + o.y + o.h / 2) > (opts.player.x + opts.player.y) &&
      Math.abs((o.x + o.w / 2) - opts.player.x) < 2.6 && Math.abs((o.y + o.h / 2) - opts.player.y) < 2.6;
    items.push({ depth, fn: () => {
      if (opts.selectedId && o.objectId === opts.selectedId) {
        const c = proj(v, o.x + o.w / 2, o.y + o.h / 2);
        ctx.save();
        ctx.strokeStyle = 'rgba(255,215,106,.95)';
        ctx.lineWidth = Math.max(2, 3 * v.zoom);
        ctx.setLineDash([8 * v.zoom, 6 * v.zoom]);
        ctx.lineDashOffset = -opts.time * 30;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 4 * v.zoom, (o.w * TW * 0.34 + 10) * v.zoom, (o.h * TH * 0.55 + 8) * v.zoom, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      currentObj = o; drawObjectCached(ctx, v, o, opts.time, occludes ? 0.32 : 1); currentObj = null;
    } });
  }
  for (const e of entities) {
    const p = proj(v, e.x, e.y);
    items.push({ depth: e.depth ?? (e.x + e.y), fn: () => e.draw(ctx, p.x, p.y, v.zoom) });
  }
  items.sort((a, b) => a.depth - b.depth);
  for (const it of items) it.fn();
  drawLighting(ctx, v, opts.time);
  drawWalls(ctx, v, true, opts.player, entities);
  flushLabels(ctx);
  // vignette
  const vg = ctx.createRadialGradient(v.w / 2, v.h / 2, Math.min(v.w, v.h) * 0.42, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, v.w, v.h);
}
