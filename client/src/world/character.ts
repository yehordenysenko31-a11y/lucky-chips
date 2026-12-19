// Lucky Chips 10.1 — world character renderer.
//
// The person is a proper graphic asset, not a stack of primitives: every
// (appearance + equipped + direction + walk frame) combination is painted
// once with detailed bezier contours (body, layered clothing, face, hair)
// and gradient shading into an offscreen sprite, cached in an LRU atlas.
// Per frame the world only blits the sprite and paints a soft contact
// shadow, so 30+ characters on screen cost almost nothing.
//
// Directions (pose.dir): legacy 0=back, 1=right, 2=front, 3=left, plus
// diagonals 4=front-right, 5=front-left, 6=back-right, 7=back-left.
// Use dirFromVector() to get an 8-way direction from a movement vector.
import { SKIN_TONES, DEFAULT_APPEARANCE } from '../Character';

export interface CharPose {
  dir: number;      // 0..7, see header
  moving: boolean;
  phase: number;    // walk cycle phase, radians, advances with distance
  sitting?: boolean;
}

/** 8-way direction from a world/screen movement vector (y down = front). */
export function dirFromVector(dx: number, dy: number): number {
  if (!dx && !dy) return 2;
  const a = Math.atan2(dy, dx); // 0 = right, PI/2 = front(down)
  const oct = Math.round(a / (Math.PI / 4));
  return [1, 4, 2, 5, 3, 7, 0, 6][((oct % 8) + 8) % 8];
}

// ---------------------------------------------------------------- colours
type RGB = [number, number, number];
function parse(hex: string): RGB {
  const rgb = /^rgba?\((\d+),(\d+),(\d+)/.exec(hex ?? '');
  if (rgb) return [+rgb[1], +rgb[2], +rgb[3]];
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return [136, 136, 136];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
function shade(hex: string, f: number, a = 1): string {
  const c = parse(hex);
  return css([Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)], a);
}
function mix(h1: string, h2: string, t: number, a = 1): string {
  const c1 = parse(h1), c2 = parse(h2);
  return css([c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t], a);
}
/** Horizontal cloth gradient: shadow -> lit -> shadow, light from upper-left. */
function clothGrad(ctx: CanvasRenderingContext2D, x0: number, x1: number, base: string) {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, shade(base, 0.58));
  g.addColorStop(0.32, shade(base, 1.12));
  g.addColorStop(0.62, shade(base, 0.94));
  g.addColorStop(1, shade(base, 0.52));
  return g;
}

// ------------------------------------------------------------------- look
interface Visual { c1: string; c2: string; icon?: string; variant?: string }
function visualOf(equipped: any, slot: string): Visual | null {
  const v = equipped?.[slot];
  if (!v || typeof v === 'string') return null;
  const vis = v.visual ?? v;
  return vis && vis.c1 ? vis : null;
}

const OUTFIT_COLORS: Record<string, [string, string]> = {
  tuxedo: ['#14141c', '#e8e4da'], tuxedo_gold: ['#1a1408', '#ffd76a'],
  suit: ['#1d2733', '#d4af37'], suit_white: ['#e9e2cf', '#b8860b'],
  blazer: ['#2b3a55', '#c9a44a'], dress_elegant: ['#5c1220', '#ffd76a'],
  dress_couture: ['#3d0a4a', '#e879f9'], dress_casual: ['#7f5539', '#ddb892'],
  vip_black_gold: ['#0a0a0e', '#d4af37'], hoodie: ['#31572c', '#90a955'],
  shirt: ['#e8e4da', '#8c2f39'], shirt_casual: ['#b8c4ce', '#5b7a99'],
};

type Garment = 'suit' | 'dress' | 'hoodie' | 'shirt';
interface Look {
  f: boolean;
  skinHi: string; skin: string; skinSh: string;
  hair: string; hairStyle: number; eye: string; eyeShape: number;
  brows: number; nose: number; lips: number; lipColor: string;
  beard: number; mustache: boolean; freckles: boolean;
  body: number; bust: number; muscle: number; makeup: number;
  cheekbones: number; jaw: number; lashes: number; faceShape: number;
  tattoo: number;
  garment: Garment; cloth: string; accent: string; pants: string;
  shoe: string; shoeAccent: string; sneaker: boolean;
  hat: Visual | null; glasses: boolean; bag: Visual | null;
  watch: boolean; jewelry: boolean;
}

function normalizeLook(appearance: any, equipped: any): Look {
  const a: any = { ...DEFAULT_APPEARANCE, ...(appearance ?? {}) };
  const f = a.gender === 'f';
  const [skinHi, skin, skinSh] =
    SKIN_TONES[Math.max(0, Math.min(9, Math.round(a.skin) || 0))];
  const clothV = visualOf(equipped, 'clothing') ?? visualOf(equipped, 'top')
    ?? visualOf(equipped, 'dress') ?? visualOf(equipped, 'outfit');
  const outfitKey = String(a.outfit ?? '');
  const outfit = OUTFIT_COLORS[outfitKey];
  const tag = `${outfitKey} ${clothV?.variant ?? ''} ${clothV?.icon ?? ''}`.toLowerCase();
  const garment: Garment =
    /dress|gown/.test(tag) || (f && !/hoodie|shirt|suit|tuxedo|blazer/.test(tag)) ? 'dress'
    : /hoodie|sweat/.test(tag) ? 'hoodie'
    : /shirt|tee|polo/.test(tag) ? 'shirt' : 'suit';
  const cloth = clothV?.c1 ?? outfit?.[0] ?? (f ? '#5c1220' : '#24344d');
  const pantsV = visualOf(equipped, 'pants') ?? visualOf(equipped, 'bottom');
  const shoesV = visualOf(equipped, 'shoes');
  const shoeTag = `${shoesV?.variant ?? ''} ${shoesV?.icon ?? ''}`.toLowerCase();
  return {
    f, skinHi, skin, skinSh,
    hair: a.hairColor || '#3a2a1a', hairStyle: a.hairStyle ?? 1,
    eye: a.eyeColor || '#4a2f1d', eyeShape: a.eyeShape ?? 0,
    brows: a.brows ?? 0, nose: a.nose ?? 1, lips: a.lips ?? 1,
    lipColor: a.lipColor || '', beard: f ? 0 : (a.beard ?? 0),
    mustache: !f && !!a.mustache, freckles: !!a.freckles,
    body: Math.max(0, Math.min(7, a.body ?? 4)),
    bust: a.bust ?? 1, muscle: a.muscle ?? 1, makeup: a.makeup ?? 0,
    cheekbones: a.cheekbones ?? 1, jaw: a.jaw ?? 1, lashes: a.lashes ?? 0,
    faceShape: a.faceShape ?? 0, tattoo: a.tattoo ?? 0,
    garment, cloth,
    accent: clothV?.c2 ?? outfit?.[1] ?? '#d4af37',
    pants: pantsV?.c1 ?? shade(cloth, 0.5),
    shoe: shoesV?.c1 ?? '#1a120a', shoeAccent: shoesV?.c2 ?? '#d4af37',
    sneaker: /sneak|sport|trainer|runner/.test(shoeTag),
    hat: visualOf(equipped, 'hat'),
    glasses: !!visualOf(equipped, 'glasses'),
    bag: visualOf(equipped, 'bag'),
    watch: !!visualOf(equipped, 'watch'),
    jewelry: !!visualOf(equipped, 'jewelry') || !!visualOf(equipped, 'necklace')
      || !!visualOf(equipped, 'accessory'),
  };
}

// ------------------------------------------------------------- path tools
type Pt = { x: number; y: number };
const pt = (x: number, y: number): Pt => ({ x, y });

/** Smooth closed path through points (Catmull-Rom -> bezier). */
function smoothPath(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  const n = pts.length;
  ctx.beginPath();
  ctx.moveTo((pts[0].x + pts[n - 1].x) / 2, (pts[0].y + pts[n - 1].y) / 2);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
  }
  ctx.closePath();
}

/**
 * Tapered limb as a filled contour through joint points with a radius at
 * each joint — a thigh/shin or upper-arm/forearm with real volume, shaded
 * across its width. Returns nothing; caller sets fill via `fill`.
 */
function limb(ctx: CanvasRenderingContext2D, joints: Pt[], radii: number[], fill: string | CanvasGradient) {
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i < joints.length; i++) {
    const p = joints[i];
    const prev = joints[Math.max(0, i - 1)], next = joints[Math.min(joints.length - 1, i + 1)];
    let dx = next.x - prev.x, dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    left.push(pt(p.x - dy * radii[i], p.y + dx * radii[i]));
    right.push(pt(p.x + dy * radii[i], p.y - dx * radii[i]));
  }
  ctx.fillStyle = fill;
  smoothPath(ctx, [...left, ...right.reverse()]);
  ctx.fill();
}

/** Thin curved detail line (fold, strand, seam). */
function curve(ctx: CanvasRenderingContext2D, pts: Pt[], color: string, w: number) {
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  ctx.stroke();
}

// ---------------------------------------------------------- sprite paint
const SPR_W = 200, SPR_H = 264, SPR_FEET_X = 100, SPR_FEET_Y = 258, S = 240;
const DIR_VEC: [number, number][] = [
  [0, -1], [1, 0], [0, 1], [-1, 0],
  [0.72, 0.72], [-0.72, 0.72], [0.72, -0.72], [-0.72, -0.72],
];

interface Frame { phase: number; moving: boolean; sitting: boolean }

function paintSprite(look: Look, dir: number, fr: Frame): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = SPR_W; cv.height = SPR_H;
  const ctx = cv.getContext('2d')!;
  ctx.translate(SPR_FEET_X, SPR_FEET_Y);
  const [fx, fy] = DIR_VEC[((dir % 8) + 8) % 8];
  const ax = Math.abs(fx);                    // 0 front/back .. 1 profile
  const front = Math.max(0, fy), back = Math.max(0, -fy);
  if (fx < 0) ctx.scale(-1, 1);               // paint facing +x
  const P = new Painter(ctx, look, ax, front, back, fr);
  P.paint();
  return cv;
}

class Painter {
  private bf: number;        // body bulk factor
  private shW: number; private waistW: number; private hipW: number;
  private wf: number;        // width factor in profile
  private sway: number;      // torso lateral sway while walking
  private lean: number;
  constructor(
    private ctx: CanvasRenderingContext2D,
    private L: Look,
    private ax: number, private front: number, private back: number,
    private fr: Frame,
  ) {
    // 10.2 body types: body 0 slim .. 7 large; muscle/bust shape shoulders/chest
    this.bf = 0.90 + L.body * 0.056;
    this.shW = (L.f ? 0.126 + L.muscle * 0.004 : 0.156 + L.muscle * 0.009) * S * this.bf;
    this.waistW = (L.f ? 0.080 : 0.106) * S * this.bf;
    this.hipW = (L.f ? 0.118 + L.bust * 0.002 : 0.102) * S * this.bf;
    this.wf = 1 - 0.40 * ax;
    this.sway = fr.moving ? Math.sin(fr.phase) * S * 0.008 * (1 - ax) : 0;
    this.lean = fr.moving ? S * 0.012 * ax : 0;
  }
  private Y(h: number) { return -h * S; }

  paint() {
    const { ctx, L } = this;
    const sit = this.fr.sitting;
    // long hair behind the body
    if (this.hairFamily() === 'long' || this.hairFamily() === 'braids') this.hairBack();
    // far limbs first in profile / three-quarter
    const order: ('far' | 'near')[] = this.ax > 0.25 ? ['far', 'near'] : ['far', 'near'];
    this.leg(order[0] === 'far' ? -1 : 1, true);
    this.arm(-1, true);
    this.torso();
    this.leg(1, false);
    if (L.garment === 'dress' && !sit) this.skirt();
    this.arm(1, false);
    if (L.bag) this.bag();
    this.head();
    void ctx;
  }

  // -------------------------------------------------------------- legs
  private leg(side: number, far: boolean) {
    const { ctx, L, fr } = this;
    const ph = fr.phase + (side > 0 ? 0 : Math.PI);
    const hipY = fr.sitting ? this.Y(0.315) : this.Y(0.515);
    const hipX = this.sway + side * this.hipW * 0.52 * this.wf
      + (this.ax > 0.25 ? (far ? -S * 0.016 : S * 0.010) : 0);
    let knee: Pt, ankle: Pt;
    if (fr.sitting) {
      const fwd = S * (0.10 + 0.13 * this.ax);
      knee = pt(hipX + side * S * 0.030 * (1 - this.ax) + fwd * this.ax + S * 0.02, hipY + S * 0.015);
      ankle = pt(knee.x - S * 0.012, -S * 0.045);
    } else if (fr.moving) {
      const stride = S * (0.042 + 0.088 * this.ax);
      const swing = Math.sin(ph);
      const lift = Math.max(0, Math.cos(ph)) * S * 0.045;
      ankle = pt(hipX + swing * stride + side * S * 0.006, -S * 0.045 - lift);
      const bend = S * (0.018 + 0.075 * Math.max(0, Math.cos(ph))) * (0.35 + 0.65 * this.ax);
      knee = pt((hipX + ankle.x) / 2 + bend + side * S * 0.008 * (1 - this.ax),
        (hipY + ankle.y) / 2 + S * 0.012);
    } else {
      ankle = pt(hipX + side * S * 0.014, -S * 0.045);
      knee = pt(hipX + side * S * 0.006 + S * 0.006 * this.ax, this.Y(0.285));
    }
    const hip = pt(hipX, hipY);
    const thighR = S * (L.f ? 0.049 : 0.053) * this.bf;
    const shinR = S * 0.034 * this.bf;
    const dress = L.garment === 'dress';
    const legFill = dress
      ? clothGrad(ctx, hipX - thighR, hipX + thighR, L.skin)
      : clothGrad(ctx, hipX - thighR, hipX + thighR, far ? shade(L.pants, 0.82) : L.pants);
    limb(ctx, [hip, knee, ankle], [thighR, shinR * 1.25, shinR * 0.72], legFill);
    if (!dress) {
      // trouser crease + cuff shadow
      curve(ctx, [pt(hip.x + S * 0.004, hip.y + S * 0.03), pt(knee.x + S * 0.004, knee.y),
        pt(ankle.x + S * 0.002, ankle.y - S * 0.02)], shade(L.pants, 1.35, 0.5), S * 0.006);
      ctx.fillStyle = shade(L.pants, 0.55, 0.85);
      ctx.beginPath();
      ctx.ellipse(ankle.x, ankle.y - S * 0.012, shinR * 0.85, S * 0.012, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    this.shoe(ankle, far);
  }

  private shoe(ankle: Pt, far: boolean) {
    const { ctx, L } = this;
    const heel = L.f && L.garment === 'dress' && !L.sneaker;
    const toe = S * (0.034 + 0.058 * this.ax);       // toe reach toward facing
    const wid = S * (0.041 - 0.011 * this.ax);
    const base = far ? shade(L.shoe, 0.8) : L.shoe;
    const g = ctx.createLinearGradient(0, ankle.y - S * 0.05, 0, 0);
    g.addColorStop(0, shade(base, 1.5)); g.addColorStop(0.55, base); g.addColorStop(1, shade(base, 0.5));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(ankle.x - wid * 0.72, ankle.y + S * 0.004);
    ctx.bezierCurveTo(ankle.x - wid * 0.8, ankle.y - S * 0.038, ankle.x - wid * 0.25, ankle.y - S * 0.048,
      ankle.x + wid * 0.18, ankle.y - S * 0.040);
    ctx.bezierCurveTo(ankle.x + toe * 0.75, ankle.y - S * 0.030, ankle.x + toe, ankle.y - S * 0.016,
      ankle.x + toe, ankle.y - S * 0.004);
    ctx.quadraticCurveTo(ankle.x + toe * 0.4, ankle.y + S * 0.006, ankle.x - wid * 0.4, ankle.y + S * 0.006);
    ctx.closePath(); ctx.fill();
    // sole
    ctx.fillStyle = L.sneaker ? '#f2ede2' : shade(base, 0.38);
    ctx.beginPath();
    ctx.ellipse(ankle.x + toe * 0.18, ankle.y + S * 0.007, wid * 0.78 + toe * 0.34, S * 0.009, 0, 0, Math.PI * 2);
    ctx.fill();
    if (heel) {
      ctx.fillStyle = shade(base, 0.6);
      ctx.beginPath();
      ctx.moveTo(ankle.x - wid * 0.72, ankle.y);
      ctx.lineTo(ankle.x - wid * 0.30, ankle.y);
      ctx.lineTo(ankle.x - wid * 0.42, ankle.y + S * 0.038);
      ctx.lineTo(ankle.x - wid * 0.66, ankle.y + S * 0.038);
      ctx.closePath(); ctx.fill();
    }
    if (L.sneaker) {
      curve(ctx, [pt(ankle.x - wid * 0.2, ankle.y - S * 0.034), pt(ankle.x + toe * 0.35, ankle.y - S * 0.020)],
        L.shoeAccent, S * 0.010);
      curve(ctx, [pt(ankle.x - wid * 0.05, ankle.y - S * 0.040), pt(ankle.x + toe * 0.45, ankle.y - S * 0.026)],
        '#ffffff', S * 0.006);
    } else {
      // polished highlight
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      ctx.beginPath();
      ctx.ellipse(ankle.x + toe * 0.42, ankle.y - S * 0.026, S * 0.016, S * 0.006, -0.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // -------------------------------------------------------------- arms
  private arm(side: number, far: boolean) {
    const { ctx, L, fr } = this;
    const ph = fr.phase + (side > 0 ? Math.PI : 0);   // arms oppose legs
    const shY = this.Y(fr.sitting ? 0.652 : 0.812);
    const shX = this.sway + this.lean + side * this.shW * 0.94 * this.wf
      + (this.ax > 0.25 ? (far ? -S * 0.020 : S * 0.012) : 0);
    const swing = fr.moving ? Math.sin(ph) * S * (0.020 + 0.075 * this.ax) : 0;
    const wrist = fr.sitting
      ? pt(shX + side * S * 0.035 + S * 0.05 * this.ax, this.Y(0.40))
      : pt(shX + side * S * 0.030 + swing, this.Y(0.475) + (fr.moving ? Math.abs(Math.cos(ph)) * S * 0.008 : 0));
    const elbow = pt(
      (shX + wrist.x) / 2 + side * S * 0.022 - swing * 0.25 - S * 0.014 * this.ax,
      (shY + wrist.y) / 2 + S * 0.010);
    const shoulder = pt(shX, shY + S * 0.012);
    const upperR = S * (0.034 + L.muscle * 0.0055) * this.bf;
    const foreR = S * (0.026 + L.muscle * 0.003) * this.bf;
    const sleeved = L.garment === 'suit' || L.garment === 'hoodie';
    const shortSleeve = L.garment === 'shirt';
    const clothBase = far ? shade(L.cloth, 0.8) : L.cloth;
    if (sleeved) {
      limb(ctx, [shoulder, elbow, wrist], [upperR, foreR * 1.12, foreR * 0.8],
        clothGrad(ctx, shX - upperR, shX + upperR, clothBase));
      // cuff + fold at elbow
      curve(ctx, [pt(wrist.x - S * 0.016, wrist.y - S * 0.030), pt(wrist.x + S * 0.016, wrist.y - S * 0.026)],
        '#f2ede2', S * 0.014);
      curve(ctx, [pt(elbow.x - S * 0.014, elbow.y), pt(elbow.x + S * 0.012, elbow.y + S * 0.014)],
        shade(L.cloth, 0.55, 0.6), S * 0.006);
    } else if (shortSleeve) {
      const mid = pt((shoulder.x + elbow.x) / 2, (shoulder.y + elbow.y) / 2);
      limb(ctx, [shoulder, mid], [upperR, upperR * 0.92],
        clothGrad(ctx, shX - upperR, shX + upperR, clothBase));
      limb(ctx, [mid, elbow, wrist], [upperR * 0.82, foreR * 1.05, foreR * 0.72],
        clothGrad(ctx, shX - upperR, shX + upperR, far ? shade(L.skin, 0.85) : L.skin));
    } else {
      limb(ctx, [shoulder, elbow, wrist], [upperR * 0.88, foreR, foreR * 0.7],
        clothGrad(ctx, shX - upperR, shX + upperR, far ? shade(L.skin, 0.85) : L.skin));
    }
    // tattoo sleeve / forearm ink
    const inkArm = L.tattoo === 9 || (side > 0 && (L.tattoo === 2 || L.tattoo === 6 || L.tattoo === 5));
    if (inkArm && !sleeved) {
      ctx.save();
      ctx.strokeStyle = 'rgba(28,38,58,.8)'; ctx.lineWidth = S * 0.007; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const t = 0.25 + i * 0.24;
        const cxp = elbow.x + (wrist.x - elbow.x) * t, cyp = elbow.y + (wrist.y - elbow.y) * t;
        ctx.beginPath();
        ctx.arc(cxp, cyp, foreR * (0.85 - i * 0.12), Math.PI * 0.15, Math.PI * 1.25);
        ctx.stroke();
      }
      curve(ctx, [pt(elbow.x, elbow.y + S * 0.01), pt(wrist.x, wrist.y - S * 0.02)],
        'rgba(28,38,58,.55)', S * 0.005);
      ctx.restore();
    }
    if (L.watch && side < 0) {
      ctx.fillStyle = '#2a2a32';
      ctx.beginPath(); ctx.ellipse(wrist.x, wrist.y - S * 0.018, S * 0.020, S * 0.013, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e8e4da';
      ctx.beginPath(); ctx.arc(wrist.x, wrist.y - S * 0.018, S * 0.010, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = S * 0.004;
      ctx.beginPath(); ctx.arc(wrist.x, wrist.y - S * 0.018, S * 0.0115, 0, Math.PI * 2); ctx.stroke();
    }
    this.hand(wrist, side);
  }

  private hand(wrist: Pt, side: number) {
    const { ctx, L } = this;
    const w = S * 0.026, len = S * 0.056;
    const g = ctx.createLinearGradient(wrist.x - w, 0, wrist.x + w, 0);
    g.addColorStop(0, L.skinSh); g.addColorStop(0.45, L.skinHi); g.addColorStop(1, L.skin);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(wrist.x - w * 0.8, wrist.y - S * 0.006);
    ctx.bezierCurveTo(wrist.x - w * 1.05, wrist.y + len * 0.45, wrist.x - w * 0.85, wrist.y + len * 0.92,
      wrist.x - w * 0.38, wrist.y + len);
    // finger scallops
    ctx.quadraticCurveTo(wrist.x - w * 0.18, wrist.y + len * 0.86, wrist.x + w * 0.02, wrist.y + len * 1.02);
    ctx.quadraticCurveTo(wrist.x + w * 0.24, wrist.y + len * 0.88, wrist.x + w * 0.46, wrist.y + len * 0.98);
    ctx.quadraticCurveTo(wrist.x + w * 0.68, wrist.y + len * 0.84, wrist.x + w * 0.86, wrist.y + len * 0.78);
    ctx.bezierCurveTo(wrist.x + w * 1.1, wrist.y + len * 0.4, wrist.x + w * 0.85, wrist.y + S * 0.002,
      wrist.x + w * 0.72, wrist.y - S * 0.008);
    ctx.closePath(); ctx.fill();
    // thumb
    ctx.beginPath();
    ctx.ellipse(wrist.x - side * w * 0.95, wrist.y + len * 0.42, w * 0.42, len * 0.30,
      side * 0.5, 0, Math.PI * 2);
    ctx.fill();
    curve(ctx, [pt(wrist.x - w * 0.2, wrist.y + len * 0.55), pt(wrist.x - w * 0.16, wrist.y + len * 0.92)],
      shade(L.skin, 0.72, 0.7), S * 0.004);
    curve(ctx, [pt(wrist.x + w * 0.28, wrist.y + len * 0.55), pt(wrist.x + w * 0.30, wrist.y + len * 0.9)],
      shade(L.skin, 0.72, 0.7), S * 0.004);
  }

  // ------------------------------------------------------------- torso
  private torso() {
    const { ctx, L, fr } = this;
    const sit = fr.sitting;
    const dy = sit ? S * 0.20 : 0;                    // seated: whole trunk lower
    const cx = this.sway + this.lean;
    const shY = this.Y(0.832) + dy, chestY = this.Y(0.722) + dy;
    const waistY = this.Y(0.605) + dy, hipY = this.Y(0.515) + dy * 0.92;
    const hemY = hipY + S * (L.garment === 'dress' ? 0.015 : 0.045);
    const sh = this.shW * this.wf, wa = this.waistW * this.wf, hp = this.hipW * this.wf;
    const bust = L.f ? S * (0.010 + L.bust * 0.009) * (0.4 + 0.6 * this.ax) : 0;
    const belly = S * Math.max(0, L.body - 4) * 0.006 * this.ax;
    // silhouette: shoulder -> chest -> waist -> hip -> hem, mirrored
    const right: Pt[] = [
      pt(cx + sh * 0.55, shY - S * 0.018),
      pt(cx + sh, shY + S * 0.020),
      pt(cx + sh * 0.94 + bust + belly * 0.4, chestY),
      pt(cx + wa, waistY),
      pt(cx + hp, hipY),
      pt(cx + hp * 0.96, hemY),
    ];
    const left = right.map(p => pt(cx - (p.x - cx) + (this.ax > 0.25 ? S * 0.012 : 0), p.y)).reverse();
    const grad = clothGrad(ctx, cx - sh, cx + sh, L.cloth);
    ctx.fillStyle = grad;
    smoothPath(ctx, [...right, ...left]);
    ctx.fill();
    // soft side shading + rim light
    ctx.save();
    smoothPath(ctx, [...right, ...left]); ctx.clip();
    const sh2 = ctx.createLinearGradient(cx - sh, 0, cx + sh, 0);
    sh2.addColorStop(0, 'rgba(0,0,0,.30)'); sh2.addColorStop(0.35, 'rgba(0,0,0,0)');
    sh2.addColorStop(0.78, 'rgba(255,255,255,.10)'); sh2.addColorStop(1, 'rgba(0,0,0,.34)');
    ctx.fillStyle = sh2;
    ctx.fillRect(cx - sh - 2, shY - S * 0.05, sh * 2 + 4, hemY - shY + S * 0.08);
    // cloth folds
    for (const fxo of [-0.55, -0.2, 0.28, 0.6]) {
      curve(ctx, [pt(cx + fxo * wa, waistY - S * 0.01), pt(cx + fxo * hp * 1.05, hipY + S * 0.02),
        pt(cx + fxo * hp, hemY)], shade(L.cloth, 0.5, 0.45), S * 0.006);
    }
    ctx.restore();

    if (L.garment === 'suit' && this.back < 0.5) this.jacketFront(cx, shY, chestY, waistY, sh, wa);
    if (L.garment === 'suit' && this.back >= 0.5) {
      curve(ctx, [pt(cx, shY + S * 0.01), pt(cx, hemY)], shade(L.cloth, 0.5, 0.7), S * 0.006);
      curve(ctx, [pt(cx, hemY - S * 0.07), pt(cx, hemY)], 'rgba(0,0,0,.5)', S * 0.009); // vent
    }
    if (L.garment === 'hoodie') {
      // hood behind neck, kangaroo pocket, drawstrings
      ctx.fillStyle = shade(L.cloth, 0.72);
      ctx.beginPath();
      ctx.ellipse(cx, shY + S * 0.005, sh * 0.52, S * 0.045, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      if (this.back < 0.5) {
        ctx.fillStyle = shade(L.cloth, 0.82);
        ctx.beginPath();
        ctx.moveTo(cx - wa * 0.62, waistY + S * 0.015);
        ctx.lineTo(cx + wa * 0.62, waistY + S * 0.015);
        ctx.lineTo(cx + wa * 0.45, hipY + S * 0.035);
        ctx.lineTo(cx - wa * 0.45, hipY + S * 0.035);
        ctx.closePath(); ctx.fill();
        curve(ctx, [pt(cx - S * 0.018, shY + S * 0.035), pt(cx - S * 0.022, chestY - S * 0.01)], L.accent, S * 0.008);
        curve(ctx, [pt(cx + S * 0.018, shY + S * 0.035), pt(cx + S * 0.022, chestY - S * 0.01)], L.accent, S * 0.008);
      }
    }
    if (L.garment === 'shirt' && this.back < 0.5) {
      // collar + button placket
      ctx.fillStyle = shade(L.cloth, 0.78);
      ctx.beginPath();
      ctx.moveTo(cx - sh * 0.34, shY - S * 0.012); ctx.lineTo(cx, shY + S * 0.045);
      ctx.lineTo(cx + sh * 0.34, shY - S * 0.012); ctx.lineTo(cx + sh * 0.20, shY - S * 0.030);
      ctx.lineTo(cx, shY + S * 0.012); ctx.lineTo(cx - sh * 0.20, shY - S * 0.030);
      ctx.closePath(); ctx.fill();
      curve(ctx, [pt(cx, shY + S * 0.045), pt(cx, hemY)], shade(L.cloth, 0.6, 0.8), S * 0.005);
      ctx.fillStyle = shade(L.cloth, 0.45);
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(cx, chestY + i * S * 0.052, S * 0.007, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (L.garment === 'dress' && this.back < 0.5) {
      // neckline, waist sash, pendant
      ctx.fillStyle = L.skin;
      ctx.beginPath();
      ctx.moveTo(cx - sh * 0.40, shY - S * 0.014);
      ctx.quadraticCurveTo(cx, shY + S * 0.075, cx + sh * 0.40, shY - S * 0.014);
      ctx.quadraticCurveTo(cx, shY + S * 0.018, cx - sh * 0.40, shY - S * 0.014);
      ctx.fill();
      ctx.fillStyle = L.accent;
      ctx.beginPath();
      ctx.ellipse(cx, waistY, wa * 1.02, S * 0.016, 0, 0, Math.PI * 2); ctx.fill();
      if (L.jewelry) {
        curve(ctx, [pt(cx - sh * 0.30, shY), pt(cx, shY + S * 0.055), pt(cx + sh * 0.30, shY)],
          '#d4af37', S * 0.005);
        ctx.fillStyle = '#ffd76a';
        ctx.beginPath(); ctx.arc(cx, shY + S * 0.060, S * 0.011, 0, Math.PI * 2); ctx.fill();
      }
      if (L.tattoo === 4 || L.tattoo === 7) {
        curve(ctx, [pt(cx - S * 0.03, shY + S * 0.02), pt(cx, shY + S * 0.045), pt(cx + S * 0.03, shY + S * 0.02)],
          'rgba(28,38,58,.75)', S * 0.006);
      }
    }
    if (L.garment !== 'dress') {
      // belt with buckle
      ctx.fillStyle = shade(L.pants, 0.42);
      ctx.beginPath();
      ctx.ellipse(cx, hipY - S * 0.004, hp * 0.99, S * 0.017, 0, 0, Math.PI * 2); ctx.fill();
      if (this.back < 0.5) {
        ctx.fillStyle = '#d4af37';
        const bx = cx + this.ax * hp * 0.55;
        ctx.beginPath(); ctx.roundRect(bx - S * 0.020, hipY - S * 0.020, S * 0.040, S * 0.032, S * 0.006); ctx.fill();
        ctx.fillStyle = shade(L.pants, 0.42);
        ctx.beginPath(); ctx.roundRect(bx - S * 0.012, hipY - S * 0.013, S * 0.024, S * 0.018, S * 0.004); ctx.fill();
      }
    }
  }

  private jacketFront(cx: number, shY: number, chestY: number, waistY: number, sh: number, wa: number) {
    const { ctx, L } = this;
    const open = sh * (0.30 - 0.16 * this.ax);
    const shift = this.ax * sh * 0.42;
    // shirt front
    const sg = ctx.createLinearGradient(cx - open, 0, cx + open, 0);
    sg.addColorStop(0, '#cfc8b8'); sg.addColorStop(0.5, '#f6f1e4'); sg.addColorStop(1, '#c4bca8');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(cx + shift - open, shY - S * 0.010);
    ctx.lineTo(cx + shift + open, shY - S * 0.010);
    ctx.lineTo(cx + shift + open * 0.35, waistY + S * 0.02);
    ctx.lineTo(cx + shift - open * 0.35, waistY + S * 0.02);
    ctx.closePath(); ctx.fill();
    // tie with knot
    ctx.fillStyle = L.accent;
    ctx.beginPath();
    ctx.moveTo(cx + shift - S * 0.016, shY + S * 0.004);
    ctx.lineTo(cx + shift + S * 0.016, shY + S * 0.004);
    ctx.lineTo(cx + shift + S * 0.010, shY + S * 0.040);
    ctx.lineTo(cx + shift - S * 0.010, shY + S * 0.040);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + shift - S * 0.011, shY + S * 0.040);
    ctx.lineTo(cx + shift + S * 0.011, shY + S * 0.040);
    ctx.lineTo(cx + shift + S * 0.017, chestY + S * 0.055);
    ctx.lineTo(cx + shift, chestY + S * 0.085);
    ctx.lineTo(cx + shift - S * 0.017, chestY + S * 0.055);
    ctx.closePath(); ctx.fill();
    curve(ctx, [pt(cx + shift - S * 0.012, chestY - S * 0.01), pt(cx + shift + S * 0.012, chestY + S * 0.02)],
      shade(L.accent, 0.6, 0.7), S * 0.005);
    // lapels
    for (const sgn of [-1, 1]) {
      if (this.ax > 0.75 && sgn < 0) continue;
      const lx = cx + shift + sgn * open;
      ctx.fillStyle = shade(L.cloth, sgn < 0 ? 0.82 : 1.22);
      ctx.beginPath();
      ctx.moveTo(lx, shY - S * 0.014);
      ctx.lineTo(cx + shift + sgn * sh * 0.52, shY + S * 0.030);
      ctx.lineTo(cx + shift + sgn * open * 0.55, chestY + S * 0.045);
      ctx.lineTo(cx + shift + sgn * open * 0.30, waistY + S * 0.02);
      ctx.closePath(); ctx.fill();
      curve(ctx, [pt(lx, shY - S * 0.01), pt(cx + shift + sgn * open * 0.55, chestY + S * 0.045)],
        shade(L.cloth, 1.5, 0.55), S * 0.005);
    }
    // collar wings
    ctx.fillStyle = '#f6f1e4';
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + shift + sgn * S * 0.014, shY - S * 0.016);
      ctx.lineTo(cx + shift + sgn * open * 1.05, shY - S * 0.008);
      ctx.lineTo(cx + shift + sgn * S * 0.020, shY + S * 0.030);
      ctx.closePath(); ctx.fill();
    }
    // buttons + pocket square
    ctx.fillStyle = shade(L.cloth, 0.4);
    for (const by of [waistY - S * 0.035, waistY + S * 0.022]) {
      ctx.beginPath(); ctx.arc(cx + shift + open * 0.42, by, S * 0.009, 0, Math.PI * 2); ctx.fill();
    }
    if (this.ax < 0.75) {
      ctx.fillStyle = L.accent;
      ctx.beginPath();
      ctx.moveTo(cx + shift - sh * 0.52, chestY - S * 0.018);
      ctx.lineTo(cx + shift - sh * 0.38, chestY - S * 0.042);
      ctx.lineTo(cx + shift - sh * 0.30, chestY - S * 0.014);
      ctx.closePath(); ctx.fill();
    }
    void wa;
  }

  private skirt() {
    const { ctx, L, fr } = this;
    const cx = this.sway + this.lean;
    const waistY = this.Y(0.605), hemY = this.Y(0.335);
    const wa = this.waistW * this.wf;
    const flare = this.hipW * (1.45 - 0.35 * this.ax);
    const swayHem = fr.moving ? Math.sin(fr.phase) * S * 0.012 : 0;
    const pts: Pt[] = [
      pt(cx - wa, waistY), pt(cx + wa, waistY),
      pt(cx + flare, hemY), pt(cx + flare * 0.45 + swayHem, hemY + S * 0.018),
      pt(cx + swayHem, hemY + S * 0.006), pt(cx - flare * 0.45 + swayHem, hemY + S * 0.018),
      pt(cx - flare, hemY),
    ];
    ctx.fillStyle = clothGrad(ctx, cx - flare, cx + flare, L.cloth);
    smoothPath(ctx, pts); ctx.fill();
    ctx.save(); smoothPath(ctx, pts); ctx.clip();
    for (let i = -3; i <= 3; i++) {
      const t = i / 3;
      curve(ctx, [pt(cx + t * wa * 0.8, waistY + S * 0.01),
        pt(cx + t * flare * 0.92 + swayHem * 0.6, (waistY + hemY) / 2),
        pt(cx + t * flare + swayHem, hemY + S * 0.012)],
        i % 2 ? shade(L.cloth, 0.5, 0.5) : shade(L.cloth, 1.45, 0.35), S * 0.009);
    }
    ctx.restore();
    curve(ctx, [pt(cx - flare, hemY), pt(cx + swayHem, hemY + S * 0.014), pt(cx + flare, hemY)],
      L.accent, S * 0.007);
  }

  private bag() {
    const { ctx, L } = this;
    const v = L.bag!;
    const cx = this.sway + this.lean;
    const hipY = this.Y(this.fr.sitting ? 0.34 : 0.52);
    const bx = cx + this.hipW * this.wf + S * 0.030;
    // strap across torso
    curve(ctx, [pt(cx - this.shW * this.wf * 0.7, this.Y(0.80)), pt(cx + S * 0.01, this.Y(0.66)),
      pt(bx, hipY - S * 0.02)], shade(v.c1, 0.55), S * 0.013);
    const g = clothGrad(ctx, bx - S * 0.05, bx + S * 0.05, v.c1);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(bx - S * 0.052, hipY - S * 0.035, S * 0.104, S * 0.115, S * 0.020);
    ctx.fill();
    ctx.fillStyle = shade(v.c1, 0.72);
    ctx.beginPath();
    ctx.roundRect(bx - S * 0.052, hipY - S * 0.035, S * 0.104, S * 0.045, S * 0.018);
    ctx.fill();
    ctx.fillStyle = v.c2 || '#d4af37';
    ctx.beginPath(); ctx.arc(bx, hipY + S * 0.012, S * 0.013, 0, Math.PI * 2); ctx.fill();
    curve(ctx, [pt(bx - S * 0.04, hipY + S * 0.055), pt(bx + S * 0.04, hipY + S * 0.055)],
      shade(v.c1, 1.4, 0.6), S * 0.005);
  }


  // -------------------------------------------------------------- head
  private headGeom() {
    const dy = this.fr.sitting ? S * 0.20 : 0;
    const cx = this.sway + this.lean + this.ax * S * 0.010;
    const eyeY = this.Y(0.918) + dy;
    const fwF = [1, 1.10, 1.05, 1.07, 1.02, 0.96, 1.12, 0.98, 1.04, 1.0, 1.08, 0.94][this.L.faceShape % 12] ?? 1;
    const hw = S * 0.067 * fwF * (1 - 0.17 * this.ax);   // half head width
    const crownY = this.Y(1.0) + dy, chinY = this.Y(0.842) + dy;
    return { cx, eyeY, hw, crownY, chinY, dy };
  }

  private head() {
    const { ctx, L } = this;
    const { cx, eyeY, hw, crownY, chinY, dy } = this.headGeom();
    const neckTop = chinY - S * 0.018, neckBot = this.Y(0.812) + dy + S * 0.02;
    // neck with jaw shadow
    const ng = ctx.createLinearGradient(cx - hw * 0.4, 0, cx + hw * 0.4, 0);
    ng.addColorStop(0, L.skinSh); ng.addColorStop(0.5, L.skin); ng.addColorStop(1, shade(L.skin, 0.78));
    ctx.fillStyle = ng;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.46, neckTop);
    ctx.lineTo(cx + hw * 0.46, neckTop);
    ctx.quadraticCurveTo(cx + hw * 0.50, neckBot, cx + hw * 0.85, neckBot + S * 0.012);
    ctx.lineTo(cx - hw * 0.85, neckBot + S * 0.012);
    ctx.quadraticCurveTo(cx - hw * 0.50, neckBot, cx - hw * 0.46, neckTop);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(L.skin, 0.62, 0.55);
    ctx.beginPath(); ctx.ellipse(cx, neckTop + S * 0.012, hw * 0.38, S * 0.014, 0, 0, Math.PI * 2); ctx.fill();
    if (L.tattoo === 1) {
      curve(ctx, [pt(cx - hw * 0.3, neckTop + S * 0.03), pt(cx, neckTop + S * 0.05), pt(cx + hw * 0.3, neckTop + S * 0.03)],
        'rgba(28,38,58,.8)', S * 0.007);
    }
    // ears (far ear hidden in profile)
    const earY = eyeY + S * 0.012;
    ctx.fillStyle = L.skin;
    if (this.ax < 0.8) {
      ctx.beginPath(); ctx.ellipse(cx - hw * 0.98, earY, hw * 0.20, S * 0.020, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(cx + hw * (this.ax > 0.5 ? 0.28 : 0.98), earY, hw * 0.20, S * 0.020, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = shade(L.skin, 0.75, 0.8);
    ctx.beginPath();
    ctx.ellipse(cx + hw * (this.ax > 0.5 ? 0.28 : 0.98), earY, hw * 0.10, S * 0.011, 0, 0, Math.PI * 2);
    ctx.fill();
    if (L.f && L.jewelry) {
      ctx.fillStyle = '#ffd76a';
      ctx.beginPath(); ctx.arc(cx + hw * (this.ax > 0.5 ? 0.28 : 0.98), earY + S * 0.024, S * 0.007, 0, Math.PI * 2); ctx.fill();
      if (this.ax < 0.8) {
        ctx.beginPath(); ctx.arc(cx - hw * 0.98, earY + S * 0.024, S * 0.007, 0, Math.PI * 2); ctx.fill();
      }
    }
    // face silhouette
    const jawF = [0.62, 0.74, 0.82, 0.48, 0.55, 0.60, 0.78, 0.58, 0.70, 0.64, 0.76, 0.52][L.faceShape % 12] ?? 0.62;
    const jawW = hw * (jawF + L.jaw * 0.07);
    const lead = this.ax * hw * 0.30;               // leading side reaches further
    const facePts: Pt[] = [
      pt(cx - hw * 0.72, crownY + S * 0.016),
      pt(cx, crownY),
      pt(cx + hw * 0.72 + lead * 0.4, crownY + S * 0.016),
      pt(cx + hw + lead, eyeY - S * 0.020),
      pt(cx + hw * 0.94 + lead, eyeY + S * 0.030),
      pt(cx + jawW + lead * 0.8, chinY - S * 0.030),
      pt(cx + jawW * 0.42 + lead * 0.5, chinY - S * 0.004),
      pt(cx + lead * 0.35, chinY),
      pt(cx - jawW * 0.42, chinY - S * 0.004),
      pt(cx - jawW, chinY - S * 0.030),
      pt(cx - hw * 0.94, eyeY + S * 0.030),
      pt(cx - hw, eyeY - S * 0.020),
    ];
    const fg = ctx.createRadialGradient(cx - hw * 0.45, eyeY - S * 0.05, hw * 0.3, cx, eyeY, hw * 2.1);
    fg.addColorStop(0, L.skinHi); fg.addColorStop(0.55, L.skin); fg.addColorStop(1, L.skinSh);
    ctx.fillStyle = fg;
    smoothPath(ctx, facePts); ctx.fill();
    if (this.back < 0.5) this.face(cx, eyeY, hw, chinY);
    this.hair(cx, eyeY, hw, crownY, chinY);
    if (L.hat) this.hat(cx, eyeY, hw, crownY);
    if (L.glasses && this.back < 0.5) this.glasses(cx, eyeY, hw);
  }

  private face(cx: number, eyeY: number, hw: number, chinY: number) {
    const { ctx, L } = this;
    const shift = this.ax * hw * 0.52;
    const ex = hw * 0.40;                            // eye offset from centre
    const eyeW = hw * (L.eyeShape === 1 ? 0.30 : L.eyeShape === 2 ? 0.34 : 0.32);
    const eyeH = S * (L.eyeShape === 1 ? 0.0145 : L.eyeShape === 2 ? 0.0095 : 0.012);
    const eyes: { x: number; w: number }[] = this.ax > 0.78
      ? [{ x: cx + shift + ex * 0.55, w: eyeW * 0.8 }]
      : [{ x: cx + shift - ex * (1 - this.ax * 0.55), w: eyeW * (1 - this.ax * 0.45) },
         { x: cx + shift + ex, w: eyeW }];
    // cheek shading / blush / cheekbones
    for (const sgn of [-1, 1]) {
      if (this.ax > 0.78 && sgn < 0) continue;
      const chx = cx + shift + sgn * hw * 0.58, chy = eyeY + S * 0.034;
      const blush = L.makeup > 0 ? 0.16 + L.makeup * 0.09 : 0.10;
      const rg = ctx.createRadialGradient(chx, chy, 1, chx, chy, hw * 0.42);
      rg.addColorStop(0, `rgba(205,105,105,${blush})`); rg.addColorStop(1, 'rgba(205,105,105,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.ellipse(chx, chy, hw * 0.42, S * 0.020, 0, 0, Math.PI * 2); ctx.fill();
      if (L.cheekbones > 0) {
        curve(ctx, [pt(chx - hw * 0.3, chy - S * 0.016), pt(chx, chy - S * 0.008), pt(chx + hw * 0.3, chy - S * 0.014)],
          shade(L.skin, 0.8, 0.35 + L.cheekbones * 0.15), S * 0.005);
      }
    }
    if (L.freckles) {
      ctx.fillStyle = shade(L.skin, 0.62, 0.75);
      for (let i = 0; i < 14; i++) {
        const fxo = ((i * 37) % 11 - 5) / 5 * hw * 0.55 + shift;
        const fyo = eyeY + S * 0.026 + ((i * 23) % 5) * S * 0.004;
        ctx.beginPath(); ctx.arc(cx + fxo, fyo, S * 0.0035, 0, Math.PI * 2); ctx.fill();
      }
    }
    // eyeshadow
    if (L.makeup >= 2) {
      for (const e of eyes) {
        ctx.fillStyle = L.makeup >= 3 ? 'rgba(90,50,90,.45)' : 'rgba(150,100,110,.35)';
        ctx.beginPath();
        ctx.ellipse(e.x, eyeY - eyeH * 0.9, e.w * 0.62, eyeH * 0.95, 0, Math.PI, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const e of eyes) this.eye(e.x, eyeY, e.w, eyeH);
    // brows
    for (const e of eyes) {
      const bw = e.w * 0.72, by = eyeY - S * 0.030;
      const arch = L.brows === 1 ? S * 0.010 : L.brows === 2 ? S * 0.004 : S * 0.006;
      curve(ctx, [pt(e.x - bw, by + arch * 0.4), pt(e.x, by - arch), pt(e.x + bw, by + arch * 0.55)],
        shade(L.hair, 0.75, 0.95), S * (L.brows === 2 ? 0.011 : 0.008));
    }
    // nose: bridge shadow, tip, nostril; protrudes in profile
    const noseX = cx + shift + this.ax * hw * 0.42;
    const noseY = eyeY + S * 0.040;
    const noseW = hw * (L.nose === 0 ? 0.16 : L.nose === 2 ? 0.30 : 0.22);
    if (this.ax > 0.55) {
      ctx.fillStyle = shade(L.skin, 0.94);
      ctx.beginPath();
      ctx.moveTo(noseX - S * 0.004, eyeY + S * 0.006);
      ctx.quadraticCurveTo(noseX + S * 0.020, noseY - S * 0.012, noseX + S * 0.016, noseY + S * 0.004);
      ctx.quadraticCurveTo(noseX + S * 0.006, noseY + S * 0.012, noseX - S * 0.006, noseY + S * 0.010);
      ctx.closePath(); ctx.fill();
    }
    curve(ctx, [pt(noseX - noseW * 0.35, eyeY + S * 0.014), pt(noseX - noseW * 0.5, noseY)],
      shade(L.skin, 0.78, 0.65), S * 0.005);
    curve(ctx, [pt(noseX - noseW, noseY + S * 0.004), pt(noseX, noseY + S * 0.011), pt(noseX + noseW, noseY + S * 0.004)],
      shade(L.skin, 0.68, 0.8), S * 0.005);
    ctx.fillStyle = shade(L.skin, 0.55, 0.8);
    ctx.beginPath(); ctx.ellipse(noseX - noseW * 0.45, noseY + S * 0.005, S * 0.004, S * 0.003, 0, 0, Math.PI * 2); ctx.fill();
    if (this.ax < 0.78) {
      ctx.beginPath(); ctx.ellipse(noseX + noseW * 0.45, noseY + S * 0.005, S * 0.004, S * 0.003, 0, 0, Math.PI * 2); ctx.fill();
    }
    // lips
    const lipY = chinY - S * 0.034;
    const lipW = hw * (0.34 + L.lips * 0.07) * (1 - this.ax * 0.35);
    const lipX = cx + shift + this.ax * hw * 0.30;
    const lipCol = L.lipColor || (L.makeup > 0 ? '#b04a5e' : mix(L.skin, '#a85a5e', 0.55));
    const lipH = S * (0.010 + L.lips * 0.0045);
    ctx.fillStyle = lipCol;
    ctx.beginPath();   // upper lip with cupid's bow
    ctx.moveTo(lipX - lipW, lipY);
    ctx.quadraticCurveTo(lipX - lipW * 0.45, lipY - lipH * 1.15, lipX - lipW * 0.14, lipY - lipH * 0.55);
    ctx.quadraticCurveTo(lipX, lipY - lipH * 0.95, lipX + lipW * 0.14, lipY - lipH * 0.55);
    ctx.quadraticCurveTo(lipX + lipW * 0.45, lipY - lipH * 1.15, lipX + lipW, lipY);
    ctx.quadraticCurveTo(lipX, lipY + lipH * 0.35, lipX - lipW, lipY);
    ctx.fill();
    ctx.fillStyle = shade(lipCol, 1.18);
    ctx.beginPath();   // lower lip
    ctx.moveTo(lipX - lipW * 0.92, lipY + lipH * 0.18);
    ctx.quadraticCurveTo(lipX, lipY + lipH * 1.9, lipX + lipW * 0.92, lipY + lipH * 0.18);
    ctx.quadraticCurveTo(lipX, lipY + lipH * 0.55, lipX - lipW * 0.92, lipY + lipH * 0.18);
    ctx.fill();
    curve(ctx, [pt(lipX - lipW, lipY), pt(lipX, lipY + lipH * 0.28), pt(lipX + lipW, lipY)],
      shade(lipCol, 0.55, 0.85), S * 0.004);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.ellipse(lipX, lipY + lipH * 1.05, lipW * 0.34, lipH * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    // beard / mustache over jaw
    if (L.beard > 0 || L.mustache) this.beard(cx, eyeY, hw, chinY, lipX, lipY, lipW);
    if (L.tattoo === 3) {
      curve(ctx, [pt(cx + shift + hw * 0.62, eyeY + S * 0.01), pt(cx + shift + hw * 0.72, eyeY + S * 0.035)],
        'rgba(28,38,58,.8)', S * 0.006);
    }
  }

  private eye(x: number, y: number, w: number, h: number) {
    const { ctx, L } = this;
    // almond white
    ctx.fillStyle = '#fdfaf4';
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.quadraticCurveTo(x, y - h * 1.25, x + w / 2, y);
    ctx.quadraticCurveTo(x, y + h * 0.95, x - w / 2, y);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y);
    ctx.quadraticCurveTo(x, y - h * 1.25, x + w / 2, y);
    ctx.quadraticCurveTo(x, y + h * 0.95, x - w / 2, y);
    ctx.clip();
    const ir = h * 0.92;
    const ig = ctx.createRadialGradient(x, y - ir * 0.3, ir * 0.15, x, y, ir);
    ig.addColorStop(0, shade(L.eye, 1.5)); ig.addColorStop(0.7, L.eye); ig.addColorStop(1, shade(L.eye, 0.45));
    ctx.fillStyle = ig;
    ctx.beginPath(); ctx.arc(x, y, ir, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#120c08';
    ctx.beginPath(); ctx.arc(x, y, ir * 0.46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.beginPath(); ctx.arc(x - ir * 0.34, y - ir * 0.38, ir * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath(); ctx.arc(x + ir * 0.36, y + ir * 0.34, ir * 0.13, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // upper lid line + lashes
    const lidW = S * (L.makeup >= 2 ? 0.009 : 0.006);
    curve(ctx, [pt(x - w / 2, y), pt(x, y - h * 1.22), pt(x + w / 2, y)],
      L.makeup >= 2 ? 'rgba(24,14,18,.95)' : shade(L.hair, 0.6, 0.8), lidW);
    const lashLen = S * (0.006 + L.lashes * 0.005 + (L.f ? 0.004 : 0));
    ctx.strokeStyle = 'rgba(24,16,12,.9)'; ctx.lineWidth = S * 0.0035; ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const t = i / 3, lx = x - w / 2 + t * w;
      const ly = y - Math.sin(t * Math.PI) * h * 1.05;
      ctx.beginPath(); ctx.moveTo(lx, ly);
      ctx.lineTo(lx + (t - 0.5) * lashLen * 0.9, ly - lashLen);
      ctx.stroke();
    }
    curve(ctx, [pt(x - w * 0.42, y + h * 0.72), pt(x, y + h * 0.95), pt(x + w * 0.42, y + h * 0.72)],
      shade(L.skin, 0.72, 0.55), S * 0.0035);
  }

  private beard(cx: number, eyeY: number, hw: number, chinY: number, lipX: number, lipY: number, lipW: number) {
    const { ctx, L } = this;
    const shift = this.ax * hw * 0.52;
    if (L.beard === 1) {
      ctx.fillStyle = shade(L.hair, 0.9, 0.30);
      ctx.beginPath();
      ctx.ellipse(cx + shift * 0.7, chinY - S * 0.030, hw * 0.78, S * 0.040, 0, 0, Math.PI);
      ctx.fill();
    } else if (L.beard >= 2) {
      const depth = L.beard === 3 ? S * 0.052 : S * 0.030;
      const g = ctx.createLinearGradient(0, lipY, 0, chinY + depth);
      g.addColorStop(0, shade(L.hair, 1.08)); g.addColorStop(1, shade(L.hair, 0.55));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx + shift - hw * 0.92, eyeY + S * 0.038);
      ctx.quadraticCurveTo(cx + shift - hw * 0.98, chinY - S * 0.01, cx + shift - hw * 0.55, chinY + depth * 0.55);
      ctx.quadraticCurveTo(cx + shift, chinY + depth, cx + shift + hw * 0.55, chinY + depth * 0.55);
      ctx.quadraticCurveTo(cx + shift + hw * 0.98, chinY - S * 0.01, cx + shift + hw * 0.92, eyeY + S * 0.038);
      ctx.quadraticCurveTo(cx + shift + lipW * 1.25, lipY + S * 0.016, lipX + lipW * 0.9, lipY + S * 0.010);
      ctx.quadraticCurveTo(lipX, lipY + S * 0.020, lipX - lipW * 0.9, lipY + S * 0.010);
      ctx.quadraticCurveTo(cx + shift - lipW * 1.25, lipY + S * 0.016, cx + shift - hw * 0.92, eyeY + S * 0.038);
      ctx.closePath(); ctx.fill();
      for (let i = 0; i < 7; i++) {
        const t = i / 6 - 0.5;
        curve(ctx, [pt(cx + shift + t * hw * 1.5, chinY - S * 0.02),
          pt(cx + shift + t * hw * 1.25, chinY + depth * 0.6)],
          shade(L.hair, i % 2 ? 1.4 : 0.6, 0.5), S * 0.004);
      }
    }
    if (L.mustache || L.beard >= 2) {
      ctx.fillStyle = shade(L.hair, 0.95);
      ctx.beginPath();
      ctx.moveTo(lipX - lipW * 1.05, lipY - S * 0.004);
      ctx.quadraticCurveTo(lipX - lipW * 0.4, lipY - S * 0.020, lipX, lipY - S * 0.012);
      ctx.quadraticCurveTo(lipX + lipW * 0.4, lipY - S * 0.020, lipX + lipW * 1.05, lipY - S * 0.004);
      ctx.quadraticCurveTo(lipX + lipW * 0.5, lipY + S * 0.006, lipX, lipY - S * 0.002);
      ctx.quadraticCurveTo(lipX - lipW * 0.5, lipY + S * 0.006, lipX - lipW * 1.05, lipY - S * 0.004);
      ctx.fill();
    }
  }

  private glasses(cx: number, eyeY: number, hw: number) {
    const { ctx } = this;
    const shift = this.ax * hw * 0.52;
    const gw = hw * 0.62, gh = S * 0.034;
    const lenses = this.ax > 0.78 ? [cx + shift + hw * 0.24] : [cx + shift - hw * 0.40, cx + shift + hw * 0.40];
    for (const lx of lenses) {
      const g = ctx.createLinearGradient(lx - gw / 2, eyeY - gh / 2, lx + gw / 2, eyeY + gh / 2);
      g.addColorStop(0, 'rgba(190,220,240,.34)'); g.addColorStop(0.5, 'rgba(120,160,200,.14)');
      g.addColorStop(1, 'rgba(60,80,110,.30)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.roundRect(lx - gw / 2, eyeY - gh / 2, gw, gh, S * 0.012); ctx.fill();
      ctx.strokeStyle = '#191922'; ctx.lineWidth = S * 0.007;
      ctx.beginPath(); ctx.roundRect(lx - gw / 2, eyeY - gh / 2, gw, gh, S * 0.012); ctx.stroke();
      curve(ctx, [pt(lx - gw * 0.32, eyeY + gh * 0.3), pt(lx + gw * 0.05, eyeY - gh * 0.34)],
        'rgba(255,255,255,.55)', S * 0.006);
    }
    if (lenses.length === 2) {
      curve(ctx, [pt(lenses[0] + gw / 2, eyeY - gh * 0.18), pt(lenses[1] - gw / 2, eyeY - gh * 0.18)],
        '#191922', S * 0.007);
    }
    curve(ctx, [pt(lenses[lenses.length - 1] + gw / 2, eyeY - gh * 0.2),
      pt(cx + hw * (this.ax > 0.5 ? 0.30 : 0.98), eyeY - S * 0.004)], '#191922', S * 0.006);
  }

  private hat(cx: number, eyeY: number, hw: number, crownY: number) {
    const { ctx, L } = this;
    const v = L.hat!;
    const cap = /cap|baseball/.test(`${v.variant ?? ''} ${v.icon ?? ''}`.toLowerCase());
    const hy = crownY + S * 0.030;
    if (cap) {
      ctx.fillStyle = clothGrad(ctx, cx - hw, cx + hw, v.c1);
      ctx.beginPath();
      ctx.ellipse(cx, hy, hw * 1.02, S * 0.052, 0, Math.PI, Math.PI * 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(v.c1, 0.7);
      ctx.beginPath();
      ctx.ellipse(cx + hw * (0.55 + this.ax * 0.75), hy + S * 0.004, hw * 0.72, S * 0.016, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = v.c2 || '#d4af37';
      ctx.beginPath(); ctx.arc(cx, hy - S * 0.052, S * 0.010, 0, Math.PI * 2); ctx.fill();
      return;
    }
    // fedora: brim, crown with pinch, band
    ctx.fillStyle = shade(v.c1, 0.72);
    ctx.beginPath();
    ctx.ellipse(cx + this.ax * hw * 0.2, hy, hw * 1.62, S * 0.026, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = clothGrad(ctx, cx - hw, cx + hw, v.c1);
    ctx.beginPath();
    ctx.moveTo(cx - hw * 0.92, hy);
    ctx.bezierCurveTo(cx - hw * 0.95, hy - S * 0.062, cx - hw * 0.55, hy - S * 0.082, cx - hw * 0.2, hy - S * 0.078);
    ctx.quadraticCurveTo(cx, hy - S * 0.062, cx + hw * 0.2, hy - S * 0.078);
    ctx.bezierCurveTo(cx + hw * 0.55, hy - S * 0.082, cx + hw * 0.95, hy - S * 0.062, cx + hw * 0.92, hy);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = v.c2 || '#d4af37';
    ctx.beginPath();
    ctx.ellipse(cx, hy - S * 0.010, hw * 0.94, S * 0.016, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillRect(cx - hw * 0.94, hy - S * 0.026, hw * 1.88, S * 0.017);
    void eyeY;
  }

  // -------------------------------------------------------------- hair
  private hairFamily(): string {
    const s = this.L.hairStyle;
    if (s === 11) return 'bald';
    if (s === 0 || s === 17) return 'buzz';
    if (s === 4 || s === 27 || s === 28) return 'long';
    if (s === 26) return 'braids';
    if (s === 5 || s === 23 || s === 24) return 'ponytail';
    if (s === 6 || s === 16) return 'bun';
    if (s === 25) return 'doublebun';
    if (s === 9 || s === 22) return 'bob';
    if (s === 7 || s === 19) return 'curls';
    if (s === 18) return 'afro';
    if (s === 8 || s === 31) return 'mohawk';
    if (s === 21) return 'pixie';
    if (s === 20) return 'bangs';
    return 'short';   // пробор, ёжик, бокс, фейд, андеркат, квифф, шторки, зализанные, шэг…
  }

  private hairBack() {
    const { ctx, L } = this;
    const { cx, eyeY, hw } = this.headGeom();
    const len = this.Y(0.60) + (this.fr.sitting ? S * 0.20 : 0);
    const g = ctx.createLinearGradient(cx - hw * 1.3, 0, cx + hw * 1.3, 0);
    g.addColorStop(0, shade(L.hair, 0.55)); g.addColorStop(0.4, shade(L.hair, 1.1));
    g.addColorStop(1, shade(L.hair, 0.5));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx - hw * 1.12, eyeY - S * 0.03);
    ctx.bezierCurveTo(cx - hw * 1.38, eyeY + S * 0.10, cx - hw * 1.22, len - S * 0.05, cx - hw * 0.72, len);
    ctx.quadraticCurveTo(cx - hw * 0.3, len - S * 0.035, cx, len + S * 0.008);
    ctx.quadraticCurveTo(cx + hw * 0.3, len - S * 0.035, cx + hw * 0.72, len);
    ctx.bezierCurveTo(cx + hw * 1.22, len - S * 0.05, cx + hw * 1.38, eyeY + S * 0.10, cx + hw * 1.12, eyeY - S * 0.03);
    ctx.quadraticCurveTo(cx, eyeY - S * 0.10, cx - hw * 1.12, eyeY - S * 0.03);
    ctx.closePath(); ctx.fill();
    for (let i = -3; i <= 3; i++) {
      const t = i / 3;
      curve(ctx, [pt(cx + t * hw * 0.95, eyeY - S * 0.02),
        pt(cx + t * hw * 1.12, (eyeY + len) / 2),
        pt(cx + t * hw * 0.8, len - S * 0.015)],
        shade(L.hair, i % 2 ? 1.45 : 0.55, 0.45), S * 0.007);
    }
  }

  private hair(cx: number, eyeY: number, hw: number, crownY: number, chinY: number) {
    const { ctx, L } = this;
    const fam = this.hairFamily();
    if (fam === 'bald') {
      ctx.fillStyle = 'rgba(255,255,255,.30)';
      ctx.beginPath();
      ctx.ellipse(cx - hw * 0.34, crownY + S * 0.026, hw * 0.42, S * 0.016, -0.4, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const back = this.back;
    const g = ctx.createLinearGradient(cx - hw * 1.2, crownY, cx + hw * 1.2, eyeY + S * 0.06);
    g.addColorStop(0, shade(L.hair, 1.35)); g.addColorStop(0.45, L.hair); g.addColorStop(1, shade(L.hair, 0.52));
    ctx.fillStyle = g;
    const topY = crownY - S * (fam === 'afro' ? 0.045 : fam === 'mohawk' ? 0.010 : 0.014);
    const sideY = eyeY - S * 0.018 + back * S * 0.075;   // hair covers more from behind
    const vol = fam === 'afro' ? 1.42 : fam === 'curls' ? 1.22 : 1.10;
    // main mass
    ctx.beginPath();
    ctx.moveTo(cx - hw * vol, sideY);
    ctx.bezierCurveTo(cx - hw * vol * 1.02, topY + S * 0.01, cx - hw * 0.55, topY - S * 0.012, cx, topY);
    ctx.bezierCurveTo(cx + hw * 0.55, topY - S * 0.012, cx + hw * vol * 1.02, topY + S * 0.01, cx + hw * vol, sideY);
    if (back > 0.5 || fam === 'bob' || fam === 'pixie') {
      const drop = fam === 'bob' ? chinY + S * 0.01 : eyeY + S * 0.055;
      ctx.quadraticCurveTo(cx + hw * vol * 0.96, drop, cx + hw * 0.55, drop + S * 0.008);
      ctx.quadraticCurveTo(cx, drop - S * 0.02, cx - hw * 0.55, drop + S * 0.008);
      ctx.quadraticCurveTo(cx - hw * vol * 0.96, drop, cx - hw * vol, sideY);
    } else if (fam === 'bangs') {
      ctx.quadraticCurveTo(cx + hw * 0.5, eyeY - S * 0.052, cx, eyeY - S * 0.046);
      ctx.quadraticCurveTo(cx - hw * 0.5, eyeY - S * 0.052, cx - hw * vol, sideY);
    } else {
      // hairline sweep with a parting
      const part = L.hairStyle === 1 || L.hairStyle === 30 ? -0.35 : 0.15;
      ctx.quadraticCurveTo(cx + hw * 0.72, eyeY - S * 0.062, cx + hw * part, eyeY - S * 0.070);
      ctx.quadraticCurveTo(cx - hw * 0.55, eyeY - S * 0.058, cx - hw * vol, sideY);
    }
    ctx.closePath(); ctx.fill();
    // sideburns / side locks
    if (fam === 'long' || fam === 'braids' || fam === 'bob') {
      for (const sgn of [-1, 1]) {
        if (this.ax > 0.78 && sgn < 0) continue;
        ctx.beginPath();
        const lx = cx + sgn * hw * 0.98;
        ctx.moveTo(lx - hw * 0.20, eyeY - S * 0.03);
        ctx.quadraticCurveTo(lx + sgn * hw * 0.16, eyeY + S * 0.07, lx - sgn * hw * 0.02,
          fam === 'bob' ? chinY : chinY + S * 0.10);
        ctx.quadraticCurveTo(lx - sgn * hw * 0.30, eyeY + S * 0.06, lx - hw * 0.20, eyeY - S * 0.03);
        ctx.fill();
      }
    } else if (!L.f && fam === 'short') {
      ctx.fillRect(cx - hw * 1.02, eyeY - S * 0.02, hw * 0.16, S * 0.045);
      ctx.fillRect(cx + hw * 0.86, eyeY - S * 0.02, hw * 0.16, S * 0.045);
    }
    // ponytail / bun / mohawk extras
    if (fam === 'ponytail') {
      const px = cx - hw * (0.55 + this.ax * 0.4), py = crownY + S * (L.hairStyle === 24 ? 0.055 : 0.005);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.bezierCurveTo(px - hw * 0.75, py + S * 0.07, px - hw * 0.55, py + S * 0.20, px - hw * 0.18, py + S * 0.27);
      ctx.bezierCurveTo(px + hw * 0.28, py + S * 0.18, px + hw * 0.30, py + S * 0.06, px + hw * 0.22, py - S * 0.01);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = L.accent;
      ctx.beginPath(); ctx.arc(px + hw * 0.05, py + S * 0.008, S * 0.013, 0, Math.PI * 2); ctx.fill();
    }
    if (fam === 'bun' || fam === 'doublebun') {
      const buns = fam === 'doublebun' ? [-0.78, 0.78] : [0];
      for (const bx of buns) {
        const bg = ctx.createRadialGradient(cx + bx * hw - S * 0.01, crownY - S * 0.035, 2,
          cx + bx * hw, crownY - S * 0.02, hw * 0.55);
        bg.addColorStop(0, shade(L.hair, 1.45)); bg.addColorStop(1, shade(L.hair, 0.55));
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(cx + bx * hw, crownY - S * (fam === 'doublebun' ? 0.012 : 0.028), hw * 0.46, 0, Math.PI * 2);
        ctx.fill();
        curve(ctx, [pt(cx + bx * hw - hw * 0.3, crownY - S * 0.035), pt(cx + bx * hw + hw * 0.28, crownY - S * 0.045)],
          shade(L.hair, 0.55, 0.6), S * 0.006);
      }
    }
    if (fam === 'mohawk') {
      ctx.beginPath();
      const mh = S * (L.hairStyle === 31 ? 0.055 : 0.085);
      ctx.moveTo(cx - hw * 0.30, crownY + S * 0.01);
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        ctx.lineTo(cx - hw * 0.30 + t * hw * 0.6, crownY - mh * (0.75 + 0.35 * Math.sin(t * Math.PI)) + (i % 2) * S * 0.012);
      }
      ctx.lineTo(cx + hw * 0.30, crownY + S * 0.01);
      ctx.closePath(); ctx.fill();
    }
    if (fam === 'curls' || fam === 'afro') {
      ctx.fillStyle = shade(L.hair, 1.12);
      const n = fam === 'afro' ? 16 : 12;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI - Math.PI * 0.05;
        const rx = cx + Math.cos(a) * hw * vol * 0.92;
        const ry = eyeY - S * 0.045 - Math.sin(a) * S * (fam === 'afro' ? 0.085 : 0.062);
        ctx.beginPath(); ctx.arc(rx, ry, hw * (fam === 'afro' ? 0.34 : 0.27), 0, Math.PI * 2); ctx.fill();
      }
    }
    if (fam === 'braids') {
      for (const sgn of [-1, 1]) {
        if (this.ax > 0.78 && sgn < 0) continue;
        for (let i = 0; i < 5; i++) {
          ctx.fillStyle = shade(L.hair, i % 2 ? 1.18 : 0.78);
          ctx.beginPath();
          ctx.ellipse(cx + sgn * hw * 1.02 + (i % 2 ? sgn * hw * 0.07 : 0),
            eyeY + S * 0.03 + i * S * 0.038, hw * 0.20, S * 0.024, sgn * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // strands + sheen band
    for (let i = 0; i < 6; i++) {
      const t = i / 5 - 0.5;
      curve(ctx, [pt(cx + t * hw * 0.5, topY + S * 0.006),
        pt(cx + t * hw * 1.55, topY + S * 0.045),
        pt(cx + t * hw * 1.85, sideY + S * 0.01)],
        shade(L.hair, i % 2 ? 1.5 : 0.6, 0.40), S * 0.006);
    }
    curve(ctx, [pt(cx - hw * 0.72, topY + S * 0.030), pt(cx - hw * 0.15, topY + S * 0.008),
      pt(cx + hw * 0.45, topY + S * 0.026)], shade(L.hair, 1.65, 0.65), S * 0.011);
  }
}

// ------------------------------------------------------------ sprite atlas
const WALK_FRAMES = 8;
const atlas = new Map<string, HTMLCanvasElement>();
const ATLAS_CAP = 192;

function spriteKey(look: Look, dir: number, frame: string): string {
  return JSON.stringify([
    look.f, look.skin, look.hair, look.hairStyle, look.eye, look.eyeShape,
    look.brows, look.nose, look.lips, look.lipColor, look.beard, look.mustache,
    look.freckles, look.body, look.bust, look.muscle, look.makeup,
    look.cheekbones, look.jaw, look.lashes, look.faceShape, look.tattoo,
    look.garment, look.cloth, look.accent, look.pants, look.shoe,
    look.shoeAccent, look.sneaker,
    look.hat?.c1, look.hat?.c2, look.glasses,
    look.bag?.c1, look.bag?.c2, look.watch, look.jewelry,
    dir, frame,
  ]);
}

function getSprite(look: Look, dir: number, fr: Frame): HTMLCanvasElement {
  const frame = fr.sitting ? 'sit'
    : fr.moving ? `w${Math.floor((((fr.phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * WALK_FRAMES) % WALK_FRAMES}`
    : 'idle';
  const key = spriteKey(look, dir, frame);
  const hit = atlas.get(key);
  if (hit) { atlas.delete(key); atlas.set(key, hit); return hit; }
  const phase = frame.startsWith('w') ? (Number(frame.slice(1)) / WALK_FRAMES) * Math.PI * 2 : 0;
  const sprite = paintSprite(look, dir, { phase, moving: frame.startsWith('w'), sitting: fr.sitting });
  atlas.set(key, sprite);
  if (atlas.size > ATLAS_CAP) {
    const oldest = atlas.keys().next().value;
    if (oldest !== undefined) atlas.delete(oldest);
  }
  return sprite;
}

/** Drop all cached sprites (e.g. after leaving the world). */
export function clearCharacterCache() { atlas.clear(); }
export function characterCacheSize() { return atlas.size; }

let shadowSprite: HTMLCanvasElement | null = null;
function getShadow(): HTMLCanvasElement {
  if (shadowSprite) return shadowSprite;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 40;
  const c = cv.getContext('2d')!;
  const g = c.createRadialGradient(64, 20, 2, 64, 20, 62);
  g.addColorStop(0, 'rgba(8,4,2,.52)');
  g.addColorStop(0.55, 'rgba(8,4,2,.30)');
  g.addColorStop(1, 'rgba(8,4,2,0)');
  c.fillStyle = g;
  c.save(); c.translate(64, 20); c.scale(1, 40 / 128); c.translate(-64, -20);
  c.beginPath(); c.arc(64, 20, 62, 0, Math.PI * 2); c.fill();
  c.restore();
  shadowSprite = cv;
  return cv;
}

/**
 * Draw a person with feet at (x, y), total height ~h px.
 * appearance: existing Appearance shape; equipped: slot -> item/visual.
 */
export function drawCharacter(
  ctx: CanvasRenderingContext2D, x: number, y: number, h: number,
  appearance: any, equipped: any, pose: CharPose,
) {
  const look = normalizeLook(appearance, equipped);
  const dir = ((Math.round(pose.dir) % 8) + 8) % 8;
  const sprite = getSprite(look, dir, {
    phase: pose.phase ?? 0, moving: !!pose.moving, sitting: !!pose.sitting,
  });
  // soft contact shadow stays on the ground while the body bobs
  const shW = h * (pose.sitting ? 0.46 : 0.40);
  ctx.drawImage(getShadow(), x - shW / 2, y - shW * 0.14, shW, shW * (40 / 128));
  const bob = pose.moving && !pose.sitting ? Math.abs(Math.sin(pose.phase)) * h * 0.011 : 0;
  const w = (SPR_W / S) * h, hh = (SPR_H / S) * h;
  ctx.drawImage(sprite, x - (SPR_FEET_X / S) * h, y - (SPR_FEET_Y / S) * h - bob, w, hh);
}
