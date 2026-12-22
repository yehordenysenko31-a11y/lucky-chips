// Lucky Chips 10.6 — modular 3D character built from the game's appearance
// + equipped shop items. Procedural primitives only (capsule / lathe /
// sphere / torus / tube), canvas face texture, cast shadows.
//
// Proportions: ~1.78 m tall, head ~0.26 m => ~6.9 heads. Facing +Z,
// feet at y=0. Limb pivots: userData.limbs {legL,legR,armL,armR}
// (L = -X side, same convention as models.person), userData.head,
// plus userData.body (waist pivot, for lean/breathing), userData.parts
// {elbowL,elbowR,kneeL,kneeR}, userData.aura / userData.hairTail when present.
//
// HAIR MAPPING (hairStyle 0..31, names from Character.tsx HAIR_STYLES) —
// every index has its own builder parameters, grouped in families:
//   short cap : 0 Короткая, 1 Пробор (side sweep), 3 Бокс (tight sides),
//               12 Фейд (very tight sides), 13 Андеркат (long top, shaved
//               sides), 14 Квифф (raised front), 15 Шторки (centre curtains),
//               20 Чёлка (fringe), 21 Пикси, 30 Боковой пробор с чёлкой
//   buzz/bald : 2 Ёжик (buzz + spikes), 17 Базз (buzz), 11 Лысина (none)
//   crest     : 8 Ирокез (tall mohawk), 31 Фоксхок (short fauxhawk)
//   long      : 4 Длинные, 27 Длинные волны (bumpy), 28 Длинные прямые,
//               29 Шэг/волк (layered, fringe)
//   bob       : 9 Каре, 22 Асимметричное каре (one side longer)
//   tied      : 5 Хвост, 23 Высокий хвост, 24 Низкий хвост, 6 Пучок,
//               16 Мужской пучок (small, high), 25 Два пучка
//   textured  : 7 Кудри, 19 Короткие кудри, 18 Афро, 26 Косы (two braids)
// Out-of-range hairStyle wraps modulo 32.
//
// FACE SHAPE 0..11: width/jaw/chin/forehead scales derived from
// FACE_SHAPES in Character.tsx (fw/jawW/chinY/forehead, normalised).
// SKIN 0..9: SKIN_TONES3D below = base column of SKIN_TONES
// (8 = porcelain, 9 = very deep, same indices as the 2D game).
// BODY 0..7 + muscle 0..3 + bust 0..3 drive shoulder/waist/hip widths,
// limb radii, neck, chest. Beard/mustache are ignored for gender 'f'
// (same as world/character.ts). Tattoo 0..9 placements are approximated
// (neck/sleeve/face/chest/shoulder/forearm/collarbone/shoulder-blade/both).
//
// EQUIPMENT: equipped is slot -> itemId | Item | {visual} | visual;
// items[] resolves ids (category + visual). Canonical slots accepted:
//   top    : clothing/outfit/top/shirt/jacket/dress
//   bottom : pants/bottom/skirt/trousers/jeans/shorts
//   shoes, hat/head, glasses, watch, chain/necklace, earrings, bag,
//   gloves, aura, mask; jewelry/accessory are routed by icon/variant
//   (watch/earrings/bracelet/gloves/bag/cane...). Profile cosmetics
//   (frame/title/background/avatar/emoji/win_sound/card_back/chip_style/
//   victory_anim) are NOT drawn on the body; aura = glowing floor ring.
// Garment/hat/shoe kind is sniffed from variant+icon+id+name (EN+RU
// keywords): tee/shirt/suit/tuxedo/hoodie/jacket/coat/kimono/dress/top,
// pants/skirt/shorts, sneakers/oxford/heels/boots,
// cap/fedora/top-hat/crown/halo/beret/cowboy/wizard/pirate/pharaoh/
// samurai/clover. Unknown clothing falls back to shirt (m) / dress (f).
// No equipment at all: m = dark suit + trousers + oxfords,
// f = burgundy dress + heels. Partial equipment fills the rest with
// neutral defaults (jeans / blouse / shoes by garment).
import * as THREE from 'three';
import { mesh } from './models';
import { std, MAT, faceTex, suitTex } from './materials';
import { seatedPoseAt, type SeatedKind } from './seated';
import { standingPoseAt, type StandingKind } from './players';

/** Base skin tones, indices identical to SKIN_TONES in Character.tsx. */
export const SKIN_TONES3D: string[] = [
  '#f6cfa8', '#efc08e', '#e0a870', '#cf9257', '#bc7a42',
  '#9d6132', '#7a4822', '#5b3418', '#ffe0c2', '#40250f',
];

export interface Appearance3D {
  gender?: 'm' | 'f';
  skin?: number; faceShape?: number; hairStyle?: number;
  hairColor?: string; eyeColor?: string;
  eyeShape?: number; brows?: number; nose?: number; lips?: number;
  beard?: number; mustache?: boolean; body?: number; tattoo?: number;
  freckles?: boolean; bust?: number; muscle?: number; makeup?: number;
  cheekbones?: number; jaw?: number; lashes?: number;
  lipColor?: string; outfit?: string;
  accessory?: string; // base accessory key; equipped shop items win
  accessory2?: string; // second base accessory (same slot -> first wins)
  hat?: string; // base hat key; equipped shop hat wins
  // 10.7 Character Creator (additive; old saves -> defaults)
  height?: number;        // 0..4 -> 162/170/178/186/194 cm, default 2
  piercing?: number;      // 0 none / 1 nose ring / 2 brow / 3 lip / 4 septum
  mark?: number;          // 0 none / 1 mole by lips / 2 cheek mole / 3 brow scar
  tattooColor?: string;   // hex, default '#23283e'
  tattooMotif?: number;   // 0 waves / 1 rose / 2 spade / 3 crown / 4 moon / 5 flame / 6 dice / 7 geometry
  hairAccent?: string;    // hex accent-strand colour
  hairAccentStyle?: number; // 0 none / 1 front strand / 2 tips
}
export const HEIGHTS_CM_3D = [162, 170, 178, 186, 194] as const;
export interface Visual3D { icon?: string; c1?: string; c2?: string; variant?: string; hue?: number }
export interface Item3D { id: string; name?: string; category?: string; visual?: Visual3D }
export type EquippedValue3D = string | Item3D | { visual: Visual3D } | Visual3D | null | undefined;
export type Equipped3D = Record<string, EquippedValue3D>;

// ---------------------------------------------------------------- helpers
const clamp = (v: number | undefined, lo: number, hi: number, dflt: number) =>
  Math.max(lo, Math.min(hi, Math.round(v ?? dflt) || 0));
const clampF = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return hex || '#888888';
  let s = m[1]; if (s.length === 3) s = s.split('').map(c => c + c).join('');
  const n = parseInt(s, 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v =>
    Math.max(0, Math.min(255, Math.round(f < 1 ? v * f : v + (255 - v) * (f - 1)))));
  return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}
const col = (c: string | undefined, dflt: string) =>
  (c && /^#?[0-9a-f]{3,8}$/i.test(c.trim()) ? (c.startsWith('#') ? c : `#${c}`) : dflt);

const sph = (r: number, w = 24, h = 18) => new THREE.SphereGeometry(r, w, h);
const cyl = (rt: number, rb: number, h: number, seg = 24) => new THREE.CylinderGeometry(rt, rb, h, seg);
const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 6, 16);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const tor = (r: number, t: number, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 12, 40, arc);

type Mat = THREE.Material;
function add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: Mat,
  x = 0, y = 0, z = 0, shadow = true): THREE.Mesh {
  const m = mesh(geo, mat, x, y, z, shadow);
  parent.add(m);
  return m;
}
/** Lathe profile [[radius,y],...] bottom->top; phiStart=PI puts texture u=0.5 at front (+Z). */
function lathe(pts: [number, number][], seg = 32) {
  return new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(0.001, p[0]), p[1])), seg, Math.PI, Math.PI * 2);
}
/** Partial sphere shell. phi measured so phi=PI/2 is front (+Z), theta from top. */
function shell(r: number, phiStart: number, phiLen: number, thetaStart: number, thetaLen: number) {
  return new THREE.SphereGeometry(r, 28, 20, phiStart, phiLen, thetaStart, thetaLen);
}

// ------------------------------------------------------------- equipment
interface Worn { visual: Required<Pick<Visual3D, 'c1' | 'c2'>> & Visual3D; tag: string }
const SLOT_ALIAS: Record<string, string> = {
  clothing: 'top', outfit: 'top', top: 'top', shirt: 'top', jacket: 'top', dress: 'top',
  pants: 'bottom', bottom: 'bottom', skirt: 'bottom', trousers: 'bottom', jeans: 'bottom', shorts: 'bottom',
  shoes: 'shoes', footwear: 'shoes', hat: 'hat', head: 'hat', headwear: 'hat', cap: 'hat',
  glasses: 'glasses', eyewear: 'glasses', watch: 'watch',
  chain: 'chain', necklace: 'chain', earrings: 'earrings', bag: 'bag',
  gloves: 'gloves', aura: 'aura', mask: 'mask',
};
const PROFILE_ONLY = new Set(['frame', 'title', 'background', 'avatar', 'emoji',
  'win_sound', 'card_back', 'chip_style', 'victory_anim', 'rank']);

function resolveWorn(equipped?: Equipped3D | null, items?: Item3D[] | null): Map<string, Worn> {
  const byId = new Map((items ?? []).map(i => [i.id, i]));
  const out = new Map<string, Worn>();
  const derived: [string, Worn][] = [];
  for (const [slotRaw, val] of Object.entries(equipped ?? {})) {
    if (!val) continue;
    let item: Item3D | undefined;
    let visual: Visual3D | undefined;
    if (typeof val === 'string') { item = byId.get(val); visual = item?.visual; if (!visual) continue; }
    else if ((val as Item3D).visual) { item = val as Item3D; visual = item.visual; }
    else if ((val as Visual3D).c1 || (val as Visual3D).icon) visual = val as Visual3D;
    else continue;
    if (!visual) continue;
    const vis: Visual3D = visual;
    const slot = slotRaw.toLowerCase();
    const cat = (item?.category ?? '').toLowerCase();
    const tag = `${slot} ${cat} ${item?.id ?? ''} ${item?.name ?? ''} ${vis.variant ?? ''} ${vis.icon ?? ''}`.toLowerCase();
    const worn: Worn = { visual: { ...vis, c1: col(vis.c1, '#3d5478'), c2: col(vis.c2, '#d4af37') }, tag };
    if (PROFILE_ONLY.has(slot) || PROFILE_ONLY.has(cat)) continue;
    const canon = SLOT_ALIAS[slot] ?? SLOT_ALIAS[cat];
    if (canon) { if (!out.has(canon)) out.set(canon, worn); continue; }
    // jewelry / accessory routed by what the thing actually is
    const route = /earring|серьг/.test(tag) ? 'earrings'
      : /watch|час/.test(tag) ? 'watch'
      : /glove|перчат/.test(tag) ? 'gloves'
      : /bag|clutch|backpack|tote|сумк|рюкзак|клатч/.test(tag) ? 'bag'
      : /cane|трост/.test(tag) ? 'cane'
      : /bracelet|ring|браслет|кольц/.test(tag) ? 'bracelet'
      : /chain|necklace|pendant|pearl|цеп|ожерель|кулон|жемчуг/.test(tag) ? 'chain'
      : null;
    if (route) derived.push([route, worn]);
  }
  for (const [k, v] of derived) if (!out.has(k)) out.set(k, v);
  return out;
}

// bot outfit keys (appearance.outfit) when no clothing is equipped
const BOT_OUTFITS: Record<string, [string, string, string]> = { // kind, c1, c2
  hoodie_worn: ['hoodie', '#5a5148', '#8a7f6d'], tee_plain: ['tee', '#7a7f87', '#a8adb5'],
  jacket_old: ['jacket', '#4c4438', '#77694f'], tee: ['tee', '#2e5e8c', '#ffffff'],
  hoodie: ['hoodie', '#31572c', '#90a955'], shirt_casual: ['shirt', '#b8c4ce', '#5b7a99'],
  shirt: ['shirt', '#e8e4da', '#8c2f39'], blazer: ['suit', '#2b3a55', '#c9a44a'],
  dress_casual: ['dress', '#7f5539', '#ddb892'], suit: ['suit', '#1d2733', '#d4af37'],
  dress_elegant: ['dress', '#5c1220', '#ffd76a'], tuxedo: ['tuxedo', '#101014', '#ffffff'],
  tuxedo_gold: ['tuxedo', '#1a1408', '#ffd76a'], dress_couture: ['dress', '#3d0a4a', '#e879f9'],
  suit_white: ['suit', '#e9e2cf', '#b8860b'], vip_royal: ['tuxedo', '#2a0a3d', '#ffd76a'],
  vip_black_gold: ['tuxedo', '#050505', '#ffd76a'], tee_white: ['tee', '#f0ead8', '#c9a44a'],
  tee_pink: ['tee', '#e8a0b4', '#ffffff'], hoodie_pink: ['hoodie', '#d98aa8', '#ffffff'],
  hoodie_blue: ['hoodie', '#3a6ea8', '#ffd76a'],
  jacket_denim: ['jacket', '#33526e', '#d9a05b'], jacket_leather: ['jacket', '#1c1a1e', '#c0c6ce'],
  suit_burgundy: ['suit', '#4a1420', '#d4af37'], coat_camel: ['coat', '#b08954', '#5a3d22'],
  dress_emerald: ['dress', '#0d4d3a', '#ffd76a'], dress_black: ['dress', '#141418', '#d4af37'],
  sweater_festive: ['sweater', '#8c1d2f', '#f2ead8'],
};

// base accessory keys (editor / bot wealth tier) -> worn slot + colours + tag.
// Legacy bot keys glasses/chain/earrings/watch = first of each kind.
const BASE_ACCESSORIES_3D: Record<string, [string, string, string, string]> = {
  glasses: ['glasses', '#1a1a1a', '#d4af37', 'glasses aviator'],
  glasses_aviator: ['glasses', '#14141c', '#2a3444', 'glasses aviator'],
  glasses_round: ['glasses', '#3a2a18', '#b8c9d9', 'glasses round'],
  glasses_heart: ['glasses', '#d94f7a', '#ffb3c9', 'glasses heart'],
  monocle: ['glasses', '#c9a44a', '#d9e6f2', 'glasses monocle'],
  earrings: ['earrings', '#d4af37', '#8a6d1f', 'earrings'],
  earrings_gold: ['earrings', '#d4af37', '#8a6d1f', 'earrings'],
  earrings_pearl: ['earrings', '#f2ead8', '#c9bfa8', 'earrings pearl'],
  chain: ['chain', '#d4af37', '#fff2c4', 'chain pendant'],
  chain_gold: ['chain', '#d4af37', '#fff2c4', 'chain pendant'],
  chain_silver: ['chain', '#c0c6ce', '#ffffff', 'chain pendant'],
  necklace_pearl: ['chain', '#f2ead8', '#d9cdb4', 'chain pearl necklace'],
  watch: ['watch', '#2b3a55', '#6e4a26', 'watch'],
  watch_classic: ['watch', '#2b3a55', '#6e4a26', 'watch'],
  watch_gold: ['watch', '#c9a44a', '#8a6d1f', 'watch'],
};

// base hat keys (editor) -> colours + tag for buildHat
const BASE_HATS_3D: Record<string, [string, string, string]> = {
  cap_black: ['#1c1c22', '#c9a44a', 'hat cap'],
  beanie: ['#37474f', '#90a4ae', 'hat beanie'],
  beret: ['#5c1220', '#2a0a10', 'hat beret'],
  fedora_black: ['#141418', '#c9a44a', 'hat fedora'],
  panama: ['#e8dcc0', '#5a3d22', 'hat fedora panama'],
  top_hat: ['#101014', '#c9a44a', 'hat top'],
  cowboy: ['#6e4a26', '#3a2410', 'hat cowboy'],
  ushanka: ['#4a3a2a', '#8a7a5e', 'hat ushanka'],
  santa_hat: ['#b02334', '#f5f0e6', 'hat santa'],
};

type Garment = 'tee' | 'shirt' | 'suit' | 'tuxedo' | 'hoodie' | 'sweater' | 'jacket' | 'coat' | 'dress' | 'top';
function garmentKind(tag: string, f: boolean): Garment {
  if (/dress|gown|mermaid|плать|👗/.test(tag)) return 'dress';
  if (/tuxedo|смокинг|фрак|🤵/.test(tag)) return 'tuxedo';
  if (/hoodie|худи/.test(tag)) return 'hoodie';
  if (/sweater|свитер/.test(tag)) return 'sweater';
  if (/coat|kimono|манто|пальто|кимоно|🦊/.test(tag)) return 'coat';
  if (/jacket|пиджак|куртк|🧥/.test(tag)) return 'jacket';
  if (/suit|blazer|костюм/.test(tag)) return 'suit';
  if (/shirt|рубашк|👔/.test(tag)) return 'shirt';
  if (/tee|футболк/.test(tag)) return 'tee';
  // NB: bare "top" is also a slot name in the tag, so only variant-style
  // top_* / tank / crop / bustier count as a sleeveless top
  if (/top_|tank|crop|bustier|satin|sequin|muscle|👚|🎽/.test(tag)) return 'top';
  return f ? 'dress' : 'shirt';
}

// ------------------------------------------------------------------ face
interface FaceOpts {
  f: boolean; skin: string; hair: string; eye: string; eyeShape: number;
  brows: number; nose: number; lips: number; lip: string; makeup: number;
  lashes: number; beard: number; mustache: boolean; freckles: boolean; tattooFace: boolean;
  mark: number; tattooColor: string; tattooMotif: number;
}
/** Base face from materials.faceTex, repainted with eye colour / makeup / beard. */
function faceTexture(o: FaceOpts): THREE.Texture {
  const base = faceTex(o.skin, { female: o.f, beard: false, lip: o.lip });
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.drawImage(base.image as CanvasImageSource, 0, 0);
  const cx = 128, eyeY = 112;
  // blush / contour by makeup
  const blushA = o.f ? 0.10 + o.makeup * 0.10 : o.makeup * 0.05;
  if (blushA > 0.01) {
    g.fillStyle = `rgba(224,110,120,${blushA})`;
    for (const dx of [-52, 52]) { g.beginPath(); g.ellipse(cx + dx, 148, 21, 12, 0, 0, 7); g.fill(); }
  }
  for (const s of [-1, 1]) {
    const ex = cx + s * 36;
    // eyeshadow
    if (o.makeup > 0) {
      g.fillStyle = `rgba(110,70,110,${0.10 + o.makeup * 0.09})`;
      g.beginPath(); g.ellipse(ex, eyeY - 11, 19, 9, 0, Math.PI, 7); g.fill();
    }
    // eye white by shape: 0 almond / 1 round / 2 narrow
    const ew = [17, 15, 18][o.eyeShape] ?? 17, eh = [10, 12, 7][o.eyeShape] ?? 10;
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(ex, eyeY, ew, eh, 0, 0, 7); g.fill();
    g.fillStyle = o.eye; g.beginPath(); g.arc(ex, eyeY, 7.5, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(ex, eyeY, 7.5, 0, 7); g.stroke();
    g.fillStyle = '#0c0c0c'; g.beginPath(); g.arc(ex, eyeY, 3.6, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + 2.5, eyeY - 3, 2, 0, 7); g.fill();
    // liner + lashes
    const liner = (o.f ? 3 : 2.4) + o.makeup * 1.1;
    g.strokeStyle = 'rgba(24,16,12,.92)'; g.lineWidth = liner; g.lineCap = 'round';
    g.beginPath(); g.ellipse(ex, eyeY - 1, ew, eh, 0, Math.PI * 1.04, Math.PI * 1.96); g.stroke();
    if (o.makeup >= 2) { // wing
      g.beginPath(); g.moveTo(ex + s * ew, eyeY - 3);
      g.lineTo(ex + s * (ew + 9), eyeY - 9); g.stroke();
    }
    const lashN = o.lashes * 3 + (o.makeup >= 2 ? 3 : 0);
    g.lineWidth = 1.8;
    for (let i = 0; i < lashN; i++) {
      const a = Math.PI * (1.15 + 0.7 * (lashN === 1 ? 0.5 : i / (lashN - 1)));
      const x0 = ex + Math.cos(a) * ew, y0 = eyeY - 1 + Math.sin(a) * eh;
      g.beginPath(); g.moveTo(x0, y0);
      g.lineTo(x0 + Math.cos(a) * (4 + o.lashes * 2.5), y0 + Math.sin(a) * (4 + o.lashes * 2.5)); g.stroke();
    }
    // brow: 0 straight / 1 arched / 2 thick, coloured by hair
    g.strokeStyle = shade(o.hair, 0.8); g.globalAlpha = 0.92;
    g.lineWidth = (o.f ? 4.5 : 6) + (o.brows === 2 ? 3 : 0);
    const arch = o.brows === 1 ? 12 : o.brows === 2 ? 6 : 3;
    g.beginPath(); g.moveTo(ex - 19, 90);
    g.quadraticCurveTo(ex, 90 - arch, ex + 19, 89); g.stroke();
    g.globalAlpha = 1;
  }
  // nose width shading
  const nw = [6, 8, 11][o.nose] ?? 8;
  g.fillStyle = 'rgba(110,60,40,.5)';
  for (const dx of [-nw, nw]) { g.beginPath(); g.ellipse(cx + dx, 152, 4, 2.6, 0, 0, 7); g.fill(); }
  if (o.freckles) {
    g.fillStyle = 'rgba(140,85,45,.55)';
    let seed = 17; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 46; i++) {
      const x = cx + (rnd() - 0.5) * 104, y = 138 + rnd() * 26;
      g.beginPath(); g.arc(x, y, 1.3 + rnd() * 1.2, 0, 7); g.fill();
    }
  }
  // lips: 0 thin / 1 medium / 2 full
  const lw = [17, 21, 25][o.lips] ?? 21, lh = [5.5, 8, 10.5][o.lips] ?? 8;
  g.fillStyle = o.lip;
  g.beginPath(); g.ellipse(cx, 178, lw, lh, 0, 0, 7); g.fill();
  g.strokeStyle = 'rgba(90,30,35,.7)'; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(cx - lw + 2, 178); g.quadraticCurveTo(cx, 182, cx + lw - 2, 178); g.stroke();
  if (o.makeup >= 2) {
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.beginPath(); g.ellipse(cx - 6, 174, 8, 3, -0.3, 0, 7); g.fill();
  }
  // beard / mustache painted layer (3D shell added for levels 2-3)
  const beardCol = shade(o.hair, 0.72);
  if (o.beard === 1) { // stubble speckle
    g.fillStyle = beardCol; g.globalAlpha = 0.30;
    let seed = 41; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 700; i++) {
      const a = rnd() * Math.PI, r = 34 + rnd() * 30;
      const x = cx + Math.cos(a) * r, y = 172 + Math.sin(a) * r * 0.78;
      if (Math.abs(x - cx) < lw + 3 && y < 192) continue;
      g.fillRect(x, y, 2, 2);
    }
    g.globalAlpha = 1;
  } else if (o.beard >= 2) {
    g.fillStyle = beardCol; g.globalAlpha = 0.95;
    g.beginPath(); g.ellipse(cx, 196, 56, 44, 0, 0, Math.PI); g.fill();
    g.beginPath(); g.ellipse(cx, 170, 30, 10, 0, 0, Math.PI); g.fill();
    g.globalAlpha = 1;
    // re-draw lips over beard
    g.fillStyle = o.lip;
    g.beginPath(); g.ellipse(cx, 178, lw, lh, 0, 0, 7); g.fill();
  }
  if (o.mustache && o.beard < 2) {
    g.fillStyle = beardCol;
    for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(cx + s * 13, 167, 15, 5.5, s * 0.25, 0, 7); g.fill();
    }
  }
  // 10.7 face mark, painted into the face texture
  if (o.mark === 1 || o.mark === 2) { // mole by lips / on cheek
    g.fillStyle = '#3a2417';
    g.beginPath(); g.arc(o.mark === 1 ? cx + 34 : cx + 52, o.mark === 1 ? 166 : 140, 3.4, 0, 7); g.fill();
  } else if (o.mark === 3) { // brow scar
    g.strokeStyle = 'rgba(245,220,190,.9)'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - 44, 76); g.lineTo(cx - 33, 94); g.stroke();
    g.strokeStyle = 'rgba(150,100,70,.55)'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(cx - 44, 76); g.lineTo(cx - 33, 94); g.stroke();
  }
  if (o.tattooFace) {
    // motif glyph on the cheek (0 = classic spiral waves)
    const mx = cx + 56, my = 132;
    g.strokeStyle = o.tattooColor; g.fillStyle = o.tattooColor;
    g.globalAlpha = 0.9; g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round';
    const m = o.tattooMotif;
    if (m === 1) { // rose
      g.beginPath(); g.arc(mx, my - 2, 8, 0, 7); g.stroke();
      g.beginPath(); g.arc(mx, my - 2, 4.4, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(mx, my + 6); g.quadraticCurveTo(mx - 2, my + 11, mx - 6, my + 13); g.stroke();
    } else if (m === 2) { // spade
      g.beginPath(); g.moveTo(mx, my - 11);
      g.bezierCurveTo(mx + 3, my - 5, mx + 10, my - 2, mx + 10, my + 3);
      g.arc(mx + 5, my + 3, 5, 0, Math.PI * 0.9);
      g.lineTo(mx + 3, my + 12); g.lineTo(mx - 3, my + 12);
      g.arc(mx - 5, my + 3, 5, Math.PI * 0.1, Math.PI);
      g.bezierCurveTo(mx - 10, my - 2, mx - 3, my - 5, mx, my - 11); g.fill();
    } else if (m === 3) { // crown
      g.beginPath(); g.moveTo(mx - 10, my + 7); g.lineTo(mx - 11, my - 5);
      g.lineTo(mx - 4, my + 1); g.lineTo(mx, my - 9); g.lineTo(mx + 4, my + 1);
      g.lineTo(mx + 11, my - 5); g.lineTo(mx + 10, my + 7); g.closePath(); g.fill();
      g.fillRect(mx - 10, my + 8.5, 20, 2.6);
    } else if (m === 4) { // crescent
      g.beginPath(); g.arc(mx, my, 10, Math.PI * 0.35, Math.PI * 1.65); g.stroke();
      g.lineWidth = 3.4;
      g.beginPath(); g.arc(mx + 3, my, 8, Math.PI * 0.42, Math.PI * 1.58); g.stroke();
    } else if (m === 5) { // flame
      g.beginPath(); g.moveTo(mx, my - 12);
      g.bezierCurveTo(mx + 2, my - 6, mx + 8, my - 4, mx + 8, my + 2);
      g.arc(mx, my + 2, 8, 0, Math.PI);
      g.bezierCurveTo(mx - 8, my - 4, mx - 2, my - 6, mx, my - 12); g.fill();
    } else if (m === 6) { // dice
      g.strokeRect(mx - 9, my - 9, 18, 18);
      for (const [dx, dy] of [[-4.5, -4.5], [4.5, -4.5], [0, 0], [-4.5, 4.5], [4.5, 4.5]]) {
        g.beginPath(); g.arc(mx + dx, my + dy, 2, 0, 7); g.fill();
      }
    } else if (m === 7) { // geometry
      g.beginPath(); g.arc(mx, my, 10, 0, 7); g.stroke();
      g.beginPath(); g.moveTo(mx, my - 10); g.lineTo(mx + 8.7, my + 5);
      g.lineTo(mx - 8.7, my + 5); g.closePath(); g.stroke();
    } else {
      g.beginPath(); g.arc(mx, my, 9, 0.4, 5.4); g.stroke();
      g.beginPath(); g.arc(mx, my, 4.5, 2.2, 7.4); g.stroke();
    }
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  base.dispose();
  return t;
}

// ------------------------------------------------------------------ hair
interface HairCtx { head: THREE.Group; mat: Mat; matDark: Mat; rx: number; ry: number; rz: number }
/** Crown cap leaving the face open (front = +Z). drop = how low at back/sides. */
function hairCap(ctx: HairCtx, drop = 0.66, lift = 0.012, squashY = 1) {
  const r = ctx.rx + 0.014;
  const m = add(ctx.head, shell(r, Math.PI / 2 + 0.62, Math.PI * 2 - 1.24, 0, Math.PI * drop),
    ctx.mat, 0, lift, -0.008);
  m.scale.set(1, (ctx.ry / ctx.rx) * squashY, ctx.rz / ctx.rx);
  m.material = ctx.mat;
  (m.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  // crown dome so the hairline reads from the front
  const dome = add(ctx.head, sph(r, 28, 20), ctx.mat, 0, ctx.ry * 0.42 + lift, -0.02);
  dome.scale.set(1, 0.62 * squashY, ctx.rz / ctx.rx);
  return m;
}
function backPanel(ctx: HairCtx, len: number, width = 1, zOff = -0.085, wavy = false) {
  const p = add(ctx.head, cap(0.085 * width, len), ctx.mat, 0, -len / 2 + 0.02, zOff);
  p.scale.set(1.35, 1, 0.55);
  if (wavy) for (let i = 0; i < 5; i++) {
    const b = add(ctx.head, sph(0.055 * width, 14, 10), i % 2 ? ctx.matDark : ctx.mat,
      (i % 2 ? 1 : -1) * 0.075 * width, -0.08 - i * (len / 4.6), zOff - 0.02);
    b.scale.set(1, 1.25, 0.7);
  }
  return p;
}
function sideStrands(ctx: HairCtx, len: number, r = 0.038, z = 0.015) {
  for (const s of [-1, 1])
    add(ctx.head, cap(r, len), ctx.mat, s * (ctx.rx + 0.012), -len / 2 + 0.03, z);
}
function fringe(ctx: HairCtx, sweep = 0, thick = 0.045) {
  const fr = add(ctx.head, cap(0.085, 0.1), ctx.mat, sweep, ctx.ry * 0.62, ctx.rz * 0.72);
  fr.scale.set(1.25, 0.55, 0.62); fr.rotation.z = sweep * 2.2; fr.rotation.x = 0.35;
  void thick;
  return fr;
}
function ponytail(ctx: HairCtx, tieY: number, len: number, root: THREE.Group) {
  const tail = new THREE.Group();
  tail.position.set(0, tieY, -ctx.rz - 0.01);
  const seg = add(tail, cap(0.045, len), ctx.mat, 0, -len / 2, -0.05);
  seg.rotation.x = 0.28;
  const tip = add(tail, sph(0.042, 14, 10), ctx.matDark, 0, -len - 0.06, -0.05 - Math.sin(0.28) * len * 0.55);
  tip.scale.set(0.9, 1.5, 0.9);
  add(ctx.head, sph(0.052, 16, 12), ctx.mat, 0, tieY, -ctx.rz - 0.005);
  ctx.head.add(tail);
  root.userData.hairTail = tail;
  return tail;
}
function buildHair(style: number, ctx: HairCtx, root: THREE.Group) {
  const { head, mat, matDark } = ctx;
  switch (style) {
    case 11: break; // bald
    case 2: case 17: { // ёжик / базз: buzz shell (+ spikes for 2)
      const m = add(head, shell(ctx.rx + 0.006, Math.PI / 2 + 0.5, Math.PI * 2 - 1.0, 0, Math.PI * 0.6),
        matDark, 0, 0.004, -0.004);
      m.scale.set(1, ctx.ry / ctx.rx, ctx.rz / ctx.rx);
      (matDark as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      if (style === 2) for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const sp = add(head, new THREE.ConeGeometry(0.014, 0.045, 6), mat,
          Math.cos(a) * ctx.rx * 0.55, ctx.ry * 0.92, Math.sin(a) * ctx.rz * 0.55 - 0.01);
        sp.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      }
      break;
    }
    case 8: case 31: { // ирокез / фоксхок
      hairCap(ctx, 0.42, 0.002, 0.8);
      const tall = style === 8 ? 0.17 : 0.09, n = style === 8 ? 9 : 7;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), z = 0.085 - t * 0.19;
        const h = tall * (0.55 + 0.45 * Math.sin(Math.PI * (0.15 + t * 0.7)));
        const fin = add(head, box(0.018, h, 0.045), i % 2 ? matDark : mat,
          0, ctx.ry * 0.88 + h / 2 - t * 0.035, z);
        fin.rotation.x = -0.25 + t * 0.55;
      }
      break;
    }
    case 18: case 7: case 19: { // афро / кудри / короткие кудри
      const R = style === 18 ? 0.175 : style === 7 ? 0.15 : 0.135;
      const n = style === 18 ? 42 : 34;
      let seed = 7 + style; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let i = 0; i < n; i++) {
        const phi = rnd() * Math.PI * 2, theta = rnd() * Math.PI * (style === 7 ? 0.78 : 0.62);
        const x = Math.sin(theta) * Math.cos(phi) * R;
        const y = Math.cos(theta) * R * 0.95 + 0.03;
        const z = Math.sin(theta) * Math.sin(phi) * R - 0.015;
        if (z > 0.07 && y < 0.05) continue; // keep face clear
        add(head, sph(0.032 + rnd() * 0.02, 12, 10), i % 3 ? mat : matDark, x, y, z);
      }
      if (style === 7) { backPanel(ctx, 0.3, 0.95, -0.09, true); sideStrands(ctx, 0.26, 0.042); }
      break;
    }
    case 4: case 27: case 28: { // длинные / волны / прямые
      hairCap(ctx, 0.7);
      backPanel(ctx, style === 28 ? 0.52 : 0.46, 1.05, -0.09, style === 27);
      sideStrands(ctx, style === 28 ? 0.42 : 0.36, 0.04, 0.02);
      if (style === 27) fringe(ctx, 0.03);
      break;
    }
    case 29: { // шэг / волк: layered + fringe
      hairCap(ctx, 0.72, 0.016, 1.05);
      backPanel(ctx, 0.34, 1.1, -0.09, true);
      sideStrands(ctx, 0.3, 0.046, 0.025);
      fringe(ctx, -0.02);
      for (const s of [-1, 1]) {
        const spike = add(head, new THREE.ConeGeometry(0.04, 0.16, 8), matDark,
          s * (ctx.rx + 0.02), -0.16, -0.03);
        spike.rotation.x = Math.PI; spike.rotation.z = s * 0.18;
      }
      break;
    }
    case 9: case 22: { // каре / асимметричное каре
      hairCap(ctx, 0.74);
      backPanel(ctx, 0.2, 1.08, -0.088);
      add(head, cap(0.042, 0.17), mat, -(ctx.rx + 0.014), -0.06, 0.02);
      add(head, cap(0.042, style === 22 ? 0.3 : 0.17), mat,
        ctx.rx + 0.014, style === 22 ? -0.13 : -0.06, 0.02);
      fringe(ctx, style === 22 ? 0.035 : 0);
      break;
    }
    case 5: case 23: case 24: { // хвосты
      hairCap(ctx, 0.66);
      const tieY = style === 23 ? 0.13 : style === 24 ? -0.05 : 0.05;
      ponytail(ctx, tieY, style === 24 ? 0.34 : 0.4, root);
      if (style === 5) fringe(ctx, 0.025);
      break;
    }
    case 6: case 16: { // пучок / мужской пучок
      hairCap(ctx, 0.64);
      const bunR = style === 16 ? 0.052 : 0.075;
      const bun = add(head, sph(bunR, 18, 14), mat, 0,
        style === 16 ? 0.15 : 0.135, style === 16 ? -0.07 : -0.095);
      bun.scale.set(1, 0.88, 1);
      const wrap = add(head, tor(bunR * 0.82, 0.014), matDark, 0, bun.position.y - 0.02, bun.position.z + 0.01);
      wrap.rotation.x = Math.PI / 2.4;
      if (style === 6) sideStrands(ctx, 0.12, 0.026, 0.03);
      break;
    }
    case 25: { // два пучка
      hairCap(ctx, 0.66);
      for (const s of [-1, 1]) {
        const bun = add(head, sph(0.062, 18, 14), mat, s * 0.105, 0.115, -0.03);
        bun.scale.set(1, 0.9, 1);
      }
      fringe(ctx, 0);
      break;
    }
    case 26: { // косы: two braided chains + cap
      hairCap(ctx, 0.68);
      fringe(ctx, 0);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const b = add(head, sph(0.034 - i * 0.002, 12, 10), i % 2 ? matDark : mat,
            s * (ctx.rx + 0.03) + (i % 2 ? s * 0.012 : -s * 0.012), -0.02 - i * 0.052, 0.045);
          b.scale.set(1, 1.2, 1);
        }
      }
      break;
    }
    case 20: hairCap(ctx, 0.66); fringe(ctx, 0); sideStrands(ctx, 0.14, 0.034); break; // чёлка
    case 21: { // пикси
      hairCap(ctx, 0.58, 0.01, 0.92);
      fringe(ctx, 0.045);
      for (const s of [-1, 1]) add(head, cap(0.028, 0.07), mat, s * (ctx.rx + 0.006), -0.03, 0.035);
      break;
    }
    case 15: { // шторки: centre-part curtains
      hairCap(ctx, 0.62, 0.014);
      for (const s of [-1, 1]) {
        const cur = add(head, cap(0.04, 0.13), mat, s * 0.062, 0.045, ctx.rz * 0.78);
        cur.rotation.z = s * 0.38; cur.rotation.x = 0.18;
      }
      break;
    }
    case 14: { // квифф: raised front sweep
      hairCap(ctx, 0.56, 0.008);
      const q = add(head, cap(0.07, 0.09), mat, 0, ctx.ry * 0.95, 0.045);
      q.scale.set(1.15, 0.75, 1); q.rotation.x = -0.5;
      break;
    }
    case 13: { // андеркат: volume top, tight sides
      hairCap(ctx, 0.4, 0.02, 1.02);
      const top = add(head, cap(0.075, 0.1), mat, 0.012, ctx.ry * 0.82, -0.005);
      top.scale.set(1.2, 0.72, 1.25); top.rotation.z = -0.14;
      break;
    }
    case 12: case 3: { // фейд / бокс: tight sides
      hairCap(ctx, style === 12 ? 0.46 : 0.54, 0.006, 0.94);
      break;
    }
    case 10: { // зализанные: slicked back, glossy sweep lines
      hairCap(ctx, 0.6, 0.004, 0.9);
      for (let i = -2; i <= 2; i++) {
        const line = add(head, cap(0.012, 0.13), matDark, i * 0.038, ctx.ry * 0.9, -0.015, false);
        line.rotation.x = Math.PI / 2.25;
      }
      break;
    }
    case 1: case 30: { // пробор / боковой пробор с чёлкой
      hairCap(ctx, 0.62, 0.01);
      const sweep = add(head, cap(0.068, 0.09), mat, 0.035, ctx.ry * 0.78, 0.05);
      sweep.scale.set(1.25, 0.6, 0.85); sweep.rotation.z = -0.32;
      if (style === 30) fringe(ctx, 0.05);
      break;
    }
    default: hairCap(ctx, 0.62, 0.01); break; // 0 короткая
  }
}

// ------------------------------------------------------------------ build
export function buildCharacter(
  appearance?: Appearance3D | null,
  equipped?: Equipped3D | null,
  items?: Item3D[] | null,
): THREE.Group {
  const a: Appearance3D = appearance ?? {};
  const f = a.gender === 'f';
  const skinTone = SKIN_TONES3D[clamp(a.skin, 0, 9, 2)];
  const hairColor = col(a.hairColor, '#3a2417');
  const eyeColor = col(a.eyeColor, '#4a2f1d');
  const body = clamp(a.body, 0, 7, 4);
  const muscle = clamp(a.muscle, 0, 3, f ? 0 : 1);
  const bust = f ? clamp(a.bust, 0, 3, 1) : 0;
  const makeup = clamp(a.makeup, 0, 3, f ? 1 : 0);
  const beard = f ? 0 : clamp(a.beard, 0, 3, 0);
  const mustache = !f && !!a.mustache;
  const tattoo = clamp(a.tattoo, 0, 9, 0);
  const tattooMotif = clamp(a.tattooMotif, 0, 7, 0);
  const lipColor = col(a.lipColor || undefined, f ? '#c05a68' : shade(skinTone, 0.78));
  const hairStyle = ((Math.round(a.hairStyle ?? (f ? 4 : 1)) % 32) + 32) % 32;

  const worn = resolveWorn(equipped, items);
  for (const key of [a.accessory, a.accessory2]) {
    const baseAcc = key ? BASE_ACCESSORIES_3D[key] : undefined;
    if (baseAcc && !worn.has(baseAcc[0]))
      worn.set(baseAcc[0], { visual: { icon: baseAcc[0], c1: baseAcc[1], c2: baseAcc[2] }, tag: baseAcc[3] });
  }
  const baseHat = a.hat ? BASE_HATS_3D[a.hat] : undefined;
  if (baseHat && !worn.has('hat'))
    worn.set('hat', { visual: { icon: 'hat', c1: baseHat[0], c2: baseHat[1] }, tag: baseHat[2] });
  const bot = !worn.has('top') && a.outfit ? BOT_OUTFITS[a.outfit] : undefined;
  const topW = worn.get('top');
  const kind: Garment = bot ? (bot[0] as Garment)
    : topW ? garmentKind(topW.tag, f)
    : f ? 'dress' : 'suit';
  const c1 = bot ? bot[1] : topW ? topW.visual.c1 : f ? '#5c1220' : '#1d2733';
  const c2 = bot ? bot[2] : topW ? topW.visual.c2 : f ? '#d4af37' : '#d4af37';
  const bottomW = worn.get('bottom');
  const bottomKind = bottomW
    ? (/skirt|юбк/.test(bottomW.tag) ? 'skirt' : /short|шорт/.test(bottomW.tag) ? 'shorts' : 'pants')
    : kind === 'dress' ? 'none' : 'pants';
  const bottomC = bottomW ? bottomW.visual.c1
    : kind === 'suit' || kind === 'tuxedo' ? shade(c1, 0.82) : '#2c3547';
  const bottomC2 = bottomW ? bottomW.visual.c2 : c2;

  // ---- body metrics (metres). body 0..7 slim->large, muscle/bust add mass.
  const bwT = body / 7;
  const shoulderHalf = (f ? 0.158 : 0.178) + bwT * 0.062 + muscle * (f ? 0.006 : 0.013) + bust * 0.003;
  const chestHalf = shoulderHalf * 0.92 + bust * 0.008;
  const waistHalf = (f ? 0.108 : 0.132) + bwT * 0.068 - muscle * (f ? 0.002 : 0.007) + bust * 0.002;
  const hipHalf = (f ? 0.152 : 0.14) + bwT * 0.058 + bust * 0.004;
  const depthK = 0.66 + bwT * 0.14; // torso z/x ratio
  const armR = 0.042 + bwT * 0.02 + muscle * (f ? 0.004 : 0.009);
  const legR = 0.062 + bwT * 0.032 + muscle * 0.004;
  const neckR = 0.042 + bwT * 0.014 + muscle * 0.005;

  const skinMat = std(skinTone, 0.62);
  const skinDark = std(shade(skinTone, 0.88), 0.65);
  const hairMat = std(hairColor, 0.78);
  const hairDark = std(shade(hairColor, 0.68), 0.82);
  const clothMat = std(c1, kind === 'dress' || kind === 'top' ? 0.5 : 0.72);
  const clothDark = std(shade(c1, 0.72), 0.75);
  const accentMat = std(c2, 0.45, 0.25);
  const bottomMat = std(bottomC, 0.78);
  const tattooMat = std(col(a.tattooColor, '#23283e'), 0.7);

  const root = new THREE.Group();
  root.name = 'character3d';

  // ---- legs (hip pivots at y=0.92)
  const limbs: Record<string, THREE.Group> = {};
  const parts: Record<string, THREE.Group> = {};
  const shoeW = worn.get('shoes');
  const shoeTag = shoeW?.tag ?? '';
  const shoeKind = /heel|каблук|👠/.test(shoeTag) ? 'heels'
    : /boot|сапог|ботин/.test(shoeTag) ? 'boots'
    : /sneak|sport|trainer|runner|кроссов|👟/.test(shoeTag) ? 'sneakers'
    : shoeW ? 'oxford' : kind === 'dress' && f ? 'heels' : 'oxford';
  const shoeC = shoeW ? shoeW.visual.c1 : '#1b1512';
  const shoeC2 = shoeW ? shoeW.visual.c2 : '#d4af37';
  const shoeMat = std(shoeC, shoeKind === 'sneakers' ? 0.7 : 0.32, 0.08);
  const soleMat = std(shoeKind === 'sneakers' ? shade(shoeC2, 1) : '#241a12', 0.6);

  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * hipHalf * 0.52, 0.92, 0);
    const thighMat = bottomKind === 'pants' || bottomKind === 'shorts' ? bottomMat : skinMat;
    const thigh = add(hip, cap(legR * (bottomKind === 'pants' ? 1.06 : 1), 0.3), thighMat, 0, -0.21, 0);
    thigh.scale.z = 0.92;
    if (bottomKind === 'shorts') {
      const cuff = add(hip, cyl(legR * 1.12, legR * 1.16, 0.07, 18), std(bottomC2, 0.75), 0, -0.36, 0);
      cuff.scale.z = 0.92;
    }
    const knee = new THREE.Group(); knee.position.y = -0.44; hip.add(knee);
    const shinMat = bottomKind === 'pants' ? bottomMat : skinMat;
    const shin = add(knee, cap(legR * (bottomKind === 'pants' ? 0.82 : 0.72), 0.28), shinMat, 0, -0.19, 0);
    shin.scale.z = 0.9;
    if (shoeKind === 'boots') {
      const boot = add(knee, cyl(legR * 0.92, legR * 0.98, 0.24, 18), shoeMat, 0, -0.3, 0);
      boot.scale.z = 0.92;
    }
    // shoe: toe toward +Z, sole at y≈-0.92 rel. hip (ground)
    const shoe = new THREE.Group();
    shoe.position.set(0, shoeKind === 'heels' ? -0.4 : -0.455, 0.035); knee.add(shoe);
    const upper = add(shoe, sph(0.062, 20, 14), shoeMat, 0, 0.028, 0.035);
    upper.scale.set(0.82, shoeKind === 'heels' ? 0.52 : 0.66, 2.05);
    const sole = add(shoe, box(0.095, 0.026, 0.26), soleMat, 0, -0.012, 0.04);
    sole.scale.x = 1;
    if (shoeKind === 'sneakers') {
      sole.position.y = 0.004;
      add(shoe, box(0.1, 0.02, 0.27), std('#f2efe8', 0.7), 0, -0.015, 0.04);
      for (let i = 0; i < 3; i++)
        add(shoe, box(0.07, 0.012, 0.02), std(shoeC2, 0.6), 0, 0.062 - i * 0.008, 0.02 + i * 0.035, false);
    }
    if (shoeKind === 'heels') {
      add(shoe, cyl(0.011, 0.017, 0.085, 10), shoeMat, 0, -0.0375, -0.075);
      sole.rotation.x = 0.32; sole.position.y = 0.004;
    }
    root.add(hip);
    limbs[s < 0 ? 'legL' : 'legR'] = hip;
    parts[s < 0 ? 'kneeL' : 'kneeR'] = knee;
  }

  // ---- pelvis / skirt / coat skirt
  const pelvis = add(root, sph(hipHalf, 26, 18),
    bottomKind === 'none' ? clothMat : bottomMat, 0, 0.95, 0);
  pelvis.scale.set(1, 0.78, depthK + 0.08);
  if (bottomKind === 'pants' || bottomKind === 'shorts') {
    const belt = add(root, cyl(waistHalf * 1.04, waistHalf * 1.08, 0.055, 28), clothDark, 0, 1.045, 0);
    belt.scale.z = depthK + 0.06;
    add(root, box(0.055, 0.04, 0.018), MAT.gold(), 0, 1.045, waistHalf * (depthK + 0.06) + 0.012, false);
  }
  if (bottomKind === 'skirt' || kind === 'dress') {
    const skirtMat = bottomKind === 'skirt' ? bottomMat : clothMat;
    const flare = bottomKind === 'skirt' ? 0.3 : 0.34;
    const skirt = add(root, lathe([
      [flare, 0], [flare * 0.92, 0.16], [hipHalf * 1.12, 0.34], [waistHalf * 1.02, 0.5],
    ]), std(bottomKind === 'skirt' ? bottomC : c1, 0.52, 0, { side: THREE.DoubleSide }), 0, 0.56, 0);
    skirt.scale.z = 0.82;
    const hem = add(root, tor(flare, 0.014), bottomKind === 'skirt' ? std(bottomC2, 0.5, 0.2) : accentMat, 0, 0.565, 0, false);
    hem.rotation.x = Math.PI / 2; hem.scale.set(1, 0.82, 1);
    void skirtMat;
  }
  if (kind === 'coat') {
    const coatSkirt = add(root, lathe([
      [hipHalf * 1.28, 0], [hipHalf * 1.16, 0.24], [waistHalf * 1.06, 0.46],
    ]), std(c1, 0.68, 0, { side: THREE.DoubleSide }), 0, 0.58, 0);
    coatSkirt.scale.z = depthK + 0.1;
  }

  // ---- torso group (waist pivot y=1.02): garment, arms, neck, head
  const bodyG = new THREE.Group(); bodyG.position.y = 1.02; root.add(bodyG);
  const chestY = 0.3, shoulderY = 0.42; // rel. waist => 1.32 / 1.44 abs
  const torsoTopY = kind === 'top' ? 0.34 : 0.46;
  const torsoMat = kind === 'suit' || kind === 'tuxedo' || kind === 'jacket' || kind === 'coat'
    ? std('#ffffff', 0.68, 0, {
        map: suitTex(c1, kind === 'tuxedo' ? '#f6f1e4' : '#f2ead8',
          kind === 'tuxedo' ? c2 : shade(c2, 0.85)),
      })
    : clothMat;
  const torso = add(bodyG, lathe([
    [waistHalf * 1.02, -0.06], [waistHalf, 0.08],
    [(waistHalf + chestHalf) / 2, 0.2], [chestHalf, chestY],
    [shoulderHalf * 0.94, 0.4], [shoulderHalf * 0.62, torsoTopY],
    [neckR * 1.7, torsoTopY + 0.035],
  ]), torsoMat, 0, 0, 0);
  torso.scale.z = depthK;
  if (body >= 5) { // belly mass under garment
    const belly = add(bodyG, sph(waistHalf * 0.92, 22, 16), clothMat, 0, 0.06, waistHalf * depthK * 0.42);
    belly.scale.set(0.95, 1.05, 0.72);
  }
  if (f && bust > 0 && kind !== 'hoodie') {
    for (const s of [-1, 1]) {
      const b = add(bodyG, sph(0.052 + bust * 0.013, 20, 14), clothMat,
        s * chestHalf * 0.42, chestY - 0.015, chestHalf * depthK * 0.78);
      b.scale.set(1, 0.92, 0.78);
    }
  }
  if (muscle >= 2 && !f) { // pecs / traps hint
    for (const s of [-1, 1]) {
      const p = add(bodyG, sph(0.07, 18, 12), clothMat, s * chestHalf * 0.45, chestY + 0.02, chestHalf * depthK * 0.72);
      p.scale.set(1.15, 0.8, 0.6);
    }
  }
  // garment details
  const frontZ = chestHalf * depthK;
  if (kind === 'tee' || kind === 'top') {
    const stripe = add(bodyG, cyl(chestHalf * 1.005, chestHalf * 1.01, 0.05, 28), accentMat, 0, 0.16, 0, false);
    stripe.scale.z = depthK;
    const collar = add(bodyG, tor(neckR * 1.55, 0.016), accentMat, 0, torsoTopY + 0.01, 0.01, false);
    collar.rotation.x = Math.PI / 2.25;
  }
  if (kind === 'shirt') {
    for (let i = 0; i < 4; i++)
      add(bodyG, sph(0.011, 10, 8), accentMat, 0, 0.36 - i * 0.1, frontZ * (1 - i * 0.06) + 0.008, false);
    for (const s of [-1, 1]) {
      const colr = add(bodyG, box(0.07, 0.09, 0.014), clothDark, s * 0.045, 0.45, frontZ * 0.82, false);
      colr.rotation.set(0.3, s * 0.5, s * 0.45);
    }
  }
  if (kind === 'hoodie') {
    const pocket = add(bodyG, box(0.19, 0.11, 0.035), clothDark, 0, 0.02, waistHalf * depthK + 0.02);
    pocket.rotation.x = -0.12;
    const hood = add(bodyG, sph(0.115, 20, 14), clothMat, 0, 0.47, -0.085);
    hood.scale.set(1.05, 0.82, 0.72);
    for (const s of [-1, 1]) {
      const str = add(bodyG, cyl(0.007, 0.007, 0.13, 8), accentMat, s * 0.035, 0.36, frontZ + 0.015, false);
      str.rotation.x = 0.15;
    }
  }
  if (kind === 'sweater') { // festive knit: cream collar, chest band, diamonds, hem
    const collar = add(bodyG, tor(neckR * 1.7, 0.024), accentMat, 0, torsoTopY + 0.015, 0.008, false);
    collar.rotation.x = Math.PI / 2.2;
    const band = add(bodyG, cyl(chestHalf * 1.01, chestHalf * 1.02, 0.055, 28), accentMat, 0, 0.24, 0, false);
    band.scale.z = depthK;
    for (let i = -2; i <= 2; i++) {
      const dia = add(bodyG, new THREE.OctahedronGeometry(0.02), accentMat,
        i * chestHalf * 0.36, 0.15, frontZ * (1 - Math.abs(i) * 0.1) + 0.01, false);
      dia.scale.set(1, 1.35, 0.45);
    }
    const hem = add(bodyG, cyl(waistHalf * 1.04, waistHalf * 1.06, 0.06, 28), clothDark, 0, -0.02, 0, false);
    hem.scale.z = depthK;
  }
  if (kind === 'jacket') {
    const zip = add(bodyG, box(0.016, 0.42, 0.012), accentMat, 0, 0.2, frontZ * 0.98 + 0.01, false);
    zip.rotation.x = 0.06;
    const collar = add(bodyG, cyl(neckR * 2.1, neckR * 2.3, 0.07, 22), clothDark, 0, 0.485, 0);
    collar.scale.z = 0.8;
  }
  if (kind === 'tuxedo') { // bow tie in accent colour
    for (const s of [-1, 1]) {
      const wing = add(bodyG, new THREE.ConeGeometry(0.026, 0.055, 4), accentMat,
        s * 0.032, 0.455, frontZ * 0.86 + 0.02, false);
      wing.rotation.z = s * Math.PI / 2; wing.scale.z = 0.45;
    }
    add(bodyG, sph(0.013, 10, 8), accentMat, 0, 0.455, frontZ * 0.86 + 0.028, false);
  }
  if (kind === 'dress') {
    const sash = add(bodyG, tor(waistHalf * 1.03, 0.022), accentMat, 0, 0.045, 0, false);
    sash.rotation.x = Math.PI / 2; sash.scale.set(1, depthK, 1);
    const neckline = add(bodyG, tor(chestHalf * 0.62, 0.013), accentMat, 0, 0.43, frontZ * 0.55, false);
    neckline.rotation.x = Math.PI / 2.6;
  }
  // chest / collarbone tattoo (visible with open necklines; drawn anyway, garment covers it otherwise)
  if (tattoo === 4 || tattoo === 7) {
    const tat = add(bodyG, new THREE.CircleGeometry(tattoo === 4 ? 0.045 : 0.03, 20),
      tattooMat, tattoo === 7 ? -0.07 : 0, tattoo === 4 ? 0.34 : 0.42, frontZ + 0.006, false);
    tat.scale.y = 0.75;
  }
  if (tattoo === 8) { // shoulder blade
    const tat = add(bodyG, new THREE.CircleGeometry(0.05, 20), tattooMat,
      0.08, 0.34, -frontZ - 0.006, false);
    tat.rotation.y = Math.PI; tat.scale.y = 1.25;
  }

  // ---- arms (shoulder pivots), sleeves by garment
  const longSleeve = ['shirt', 'suit', 'tuxedo', 'hoodie', 'sweater', 'jacket', 'coat'].includes(kind);
  const shortSleeve = kind === 'tee';
  const glovesW = worn.get('gloves');
  const handMat = glovesW ? std(glovesW.visual.c1, 0.6) : skinMat;
  for (const s of [-1, 1]) {
    const shBall = add(bodyG, sph(armR * 1.55 + muscle * 0.006, 18, 14),
      longSleeve || shortSleeve ? clothMat : skinMat, s * shoulderHalf * 0.96, shoulderY, 0);
    shBall.scale.set(1, 1.12, 1);
    const arm = new THREE.Group();
    arm.position.set(s * (shoulderHalf + 0.015), shoulderY - 0.01, 0);
    arm.rotation.z = s * (0.07 + bwT * 0.05);
    const upperMat = longSleeve ? clothMat : skinMat;
    add(arm, cap(armR * 1.08, 0.2), upperMat, 0, -0.15, 0);
    if (shortSleeve) add(arm, cap(armR * 1.28, 0.09), clothMat, 0, -0.075, 0);
    if (tattoo === 5 && s > 0) { // shoulder tattoo cap
      const tat = add(arm, sph(armR * 1.22, 16, 12), tattooMat, 0, -0.06, 0, false);
      tat.scale.set(1, 1.25, 1);
    }
    const elbow = new THREE.Group(); elbow.position.y = -0.31; arm.add(elbow);
    add(elbow, cap(armR * 0.86, 0.18), longSleeve ? clothMat : skinMat, 0, -0.13, 0);
    if (longSleeve && kind !== 'hoodie') {
      const cuff = add(elbow, cyl(armR * 0.95, armR * 0.95, 0.045, 16),
        kind === 'shirt' ? clothDark : std('#f2ead8', 0.8), 0, -0.245, 0, false);
      cuff.scale.z = 0.92;
    }
    // tattoo sleeve(s) / forearm: dark overlay + accent rings (over skin or sleeve)
    const sleeveTat = tattoo === 9 || (tattoo === 2 && s > 0);
    if (sleeveTat) {
      add(arm, cap(armR * 1.14, 0.19), tattooMat, 0, -0.15, 0, false);
      add(elbow, cap(armR * 0.92, 0.17), tattooMat, 0, -0.13, 0, false);
      for (let i = 0; i < 3; i++) {
        const ring = add(elbow, tor(armR * 0.94, 0.006), accentMat, 0, -0.05 - i * 0.07, 0, false);
        ring.rotation.x = Math.PI / 2;
      }
    } else if (tattoo === 6 && s > 0) {
      add(elbow, cap(armR * 0.92, 0.13), tattooMat, 0, -0.14, 0, false);
    }
    const hand = add(elbow, sph(0.045, 16, 12), handMat, 0, -0.325, 0.008);
    hand.scale.set(0.78, 1.3, 0.92);
    if (glovesW) {
      const cuff = add(elbow, cyl(armR * 0.98, armR * 1.05, 0.06, 16),
        std(glovesW.visual.c2, 0.55), 0, -0.26, 0, false);
      cuff.scale.z = 0.92;
    }
    bodyG.add(arm);
    limbs[s < 0 ? 'armL' : 'armR'] = arm;
    parts[s < 0 ? 'elbowL' : 'elbowR'] = elbow;
  }
  // watch on left wrist, bracelet on right
  const watchW = worn.get('watch');
  if (watchW) {
    const band = add(parts.elbowL, tor(armR * 0.95, 0.013),
      std(watchW.visual.c2, 0.4, 0.5), 0, -0.235, 0, false);
    band.rotation.x = Math.PI / 2;
    const face = add(parts.elbowL, cyl(0.03, 0.03, 0.014, 20),
      std(watchW.visual.c1, 0.25, 0.8), -armR * 0.95, -0.235, 0, false);
    face.rotation.z = Math.PI / 2;
    const dial = add(parts.elbowL, cyl(0.023, 0.023, 0.016, 20),
      std('#10141e', 0.3, 0.2, { emissive: watchW.visual.c1, emissiveIntensity: 0.35 }),
      -armR * 0.95 - 0.002, -0.235, 0, false);
    dial.rotation.z = Math.PI / 2;
  }
  const braceletW = worn.get('bracelet');
  if (braceletW) {
    const band = add(parts.elbowR, tor(armR * 0.95, 0.011),
      std(braceletW.visual.c1, 0.25, 0.9), 0, -0.24, 0, false);
    band.rotation.x = Math.PI / 2;
    add(parts.elbowR, sph(0.016, 12, 10), std(braceletW.visual.c2, 0.2, 0.6),
      armR * 0.95, -0.24, 0, false);
  }
  // cane in right hand
  const caneW = worn.get('cane');
  if (caneW) {
    const cane = new THREE.Group(); cane.position.set(0.01, -0.33, 0.03);
    add(cane, cyl(0.011, 0.013, 0.78, 10), std(caneW.visual.c1, 0.45), 0, -0.34, 0);
    add(cane, sph(0.028, 14, 10), std(caneW.visual.c2, 0.25, 0.9), 0, 0.07, 0);
    parts.elbowR.add(cane);
  }

  // ---- neck + chain
  const neck = add(bodyG, cyl(neckR, neckR * 1.18, 0.13, 18), skinMat, 0, 0.5, 0.005);
  neck.scale.z = 0.88;
  if (tattoo === 1) {
    const tat = add(bodyG, tor(neckR * 1.04, 0.012, Math.PI * 1.15), tattooMat, 0, 0.485, 0.005, false);
    tat.rotation.set(Math.PI / 2, 0, Math.PI * 0.92);
  }
  // 10.7 tattoo motif emblem (flat ink shape at the placement anchor;
  // motif 0 keeps the classic wave/sleeve artwork only)
  if (tattooMotif > 0 && tattoo > 0 && tattoo !== 3) {
    const emblem = (parent: THREE.Object3D, x: number, y: number, z: number,
      s = 1, rotY = 0) => {
      const grp = new THREE.Group();
      grp.position.set(x, y, z); grp.rotation.y = rotY; grp.scale.setScalar(s);
      grp.name = 'tattoo-motif';
      const flat = (geo: THREE.BufferGeometry, px = 0, py = 0) => {
        const mm = add(grp, geo, tattooMat, px, py, 0, false); mm.scale.z = 0.22; return mm;
      };
      if (tattooMotif === 1) { // rose: ring + heart
        flat(tor(0.026, 0.008)); flat(sph(0.013, 12, 10));
        flat(new THREE.ConeGeometry(0.011, 0.03, 8), 0.02, -0.032).rotation.z = -0.7;
      } else if (tattooMotif === 2) { // spade: inverted cone + lobes + stem
        flat(new THREE.ConeGeometry(0.03, 0.055, 16), 0, 0.008);
        flat(sph(0.017, 12, 10), -0.016, -0.018); flat(sph(0.017, 12, 10), 0.016, -0.018);
        flat(box(0.012, 0.022, 0.01), 0, -0.04);
      } else if (tattooMotif === 3) { // crown: band + three points
        flat(box(0.062, 0.02, 0.01), 0, -0.018);
        for (const px of [-0.024, 0, 0.024])
          flat(new THREE.ConeGeometry(0.013, px === 0 ? 0.045 : 0.034, 4), px, 0.012);
      } else if (tattooMotif === 4) { // crescent: arc torus + star dot
        const arc = flat(tor(0.028, 0.009, Math.PI * 1.45)); arc.rotation.z = Math.PI * 0.78;
        flat(sph(0.008, 10, 8), 0.026, 0.02);
      } else if (tattooMotif === 5) { // flame: tall cone + inner cone
        const fl1 = flat(new THREE.ConeGeometry(0.026, 0.075, 14), 0, 0.004); fl1.rotation.z = 0.12;
        flat(sph(0.02, 12, 10), 0, -0.026);
      } else if (tattooMotif === 6) { // dice: plate + pips (accent)
        flat(box(0.055, 0.055, 0.01));
        for (const [px, py] of [[-0.015, 0.015], [0.015, 0.015], [0, 0], [-0.015, -0.015], [0.015, -0.015]]) {
          const pip = add(grp, sph(0.006, 10, 8), accentMat, px, py, 0.006, false);
          pip.scale.z = 0.4;
        }
      } else { // geometry: ring + triangle
        flat(tor(0.03, 0.006));
        flat(new THREE.ConeGeometry(0.026, 0.045, 3), 0, -0.002);
      }
      parent.add(grp);
    };
    if (tattoo === 1) emblem(bodyG, neckR * 0.72, 0.5, neckR * 0.72, 0.62, Math.PI / 4);
    else if (tattoo === 4) emblem(bodyG, 0, 0.34, frontZ + 0.014, 1.15);
    else if (tattoo === 7) emblem(bodyG, -0.07, 0.42, frontZ + 0.014, 0.8);
    else if (tattoo === 8) emblem(bodyG, 0.08, 0.34, -frontZ - 0.014, 1.1, Math.PI);
    else if (tattoo === 5) emblem(parts.elbowR, 0, 0.24, armR * 1.05, 0.95);
    else if (tattoo === 6) emblem(parts.elbowR, 0, -0.14, armR * 0.98, 0.9);
    else if (tattoo === 2) emblem(parts.elbowR, 0, -0.1, armR * 1.02, 1);
    else if (tattoo === 9) {
      emblem(parts.elbowR, 0, -0.1, armR * 1.02, 1);
      emblem(parts.elbowL, 0, -0.1, armR * 1.02, 1);
    }
  }
  const chainW = worn.get('chain');
  if (chainW) {
    const pearls = /pearl|жемчуг/.test(chainW.tag);
    const chainMat = std(chainW.visual.c1, pearls ? 0.35 : 0.22, pearls ? 0.1 : 0.95);
    if (pearls) {
      for (let i = 0; i < 16; i++) {
        const t = i / 15, ang = Math.PI * (0.08 + t * 0.84);
        add(bodyG, sph(0.0135, 12, 10), chainMat,
          Math.cos(ang) * 0.105, 0.5 - Math.sin(ang) * 0.085, 0.055 + Math.sin(ang) * 0.045, false);
      }
    } else {
      const chain = add(bodyG, tor(0.105, 0.011), chainMat, 0, 0.475, 0.028, false);
      chain.rotation.x = Math.PI / 2.55; chain.scale.set(1, 1, 1.25);
      const pendant = add(bodyG, new THREE.OctahedronGeometry(0.026),
        std(chainW.visual.c2, 0.15, 0.7, { emissive: chainW.visual.c2, emissiveIntensity: 0.25 }),
        0, 0.375, frontZ * 0.92 + 0.02, false);
      pendant.scale.y = 1.35;
    }
  }

  // ---- head. faceShape scales from FACE_SHAPES (fw/jawW/chinY/forehead)
  const FACE = [ // [fw, jawW, chinY, forehead]
    [33, 21, 120, .92], [37, 27, 114, .96], [35, 29, 118, .9], [36, 16, 122, 1],
    [34, 18, 121, .8], [30, 20, 127, .88], [32, 30, 117, .78], [31, 31, 116, .76],
    [35, 30, 123, .94], [34, 23, 119, .94], [35, 26, 120, .86], [33, 29, 118, .82],
  ][clamp(a.faceShape, 0, 11, 0)];
  const cheek = clamp(a.cheekbones, 0, 2, 1), jaw = clamp(a.jaw, 0, 2, f ? 0 : 1);
  const headR = 0.115;
  const rx = headR * (FACE[0] / 33) * (f ? 0.96 : 1) + cheek * 0.002;
  const ry = headR * 1.13 * (FACE[2] / 120);
  const rz = headR * 0.98 * (0.92 + FACE[3] * 0.1);
  const head = new THREE.Group();
  head.position.set(0, 0.63, 0.008); // abs 1.65 centre, crown ≈1.78
  bodyG.add(head);
  const skull = add(head, sph(headR, 30, 22), skinMat, 0, 0, 0);
  skull.scale.set(rx / headR, ry / headR, rz / headR);
  const jawMesh = add(head, sph(headR * 0.82, 24, 18), skinMat, 0, -ry * 0.52, rz * 0.14);
  jawMesh.scale.set((FACE[1] / 33) * (f ? 0.92 : 1) + jaw * 0.045, 0.82, 0.9);
  for (const s of [-1, 1]) { // ears
    const ear = add(head, sph(0.026, 12, 10), skinDark, s * (rx + 0.004), -0.012, 0, false);
    ear.scale.set(0.55, 1, 0.8);
  }
  const noseMesh = add(head, sph(0.02, 14, 10), skinDark, 0, -0.028, rz * 0.97, false);
  noseMesh.scale.set([0.8, 1, 1.3][clamp(a.nose, 0, 2, 1)], 1.25, 0.9);
  // curved face shell with painted texture
  const face = add(head,
    new THREE.CylinderGeometry(rx * 1.06, rx * 1.02, ry * 1.42, 24, 1, true, -0.74, 1.48),
    new THREE.MeshStandardMaterial({
      map: faceTexture({
        f, skin: skinTone, hair: hairColor, eye: eyeColor,
        eyeShape: clamp(a.eyeShape, 0, 2, 0), brows: clamp(a.brows, 0, 2, 0),
        nose: clamp(a.nose, 0, 2, 1), lips: clamp(a.lips, 0, 2, 1), lip: lipColor,
        makeup, lashes: clamp(a.lashes, 0, 2, f ? 1 : 0),
        beard, mustache, freckles: !!a.freckles, tattooFace: tattoo === 3,
        mark: clamp(a.mark, 0, 3, 0), tattooColor: col(a.tattooColor, '#23283e'), tattooMotif,
      }),
      transparent: true, roughness: 0.62,
    }), 0, -0.008, 0, false);
  face.scale.z = rz / rx;
  // beard shell (levels 2-3) + mustache volume
  if (beard >= 2) {
    const shellM = add(head, shell(rx * 1.04, Math.PI / 2 - 0.95, 1.9, Math.PI * 0.54, Math.PI * 0.46),
      hairDark, 0, beard === 3 ? -0.035 : -0.018, rz * 0.06);
    shellM.scale.set(1, beard === 3 ? 1.5 : 1.22, rz / rx);
    (hairDark as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const chin = add(head, sph(0.055, 16, 12), hairDark, 0, beard === 3 ? -ry * 1.12 : -ry * 0.92, rz * 0.55);
    chin.scale.set(1.05, beard === 3 ? 1.5 : 1.05, 0.8);
  }
  if (mustache && beard < 2) {
    for (const s of [-1, 1]) {
      const mo = add(head, cap(0.011, 0.032), hairDark, s * 0.024, -0.052, rz * 0.94, false);
      mo.rotation.z = Math.PI / 2 + s * 0.35; mo.rotation.y = s * 0.3;
    }
  }
  buildHair(hairStyle, { head, mat: hairMat, matDark: hairDark, rx, ry, rz }, root);

  // 10.7 hair accent: front strand / side tips in the accent colour
  const hairAccentStyle = clamp(a.hairAccentStyle, 0, 2, 0);
  if (hairAccentStyle > 0 && hairStyle !== 11) {
    const accentHairMat = std(col(a.hairAccent, '#7c2d4e'), 0.78);
    if (hairAccentStyle === 1) {
      const strand = add(head, cap(0.021, 0.17), accentHairMat, rx * 0.74, -0.015, rz * 0.6, false);
      strand.rotation.set(-0.1, 0, 0.14); strand.scale.z = 0.72;
    } else {
      for (const sd of [-1, 1]) {
        const tip = add(head, cap(0.025, 0.15), accentHairMat, sd * (rx + 0.012), -0.17, 0.025, false);
        tip.rotation.z = sd * 0.06; tip.scale.z = 0.8;
      }
    }
  }

  // 10.7 piercing: small metal torus rings + studs on the head
  const piercing = clamp(a.piercing, 0, 4, 0);
  if (piercing > 0) {
    const metal = std('#d9d9de', 0.22, 0.92);
    const ring = (r: number, x: number, y: number, z: number) =>
      add(head, tor(r, 0.0028), metal, x, y, z, false);
    const stud = (x: number, y: number, z: number) =>
      add(head, sph(0.0042, 10, 8), metal, x, y, z, false);
    if (piercing === 1) { ring(0.011, -0.021, -0.046, rz * 0.95); stud(-0.017, -0.036, rz * 0.98); }
    if (piercing === 2) { ring(0.0095, 0.07, 0.042, rz * 0.86); stud(0.07, 0.056, rz * 0.88); }
    if (piercing === 3) { ring(0.0095, -0.023, -0.084, rz * 0.9); stud(-0.023, -0.07, rz * 0.94); }
    if (piercing === 4) { ring(0.0125, 0, -0.054, rz * 0.97); }
  }

  // earrings
  const earW = worn.get('earrings');
  if (earW) {
    const eMat = std(earW.visual.c1, 0.2, 0.9);
    for (const s of [-1, 1]) {
      add(head, sph(0.011, 12, 10), eMat, s * (rx + 0.012), -0.045, 0, false);
      const drop = add(head, sph(0.014, 12, 10), std(earW.visual.c2, 0.2, 0.6),
        s * (rx + 0.012), -0.078, 0, false);
      drop.scale.y = 1.45;
    }
  }
  // glasses
  const glassW = worn.get('glasses');
  if (glassW) {
    const gMat = std(glassW.visual.c1, 0.3, 0.7,
      /neon|неон/.test(glassW.tag) ? { emissive: glassW.visual.c1, emissiveIntensity: 0.9 } : {});
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: glassW.visual.c2, roughness: 0.08, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
    });
    const round = /round|кругл/.test(glassW.tag), heart = /heart|сердеч/.test(glassW.tag);
    const mono = /monocle|монокл/.test(glassW.tag);
    const sides = mono ? [1] : [-1, 1];
    for (const s of sides) {
      const rim = add(head, tor(0.034, 0.0055), heart ? std('#ff5ca8', 0.4, 0.3) : gMat,
        s * 0.044, 0.012, rz * 1.02, false);
      rim.scale.set(round ? 1 : 1.22, round ? 1 : 0.86, 1);
      const lens = add(head, new THREE.CircleGeometry(0.032, 24), lensMat,
        s * 0.044, 0.012, rz * 1.015, false);
      lens.scale.copy(rim.scale);
      const temple = add(head, cyl(0.004, 0.004, 0.13, 8), gMat,
        s * (rx + 0.008), 0.028, rz * 0.45, false);
      temple.rotation.x = Math.PI / 2;
    }
    if (!mono) {
      const bridge = add(head, cyl(0.0045, 0.0045, 0.03, 8), gMat, 0, 0.022, rz * 1.03, false);
      bridge.rotation.z = Math.PI / 2;
    }
  }
  // mask (venetian etc.): shell over upper face with dark eye slots
  const maskW = worn.get('mask');
  if (maskW) {
    const mShell = add(head, shell(rx * 1.07, Math.PI / 2 - 0.85, 1.7, Math.PI * 0.3, Math.PI * 0.34),
      std(maskW.visual.c1, 0.42, 0.35, { side: THREE.DoubleSide }), 0, 0.01, rz * 0.05, false);
    mShell.scale.set(1, ry / rx, rz / rx);
    for (const s of [-1, 1]) {
      const slot = add(head, sph(0.016, 12, 8), std('#0c0c10', 0.6),
        s * 0.044, 0.012, rz * 1.04, false);
      slot.scale.set(1.5, 0.62, 0.4);
    }
    const trim = add(head, tor(rx * 0.98, 0.006, Math.PI), std(maskW.visual.c2, 0.3, 0.8),
      0, 0.055, rz * 0.42, false);
    trim.rotation.set(0.5, 0, 0);
  }
  // hat
  const hatW = worn.get('hat');
  if (hatW) buildHat(hatW, head, rx, ry, rz);

  // ---- bag: backpack behind / shoulder bag / clutch in left hand
  const bagW = worn.get('bag');
  if (bagW) {
    const bagMat = std(bagW.visual.c1, 0.55);
    const bagAccent = std(bagW.visual.c2, 0.4, 0.4);
    if (/backpack|рюкзак/.test(bagW.tag)) {
      const pack = add(bodyG, sph(0.16, 22, 16), bagMat, 0, 0.24, -frontZ - 0.09);
      pack.scale.set(1.05, 1.3, 0.62);
      add(bodyG, box(0.16, 0.14, 0.04), bagAccent, 0, 0.16, -frontZ - 0.19, false);
      for (const s of [-1, 1]) {
        const strap = add(bodyG, tor(0.105, 0.016, Math.PI), bagMat,
          s * shoulderHalf * 0.72, shoulderY, 0, false);
        strap.rotation.set(0, Math.PI / 2, Math.PI);
      }
    } else if (/clutch|клатч/.test(bagW.tag)) {
      const clutch = add(parts.elbowL, sph(0.07, 18, 12), bagMat, 0, -0.36, 0.05);
      clutch.scale.set(1.35, 0.72, 0.42);
      add(parts.elbowL, sph(0.018, 10, 8), bagAccent, 0, -0.315, 0.075, false);
    } else { // shoulder / tote bag at left hip, diagonal strap
      const strapCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(shoulderHalf * 0.85, shoulderY + 0.02, frontZ * 0.55),
        new THREE.Vector3(0, 0.24, frontZ + 0.035),
        new THREE.Vector3(-hipHalf - 0.06, 0.02, 0.05),
      ]);
      add(bodyG, new THREE.TubeGeometry(strapCurve, 20, 0.014, 8), bagAccent, 0, 0, 0, false);
      const bag = add(bodyG, sph(0.115, 22, 16), bagMat, -hipHalf - 0.075, -0.1, 0.03);
      bag.scale.set(0.78, 1.05, 0.55);
      const flap = add(bodyG, sph(0.1, 20, 12), bagAccent, -hipHalf - 0.075, -0.045, 0.055, false);
      flap.scale.set(0.78, 0.55, 0.5);
    }
  }

  // ---- aura: glowing ring at the feet (profile cosmetics otherwise skipped)
  const auraW = worn.get('aura');
  if (auraW) {
    const aura = new THREE.Group(); aura.position.y = 0.02;
    const ring = add(aura, tor(0.42, 0.016),
      std(auraW.visual.c1, 0.4, 0, { emissive: auraW.visual.c1, emissiveIntensity: 1.6 }), 0, 0, 0, false);
    ring.rotation.x = Math.PI / 2;
    const disc = add(aura, new THREE.CircleGeometry(0.42, 40),
      new THREE.MeshBasicMaterial({ color: auraW.visual.c2, transparent: true, opacity: 0.13, depthWrite: false }),
      0, -0.005, 0, false);
    disc.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      add(aura, sph(0.02, 12, 10),
        std(auraW.visual.c2, 0.4, 0, { emissive: auraW.visual.c2, emissiveIntensity: 1.8 }),
        Math.cos(ang) * 0.42, 0.03, Math.sin(ang) * 0.42, false);
    }
    aura.traverse(o => { o.userData.noShadow = true; });
    root.add(aura);
    root.userData.aura = aura;
  }

  // 10.7 height: scale the whole figure on Y (feet stay at y=0, 178 cm = 1)
  const heightCm = HEIGHTS_CM_3D[clamp(a.height, 0, 4, 2)];
  root.scale.y = heightCm / 178;
  root.userData.heightCm = heightCm;

  root.userData.limbs = limbs;
  root.userData.parts = parts;
  root.userData.head = head;
  root.userData.body = bodyG;
  root.userData._amp = 0;
  root.userData._armSpread = 0.07 + bwT * 0.05;
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      const mat = m.material as THREE.Material;
      // everything opaque casts (incl. small details); face shell, lenses
      // and the aura ring do not
      m.castShadow = !mat.transparent && !o.userData.noShadow;
      m.receiveShadow = true;
    }
  });
  return root;
}

function buildHat(w: Worn, head: THREE.Group, rx: number, ry: number, rz: number) {
  const tag = w.tag;
  const mat = std(w.visual.c1, 0.6);
  const accent = std(w.visual.c2, 0.35, 0.6);
  const topY = ry * 0.78;
  if (/halo|нимб/.test(tag)) {
    const halo = add(head, tor(0.095, 0.013),
      std(w.visual.c1, 0.4, 0, { emissive: w.visual.c1, emissiveIntensity: 2 }), 0, ry + 0.11, 0, false);
    halo.rotation.x = Math.PI / 2.15;
    return;
  }
  if (/crown|корона|👑/.test(tag)) {
    const gold = std(w.visual.c1, 0.24, 0.95);
    const band = add(head, cyl(rx * 0.92, rx * 0.98, 0.07, 26), gold, 0, topY + 0.02, 0);
    band.scale.z = rz / rx;
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const x = Math.cos(ang) * rx * 0.9, z = Math.sin(ang) * rz * 0.9;
      add(head, new THREE.ConeGeometry(0.02, 0.075, 6), gold, x, topY + 0.09, z);
      add(head, sph(0.013, 10, 8), accent, x, topY + 0.135, z, false);
    }
    add(head, new THREE.OctahedronGeometry(0.024), accent, 0, topY + 0.02, rz * 0.98, false);
    return;
  }
  if (/wizard|маг|🧙/.test(tag)) {
    const brim = add(head, cyl(rx * 1.55, rx * 1.62, 0.018, 30), mat, 0, topY, 0);
    brim.scale.z = rz / rx;
    const cone = add(head, new THREE.ConeGeometry(rx * 0.95, 0.36, 26), mat, 0.015, topY + 0.18, -0.01);
    cone.rotation.z = -0.12;
    const band = add(head, tor(rx * 0.9, 0.018), accent, 0, topY + 0.035, 0, false);
    band.rotation.x = Math.PI / 2; band.scale.set(1, rz / rx, 1);
    return;
  }
  if (/beret|берет|🎨/.test(tag)) {
    const beret = add(head, sph(rx * 1.18, 26, 16), mat, 0.025, topY + 0.035, -0.01);
    beret.scale.set(1, 0.34, rz / rx); beret.rotation.z = -0.14;
    add(head, cyl(0.008, 0.008, 0.03, 8), accent, 0.025, topY + 0.085, -0.01, false);
    return;
  }
  if (/santa|санта|колпак/.test(tag)) {
    // floppy cone leaning to the side, cream brim and pompom
    const brim = add(head, cyl(rx * 1.12, rx * 1.14, 0.05, 26), accent, 0, ry * 0.52, -0.006, false);
    brim.scale.z = rz / rx;
    const cone = add(head, new THREE.ConeGeometry(rx * 1.02, 0.3, 24), mat, 0.045, topY + 0.13, -0.01);
    cone.rotation.z = -0.42; cone.scale.z = rz / rx;
    add(head, sph(0.034, 14, 12), accent, 0.045 + Math.sin(0.42) * 0.15, topY + 0.13 + Math.cos(0.42) * 0.15, -0.01, false);
    return;
  }
  if (/beanie|бини/.test(tag)) {
    const dome = add(head, shell(rx * 1.08, 0, Math.PI * 2, 0, Math.PI * 0.55), mat, 0, 0.03, -0.006);
    dome.scale.set(1, ry / rx, rz / rx);
    (mat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const band = add(head, cyl(rx * 1.09, rx * 1.11, 0.045, 26), accent, 0, ry * 0.5, -0.006, false);
    band.scale.z = rz / rx;
    add(head, sph(0.028, 12, 10), accent, 0, ry + 0.045, -0.006, false); // pompom
    return;
  }
  if (/ushanka|ушанка/.test(tag)) {
    const dome = add(head, shell(rx * 1.1, 0, Math.PI * 2, 0, Math.PI * 0.55), mat, 0, 0.032, -0.006);
    dome.scale.set(1, ry / rx, rz / rx);
    (mat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const band = add(head, cyl(rx * 1.11, rx * 1.13, 0.04, 26), accent, 0, ry * 0.52, -0.006, false);
    band.scale.z = rz / rx;
    for (const s of [-1, 1]) { // ear flaps
      const flap = add(head, box(0.035, 0.15, 0.11), accent, s * (rx + 0.02), ry * 0.18, -0.01);
      flap.rotation.z = s * 0.08;
    }
    add(head, sph(0.02, 10, 8), std('#c9a44a', 0.3, 0.8), 0, ry * 0.72, rz * 1.02, false);
    return;
  }
  if (/cap|кепка|🧢|clover|клевер|🍀/.test(tag)) {
    const dome = add(head, shell(rx * 1.06, 0, Math.PI * 2, 0, Math.PI * 0.52), mat, 0, 0.028, -0.006);
    dome.scale.set(1, ry / rx, rz / rx);
    (mat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const brim = add(head, cyl(0.085, 0.095, 0.016, 22), accent, 0, ry * 0.52, rz + 0.045);
    brim.scale.set(1.05, 1, 1.35); brim.rotation.x = 0.1;
    add(head, sph(0.016, 10, 8), accent, 0, ry + 0.035, -0.006, false);
    if (/clover|клевер|🍀/.test(tag))
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        add(head, sph(0.02, 10, 8), std('#2ee6a8', 0.5), Math.cos(ang) * 0.02, ry + 0.06, Math.sin(ang) * 0.02, false);
      }
    return;
  }
  if (/pirate|пират/.test(tag)) {
    const brim = add(head, cyl(rx * 1.7, rx * 1.78, 0.02, 30), mat, 0, topY, 0);
    brim.scale.set(1, 1, 0.82); brim.rotation.x = -0.06;
    const dome = add(head, sph(rx * 1.02, 24, 16), mat, 0, topY + 0.02, 0);
    dome.scale.set(1, 0.72, rz / rx);
    add(head, sph(0.03, 12, 10), accent, 0, topY + 0.045, rz * 0.92, false); // skull-ish badge
    return;
  }
  if (/pharaoh|фараон|𓂀/.test(tag)) {
    const nemes = add(head, cyl(rx * 0.9, rx * 1.35, 0.24, 24), mat, 0, topY + 0.04, -0.015);
    nemes.scale.z = 0.92;
    const band = add(head, tor(rx * 0.98, 0.02), accent, 0, topY + 0.1, 0, false);
    band.rotation.x = Math.PI / 2;
    add(head, new THREE.OctahedronGeometry(0.022), accent, 0, topY + 0.13, rz * 0.95, false);
    return;
  }
  if (/samurai|самурай|⚔/.test(tag)) {
    const dome = add(head, shell(rx * 1.08, 0, Math.PI * 2, 0, Math.PI * 0.58), mat, 0, 0.03, -0.006);
    dome.scale.set(1, ry / rx, rz / rx);
    (mat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    for (const s of [-1, 1]) {
      const flap = add(head, box(0.02, 0.13, 0.11), accent, s * (rx + 0.035), 0.02, -0.01);
      flap.rotation.z = s * 0.22;
    }
    add(head, sph(0.026, 12, 10), accent, 0, ry + 0.05, -0.01, false);
    return;
  }
  // fedora / top hat / cowboy / generic hat
  const isTop = /\btop\b|цилиндр|🎩/.test(tag);
  const cowboy = /cowboy|ковбой|🤠/.test(tag);
  const brimR = rx * (cowboy ? 1.85 : 1.55);
  const brim = add(head, cyl(brimR, brimR * 1.03, 0.016, 34), mat, 0, topY, 0);
  brim.scale.z = (rz / rx) * (cowboy ? 0.94 : 1);
  if (cowboy) brim.rotation.x = -0.05;
  const crownH = isTop ? 0.21 : 0.115;
  const crown = add(head, cyl(rx * (isTop ? 0.92 : 0.86), rx * 0.98, crownH, 28),
    mat, 0, topY + crownH / 2, -0.004);
  crown.scale.z = rz / rx;
  const band = add(head, cyl(rx * 1.0, rx * 1.02, 0.035, 28), accent, 0, topY + 0.028, -0.004, false);
  band.scale.z = rz / rx;
  if (!isTop) {
    const dent = add(head, sph(rx * 0.8, 20, 12), mat, 0, topY + crownH - 0.012, -0.004, false);
    dent.scale.set(1, 0.32, rz / rx);
  }
}

// -------------------------------------------------------------- animation
/**
 * Walk / run / idle. `phase` is the gait phase in radians (caller advances
 * it with distance/speed); `t` is wall time in seconds for idle breathing.
 * Bobbing is applied to the inner body group, NOT root.position, so the
 * caller keeps full control of placement. Amplitude eases in/out between
 * idle and moving, so toggling `moving` does not pop.
 */
export function animateCharacter(
  g: THREE.Group, phase: number, moving: boolean, t: number, run = false,
): void {
  const limbs = g.userData.limbs as Record<string, THREE.Group> | undefined;
  if (!limbs) return;
  const parts = (g.userData.parts ?? {}) as Record<string, THREE.Group>;
  const body = g.userData.body as THREE.Group | undefined;
  const head = g.userData.head as THREE.Group | undefined;
  const target = moving ? 1 : 0;
  const amp = clampF((g.userData._amp as number ?? 0) + (target - (g.userData._amp as number ?? 0)) * 0.16, 0, 1);
  g.userData._amp = amp;

  const swingAmp = (run ? 0.95 : 0.62) * amp;
  const swing = Math.sin(phase) * swingAmp;
  const idle = Math.sin(t * 1.6) * 0.035 * (1 - amp);
  limbs.legL.rotation.x = swing;
  limbs.legR.rotation.x = -swing;
  limbs.armL.rotation.x = -swing * (run ? 0.95 : 0.78) + idle;
  limbs.armR.rotation.x = swing * (run ? 0.95 : 0.78) - idle;
  const spread = (g.userData._armSpread as number) ?? 0.08;
  limbs.armL.rotation.z = -(spread + amp * (run ? 0.1 : 0.04));
  limbs.armR.rotation.z = spread + amp * (run ? 0.1 : 0.04);
  // knees bend while the leg swings through (shin trails backward: +x rot)
  if (parts.kneeL) parts.kneeL.rotation.x = amp * (run ? 1.15 : 0.55) * Math.max(0, -Math.cos(phase)) + amp * 0.06;
  if (parts.kneeR) parts.kneeR.rotation.x = amp * (run ? 1.15 : 0.55) * Math.max(0, Math.cos(phase)) + amp * 0.06;
  // elbows: forearm forward (-x rot), more when running
  const elbowBase = -(0.12 + amp * (run ? 0.85 : 0.28));
  if (parts.elbowL) parts.elbowL.rotation.x = elbowBase + Math.sin(phase) * 0.22 * amp;
  if (parts.elbowR) parts.elbowR.rotation.x = elbowBase - Math.sin(phase) * 0.22 * amp;

  if (body) {
    const bob = amp * Math.abs(Math.cos(phase)) * (run ? 0.075 : 0.042);
    const breathe = (1 - amp) * Math.sin(t * 1.6) * 0.006;
    body.position.y = 1.02 + bob + breathe;
    body.rotation.x = amp * (run ? 0.24 : 0.07); // forward lean
    body.rotation.y = Math.sin(phase) * 0.07 * amp; // counter-rotation vs hips
    body.rotation.z = Math.sin(t * 0.9) * 0.012 * (1 - amp) + Math.sin(phase) * 0.02 * amp;
    const br = 1 + (1 - amp) * Math.sin(t * 1.6) * 0.008;
    body.scale.set(br, 1, br);
  }
  if (head) {
    head.rotation.y = (1 - amp) * Math.sin(t * 0.55) * 0.14 + Math.sin(phase) * 0.03 * amp;
    head.rotation.x = -amp * (run ? 0.14 : 0.04) + (1 - amp) * Math.sin(t * 1.1) * 0.02;
    head.rotation.z = (1 - amp) * Math.sin(t * 0.8) * 0.025;
  }
  const tail = g.userData.hairTail as THREE.Group | undefined;
  if (tail) {
    tail.rotation.x = amp * (0.25 + Math.sin(phase * 2) * 0.12) + (1 - amp) * Math.sin(t * 1.6) * 0.04;
    tail.rotation.z = Math.sin(phase) * 0.14 * amp;
  }
  const aura = g.userData.aura as THREE.Group | undefined;
  if (aura) {
    aura.rotation.y = t * 0.7;
    const pulse = 1 + Math.sin(t * 2.4) * 0.045;
    aura.scale.set(pulse, 1, pulse);
  }
}

/**
 * 10.8 seated pose for NPC guests at tables / slots / bar stools.
 * The caller lowers the root by the guest's seatDrop so the hips meet
 * the seat; here the thighs swing forward, shins drop to the floor,
 * the torso leans over the table and the arms do the kind-specific
 * gesture from seatedPoseAt (tap chips, press the button, lift a glass).
 * Feet stay near the floor: hip 0.92 - seatDrop 0.42, thigh forward,
 * shin 0.44 down.
 */
export function poseSeatedCharacter(
  g: THREE.Group, kind: SeatedKind, seed: number, t: number,
): void {
  const limbs = g.userData.limbs as Record<string, THREE.Group> | undefined;
  if (!limbs) return;
  const parts = (g.userData.parts ?? {}) as Record<string, THREE.Group>;
  const body = g.userData.body as THREE.Group | undefined;
  const head = g.userData.head as THREE.Group | undefined;
  const pose = seatedPoseAt(kind, seed, t);
  const sway = Math.sin(t * 0.7 + seed * 2.1) * 0.02;
  // Thighs forward (slightly apart), knees bent so shins hang down.
  limbs.legL.rotation.set(-Math.PI / 2 + 0.08, 0, -0.07);
  limbs.legR.rotation.set(-Math.PI / 2 - 0.04, 0, 0.07);
  if (parts.kneeL) parts.kneeL.rotation.x = Math.PI / 2 - 0.1 + sway;
  if (parts.kneeR) parts.kneeR.rotation.x = Math.PI / 2 + 0.04 - sway;
  // Arms reach toward the table / machine / counter.
  limbs.armL.rotation.set(pose.armL, 0, -0.12);
  limbs.armR.rotation.set(pose.armR, 0, 0.12);
  if (parts.elbowL) parts.elbowL.rotation.x = pose.elbowL;
  if (parts.elbowR) parts.elbowR.rotation.x = pose.elbowR;
  if (body) {
    body.position.y = 1.02 + pose.bounce;
    body.rotation.set(pose.lean, Math.sin(t * 0.32 + seed * 2.74) * 0.05, sway * 0.6);
    const br = 1 + Math.sin(t * 1.5 + seed * 1.37) * 0.008;
    body.scale.set(br, 1, br);
  }
  if (head) {
    head.rotation.set(pose.headPitch, pose.headYaw, Math.sin(t * 0.8 + seed) * 0.02);
  }
  const tail = g.userData.hairTail as THREE.Group | undefined;
  if (tail) tail.rotation.x = 0.1 + Math.sin(t * 1.5 + seed) * 0.03;
}

/**
 * 10.8 standing pose for NPC players at the billiard tables and the
 * fortune wheel. Billiard kinds get a cue (built once, kept in userData):
 * levelled over the cloth while the shooter aims — tip near cloth height
 * 0.89, sliding with the stroke — and upright beside the waiting player.
 * The cue is a child of the character root, so it follows facing/position;
 * its local +z is the player's forward.
 */
export function poseStandingPlayer(
  g: THREE.Group, kind: StandingKind, seed: number, t: number,
): void {
  const limbs = g.userData.limbs as Record<string, THREE.Group> | undefined;
  if (!limbs) return;
  const parts = (g.userData.parts ?? {}) as Record<string, THREE.Group>;
  const body = g.userData.body as THREE.Group | undefined;
  const head = g.userData.head as THREE.Group | undefined;
  const pose = standingPoseAt(kind, seed, t);
  const sway = Math.sin(t * 0.7 + seed * 2.1) * 0.02;
  limbs.legL.rotation.set(pose.legL, 0, -0.05);
  limbs.legR.rotation.set(pose.legR, 0, 0.05);
  if (parts.kneeL) parts.kneeL.rotation.x = Math.max(0, -pose.legL) * 0.35 + 0.04;
  if (parts.kneeR) parts.kneeR.rotation.x = Math.max(0, pose.legR) * 0.3 + 0.04;
  // Arms come together in front for applause / bridge, else hang apart.
  const together = kind === 'wheel-fan' ? 0.04 : 0.12;
  limbs.armL.rotation.set(pose.armL, 0, -together);
  limbs.armR.rotation.set(pose.armR, 0, together);
  if (parts.elbowL) parts.elbowL.rotation.x = pose.elbowL;
  if (parts.elbowR) parts.elbowR.rotation.x = pose.elbowR;
  if (body) {
    body.position.y = 1.02 + pose.bounce;
    body.rotation.set(pose.lean, Math.sin(t * 0.32 + seed * 2.74) * 0.05, sway * 0.6);
    const br = 1 + Math.sin(t * 1.5 + seed * 1.37) * 0.008;
    body.scale.set(br, 1, br);
  }
  if (head) {
    head.rotation.set(pose.headPitch, pose.headYaw, Math.sin(t * 0.8 + seed) * 0.02);
  }
  const tail = g.userData.hairTail as THREE.Group | undefined;
  if (tail) tail.rotation.x = 0.08 + Math.sin(t * 1.5 + seed) * 0.03;

  if (kind === 'billiard-shooter' || kind === 'billiard-waiting') {
    let cue = g.userData.cue as THREE.Group | undefined;
    if (!cue) {
      cue = new THREE.Group();
      const shaft = mesh(new THREE.CylinderGeometry(0.011, 0.017, 1.45, 12),
        std('#c8a165', 0.45), 0, 0, 0);
      const wrap = mesh(new THREE.CylinderGeometry(0.018, 0.019, 0.42, 12),
        std('#2a1a10', 0.6), 0, -0.5, 0);
      const tip = mesh(new THREE.CylinderGeometry(0.012, 0.011, 0.03, 12),
        std('#3a5a8c', 0.7), 0, 0.74, 0, false);
      cue.add(shaft, wrap, tip);
      g.userData.cue = cue;
      g.add(cue);
    }
    const up = pose.cueUpright;
    // Levelled: centre (0.16, 1.0, 0.55+slide), axis tilted so the tip
    // (+y end) points forward and slightly down to cloth height.
    // Upright: beside the right hand, tip up, gentle sway.
    cue.position.set(
      0.16 + up * 0.2,
      1.0 - up * 0.2 + pose.bounce * 0.5,
      (0.55 + pose.cueSlide) * (1 - up) + up * 0.14,
    );
    cue.rotation.set(
      1.72 * (1 - up) + up * 0.05 + Math.sin(t * 0.9 + seed) * 0.02 * up,
      0,
      up * 0.06,
    );
  }
}
