// Canvas character renderer for the world: a detailed standing/walking
// person built from the existing appearance + equipped items (colours taken
// from item visuals), drawn in 2.5D front three-quarter view.
import { SKIN_TONES, DEFAULT_APPEARANCE } from '../Character';

export interface CharPose {
  dir: number;      // 0=up/back, 1=right, 2=down/front, 3=left (screen-ish)
  moving: boolean;
  phase: number;    // walk cycle phase (radians-ish, advances with distance)
  sitting?: boolean;
}

function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return hex || '#888';
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v =>
    Math.max(0, Math.min(255, Math.round(v * f))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function visualOf(equipped: any, slot: string): { c1: string; c2: string; icon?: string; variant?: string } | null {
  const v = equipped?.[slot];
  if (!v || typeof v === 'string') return null;
  return v.visual ?? v;
}

const OUTFIT_COLORS: Record<string, [string, string]> = {
  tuxedo: ['#14141c', '#e8e4da'], tuxedo_gold: ['#1a1408', '#ffd76a'],
  suit: ['#1d2733', '#d4af37'], suit_white: ['#e9e2cf', '#b8860b'],
  blazer: ['#2b3a55', '#c9a44a'], dress_elegant: ['#5c1220', '#ffd76a'],
  dress_couture: ['#3d0a4a', '#e879f9'], dress_casual: ['#7f5539', '#ddb892'],
  vip_black_gold: ['#0a0a0e', '#d4af37'], hoodie: ['#31572c', '#90a955'],
  shirt: ['#e8e4da', '#8c2f39'], shirt_casual: ['#b8c4ce', '#5b7a99'],
};

/**
 * Draw a person with feet at (x, y), total height ~h px.
 * appearance: existing Appearance shape; equipped: slot -> item/visual.
 */
export function drawCharacter(
  ctx: CanvasRenderingContext2D, x: number, y: number, h: number,
  appearance: any, equipped: any, pose: CharPose,
) {
  const a = { ...DEFAULT_APPEARANCE, ...(appearance ?? {}) };
  const f = a.gender === 'f';
  const [skinHi, skin, skinSh] = SKIN_TONES[Math.max(0, Math.min(9, Math.round(a.skin) || 0))];
  const hair = a.hairColor || '#3a2a1a';
  const clothV = visualOf(equipped, 'clothing');
  const outfit = OUTFIT_COLORS[String((a as any).outfit ?? '')];
  const cloth = clothV?.c1 ?? outfit?.[0] ?? (f ? '#5c1220' : '#24344d');
  const accent = clothV?.c2 ?? outfit?.[1] ?? '#d4af37';
  const pantsV = visualOf(equipped, 'pants');
  const pants = pantsV?.c1 ?? shade(cloth, 0.55);
  const shoesV = visualOf(equipped, 'shoes');
  const shoe = shoesV?.c1 ?? '#1a120a';
  const hatV = visualOf(equipped, 'hat');
  const glasses = !!visualOf(equipped, 'glasses');
  const bodyW = h * (0.30 + Math.min(7, a.body ?? 4) * 0.016 + (a.muscle ?? 0) * 0.012);
  const swing = pose.moving ? Math.sin(pose.phase) : 0;
  const bob = pose.moving ? Math.abs(Math.sin(pose.phase)) * h * 0.02 : 0;
  const side = pose.dir === 1 || pose.dir === 3;
  const flip = pose.dir === 3 ? -1 : 1;
  const back = pose.dir === 0;

  ctx.save();
  ctx.translate(x, y - bob);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.38)';
  ctx.beginPath(); ctx.ellipse(0, bob + 1, bodyW * 0.72, h * 0.055, 0, 0, Math.PI * 2); ctx.fill();
  ctx.scale(flip, 1);

  const hipY = -h * 0.46, shoulderY = -h * 0.78, headR = h * 0.115;
  const headY = shoulderY - headR * 1.15;
  const legLen = h * 0.46;

  // legs
  const drawLeg = (sideSign: number, ph: number) => {
    const lift = pose.sitting ? 0 : Math.max(0, Math.sin(ph)) * h * 0.05;
    const fx = sideSign * bodyW * 0.24 + (pose.moving && side ? Math.cos(ph) * h * 0.10 : Math.sin(ph) * h * 0.03);
    const fy = pose.sitting ? -h * 0.20 : -lift;
    ctx.strokeStyle = pants; ctx.lineWidth = bodyW * 0.34; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sideSign * bodyW * 0.20, hipY);
    if (pose.sitting) { ctx.lineTo(fx + h * 0.10, hipY + h * 0.02); ctx.lineTo(fx + h * 0.10, fy); }
    else { ctx.lineTo((sideSign * bodyW * 0.20 + fx) / 2, hipY + legLen * 0.52); ctx.lineTo(fx, fy - h * 0.03); }
    ctx.stroke();
    // shoe
    ctx.fillStyle = shoe;
    ctx.beginPath();
    ctx.ellipse(fx + h * 0.035, fy - h * 0.015, h * 0.055, h * 0.026, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  if (f && !pose.sitting) {
    // dress skirt over legs
    drawLeg(-1, pose.phase); drawLeg(1, pose.phase + Math.PI);
    const grad = ctx.createLinearGradient(0, shoulderY, 0, hipY + h * 0.16);
    grad.addColorStop(0, shade(cloth, 1.18)); grad.addColorStop(1, shade(cloth, 0.62));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.42, shoulderY + h * 0.04);
    ctx.quadraticCurveTo(-bodyW * 0.78, hipY + h * 0.10, -bodyW * 0.66, hipY + h * 0.17);
    ctx.lineTo(bodyW * 0.66, hipY + h * 0.17);
    ctx.quadraticCurveTo(bodyW * 0.78, hipY + h * 0.10, bodyW * 0.42, shoulderY + h * 0.04);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1, h * 0.012);
    ctx.beginPath(); ctx.moveTo(-bodyW * 0.66, hipY + h * 0.17); ctx.lineTo(bodyW * 0.66, hipY + h * 0.17); ctx.stroke();
  } else {
    drawLeg(-1, pose.phase + Math.PI); drawLeg(1, pose.phase);
    // torso
    const grad = ctx.createLinearGradient(-bodyW / 2, 0, bodyW / 2, 0);
    grad.addColorStop(0, shade(cloth, 0.66)); grad.addColorStop(0.45, shade(cloth, 1.14));
    grad.addColorStop(1, shade(cloth, 0.6));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.52, shoulderY);
    ctx.quadraticCurveTo(-bodyW * 0.56, hipY - h * 0.06, -bodyW * 0.42, hipY + h * 0.03);
    ctx.lineTo(bodyW * 0.42, hipY + h * 0.03);
    ctx.quadraticCurveTo(bodyW * 0.56, hipY - h * 0.06, bodyW * 0.52, shoulderY);
    ctx.quadraticCurveTo(0, shoulderY - h * 0.045, -bodyW * 0.52, shoulderY);
    ctx.closePath(); ctx.fill();
    if (!back) {
      // shirt V + tie / buttons
      ctx.fillStyle = '#f2ede2';
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.17, shoulderY + h * 0.015);
      ctx.lineTo(bodyW * 0.17, shoulderY + h * 0.015);
      ctx.lineTo(0, shoulderY + h * 0.17);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(-h * 0.016, shoulderY + h * 0.03, h * 0.032, h * 0.15);
      ctx.fillStyle = 'rgba(255,215,106,.9)';
      ctx.beginPath(); ctx.arc(bodyW * 0.30, shoulderY + h * 0.10, h * 0.018, 0, Math.PI * 2); ctx.fill();
    }
    // belt
    ctx.fillStyle = shade(cloth, 0.4);
    ctx.fillRect(-bodyW * 0.43, hipY - h * 0.012, bodyW * 0.86, h * 0.028);
    ctx.fillStyle = '#d4af37';
    ctx.fillRect(-h * 0.03, hipY - h * 0.014, h * 0.06, h * 0.032);
  }

  // arms
  const drawArm = (sideSign: number, ph: number) => {
    const sx = sideSign * bodyW * 0.50, sy = shoulderY + h * 0.03;
    const sway = pose.moving ? Math.sin(ph) * h * 0.07 : sideSign * h * 0.012;
    const hx = sx + sideSign * h * 0.045 + (side ? sway : sway * 0.4);
    const hy = hipY + h * 0.05;
    ctx.strokeStyle = shade(cloth, sideSign < 0 ? 0.78 : 0.95);
    ctx.lineWidth = bodyW * 0.30; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + sideSign * h * 0.05, (sy + hy) / 2, hx, hy); ctx.stroke();
    // cuff + hand (tattoo sleeve darkens forearm)
    if ((a.tattoo ?? 0) === 2 || (a.tattoo ?? 0) === 9) {
      ctx.strokeStyle = 'rgba(30,40,60,.75)'; ctx.lineWidth = bodyW * 0.27;
      ctx.beginPath(); ctx.moveTo(hx - sideSign * h * 0.01, hy - h * 0.09); ctx.lineTo(hx, hy - h * 0.015); ctx.stroke();
    }
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(hx, hy + h * 0.012, h * 0.034, 0, Math.PI * 2); ctx.fill();
  };
  drawArm(-1, pose.phase); drawArm(1, pose.phase + Math.PI);

  // neck + head
  ctx.fillStyle = skinSh;
  ctx.fillRect(-headR * 0.32, shoulderY - headR * 0.55, headR * 0.64, headR * 0.7);
  const hg = ctx.createRadialGradient(-headR * 0.35, headY - headR * 0.4, headR * 0.2, 0, headY, headR * 1.25);
  hg.addColorStop(0, skinHi); hg.addColorStop(0.65, skin); hg.addColorStop(1, skinSh);
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.ellipse(0, headY, headR * 0.88, headR * 1.05, 0, 0, Math.PI * 2); ctx.fill();
  // ears
  ctx.fillStyle = skin;
  ctx.beginPath(); ctx.arc(-headR * 0.88, headY + headR * 0.08, headR * 0.20, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(headR * 0.88, headY + headR * 0.08, headR * 0.20, 0, Math.PI * 2); ctx.fill();

  if (!back) {
    const ex = side ? headR * 0.34 : headR * 0.36;
    ctx.fillStyle = '#221812';
    if (!side) {
      ctx.beginPath(); ctx.ellipse(-ex, headY + headR * 0.02, headR * 0.10, headR * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ex, headY + headR * 0.02, headR * 0.10, headR * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      // brows
      ctx.strokeStyle = shade(hair, 0.8); ctx.lineWidth = Math.max(1, h * 0.012); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-ex - headR * 0.16, headY - headR * 0.24); ctx.lineTo(-ex + headR * 0.16, headY - headR * 0.28); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex - headR * 0.16, headY - headR * 0.28); ctx.lineTo(ex + headR * 0.16, headY - headR * 0.24); ctx.stroke();
      // nose + mouth
      ctx.strokeStyle = skinSh; ctx.lineWidth = Math.max(1, h * 0.01);
      ctx.beginPath(); ctx.moveTo(0, headY + headR * 0.10); ctx.lineTo(-headR * 0.07, headY + headR * 0.34); ctx.stroke();
      ctx.strokeStyle = f ? (a.lipColor || '#a83a4e') : shade(skin, 0.62);
      ctx.lineWidth = Math.max(1.2, h * 0.016);
      ctx.beginPath(); ctx.arc(0, headY + headR * 0.48, headR * 0.26, 0.25, Math.PI - 0.25); ctx.stroke();
      if ((a.makeup ?? 0) > 0 && f) {
        ctx.fillStyle = 'rgba(190,90,110,.35)';
        ctx.beginPath(); ctx.ellipse(-headR * 0.52, headY + headR * 0.34, headR * 0.20, headR * 0.12, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(headR * 0.52, headY + headR * 0.34, headR * 0.20, headR * 0.12, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.beginPath(); ctx.ellipse(ex, headY + headR * 0.02, headR * 0.10, headR * 0.14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = f ? (a.lipColor || '#a83a4e') : shade(skin, 0.62);
      ctx.lineWidth = Math.max(1.2, h * 0.016);
      ctx.beginPath(); ctx.arc(headR * 0.55, headY + headR * 0.48, headR * 0.18, 0.3, Math.PI - 0.6); ctx.stroke();
    }
    if (glasses) {
      ctx.strokeStyle = '#14141c'; ctx.lineWidth = Math.max(1.2, h * 0.014);
      ctx.strokeRect(-headR * 0.72, headY - headR * 0.20, headR * 0.58, headR * 0.42);
      if (!side) ctx.strokeRect(headR * 0.14, headY - headR * 0.20, headR * 0.58, headR * 0.42);
      ctx.fillStyle = 'rgba(20,20,28,.35)';
      ctx.fillRect(-headR * 0.72, headY - headR * 0.20, headR * 0.58, headR * 0.42);
      if (!side) ctx.fillRect(headR * 0.14, headY - headR * 0.20, headR * 0.58, headR * 0.42);
    }
    if ((a.beard ?? 0) >= 2 && !f) {
      ctx.fillStyle = shade(hair, 0.9);
      ctx.beginPath();
      ctx.ellipse(0, headY + headR * 0.62, headR * 0.62, headR * (a.beard === 3 ? 0.62 : 0.42), 0, 0, Math.PI);
      ctx.fill();
    }
  }

  // hair by style family
  const style = (a.hairStyle ?? 1) % 6;
  const longHair = f && (style === 1 || style === 2 || style === 4);
  ctx.fillStyle = hair;
  if (longHair) {
    ctx.beginPath();
    ctx.ellipse(0, headY + headR * 0.55, headR * 1.02, headR * 1.85, 0, Math.PI * 0.95, Math.PI * 2.05);
    ctx.quadraticCurveTo(headR * 0.9, headY + headR * 2.3, headR * 0.55, headY + headR * 2.35);
    ctx.lineTo(-headR * 0.55, headY + headR * 2.35);
    ctx.quadraticCurveTo(-headR * 0.9, headY + headR * 2.3, -headR * 1.0, headY + headR * 0.4);
    ctx.closePath();
    // draw behind face: approximate by drawing then re-drawing face top is complex;
    // instead draw side curtains only
    ctx.fill();
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.ellipse(0, headY + headR * 0.18, headR * 0.80, headR * 0.92, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hair;
  }
  ctx.beginPath();
  if (style === 0 && !f) {
    // buzz / very short
    ctx.ellipse(0, headY - headR * 0.28, headR * 0.90, headR * 0.78, 0, Math.PI, Math.PI * 2);
  } else if (style === 3) {
    // mohawk / tall top
    ctx.ellipse(0, headY - headR * 0.95, headR * 0.42, headR * 0.85, 0, 0, Math.PI * 2);
    ctx.ellipse(0, headY - headR * 0.35, headR * 0.88, headR * 0.72, 0, Math.PI, Math.PI * 2);
  } else if (style === 5 && f) {
    // bun
    ctx.ellipse(0, headY - headR * 0.38, headR * 0.92, headR * 0.80, 0, Math.PI, Math.PI * 2);
    ctx.moveTo(headR * 0.42, headY - headR * 1.05);
    ctx.arc(0, headY - headR * 1.05, headR * 0.42, 0, Math.PI * 2);
  } else {
    // classic swept
    ctx.ellipse(0, headY - headR * 0.34, headR * 0.94, headR * 0.82, 0, Math.PI * 0.92, Math.PI * 2.08);
    ctx.quadraticCurveTo(headR * 0.5, headY - headR * 0.52, 0, headY - headR * 0.40);
    ctx.quadraticCurveTo(-headR * 0.6, headY - headR * 0.55, -headR * 0.94, headY - headR * 0.30);
  }
  ctx.closePath(); ctx.fill();
  // hair highlight
  ctx.strokeStyle = shade(hair, 1.45); ctx.lineWidth = Math.max(1, h * 0.014); ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(-headR * 0.15, headY - headR * 0.42, headR * 0.62, Math.PI * 1.08, Math.PI * 1.62);
  ctx.stroke();

  if (hatV) {
    ctx.fillStyle = hatV.c1;
    ctx.beginPath(); ctx.ellipse(0, headY - headR * 0.72, headR * 1.35, headR * 0.30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0, headY - headR * 0.95, headR * 0.82, headR * 0.55, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = hatV.c2 ?? '#d4af37';
    ctx.fillRect(-headR * 0.82, headY - headR * 0.82, headR * 1.64, headR * 0.16);
  }
  ctx.restore();
}
