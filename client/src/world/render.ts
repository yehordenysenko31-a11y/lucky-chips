// Isometric 2.5D canvas renderer for Lucky Chips Grand Casino.
// Detailed procedural interiors: marble with veins, carpets, wood, felt,
// chandeliers, columns, night-city windows, neon, slot cabinets, tables.
import { ROOMS, OBJECTS, WALLS, DOORS, type WorldObject, type Room } from './map';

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
function label(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, color = '#f5e7c1') {
  ctx.font = `700 ${size}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  const w = ctx.measureText(text).width + 12;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - size * 0.85, w, size * 1.7, size * 0.6); ctx.fill();
  ctx.fillStyle = color; ctx.fillText(text, x, y + 1);
}

/* ---------------- floors ---------------- */
const FLOOR_COLORS: Record<Room['floor'], [string, string]> = {
  'marble': ['#ddd6c4', '#c9c0aa'],
  'black-marble': ['#1b1b22', '#121218'],
  'carpet-red': ['#5c1220', '#4d0e1a'],
  'carpet-green': ['#123528', '#0d2a20'],
  'carpet-purple': ['#2a1245', '#22103a'],
  'wood': ['#5a3d22', '#4c331c'],
};
export function drawFloors(ctx: CanvasRenderingContext2D, v: View) {
  // backdrop
  const bg = ctx.createRadialGradient(v.w / 2, v.h / 2, 80, v.w / 2, v.h / 2, Math.max(v.w, v.h));
  bg.addColorStop(0, '#17121f'); bg.addColorStop(1, '#07050c');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, v.w, v.h);
  for (const r of ROOMS) {
    const [c1, c2] = FLOOR_COLORS[r.floor];
    for (let ty = r.y; ty < r.y + r.h; ty++)
      for (let tx = r.x; tx < r.x + r.w; tx++) {
        const p = proj(v, tx + 0.5, ty + 0.5);
        if (p.x < -90 || p.y < -70 || p.x > v.w + 90 || p.y > v.h + 70) continue;
        diamond(ctx, v, tx, ty, 1, 1, (tx + ty) % 2 ? c1 : c2);
        if (r.floor.includes('marble')) {
          // veins + sheen
          ctx.strokeStyle = r.floor === 'black-marble' ? 'rgba(212,175,55,.20)' : 'rgba(120,110,90,.35)';
          ctx.lineWidth = 1;
          const s = tx * 31 + ty * 57;
          ctx.beginPath();
          const a = proj(v, tx + rnd(s), ty + rnd(s + 1));
          const b = proj(v, tx + rnd(s + 2), ty + rnd(s + 3));
          ctx.moveTo(a.x, a.y);
          ctx.quadraticCurveTo((a.x + b.x) / 2 + (rnd(s + 4) - 0.5) * 18 * v.zoom, (a.y + b.y) / 2, b.x, b.y);
          ctx.stroke();
          if ((tx * 7 + ty * 13) % 9 === 0) {
            const g = proj(v, tx + 0.5, ty + 0.5);
            ellipse(ctx, g.x, g.y, 16 * v.zoom, 6 * v.zoom, 'rgba(255,240,200,.07)');
          }
        } else if (r.floor === 'wood') {
          ctx.strokeStyle = 'rgba(30,18,8,.5)'; ctx.lineWidth = 1;
          const a = proj(v, tx, ty + 0.5), b = proj(v, tx + 1, ty + 0.5);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        } else {
          // carpet motif dots
          if ((tx + ty) % 2 === 0) {
            const g = proj(v, tx + 0.5, ty + 0.5);
            ctx.fillStyle = 'rgba(212,175,55,.16)';
            ctx.beginPath(); ctx.arc(g.x, g.y, 2.2 * v.zoom, 0, Math.PI * 2); ctx.fill();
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
  }
}

/* ---------------- walls ---------------- */
export function drawWalls(ctx: CanvasRenderingContext2D, v: View, front: boolean, player: { x: number; y: number }) {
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
        const height = e.back ? 2.9 : 0.55;
        const nearPlayer = !e.back && Math.abs(player.x - (px + 0.5)) < 3 && Math.abs(player.y - (py + 0.5)) < 3;
        ctx.save();
        if (nearPlayer) ctx.globalAlpha = 0.35;
        box(ctx, v, px, py, horiz ? 1 : 0.45, horiz ? 0.45 : 1, height,
          shade(r.wall, 1.35), shade(r.wall, 0.92), shade(r.wall, 0.72));
        if (e.back) {
          // wainscot + gold trim + sconce glow every 4 tiles
          const a = proj(v, px, py + (horiz ? 0.45 : 0), 0.9);
          const b = proj(v, px + (horiz ? 1 : 0), py + (horiz ? 0.45 : 1), 0.9);
          ctx.strokeStyle = 'rgba(212,175,55,.65)'; ctx.lineWidth = Math.max(1, 1.6 * v.zoom);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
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
function chairs(ctx: CanvasRenderingContext2D, v: View, o: WorldObject, n: number, color = '#4a2c17') {
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0.5 : i / (n - 1);
    const x = o.x + 0.5 + f * (o.w - 1), y = o.y + o.h + 0.55;
    const p = proj(v, x, y);
    ellipse(ctx, p.x, p.y, 11 * v.zoom, 5.5 * v.zoom, 'rgba(0,0,0,.3)');
    box(ctx, v, x - 0.32, y - 0.32, 0.64, 0.64, 0.52, shade(color, 1.15), shade(color, 0.8), shade(color, 0.62));
    const b = proj(v, x, y + 0.34, 0.95);
    ctx.fillStyle = shade(color, 0.9);
    ctx.beginPath(); ctx.roundRect(b.x - 10 * v.zoom, b.y - 16 * v.zoom, 20 * v.zoom, 20 * v.zoom, 6 * v.zoom); ctx.fill();
    ctx.strokeStyle = 'rgba(212,175,55,.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(b.x - 10 * v.zoom, b.y - 16 * v.zoom, 20 * v.zoom, 20 * v.zoom, 6 * v.zoom); ctx.stroke();
  }
}
function gameTable(ctx: CanvasRenderingContext2D, v: View, o: WorldObject, time: number) {
  shadow(ctx, v, o);
  const felt = o.c1 ?? '#0d5c3a';
  // pedestal + rim
  box(ctx, v, o.x + 0.5, o.y + 0.5, o.w - 1, o.h - 1, 0.62, '#2c1a0e', '#1d1108', '#170d06');
  const c = proj(v, o.x + o.w / 2, o.y + o.h / 2, 0.78);
  const rx = o.w * TW * 0.30 * v.zoom, ry = o.h * TH * 0.52 * v.zoom;
  ellipse(ctx, c.x, c.y + 7 * v.zoom, rx, ry, '#3a2412');
  ellipse(ctx, c.x, c.y + 3 * v.zoom, rx, ry, '#5a3a1c');
  const grad = ctx.createRadialGradient(c.x - rx * 0.3, c.y - ry * 0.4, 6, c.x, c.y, rx);
  grad.addColorStop(0, shade(felt, 1.35)); grad.addColorStop(1, shade(felt, 0.72));
  ellipse(ctx, c.x, c.y, rx * 0.92, ry * 0.90, grad as any);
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
    case 'sofa': case 'armchair': {
      shadow(ctx, v, o);
      const col = o.c1 ?? '#5c1220';
      box(ctx, v, o.x, o.y, o.w, o.h, 0.55, shade(col, 1.12), shade(col, 0.8), shade(col, 0.62));
      box(ctx, v, o.x, o.y + o.h - 0.42, o.w, 0.42, 1.05, shade(col, 1.05), shade(col, 0.85), shade(col, 0.66));
      box(ctx, v, o.x, o.y, 0.42, o.h, 0.85, shade(col, 1.0), shade(col, 0.78), shade(col, 0.6));
      box(ctx, v, o.x + o.w - 0.42, o.y, 0.42, o.h, 0.85, shade(col, 1.0), shade(col, 0.78), shade(col, 0.6));
      const n = Math.max(1, Math.round(o.w / 1.4));
      for (let i = 0; i < n; i++) {
        const p = proj(v, o.x + (i + 0.5) * (o.w / n), o.y + o.h / 2 - 0.1, 0.58);
        ellipse(ctx, p.x, p.y, o.w / n * 15 * z, 9 * z, shade(col, 1.28));
        ctx.strokeStyle = 'rgba(212,175,55,.45)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, o.w / n * 15 * z, 9 * z, 0, 0, Math.PI * 2); ctx.stroke();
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
      const base = o.c1 ?? '#d8d0bc';
      box(ctx, v, o.x - 0.08, o.y - 0.08, o.w + 0.16, o.h + 0.16, 0.3, shade(base, 1.05), shade(base, 0.8), shade(base, 0.65));
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      const wpx = o.w * TW * 0.30 * z, hpx = 2.9 * TH * z;
      const g = ctx.createLinearGradient(p.x - wpx, 0, p.x + wpx, 0);
      g.addColorStop(0, shade(base, 0.55)); g.addColorStop(0.4, shade(base, 1.12));
      g.addColorStop(0.75, shade(base, 0.85)); g.addColorStop(1, shade(base, 0.45));
      ctx.fillStyle = g;
      ctx.fillRect(p.x - wpx, p.y - hpx, wpx * 2, hpx - 8 * z);
      ctx.strokeStyle = 'rgba(90,80,60,.5)'; ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath(); ctx.moveTo(p.x + i * wpx * 0.36, p.y - hpx + 8 * z);
        ctx.lineTo(p.x + i * wpx * 0.36, p.y - 10 * z); ctx.stroke();
      }
      ctx.fillStyle = '#d4af37';
      ctx.fillRect(p.x - wpx * 1.18, p.y - hpx - 6 * z, wpx * 2.36, 8 * z);
      ctx.fillRect(p.x - wpx * 1.18, p.y - 16 * z, wpx * 2.36, 7 * z);
      break;
    }
    case 'fountain': {
      shadow(ctx, v, o);
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2);
      ellipse(ctx, p.x, p.y, o.w * 17 * z, o.h * 8.5 * z, '#8f8878');
      ellipse(ctx, p.x, p.y - 8 * z, o.w * 17 * z, o.h * 8.5 * z, '#cfc7b2');
      const wg = ctx.createRadialGradient(p.x, p.y - 10 * z, 6, p.x, p.y - 10 * z, o.w * 15 * z);
      wg.addColorStop(0, '#7dd3fc'); wg.addColorStop(1, '#155e8a');
      ellipse(ctx, p.x, p.y - 10 * z, o.w * 15 * z, o.h * 7.4 * z, wg as any);
      for (let i = 0; i < 3; i++) {
        const r = ((time * 0.35 + i / 3) % 1);
        ctx.strokeStyle = `rgba(190,235,255,${0.55 * (1 - r)})`; ctx.lineWidth = 1.6 * z;
        ctx.beginPath(); ctx.ellipse(p.x, p.y - 10 * z, o.w * 15 * r * z, o.h * 7.4 * r * z, 0, 0, Math.PI * 2); ctx.stroke();
      }
      // central tier + jets
      ctx.fillStyle = '#e6dfca';
      ctx.fillRect(p.x - 5 * z, p.y - 74 * z, 10 * z, 62 * z);
      ellipse(ctx, p.x, p.y - 74 * z, 30 * z, 13 * z, '#cfc7b2');
      ellipse(ctx, p.x, p.y - 78 * z, 26 * z, 11 * z, '#7dd3fc');
      ellipse(ctx, p.x, p.y - 96 * z, 7 * z, 7 * z, '#d4af37');
      ctx.strokeStyle = 'rgba(190,235,255,.75)'; ctx.lineWidth = 2 * z; ctx.lineCap = 'round';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ex = p.x + Math.cos(a) * o.w * 13.5 * z, ey = p.y - 10 * z + Math.sin(a) * o.h * 6.4 * z;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 92 * z);
        ctx.quadraticCurveTo((p.x + ex) / 2, p.y - 118 * z, ex, ey);
        ctx.stroke();
      }
      break;
    }
    case 'chandelier': {
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 3.1);
      const glow = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, 120 * z);
      glow.addColorStop(0, 'rgba(255,222,150,.34)'); glow.addColorStop(1, 'rgba(255,222,150,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, 120 * z, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(212,175,55,.8)'; ctx.lineWidth = 2 * z;
      ctx.beginPath(); ctx.moveTo(p.x, p.y - 64 * z); ctx.lineTo(p.x, p.y - 8 * z); ctx.stroke();
      for (const [ry, rr, n] of [[0, 52, 12], [-26, 34, 8], [-46, 18, 6]] as const) {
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
        ctx.fillStyle = '#2c2c34'; ctx.fillRect(p.x - 2.4 * z, p.y - 26 * z, 4.8 * z, 26 * z);
        ellipse(ctx, p.x, p.y, 14 * z, 6 * z, '#1c1c22');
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
          ctx.fillStyle = ['#d4af37', '#e8e4da', '#c04a7a', '#7dd3fc', '#1d7a44'][(i + s * 2) % 5];
          ctx.beginPath(); ctx.roundRect(px - 7 * z, py - 20 * z, 14 * z, 20 * z, 3 * z); ctx.fill();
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
        ctx.fillText(o.label ?? '', (a.x + b.x) / 2, (a.y + b.y) / 2 - hpx * 0.52);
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
      box(ctx, v, o.x, o.y, o.w, o.h, 1.0, '#5a3a1c', '#3a2412', '#2c1a0e');
      box(ctx, v, o.x - 0.15, o.y - 0.15, o.w + 0.3, o.h + 0.3, 1.12, '#e8e0cc', '#c9bfa4', '#a89a7c');
      const p = proj(v, o.x + o.w / 2, o.y + o.h / 2, 1.14);
      ellipse(ctx, p.x, p.y - 8 * z, 9 * z, 6 * z, '#d4af37');
      ctx.fillStyle = '#2c1a0e'; ctx.font = `800 ${11 * z}px Georgia, serif`; ctx.textAlign = 'center';
      if (o.label && z > 0.5) label(ctx, p.x, p.y - 34 * z, o.label, Math.max(10, 12 * z));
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
    default: break;
  }
  ctx.restore();
}

export interface SceneEntity {
  x: number; y: number; depth?: number;
  draw: (ctx: CanvasRenderingContext2D, sx: number, sy: number, zoom: number) => void;
}

/** Full scene: floors, back walls, depth-sorted objects+entities, front walls. */
export function drawScene(ctx: CanvasRenderingContext2D, v: View, entities: SceneEntity[],
  opts: { time: number; player: { x: number; y: number }; route?: { x: number; y: number }[] }) {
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
    const depth = o.x + o.w / 2 + o.y + o.h / 2 + (o.kind === 'chandelier' || o.kind === 'lamp' ? 6 : 0);
    // fade tall objects standing between camera and player
    const occludes = o.tall && (o.x + o.w / 2 + o.y + o.h / 2) > (opts.player.x + opts.player.y) &&
      Math.abs((o.x + o.w / 2) - opts.player.x) < 2.6 && Math.abs((o.y + o.h / 2) - opts.player.y) < 2.6;
    items.push({ depth, fn: () => drawObject(ctx, v, o, opts.time, occludes ? 0.32 : 1) });
  }
  for (const e of entities) {
    const p = proj(v, e.x, e.y);
    items.push({ depth: e.depth ?? (e.x + e.y), fn: () => e.draw(ctx, p.x, p.y, v.zoom) });
  }
  items.sort((a, b) => a.depth - b.depth);
  for (const it of items) it.fn();
  drawWalls(ctx, v, true, opts.player);
  // vignette
  const vg = ctx.createRadialGradient(v.w / 2, v.h / 2, Math.min(v.w, v.h) * 0.42, v.w / 2, v.h / 2, Math.max(v.w, v.h) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.42)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, v.w, v.h);
}
