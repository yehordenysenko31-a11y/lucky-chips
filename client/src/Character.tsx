import React, { useId } from 'react';

export interface Item {
  id: string; name: string; category: string; rarity: string;
  priceChips: number; pricePearls: number; levelReq: number;
  visual: { icon: string; c1: string; c2: string; variant?: string; hue?: number };
}

export interface Appearance {
  gender: 'm' | 'f';
  skin: number;          // 0..7
  faceShape: 0 | 1 | 2;  // oval / round / angular
  hairStyle: number;     // 0..11
  hairColor: string;
  eyeColor: string;
  eyeShape: 0 | 1 | 2;   // almond / round / narrow
  brows: 0 | 1 | 2;      // straight / arched / thick
  nose: 0 | 1 | 2;       // small / straight / wide
  lips: 0 | 1 | 2;       // thin / medium / full
  beard: 0 | 1 | 2 | 3;  // none / stubble / short / full
  mustache: boolean;
  body: 0 | 1 | 2;       // slim / normal / broad
  // none / neck / sleeve / face / chest / shoulder / forearm / collarbone / shoulder blade / both sleeves
  tattoo: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  freckles?: boolean;
  bust?: 0 | 1 | 2 | 3;       // women: neat / medium / expressive / very expressive (always clothed)
  muscle?: 0 | 1 | 2 | 3;     // men: normal / sporty / athletic / bodybuilder; women: athleticism
  makeup?: 0 | 1 | 2 | 3;     // none / light / expressive / evening
  cheekbones?: 0 | 1 | 2;     // soft / defined / sculpted
  jaw?: 0 | 1 | 2;            // soft / defined / strong
  lashes?: 0 | 1 | 2;         // natural / long / very long
  lipColor?: string;          // '' or undefined = natural
}

export const DEFAULT_APPEARANCE: Appearance = {
  gender: 'm', skin: 2, faceShape: 0, hairStyle: 1, hairColor: '#2b1c11',
  eyeColor: '#4a2f1d', eyeShape: 0, brows: 0, nose: 1, lips: 1,
  beard: 0, mustache: false, body: 1, tattoo: 0, freckles: false,
  bust: 1, muscle: 1, makeup: 0, cheekbones: 1, jaw: 1, lashes: 0, lipColor: '',
};

export const LIP_COLORS = [
  '#d98a94', '#c05a68', '#a83a4e', '#8e2f3f', '#b85c5c',
  '#c97b6a', '#9e5a6e', '#7c3a54', '#d4a0a8', '#a66a5e',
];

export const TATTOO_NAMES = [
  'Нет', 'На шее', 'Рукав', 'На лице', 'На груди (с топом)',
  'На плече', 'Предплечье', 'Ключица (с топом)', 'Лопатка (с топом)', 'Оба рукава',
];

/** [highlight, base, shadow] per tone, light -> deep. */
export const SKIN_TONES: [string, string, string][] = [
  ['#ffe3c8', '#f6cfa8', '#d9a877'],
  ['#ffd9b4', '#efc08e', '#c98f5c'],
  ['#f4c491', '#e0a870', '#b57e49'],
  ['#e8b07e', '#cf9257', '#a06a38'],
  ['#d99a63', '#bc7a42', '#8a5527'],
  ['#c07f4a', '#9d6132', '#71431e'],
  ['#9c6335', '#7a4822', '#53300f'],
  ['#7a4a26', '#5b3418', '#3c2008'],
];

export const HAIR_COLORS = [
  '#17110c', '#2b1c11', '#4a2c17', '#6e4423', '#96613a', '#c08a4e',
  '#e3c07f', '#f2e3b8', '#8a8d94', '#d9d9de', '#a33b1f', '#c65a2e',
  '#7c2d4e', '#5b3a8a', '#274b73', '#1f6e5a',
];
export const EYE_COLORS = [
  '#2e1c10', '#4a2f1d', '#6e4a26', '#8a6a35', '#3f5a36', '#2e6e5a',
  '#2e5a7a', '#4a7ab5', '#7a8a94', '#5a4a6e',
];

export const HAIR_STYLES = [
  'Короткая', 'Пробор', 'Ёжик', 'Бокс', 'Длинные', 'Хвост',
  'Пучок', 'Кудри', 'Ирокез', 'Каре', 'Зализанные', 'Лысина',
];

const preset = (name: string, patch: Partial<Appearance>): { name: string; appearance: Appearance } =>
  ({ name, appearance: { ...DEFAULT_APPEARANCE, ...patch } });

export const PRESETS: { name: string; appearance: Appearance }[] = [
  // --- women ---
  preset('Леди', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 4, hairColor: '#4a2c17', eyeColor: '#2e5a7a', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 0, bust: 2, makeup: 2, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#c05a68' }),
  preset('Блондинка', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 4, hairColor: '#e3c07f', eyeColor: '#4a7ab5', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 0, bust: 2, makeup: 2, cheekbones: 1, jaw: 0, lashes: 2, lipColor: '#d98a94' }),
  preset('Брюнетка', { gender: 'f', skin: 2, faceShape: 0, hairStyle: 4, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 0, bust: 3, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#a83a4e' }),
  preset('Шатенка', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 9, hairColor: '#6e4423', eyeColor: '#3f5a36', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 1, bust: 2, makeup: 1, cheekbones: 2, jaw: 0, lashes: 1, lipColor: '#c97b6a' }),
  preset('Рыжая', { gender: 'f', skin: 0, faceShape: 1, hairStyle: 4, hairColor: '#c65a2e', eyeColor: '#3f5a36', eyeShape: 1, brows: 1, nose: 0, lips: 2, body: 1, bust: 1, makeup: 1, cheekbones: 1, jaw: 0, lashes: 1, lipColor: '#b85c5c', freckles: true }),
  preset('Восточная', { gender: 'f', skin: 3, faceShape: 0, hairStyle: 6, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 1, nose: 0, lips: 1, body: 0, bust: 1, makeup: 2, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#9e5a6e' }),
  preset('Модель', { gender: 'f', skin: 2, faceShape: 2, hairStyle: 10, hairColor: '#2b1c11', eyeColor: '#6e4a26', eyeShape: 2, brows: 1, nose: 0, lips: 2, body: 0, bust: 2, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#8e2f3f' }),
  preset('Голливуд', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 5, hairColor: '#96613a', eyeColor: '#2e6e5a', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 0, bust: 3, makeup: 3, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#a83a4e' }),
  preset('Смуглая', { gender: 'f', skin: 5, faceShape: 0, hairStyle: 7, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 1, lips: 2, body: 1, bust: 2, makeup: 2, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#9e5a6e' }),
  preset('Кудрявая', { gender: 'f', skin: 4, faceShape: 1, hairStyle: 7, hairColor: '#2b1c11', eyeColor: '#4a2f1d', eyeShape: 1, brows: 1, nose: 1, lips: 2, body: 1, bust: 2, makeup: 1, cheekbones: 1, jaw: 0, lashes: 1, lipColor: '#c05a68' }),
  preset('Серебристая', { gender: 'f', skin: 0, faceShape: 0, hairStyle: 4, hairColor: '#d9d9de', eyeColor: '#7a8a94', eyeShape: 2, brows: 1, nose: 0, lips: 1, body: 0, bust: 1, makeup: 2, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#7c3a54', tattoo: 7 }),
  preset('Панк-леди', { gender: 'f', skin: 2, faceShape: 2, hairStyle: 8, hairColor: '#7c2d4e', eyeColor: '#5a4a6e', eyeShape: 2, brows: 0, nose: 1, lips: 2, body: 0, bust: 1, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#7c3a54', tattoo: 9 }),
  // --- men ---
  preset('Джентльмен', { gender: 'm', skin: 2, faceShape: 0, hairStyle: 1, hairColor: '#2b1c11', eyeColor: '#4a2f1d', eyeShape: 0, brows: 0, nose: 1, lips: 1, beard: 1, body: 1, muscle: 1, cheekbones: 1, jaw: 2 }),
  preset('Брутальный', { gender: 'm', skin: 3, faceShape: 2, hairStyle: 3, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 2, nose: 2, lips: 0, beard: 3, mustache: true, body: 2, muscle: 3, cheekbones: 1, jaw: 2, tattoo: 9 }),
  preset('Стильный', { gender: 'm', skin: 5, faceShape: 0, hairStyle: 10, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 2, body: 1, muscle: 2, cheekbones: 2, jaw: 2, tattoo: 1 }),
  preset('Атлет', { gender: 'm', skin: 3, faceShape: 2, hairStyle: 0, hairColor: '#2b1c11', eyeColor: '#4a2f1d', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 1, body: 2, muscle: 3, cheekbones: 1, jaw: 2 }),
  preset('Спортсмен', { gender: 'm', skin: 2, faceShape: 0, hairStyle: 2, hairColor: '#4a2c17', eyeColor: '#2e5a7a', eyeShape: 0, brows: 0, nose: 1, lips: 1, beard: 0, body: 1, muscle: 2, cheekbones: 1, jaw: 1 }),
  preset('Классик', { gender: 'm', skin: 1, faceShape: 0, hairStyle: 1, hairColor: '#6e4423', eyeColor: '#4a7ab5', eyeShape: 0, brows: 0, nose: 1, lips: 1, beard: 1, body: 1, muscle: 1, cheekbones: 2, jaw: 2 }),
  preset('Блондин', { gender: 'm', skin: 1, faceShape: 0, hairStyle: 1, hairColor: '#e3c07f', eyeColor: '#4a7ab5', eyeShape: 0, brows: 0, nose: 0, lips: 1, beard: 1, body: 1, muscle: 2, cheekbones: 2, jaw: 1 }),
  preset('Кудрявый', { gender: 'm', skin: 6, faceShape: 1, hairStyle: 7, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 1, brows: 2, nose: 2, lips: 2, beard: 1, body: 1, muscle: 2, cheekbones: 1, jaw: 1 }),
  preset('Бородач', { gender: 'm', skin: 4, faceShape: 2, hairStyle: 10, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 2, nose: 1, lips: 1, beard: 3, mustache: true, body: 2, muscle: 2, cheekbones: 1, jaw: 2, tattoo: 5 }),
  preset('Рокер', { gender: 'm', skin: 1, faceShape: 2, hairStyle: 4, hairColor: '#17110c', eyeColor: '#3f5a36', eyeShape: 2, brows: 0, nose: 1, lips: 1, beard: 1, body: 0, muscle: 1, cheekbones: 2, jaw: 2, tattoo: 6 }),
  preset('Седой магнат', { gender: 'm', skin: 2, faceShape: 2, hairStyle: 10, hairColor: '#d9d9de', eyeColor: '#7a8a94', eyeShape: 2, brows: 2, nose: 1, lips: 0, beard: 2, mustache: true, body: 2, muscle: 1, cheekbones: 1, jaw: 2 }),
  preset('Южный красавец', { gender: 'm', skin: 4, faceShape: 0, hairStyle: 10, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 1, lips: 2, beard: 1, body: 1, muscle: 2, cheekbones: 2, jaw: 2, lashes: 1 }),
];

/** Deterministic appearance from a numeric/string seed (bots, defaults).
 *  Pass `gender` to generate only that gender (editor random button). */
export function randomAppearance(seed?: number | string, gender?: 'm' | 'f'): Appearance {
  let h = 2166136261;
  const s = String(seed ?? Math.random());
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; };
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
  const int = (n: number) => Math.floor(rnd() * n);
  const g = gender ?? (rnd() < 0.5 ? 'm' : 'f');
  const f = g === 'f';
  const hairPool = f ? [1, 4, 4, 5, 6, 7, 8, 9, 9, 10] : [0, 1, 1, 2, 3, 4, 7, 8, 10, 10, 11];
  return {
    gender: g,
    skin: int(8),
    faceShape: int(3) as 0 | 1 | 2,
    hairStyle: pick(hairPool),
    hairColor: pick(HAIR_COLORS.slice(0, 12)),
    eyeColor: pick(EYE_COLORS),
    eyeShape: int(3) as 0 | 1 | 2,
    brows: (f ? pick([0, 1, 1, 1, 2]) : int(3)) as 0 | 1 | 2,
    nose: int(3) as 0 | 1 | 2,
    lips: (f ? 1 + int(2) : int(2)) as 0 | 1 | 2,
    beard: f ? 0 : pick([0, 1, 1, 2, 2, 3] as const),
    mustache: !f && rnd() < 0.3,
    body: int(3) as 0 | 1 | 2,
    tattoo: rnd() < 0.35 ? ((1 + int(9)) as Appearance['tattoo']) : 0,
    freckles: rnd() < 0.15,
    bust: f ? pick([0, 1, 1, 2, 2, 3] as const) : 1,
    muscle: f ? pick([0, 0, 1, 1, 2] as const) : pick([0, 1, 1, 2, 2, 3] as const),
    makeup: f ? pick([0, 1, 2, 2, 3] as const) : 0,
    cheekbones: pick([0, 1, 1, 2, 2] as const),
    jaw: f ? pick([0, 0, 1, 1, 2] as const) : pick([0, 1, 1, 2, 2] as const),
    lashes: f ? pick([0, 1, 2, 2] as const) : pick([0, 0, 1] as const),
    lipColor: f ? pick(LIP_COLORS) : '',
  };
}

/* ---------------- color helpers ---------------- */
function shade(hex: string, f: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v =>
    Math.max(0, Math.min(255, Math.round(f < 1 ? v * f : v + (255 - v) * (f - 1)))));
  return `#${c.map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

export type EquippedValue = string | Item | { visual: Item['visual'] } | undefined;
export interface CharacterProps {
  /** slot -> item id (with `items`), Item, or {visual}. Legacy-compatible. */
  equipped?: Record<string, EquippedValue>;
  items?: Item[];
  appearance?: Partial<Appearance>;
  size?: number;
  variant?: 'bust' | 'full' | 'avatar';
  mood?: 'neutral' | 'happy' | 'sad' | 'wow' | 'cool';
  animate?: boolean;
  /** hide the framed background card (for tables) */
  bare?: boolean;
}

const VB = {
  avatar: '56 0 128 128',
  bust: '8 0 224 228',
  full: '0 0 240 360',
} as const;

export default function Character(props: CharacterProps) {
  const { size = 190, variant = 'bust', mood = 'neutral', animate = true, bare = false } = props;
  const a: Appearance = { ...DEFAULT_APPEARANCE, ...(props.appearance ?? {}) };
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const byId = new Map((props.items ?? []).map(i => [i.id, i]));
  const get = (slot: string): Item['visual'] | undefined => {
    const v = props.equipped?.[slot];
    if (!v) return undefined;
    if (typeof v === 'string') return byId.get(v)?.visual;
    return v.visual;
  };
  // bot outfit by wealth tier (appearance.outfit) when nothing is equipped
  const OUTFITS: Record<string, { icon: string; c1: string; c2: string; variant: string }> = {
    hoodie_worn: { icon: 'hoodie', c1: '#5a5148', c2: '#8a7f6d', variant: 'hoodie' },
    tee_plain: { icon: 'tee', c1: '#7a7f87', c2: '#a8adb5', variant: 'tee' },
    jacket_old: { icon: 'jacket', c1: '#4c4438', c2: '#77694f', variant: 'jacket' },
    tee: { icon: 'tee', c1: '#2e5e8c', c2: '#ffffff', variant: 'tee' },
    hoodie: { icon: 'hoodie', c1: '#31572c', c2: '#90a955', variant: 'hoodie' },
    shirt_casual: { icon: 'shirt', c1: '#b8c4ce', c2: '#5b7a99', variant: 'shirt' },
    shirt: { icon: 'shirt', c1: '#e8e4da', c2: '#8c2f39', variant: 'shirt' },
    blazer: { icon: 'suit', c1: '#2b3a55', c2: '#c9a44a', variant: 'suit' },
    dress_casual: { icon: 'dress', c1: '#7f5539', c2: '#ddb892', variant: 'dress' },
    suit: { icon: 'suit', c1: '#1d2733', c2: '#d4af37', variant: 'suit' },
    dress_elegant: { icon: 'dress', c1: '#5c1220', c2: '#ffd76a', variant: 'dress' },
    tuxedo: { icon: 'tuxedo', c1: '#101014', c2: '#ffffff', variant: 'tuxedo' },
    tuxedo_gold: { icon: 'tuxedo', c1: '#1a1408', c2: '#ffd76a', variant: 'tuxedo' },
    dress_couture: { icon: 'dress', c1: '#3d0a4a', c2: '#e879f9', variant: 'dress' },
    suit_white: { icon: 'suit', c1: '#e9e2cf', c2: '#b8860b', variant: 'suit' },
    vip_royal: { icon: 'tuxedo', c1: '#2a0a3d', c2: '#ffd76a', variant: 'tuxedo' },
    vip_black_gold: { icon: 'tuxedo', c1: '#050505', c2: '#ffd76a', variant: 'tuxedo' },
  };
  const outfitVisual = OUTFITS[String((a as any).outfit ?? '')];
  const botAccessory = String((a as any).accessory ?? 'none');
  const clothing = get('clothing') ?? outfitVisual,
    glasses = get('glasses') ?? (botAccessory === 'glasses' ? { icon: 'glasses', c1: '#1a1a1a', c2: '#d4af37', variant: 'aviator' } : undefined),
    hat = get('hat'),
    jewelry = get('jewelry'), accessory = get('accessory'), bg = get('background'),
    frame = get('frame'), avatar = get('avatar'), emoji = get('emoji'),
    mask = get('mask'), watch = get('watch') ?? (jewelry?.icon === 'watch' ? jewelry : undefined),
    chain = get('chain') ?? (jewelry && jewelry.icon !== 'watch' && jewelry.variant !== 'earrings' ? jewelry : undefined),
    earrings = get('earrings') ?? (jewelry?.variant === 'earrings' ? jewelry : undefined),
    gloves = get('gloves') ?? (accessory?.icon === 'gloves' ? accessory : undefined),
    pants = get('pants'), shoes = get('shoes');

  const [skinHi, skin, skinSh] = SKIN_TONES[Math.max(0, Math.min(7, a.skin))];
  const hair = a.hairColor, hairSh = shade(hair, 0.62), hairHi = shade(hair, 1.35);
  const cloth = clothing?.c1 ?? '#26262f';
  const accent = clothing?.c2 ?? '#d4af37';
  const clothKind = (clothing?.variant ?? clothing?.icon ?? 'tee').toLowerCase();
  const bg1 = bg?.c1 ?? '#14141c', bg2 = bg?.c2 ?? '#d4af37';

  const f = a.gender === 'f';
  const raw = props.appearance ?? {};
  const clamp3 = (v: number | undefined, dflt: number) => Math.max(0, Math.min(3, v ?? dflt));
  const clamp2 = (v: number | undefined, dflt: number) => Math.max(0, Math.min(2, v ?? dflt));
  const bust = f ? clamp3(raw.bust, 1) : 0;
  const muscle = clamp3(raw.muscle, f ? 0 : a.body);
  const makeup = clamp3(raw.makeup, f ? 1 : 0);
  const cheek = clamp2(raw.cheekbones, 1);
  const jaw = clamp2(raw.jaw, f ? 0 : 1);
  const lashes = clamp2(raw.lashes, f ? 1 : 0);
  const lipColor = raw.lipColor || (f ? '#c05a68' : shade(skinSh, 0.82));
  const topKind = [clothing?.variant, clothing?.icon]
    .find(v => typeof v === 'string' && v.toLowerCase().startsWith('top'))?.toLowerCase();
  const isTop = !!topKind;
  const muscleEff = f ? muscle * 0.5 : muscle;
  const bw = [50, 58, 66][a.body] - (f ? 7 : 0) + muscleEff * 3.6 + bust * 0.7; // shoulder half-width
  const waist = bw * (f ? 0.62 : 0.78) - muscleEff * 1.5;
  const neckW = [10, 12, 14][a.body] - (f ? 2 : 0) + muscleEff * 1.6;
  // face geometry
  const fw = [33, 37, 35][a.faceShape] - (f ? 2 : 0) + cheek * 1.1; // face half-width at cheeks
  const jawW = [21, 27, 29][a.faceShape] - (f ? 3 : 0) + jaw * (f ? 1.2 : 2.6);
  const chinY = [120, 114, 118][a.faceShape];
  const eyeY = 76, eyeDX = 14.5;
  const mouthY = chinY - 17;

  const facePath = `M120 26
    C ${120 + fw * 0.92} 26 ${120 + fw} 44 ${120 + fw} 66
    C ${120 + fw} 88 ${120 + jawW + 4} ${chinY - 16} ${120 + jawW * 0.55} ${chinY - 3}
    Q 120 ${chinY + 3} ${120 - jawW * 0.55} ${chinY - 3}
    C ${120 - jawW - 4} ${chinY - 16} ${120 - fw} 88 ${120 - fw} 66
    C ${120 - fw} 44 ${120 - fw * 0.92} 26 120 26 Z`;

  const longHair = a.hairStyle === 4 || a.hairStyle === 9;
  const sleeveLong = isTop ? false : !/tee|shirt_silk/.test(clothKind) || clothKind.includes('shirt_silk');
  const handFill = gloves ? gloves.c1 : skin;

  const vb = VB[variant];
  const [, , vbW, vbH] = vb.split(' ').map(Number);
  const height = Math.round(size * (vbH / vbW));

  const moodBrow = mood === 'happy' || mood === 'wow' ? -2.5 : mood === 'sad' ? 1.5 : mood === 'cool' ? 1 : 0;

  return (
    <div className={bare ? '' : `character-wrap ${avatar ? 'avatar-anim-' + avatar.icon : ''}`}
      style={bare
        ? { width: size, height, position: 'relative', margin: '0 auto' }
        : { width: size, height, borderColor: frame?.c1 ?? 'rgba(212,175,55,.35)' }}>
      <style>{`
        @keyframes lcBlink${uid}{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.08)}}
        @keyframes lcBreathe${uid}{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.6px)}}
        @keyframes lcSway${uid}{0%,100%{transform:rotate(-.5deg)}50%{transform:rotate(.5deg)}}
        .lc-eyes${uid}{transform-box:fill-box;transform-origin:center;${animate ? `animation:lcBlink${uid} 4.6s infinite;` : ''}}
        .lc-body${uid}{${animate ? `animation:lcBreathe${uid} 3.4s ease-in-out infinite;` : ''}}
        .lc-head${uid}{transform-box:fill-box;transform-origin:50% 88%;${animate ? `animation:lcSway${uid} 7s ease-in-out infinite;` : ''}}
      `}</style>
      <svg viewBox={vb} width={size} height={height} role="img" aria-label="Персонаж" style={{ display: 'block' }}>
        <defs>
          <radialGradient id={`bg${uid}`} cx="50%" cy="30%" r="85%">
            <stop offset="0%" stopColor={bg2} stopOpacity="0.38" />
            <stop offset="55%" stopColor={bg1} />
            <stop offset="100%" stopColor="#08080c" />
          </radialGradient>
          <linearGradient id={`skin${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={skinHi} /><stop offset="55%" stopColor={skin} />
            <stop offset="100%" stopColor={skinSh} />
          </linearGradient>
          <linearGradient id={`cloth${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={shade(cloth, 1.28)} /><stop offset="45%" stopColor={cloth} />
            <stop offset="100%" stopColor={shade(cloth, 0.55)} />
          </linearGradient>
          <linearGradient id={`hair${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={hairHi} /><stop offset="45%" stopColor={hair} />
            <stop offset="100%" stopColor={hairSh} />
          </linearGradient>
          <radialGradient id={`cheek${uid}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#e8836b" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#e8836b" stopOpacity="0" />
          </radialGradient>
        </defs>

        {!bare && <rect x="-40" y="-40" width="320" height="440" fill={`url(#bg${uid})`} />}
        {!bare && <circle cx="120" cy="104" r="86" fill="none" stroke={bg2} strokeOpacity="0.22" />}
        {variant === 'full' && <ellipse cx="120" cy="352" rx="72" ry="8" fill="#000" opacity="0.45" />}

        {/* long hair behind body */}
        {longHair && (
          <path d={`M${120 - fw - 9} 60 C ${120 - fw - 13} 130 ${120 - fw - 6} 196 ${120 - fw + 2} 214
            L ${120 + fw - 2} 214 C ${120 + fw + 6} 196 ${120 + fw + 13} 130 ${120 + fw + 9} 60
            C ${120 + fw} 30 ${120 - fw} 30 ${120 - fw - 9} 60 Z`} fill={`url(#hair${uid})`} />
        )}
        {a.hairStyle === 5 && (
          <path d={`M${120 + fw - 4} 38 C ${120 + fw + 22} 70 ${120 + fw + 16} 150 ${120 + fw + 4} 196
            C ${120 + fw - 6} 150 ${120 + fw - 8} 84 ${120 + fw - 12} 46 Z`} fill={`url(#hair${uid})`} />
        )}

        <g className={`lc-body${uid}`}>
          {/* legs / pants / shoes (full) */}
          {variant === 'full' && (
            <g>
              <path d={`M${120 - waist} 244 L${120 + waist} 244 L${120 + waist * 0.94} 338 L125 338 L120 272 L115 338 L${120 - waist * 0.94} 338 Z`}
                fill={pants ? pants.c1 : '#2a3444'} />
              <path d={`M${120 - waist} 244 L${120 + waist} 244 L${120 + waist} 256 L${120 - waist} 256 Z`} fill="#000" opacity="0.28" />
              {pants && <path d={`M${120 - waist} 250 L${120 + waist} 250`} stroke={pants.c2} strokeWidth="3" />}
              <path d={`M${120 - waist * 0.86} 338 L116 338 L118 352 L${120 - waist * 0.95} 352 Q${120 - waist} 344 ${120 - waist * 0.86} 338Z`}
                fill={shoes ? shoes.c1 : '#14141c'} stroke={shoes?.c2 ?? '#d4af37'} strokeWidth="1.4" />
              <path d={`M124 338 L${120 + waist * 0.86} 338 Q${120 + waist} 344 ${120 + waist * 0.95} 352 L122 352 Z`}
                fill={shoes ? shoes.c1 : '#14141c'} stroke={shoes?.c2 ?? '#d4af37'} strokeWidth="1.4" />
            </g>
          )}

          {/* arms */}
          {([-1, 1] as const).map(side => {
            const aw = 1 + muscleEff * 0.22; // arm thickness from muscle
            const sx = 120 + side * bw, hx = 120 + side * (bw + 13 + muscleEff * 2);
            return (
              <g key={side}>
                <path d={`M${sx - side * 4} 152 C ${sx + side * 14 * aw} 168 ${hx + side * 7 * aw} 214 ${hx + side * 5 * aw} 248
                  L ${hx - side * 13 * aw} 250 C ${hx - side * 10 * aw} 208 ${sx - side * 12} 178 ${sx - side * 16} 160 Z`}
                  fill={sleeveLong ? `url(#cloth${uid})` : skin} />
                {!sleeveLong && !isTop && (
                  <path d={`M${sx - side * 4} 152 C ${sx + side * 14 * aw} 168 ${hx + side * 9 * aw} 192 ${hx + side * 8 * aw} 206
                    L ${hx - side * 14 * aw} 208 C ${sx - side * 8} 184 ${sx - side * 14} 166 ${sx - side * 16} 160 Z`}
                    fill={`url(#cloth${uid})`} />
                )}
                {/* deltoid / biceps shading on bare arms */}
                {!sleeveLong && muscleEff > 0.4 && (
                  <g fill="none" stroke={skinSh} strokeLinecap="round">
                    <path d={`M${sx + side * 2} 158 Q ${sx + side * (12 + muscleEff * 3)} 172 ${hx + side * 4} 196`}
                      strokeWidth={2 + muscleEff} opacity={0.35 + muscleEff * 0.12} />
                    <path d={`M${hx - side * 6} 214 Q ${hx + side * 5} 226 ${hx - side * 4} 240`}
                      strokeWidth="2" opacity={0.3 + muscleEff * 0.1} />
                  </g>
                )}
                {/* hand */}
                <path d={`M${hx - 8} 248 Q ${hx} 242 ${hx + 8} 248 L ${hx + 7} 264 Q ${hx + 6} 274 ${hx} 274
                  Q ${hx - 7} 274 ${hx - 8} 263 Z`} fill={handFill} />
                <path d={`M${hx - 3} 258 L${hx - 3} 268 M${hx + 2} 258 L${hx + 2} 269`} stroke={shade(handFill, 0.72)} strokeWidth="1.3" strokeLinecap="round" />
                {!sleeveLong && (a.tattoo === 9 || (a.tattoo === 2 && side === 1)) && (
                  <g stroke="#23304a" strokeWidth="2.4" fill="none" opacity="0.85">
                    <path d={`M${hx - 8} 186 q8 8 16 0 q-8 10 -16 2 q10 6 16 -2`} />
                    <circle cx={hx} cy={212} r="6" />
                    <path d={`M${hx - 8} 226 l16 6 M${hx + 8} 226 l-16 6`} />
                    <path d={`M${hx - 7} 242 q7 5 14 0`} strokeWidth="2" />
                  </g>
                )}
                {!sleeveLong && a.tattoo === 5 && side === -1 && (
                  <g stroke="#23304a" fill="none" opacity="0.9">
                    <circle cx={sx - 6} cy="176" r="7" strokeWidth="2.2" />
                    <path d={`M${sx - 6} 164 l2.6 7 l7.4 .6 l-5.6 4.8 l1.8 7.2 l-6.2 -4 l-6.2 4 l1.8 -7.2 l-5.6 -4.8 l7.4 -.6 Z`}
                      fill="#23304a" stroke="none" opacity="0.85" />
                    <path d={`M${sx - 14} 190 q8 6 16 0`} strokeWidth="2" />
                  </g>
                )}
                {!sleeveLong && a.tattoo === 6 && side === -1 && (
                  <g stroke="#23304a" fill="none" opacity="0.9" strokeLinecap="round">
                    <path d={`M${hx - 8} 222 q8 -5 16 0 M${hx - 7} 231 q7 -4 14 0`} strokeWidth="2" />
                    <circle cx={hx} cy="242" r="3.4" fill="#23304a" stroke="none" opacity="0.85" />
                    <path d={`M${hx} 234 l0 4 M${hx - 5} 238 l3 2 M${hx + 5} 238 l-3 2`} strokeWidth="1.7" />
                  </g>
                )}
                {watch && side === 1 && (
                  <g>
                    <rect x={hx - 11} y="238" width="22" height="13" rx="4" fill={watch.c2} stroke={watch.c1} strokeWidth="1.6" />
                    <circle cx={hx} cy="244.5" r="6.4" fill="#f6efdd" stroke={watch.c1} strokeWidth="2" />
                    <path d={`M${hx} 244.5 L${hx} 240 M${hx} 244.5 L${hx + 3.4} 246`} stroke="#222" strokeWidth="1.4" strokeLinecap="round" />
                    <circle cx={hx - 3} cy="241" r="1.6" fill="#fff" opacity="0.85" />
                  </g>
                )}
              </g>
            );
          })}

          {/* torso (skin base under tops so shoulders/arms/midriff read as body) */}
          {(() => {
            const chestW = bw * 0.94 + bust * 5.2 + muscleEff * 1.8;
            const underW = waist + bust * 0.8;
            return (
              <path d={`M${120 - bw} 150
                C ${120 - bw - 3} 166 ${120 - chestW} 174 ${120 - chestW} 188
                C ${120 - chestW} 206 ${120 - underW - 2} 222 ${120 - waist} 252
                L ${120 + waist} 252
                C ${120 + underW + 2} 222 ${120 + chestW} 206 ${120 + chestW} 188
                C ${120 + chestW} 174 ${120 + bw + 3} 166 ${120 + bw} 150
                C ${120 + bw * 0.55} 136 ${120 - bw * 0.55} 136 ${120 - bw} 150 Z`}
                fill={isTop ? `url(#skin${uid})` : `url(#cloth${uid})`} />
            );
          })()}
          <ClothingDetails kind={isTop ? topKind! : clothKind} cloth={cloth} accent={accent} bw={bw} waist={waist} f={f} full={variant === 'full'} bust={bust} muscle={muscleEff} skinSh={skinSh} />
          {/* bust / pecs shading over clothing */}
          {f && bust > 0 && (
            <g fill="none" strokeLinecap="round">
              {([-1, 1] as const).map(side => (
                <g key={side}>
                  <ellipse cx={120 + side * bw * 0.36} cy={190} rx={12 + bust * 4} ry={9 + bust * 3}
                    fill="#fff" stroke="none" opacity={0.07 + bust * 0.035} />
                  <path d={`M${120 + side * (bw * 0.36 - 11 - bust * 3)} 198 Q ${120 + side * bw * 0.36} ${206 + bust * 3} ${120 + side * (bw * 0.36 + 11 + bust * 3)} 198`}
                    stroke="#000" strokeWidth={2.6 + bust * 0.8} opacity={0.13 + bust * 0.06} />
                </g>
              ))}
            </g>
          )}
          {!f && muscle > 0 && (
            <g fill="none" stroke="#000" strokeLinecap="round" opacity={0.10 + muscle * 0.05}>
              <path d={`M${120 - bw * 0.62} 184 Q ${120 - bw * 0.3} ${196 + muscle * 2} ${120 - 4} 192`} strokeWidth={2.6 + muscle * 0.6} />
              <path d={`M${120 + bw * 0.62} 184 Q ${120 + bw * 0.3} ${196 + muscle * 2} ${120 + 4} 192`} strokeWidth={2.6 + muscle * 0.6} />
            </g>
          )}
          {/* chest / collarbone / shoulder-blade tattoos: visible with tops */}
          {isTop && a.tattoo === 4 && (
            <g stroke="#23304a" fill="none" opacity="0.9" strokeLinecap="round">
              <path d="M104 156 Q116 166 112 180 Q124 172 132 182" strokeWidth="2.2" />
              <circle cx="106" cy="158" r="4.4" fill="#23304a" stroke="none" opacity="0.85" />
              <circle cx="130" cy="180" r="3.6" fill="#23304a" stroke="none" opacity="0.85" />
              <path d="M112 168 q-7 -2 -9 -8 M120 174 q6 -5 12 -4" strokeWidth="1.8" />
            </g>
          )}
          {isTop && a.tattoo === 7 && (
            <g stroke="#23304a" fill="none" opacity="0.9" strokeLinecap="round">
              <path d="M92 150 q6 -4 10 0 q4 4 9 1 q5 -3 9 1" strokeWidth="2" />
              <circle cx="124" cy="152" r="1.8" fill="#23304a" stroke="none" />
            </g>
          )}
          {isTop && a.tattoo === 8 && (
            <g stroke="#23304a" fill="none" opacity="0.9" strokeLinecap="round">
              <path d={`M${120 - bw * 0.72} 148 q13 -9 24 -4 q-10 3 -13 11 q-8 -5 -11 -7Z`} fill="#23304a" stroke="none" opacity="0.8" />
              <path d={`M${120 - bw * 0.66} 154 q10 4 19 2`} strokeWidth="1.8" />
            </g>
          )}

          {/* neck */}
          <path d={`M${120 - neckW} 104 L${120 + neckW} 104 L${120 + neckW - 1} 142 Q120 150 ${120 - neckW + 1} 142 Z`} fill={skinSh} />
          <path d={`M${120 - neckW} 104 L${120 + neckW} 104 L${120 + neckW - 2} 120 Q120 128 ${120 - neckW + 2} 120 Z`} fill="#000" opacity="0.18" />
          {a.tattoo === 1 && (
            <g stroke="#23304a" strokeWidth="2" fill="none" opacity="0.9">
              <path d={`M${120 + neckW - 9} 112 q6 5 2 12 q-4 6 3 10`} />
              <circle cx={120 + neckW - 4} cy="118" r="2.6" fill="#23304a" stroke="none" />
            </g>
          )}

          {/* chain / necklace */}
          {chain && <Chain visual={chain} />}
        </g>

        {/* head */}
        <g className={`lc-head${uid}`}><g transform="translate(0 6)">
          {/* ears */}
          <ellipse cx={120 - fw - 1} cy="80" rx="6" ry="9" fill={skin} />
          <ellipse cx={120 + fw + 1} cy="80" rx="6" ry="9" fill={skin} />
          {earrings && (
            <g fill={earrings.c1} stroke={earrings.c2} strokeWidth="0.8">
              <circle cx={120 - fw - 1} cy="92" r="3.4" /><circle cx={120 + fw + 1} cy="92" r="3.4" />
              <path d={`M${120 - fw - 1} 95 l0 7 M${120 + fw + 1} 95 l0 7`} stroke={earrings.c1} strokeWidth="1.6" />
            </g>
          )}
          <path d={facePath} fill={`url(#skin${uid})`} />
          {/* face shading: temples, jaw, cheekbones */}
          <path d={`M${120 - fw} 60 C ${120 - fw} 92 ${120 - jawW - 2} ${chinY - 14} ${120 - jawW * 0.5} ${chinY - 2}
            C ${120 - jawW - 8} ${chinY - 30} ${120 - fw + 7} 84 ${120 - fw + 5} 56 Z`} fill="#000" opacity="0.07" />
          <path d={`M${120 + fw} 60 C ${120 + fw} 92 ${120 + jawW + 2} ${chinY - 14} ${120 + jawW * 0.5} ${chinY - 2}
            C ${120 + jawW + 8} ${chinY - 30} ${120 + fw - 7} 84 ${120 + fw - 5} 56 Z`} fill="#000" opacity="0.1" />
          <ellipse cx={120 - fw * 0.58} cy="94" rx="11" ry="7" fill={`url(#cheek${uid})`} />
          <ellipse cx={120 + fw * 0.58} cy="94" rx="11" ry="7" fill={`url(#cheek${uid})`} />
          {cheek > 0 && (
            <g>
              {([-1, 1] as const).map(side => (
                <g key={side}>
                  <ellipse cx={120 + side * fw * 0.62} cy="88" rx="9" ry="5" fill="#fff" opacity={0.05 + cheek * 0.05} />
                  <path d={`M${120 + side * fw * 0.86} 96 Q ${120 + side * fw * 0.55} ${104 + cheek * 2} ${120 + side * fw * 0.3} 104`}
                    stroke="#000" strokeWidth={2 + cheek * 1.6} fill="none" strokeLinecap="round" opacity={0.04 + cheek * 0.045} />
                </g>
              ))}
            </g>
          )}
          {makeup > 0 && (
            <g fill="#e8836b">
              <ellipse cx={120 - fw * 0.58} cy="95" rx="10" ry="6" opacity={makeup * 0.055} />
              <ellipse cx={120 + fw * 0.58} cy="95" rx="10" ry="6" opacity={makeup * 0.055} />
            </g>
          )}
          {/* eyeshadow */}
          {makeup > 0 && ([-1, 1] as const).map(side => {
            const ex = 120 + side * eyeDX;
            return (
              <path key={side}
                d={`M${ex - 10} ${eyeY - 2} Q ${ex} ${eyeY - 13 - makeup * 1.6} ${ex + 10} ${eyeY - 2}
                  Q ${ex} ${eyeY - 6.5} ${ex - 10} ${eyeY - 2} Z`}
                fill={f ? '#8a5a6e' : '#6e5548'} opacity={makeup * 0.17} />
            );
          })}
          {a.freckles && (
            <g fill={shade(skinSh, 0.8)} opacity="0.75">
              {[[-16, 88], [-11, 91], [-6, 88], [6, 88], [11, 91], [16, 88], [-13, 85], [13, 85]].map(([dx, y], i) =>
                <circle key={i} cx={120 + dx} cy={y} r="1.15" />)}
            </g>
          )}

          {/* beard under mouth */}
          {a.beard > 0 && (
            <path d={`M${120 - jawW - 3} 84 C ${120 - jawW - 4} ${chinY - 6} ${120 - 12} ${chinY + (a.beard === 3 ? 22 : 7)} 120 ${chinY + (a.beard === 3 ? 26 : 8)}
              C ${120 + 12} ${chinY + (a.beard === 3 ? 22 : 7)} ${120 + jawW + 4} ${chinY - 6} ${120 + jawW + 3} 84
              C ${120 + 17} 113 ${120 - 17} 113 ${120 - jawW - 3} 84 Z`}
              fill={hair} opacity={a.beard === 1 ? 0.32 : 0.96} />
          )}

          {/* brows */}
          {([-1, 1] as const).map(side => {
            const bx = 120 + side * eyeDX;
            const lift = moodBrow + (mood === 'sad' ? -side * 0 : 0);
            const inner = mood === 'sad' ? -3 : mood === 'happy' ? 1 : 0;
            const w = (a.brows === 2 ? 4.6 : 3.2) + (f ? makeup * 0.15 : 0);
            const arch = a.brows === 1 ? 4.5 : a.brows === 2 ? 1.5 : 2.2;
            return (
              <path key={side}
                d={`M${bx - side * 9} ${eyeY - 13 + lift + inner} Q ${bx} ${eyeY - 13 - arch + lift} ${bx + side * 9.5} ${eyeY - 11.5 + lift}`}
                stroke={shade(hair, 0.85)} strokeWidth={w} fill="none" strokeLinecap="round" />
            );
          })}

          {/* eyes */}
          <g className={`lc-eyes${uid}`}>
            {([-1, 1] as const).map(side => {
              const ex = 120 + side * eyeDX;
              const ew = a.eyeShape === 1 ? 7.6 : 8.6;
              const eh = a.eyeShape === 1 ? 5.6 : a.eyeShape === 2 ? 3.2 : 4.4;
              const lid = mood === 'cool' ? 0.55 : 1;
              return (
                <g key={side}>
                  <path d={`M${ex - ew} ${eyeY} Q ${ex} ${eyeY - eh * 1.7} ${ex + ew} ${eyeY} Q ${ex} ${eyeY + eh * 1.25} ${ex - ew} ${eyeY} Z`}
                    fill="#fdfbf7" />
                  <clipPath id={`eye${uid}${side}`}><path d={`M${ex - ew} ${eyeY} Q ${ex} ${eyeY - eh * 1.7} ${ex + ew} ${eyeY} Q ${ex} ${eyeY + eh * 1.25} ${ex - ew} ${eyeY} Z`} /></clipPath>
                  <g clipPath={`url(#eye${uid}${side})`}>
                    <circle cx={ex} cy={eyeY} r={eh * 0.98} fill={a.eyeColor} />
                    <circle cx={ex} cy={eyeY} r={eh * 0.5} fill="#14100c" />
                    <circle cx={ex - 1.6} cy={eyeY - 1.8} r="1.5" fill="#fff" />
                    {lid < 1 && <rect x={ex - ew} y={eyeY - eh * 1.8} width={ew * 2} height={eh * 1.8 * (1 - lid) + 1} fill={skin} />}
                  </g>
                  <path d={`M${ex - ew} ${eyeY} Q ${ex} ${eyeY - eh * 1.85} ${ex + ew} ${eyeY}`}
                    stroke="#2a1c12" strokeWidth={(f ? 1.9 : 1.8) + makeup * 0.22 + lashes * 0.15} fill="none" strokeLinecap="round" />
                  {(f || lashes > 0) && (
                    <path d={`M${ex + side * ew} ${eyeY - 0.5} l ${side * (2.6 + lashes * 1.3)} ${-2 - lashes * 1.1}`}
                      stroke="#2a1c12" strokeWidth={1.8 + lashes * 0.4} strokeLinecap="round" />
                  )}
                  {lashes > 0 && (
                    <g stroke="#2a1c12" strokeWidth={1.05 + lashes * 0.25} strokeLinecap="round">
                      {Array.from({ length: 2 + lashes }, (_, k) => {
                        const frac = k / (1 + lashes);
                        const lx = ex + side * ew * (0.3 + frac * 0.65);
                        const ly = eyeY - eh * (1.45 - frac * 0.65);
                        return <path key={k} d={`M${lx} ${ly} l ${side * (0.8 + lashes * 0.7)} ${-1.6 - lashes * 0.9}`} />;
                      })}
                    </g>
                  )}
                  <path d={`M${ex - ew * 0.7} ${eyeY + eh * 1.15} Q ${ex} ${eyeY + eh * 1.7} ${ex + ew * 0.7} ${eyeY + eh * 1.15}`}
                    stroke={skinSh} strokeWidth="1.2" fill="none" opacity="0.8" />
                </g>
              );
            })}
          </g>

          {/* nose */}
          {a.nose === 0 && (
            <path d={`M121 82 Q124 92 120 95 Q116.5 96 115 93.5`} stroke={skinSh} strokeWidth="2" fill="none" strokeLinecap="round" />
          )}
          {a.nose === 1 && (
            <g stroke={skinSh} fill="none" strokeLinecap="round">
              <path d="M122 80 L124.5 93 Q120 97 115.5 94" strokeWidth="2.1" />
              <path d="M118 82 L117 92" strokeWidth="1.4" opacity="0.55" />
            </g>
          )}
          {a.nose === 2 && (
            <g stroke={skinSh} fill="none" strokeLinecap="round">
              <path d="M123 79 L127 92 Q120 98.5 113 92" strokeWidth="2.2" />
              <circle cx="115.5" cy="93.5" r="1.3" fill={shade(skinSh, 0.8)} stroke="none" />
              <circle cx="124.5" cy="93.5" r="1.3" fill={shade(skinSh, 0.8)} stroke="none" />
            </g>
          )}

          {/* mustache */}
          {a.mustache && (
            <path d={`M120 ${mouthY - 5} C 112 ${mouthY - 9} 104 ${mouthY - 7} 102 ${mouthY - 2}
              C 108 ${mouthY + 1} 115 ${mouthY} 120 ${mouthY - 1.5}
              C 125 ${mouthY} 132 ${mouthY + 1} 138 ${mouthY - 2}
              C 136 ${mouthY - 7} 128 ${mouthY - 9} 120 ${mouthY - 5} Z`} fill={hair} />
          )}

          {/* mouth by mood */}
          <Mouth mood={mood} lips={a.lips} f={f} y={mouthY} skinSh={skinSh} lipColor={lipColor} gloss={makeup >= 2} />

          {a.tattoo === 3 && (
            <g stroke="#23304a" strokeWidth="1.7" fill="none" opacity="0.9">
              <path d={`M${120 + fw - 13} 62 l7 7 M${120 + fw - 6} 62 l-7 7`} />
              <circle cx={120 - fw + 12} cy="90" r="2.2" fill="#23304a" stroke="none" />
            </g>
          )}

          {/* hair front */}
          <Hair style={a.hairStyle} uid={uid} fw={fw} hair={hair} hairSh={hairSh} />
          {glasses && <Glasses visual={glasses} eyeY={eyeY} eyeDX={eyeDX} />}
          {mask && <Mask visual={mask} fw={fw} eyeY={eyeY} eyeDX={eyeDX} />}
          {hat && <Hat visual={hat} fw={fw} />}
        </g>

        </g>
        {accessory && accessory.icon !== 'gloves' && <Accessory visual={accessory} bw={bw} />}
      </svg>
      {emoji && !bare && <div className="character-emoji">{emoji.icon}</div>}
    </div>
  );
}

/* ---------------- pieces ---------------- */

function Mouth({ mood, lips, f, y, skinSh, lipColor, gloss }:
  { mood: string; lips: number; f: boolean; y: number; skinSh: string; lipColor?: string; gloss?: boolean }) {
  const w = [10.5, 12.5, 14][lips];
  const lipC = lipColor || (f ? '#c05a68' : shade(skinSh, 0.82));
  if (mood === 'wow') return (
    <g>
      <ellipse cx="120" cy={y + 2} rx="6.4" ry="8" fill="#5e2430" />
      <ellipse cx="120" cy={y + 6.4} rx="4" ry="3" fill="#c05a68" />
      <path d={`M${120 - w * 0.7} ${y - 4} Q120 ${y - 8} ${120 + w * 0.7} ${y - 4}`} stroke={lipC} strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </g>
  );
  if (mood === 'happy') return (
    <g>
      <path d={`M${120 - w} ${y - 2} Q120 ${y + 13} ${120 + w} ${y - 2} Q120 ${y + 4} ${120 - w} ${y - 2} Z`} fill="#6e2a34" />
      <path d={`M${120 - w + 2} ${y - 1} Q120 ${y + 5.5} ${120 + w - 2} ${y - 1} L${120 + w - 4} ${y + 2.6} Q120 ${y + 8} ${120 - w + 4} ${y + 2.6} Z`} fill="#fff" />
      <path d={`M${120 - w} ${y - 2} Q120 ${y + 13} ${120 + w} ${y - 2}`} stroke={lipC} strokeWidth="2.6" fill="none" strokeLinecap="round" />
    </g>
  );
  if (mood === 'sad') return (
    <path d={`M${120 - w * 0.85} ${y + 6} Q120 ${y - 3} ${120 + w * 0.85} ${y + 6}`}
      stroke={lipC} strokeWidth={2.4 + lips} fill="none" strokeLinecap="round" />
  );
  if (mood === 'cool') return (
    <path d={`M${120 - w * 0.9} ${y + 2} Q${120 + w * 0.4} ${y + 5} ${120 + w} ${y - 2.5}`}
      stroke={lipC} strokeWidth={2.4 + lips * 0.7} fill="none" strokeLinecap="round" />
  );
  const th = [2.2, 3.6, 5.2][lips];
  return (
    <g>
      <path d={`M${120 - w} ${y} Q${120 - w * 0.4} ${y - th} 120 ${y - th * 0.35} Q${120 + w * 0.4} ${y - th} ${120 + w} ${y}
        Q${120 + w * 0.45} ${y + th * 1.25} 120 ${y + th * 1.3} Q${120 - w * 0.45} ${y + th * 1.25} ${120 - w} ${y} Z`}
        fill={lipC} opacity={f ? 0.95 : 0.75} />
      <path d={`M${120 - w} ${y} Q120 ${y + th * 0.55} ${120 + w} ${y}`} stroke={shade(lipC, 0.7)} strokeWidth="1.4" fill="none" />
      {gloss && <ellipse cx="114" cy={y + th * 0.75} rx="4.6" ry="1.7" fill="#fff" opacity="0.4" />}
    </g>
  );
}

function Hair({ style, uid, fw, hair, hairSh }: { style: number; uid: string; fw: number; hair: string; hairSh: string }) {
  const fill = `url(#hair${uid})`;
  const cap = (top: number, sideY: number, fringe: string) => (
    <path d={`M${120 - fw - 2} ${sideY} C ${120 - fw - 4} ${top + 12} ${120 - fw * 0.7} ${top} 120 ${top}
      C ${120 + fw * 0.7} ${top} ${120 + fw + 4} ${top + 12} ${120 + fw + 2} ${sideY} ${fringe} Z`} fill={fill} />
  );
  switch (style) {
    case 11: return <path d={`M${120 - fw * 0.7} 40 Q120 24 ${120 + fw * 0.7} 40 Q120 31 ${120 - fw * 0.7} 40Z`} fill="#fff" opacity="0.14" />;
    case 3: return cap(24, 52, `C ${120 + fw * 0.6} 40 ${120 - fw * 0.6} 40 ${120 - fw - 2} 52`);
    case 2: return (
      <g fill={fill}>
        <path d={`M${120 - fw - 2} 56 L${120 - fw + 2} 26 L${120 - 18} 40 L${120 - 10} 16 L${120 - 1} 36 L${120 + 8} 14 L${120 + 16} 38 L${120 + 26} 22 L${120 + fw + 2} 56
          C ${120 + 18} 44 ${120 - 18} 44 ${120 - fw - 2} 56 Z`} />
      </g>
    );
    case 8: return (
      <g fill={fill}>
        <path d={`M112 58 C108 30 112 8 120 2 C128 8 132 30 128 58 C124 48 116 48 112 58Z`} />
        <path d={`M${120 - fw} 54 C ${120 - fw} 36 ${120 + fw} 36 ${120 + fw} 54 C ${120 + 16} 44 ${120 - 16} 44 ${120 - fw} 54Z`} opacity="0.55" />
      </g>
    );
    case 7: {
      const puffs: [number, number, number][] = [];
      for (let i = 0; i < 9; i++) {
        const ang = Math.PI * (0.08 + i * 0.105);
        puffs.push([120 - Math.cos(ang) * (fw + 2), 58 - Math.sin(ang) * 34, 13 - Math.abs(i - 4) * 0.8]);
      }
      return <g fill={fill}>{puffs.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}
        <circle cx="104" cy="34" r="12" /><circle cx="120" cy="28" r="13" /><circle cx="136" cy="34" r="12" /></g>;
    }
    case 6: return (
      <g fill={fill}>
        <circle cx="120" cy="16" r="13" />
        {cap(26, 54, `C ${120 + fw * 0.55} 42 ${120 - fw * 0.55} 42 ${120 - fw - 2} 54`)}
        <path d="M110 12 Q120 6 130 12" stroke={hairSh} strokeWidth="2.4" fill="none" />
      </g>
    );
    case 5: return (
      <g fill={fill}>
        {cap(24, 58, `C ${120 + fw * 0.6} 40 ${120 - fw * 0.5} 44 ${120 - fw - 2} 58`)}
        <circle cx={120 + fw - 6} cy="34" r="7" fill={hairSh} />
      </g>
    );
    case 4: return (
      <g fill={fill}>
        {cap(22, 66, `C ${120 + fw * 0.5} 42 120 38 120 52 C 120 38 ${120 - fw * 0.5} 42 ${120 - fw - 2} 66`)}
        <path d={`M${120 - fw - 4} 58 C ${120 - fw - 7} 110 ${120 - fw - 2} 168 ${120 - fw + 6} 196 L ${120 - fw + 13} 120 C ${120 - fw + 8} 88 ${120 - fw + 4} 70 ${120 - fw - 4} 58Z`} />
        <path d={`M${120 + fw + 4} 58 C ${120 + fw + 7} 110 ${120 + fw + 2} 168 ${120 + fw - 6} 196 L ${120 + fw - 13} 120 C ${120 + fw - 8} 88 ${120 + fw - 4} 70 ${120 + fw + 4} 58Z`} />
        <g fill="none" strokeLinecap="round">
          <path d={`M${120 - fw + 2} 76 q-6 22 1 40 q6 18 -1 36 q-6 18 2 34`} stroke={hairSh} strokeWidth="2.6" opacity="0.75" />
          <path d={`M${120 + fw - 2} 76 q6 22 -1 40 q-6 18 1 36 q6 18 -2 34`} stroke={hairSh} strokeWidth="2.6" opacity="0.75" />
          <path d={`M${120 - fw + 8} 70 q-5 24 2 44 q6 18 0 38`} stroke="#fff" strokeWidth="2" opacity="0.22" />
          <path d={`M${120 + fw - 8} 70 q5 24 -2 44 q-6 18 0 38`} stroke="#fff" strokeWidth="2" opacity="0.22" />
        </g>
      </g>
    );
    case 9: return (
      <g fill={fill}>
        <path d={`M${120 - fw - 6} 108 C ${120 - fw - 9} 40 ${120 - fw * 0.6} 20 120 20
          C ${120 + fw * 0.6} 20 ${120 + fw + 9} 40 ${120 + fw + 6} 108 L ${120 + fw - 6} 104
          C ${120 + fw - 2} 74 ${120 + fw * 0.7} 52 ${120 + 12} 46 L ${120 - 16} 46
          C ${120 - fw * 0.7} 52 ${120 - fw + 2} 76 ${120 - fw + 6} 104 Z`} />
      </g>
    );
    case 10: return (
      <g fill={fill}>
        {cap(22, 52, `C ${120 + fw * 0.7} 38 ${120 - fw * 0.7} 38 ${120 - fw - 2} 52`)}
        <g stroke={hairSh} strokeWidth="2" fill="none" opacity="0.8">
          <path d={`M${120 - 20} 34 Q120 26 ${120 + 22} 34`} />
          <path d={`M${120 - 24} 42 Q120 33 ${120 + 26} 42`} />
        </g>
      </g>
    );
    case 1: return (
      <g fill={fill}>
        <path d={`M${120 - fw - 2} 58 C ${120 - fw - 5} 28 ${120 - 14} 20 120 20
          C ${120 + fw * 0.85} 20 ${120 + fw + 4} 34 ${120 + fw + 2} 56
          C ${120 + fw - 4} 40 ${120 + 6} 34 ${120 - 8} 38
          C ${120 - fw * 0.7} 42 ${120 - fw + 2} 48 ${120 - fw - 2} 58 Z`} />
        <path d={`M${120 - 10} 24 Q ${120 + 16} 24 ${120 + fw - 2} 40`} stroke={hairSh} strokeWidth="2.2" fill="none" opacity="0.7" />
      </g>
    );
    default: return cap(23, 54, `C ${120 + fw * 0.6} 42 ${120 - fw * 0.6} 42 ${120 - fw - 2} 54`);
  }
}

function ClothingDetails({ kind, cloth, accent, bw, waist, f, full, bust = 1, muscle = 0, skinSh = '#b57e49' }:
  { kind: string; cloth: string; accent: string; bw: number; waist: number; f: boolean; full: boolean;
    bust?: number; muscle?: number; skinSh?: string }) {
  const dark = shade(cloth, 0.62), lite = shade(cloth, 1.3);
  if (kind.startsWith('top')) {
    // top_satin / top_crop / top_bustier / top_tank / top_muscle / any top_*:
    // straps or strapless, bare arms, body silhouette readable, always decently covered.
    const satin = kind.includes('satin'), crop = kind.includes('crop'),
      bustier = kind.includes('bustier'), tank = kind.includes('tank'),
      muscleTop = kind.includes('muscle');
    const topY = tank || muscleTop ? 156 : crop ? 168 : bustier ? 164 : 162;
    const botY = crop ? 216 : 252;
    const sideW = bw * (tank || muscleTop ? 0.84 : 0.96) + bust * 3 + muscle * 1.2;
    const botW = crop ? waist + 6 : waist + 2;
    const scoop = bustier ? 6 : tank || muscleTop ? 30 : 16 + bust * 2;
    const strapW = satin ? 5 : crop ? 10 : 0;
    return (
      <g>
        {/* straps */}
        {strapW > 0 && ([-1, 1] as const).map(side => (
          <path key={side}
            d={`M${120 + side * bw * 0.52} 138 L${120 + side * (sideW - 6)} ${topY + 8}`}
            stroke={cloth} strokeWidth={strapW} strokeLinecap="round" />
        ))}
        {(tank || muscleTop) && ([-1, 1] as const).map(side => (
          <path key={side}
            d={`M${120 + side * bw * (muscleTop ? 0.6 : 0.66)} 137 L${120 + side * (sideW - 7)} ${topY + 9}`}
            stroke={cloth} strokeWidth={muscleTop ? 13 : 16} strokeLinecap="round" />
        ))}
        {/* garment body */}
        <path d={bustier
          ? `M${120 - sideW} ${topY + 12}
             Q ${120 - sideW * 0.45} ${topY - 8 - bust * 2} 120 ${topY + 8}
             Q ${120 + sideW * 0.45} ${topY - 8 - bust * 2} ${120 + sideW} ${topY + 12}
             C ${120 + sideW} 200 ${120 + botW + 2} 224 ${120 + botW} ${botY}
             L ${120 - botW} ${botY}
             C ${120 - botW - 2} 224 ${120 - sideW} 200 ${120 - sideW} ${topY + 12} Z`
          : `M${120 - sideW} ${topY + 10}
             Q 120 ${topY + scoop} ${120 + sideW} ${topY + 10}
             C ${120 + sideW} 200 ${120 + botW + 2} 224 ${120 + botW} ${botY}
             L ${120 - botW} ${botY}
             C ${120 - botW - 2} 224 ${120 - sideW} 200 ${120 - sideW} ${topY + 10} Z`}
          fill={cloth} />
        <path d={`M${120 - sideW} ${topY + 10} C ${120 - sideW} 200 ${120 - botW - 2} 224 ${120 - botW} ${botY}
          L ${120 - botW + 12} ${botY} C ${120 - sideW + 12} 210 ${120 - sideW + 10} 180 ${120 - sideW + 12} ${topY + 16} Z`}
          fill="#fff" opacity={satin ? 0.20 : 0.08} />
        <path d={`M${120 + sideW} ${topY + 10} C ${120 + sideW} 200 ${120 + botW + 2} 224 ${120 + botW} ${botY}
          L ${120 + botW - 14} ${botY} C ${120 + sideW - 14} 210 ${120 + sideW - 12} 180 ${120 + sideW - 14} ${topY + 16} Z`}
          fill="#000" opacity="0.16" />
        {/* neckline trim */}
        {bustier
          ? <g fill={accent}>{[-0.8, -0.55, -0.3, 0, 0.3, 0.55, 0.8].map(t =>
              <circle key={t} cx={120 + sideW * t} cy={topY + 4 - (1 - Math.abs(t)) * 6} r="3.2" />)}</g>
          : <path d={`M${120 - sideW + 3} ${topY + 11} Q 120 ${topY + scoop + 2} ${120 + sideW - 3} ${topY + 11}`}
              stroke={accent} strokeWidth="3.4" fill="none" />}
        {satin && <path d={`M${120 - sideW * 0.5} ${topY + 26} L${120 + sideW * 0.3} ${botY - 14}`}
          stroke="#fff" strokeWidth="10" opacity="0.16" strokeLinecap="round" />}
        {tank && <g stroke={dark} strokeWidth="1.8" opacity="0.55">
          {[-0.55, -0.28, 0, 0.28, 0.55].map(t =>
            <path key={t} d={`M${120 + sideW * t} ${topY + 30} L${120 + botW * t} ${botY - 6}`} />)}
        </g>}
        {muscleTop && <g>
          <path d={`M${120 - sideW * 0.6} 208 L${120 + sideW * 0.6} 208`} stroke={accent} strokeWidth="5" />
          <circle cx="120" cy="192" r="10" fill="none" stroke={accent} strokeWidth="3" />
          <path d="M114 192 l4.5 4.5 L127 187" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" />
        </g>}
        {crop && <g>
          <path d={`M${120 - botW} ${botY - 8} L${120 + botW} ${botY - 8} L${120 + botW} ${botY} L${120 - botW} ${botY} Z`} fill={accent} />
          {/* midriff: navel + abs when athletic */}
          <ellipse cx="120" cy="234" rx="2.6" ry="3.6" fill={skinSh} opacity="0.8" />
          {muscle >= 1.5 && <g stroke={skinSh} strokeWidth="2" fill="none" opacity="0.65" strokeLinecap="round">
            <path d="M120 222 L120 246 M106 228 L134 228 M108 240 L132 240" />
          </g>}
        </g>}
        {!crop && <path d={`M${120 - botW} ${botY - 6} L${120 + botW} ${botY - 6}`} stroke={dark} strokeWidth="5" opacity="0.7" />}
      </g>
    );
  }
  if (kind.includes('dress')) return (
    <g>
      <path d={`M${120 - bw * 0.62} 140 Q120 168 ${120 + bw * 0.62} 140 L${120 + waist * 0.8} 210 L${120 - waist * 0.8} 210 Z`} fill={dark} opacity="0.55" />
      <path d={`M${120 - bw * 0.62} 140 Q120 168 ${120 + bw * 0.62} 140`} stroke={accent} strokeWidth="4" fill="none" />
      <path d={`M${120 - waist * 0.85} 206 L${120 + waist * 0.85} 206 L${120 + waist * 1.25} 262 L${120 - waist * 1.25} 262 Z`} fill={cloth} />
      <path d={`M${120 - waist * 0.85} 206 L${120 + waist * 0.85} 206`} stroke={accent} strokeWidth="5" />
      <g stroke={accent} strokeWidth="1.6" opacity="0.55">
        <path d={`M${120 - waist * 0.5} 214 L${120 - waist * 0.8} 258`} /><path d="M120 214 L120 260" />
        <path d={`M${120 + waist * 0.5} 214 L${120 + waist * 0.8} 258`} />
      </g>
      <circle cx="120" cy="182" r="5" fill={accent} />
    </g>
  );
  if (kind.includes('hoodie')) return (
    <g>
      <path d={`M${120 - 30} 138 Q120 162 ${120 + 30} 138 L${120 + 24} 158 Q120 176 ${120 - 24} 158 Z`} fill={dark} />
      <path d="M112 162 L108 190 M128 162 L132 190" stroke={accent} strokeWidth="3.4" strokeLinecap="round" />
      <circle cx="108" cy="193" r="3" fill={accent} /><circle cx="132" cy="193" r="3" fill={accent} />
      <path d={`M${120 - 30} 224 L${120 + 30} 224 L${120 + 24} 252 L${120 - 24} 252 Z`} fill={dark} opacity="0.7" />
      <path d={`M${120 - bw} 196 L${120 + bw} 196`} stroke={accent} strokeWidth="3" opacity="0.8" />
    </g>
  );
  if (kind.includes('kimono')) return (
    <g>
      <path d={`M${120 - 26} 138 L120 196 L${120 + 26} 138 L${120 + 34} 146 L120 214 L${120 - 34} 146 Z`} fill={dark} />
      <path d={`M${120 - 26} 138 L120 196 L${120 + 26} 138`} stroke={accent} strokeWidth="4" fill="none" />
      <rect x={120 - waist - 2} y="216" width={waist * 2 + 4} height="20" fill={accent} />
      <rect x="108" y="219" width="24" height="14" rx="3" fill={shade(accent, 0.7)} />
      <g fill={accent} opacity="0.5">
        <circle cx={120 - bw * 0.55} cy="186" r="5" /><circle cx={120 + bw * 0.55} cy="200" r="4" />
        <circle cx={120 - bw * 0.4} cy="226" r="3.4" />
      </g>
    </g>
  );
  if (kind.includes('coat') || kind.includes('fur')) return (
    <g>
      <path d={`M${120 - 34} 136 Q120 158 ${120 + 34} 136 L${120 + 40} 168 Q120 190 ${120 - 40} 168 Z`} fill={accent} />
      <g fill={shade(accent, 0.85)}>
        {[-30, -18, -6, 6, 18, 30].map(dx => <circle key={dx} cx={120 + dx} cy={158 + Math.abs(dx) * 0.35} r="8" />)}
      </g>
      <path d="M120 186 L120 252" stroke={dark} strokeWidth="3.4" />
      {[200, 220, 240].map(y => <circle key={y} cx="132" cy={y} r="3.6" fill={accent} />)}
      <path d={`M${120 - waist - 2} 224 L${120 + waist + 2} 224`} stroke={dark} strokeWidth="6" />
      <rect x="110" y="218" width="20" height="12" rx="2" fill="none" stroke={accent} strokeWidth="3" />
    </g>
  );
  if (kind.includes('leather') || kind.includes('jacket')) return (
    <g>
      <path d={`M${120 - 28} 136 L120 168 L${120 + 28} 136 L${120 + 36} 148 L120 184 L${120 - 36} 148 Z`} fill={dark} />
      <path d="M120 168 L120 252" stroke={accent} strokeWidth="3" strokeDasharray="5 4" />
      <path d={`M${120 - bw * 0.7} 206 L${120 - 14} 220 M${120 + bw * 0.7} 206 L${120 + 14} 220`} stroke={accent} strokeWidth="2.6" />
      <path d={`M${120 - waist - 2} 240 L${120 + waist + 2} 240`} stroke={dark} strokeWidth="8" />
      <rect x="111" y="234" width="18" height="12" rx="2" fill="none" stroke={accent} strokeWidth="3" />
      <path d={`M${120 - bw * 0.8} 160 Q${120 - bw * 0.4} 176 ${120 - 18} 182`} stroke="#fff" strokeWidth="5" opacity="0.14" fill="none" />
    </g>
  );
  if (kind.includes('shirt')) return (
    <g>
      <path d={`M${120 - 24} 136 L120 158 L${120 + 24} 136 L${120 + 14} 132 L120 146 L${120 - 14} 132 Z`} fill={lite} />
      <path d="M120 158 L120 252" stroke={dark} strokeWidth="2.6" />
      {[176, 196, 216, 236].map(y => <circle key={y} cx="120" cy={y} r="2.8" fill={accent} />)}
      <rect x={120 + 16} y="188" width="22" height="18" rx="2" fill="none" stroke={dark} strokeWidth="2" />
      <path d={`M${120 - waist - 2} 246 L${120 + waist + 2} 246`} stroke={dark} strokeWidth="5" />
    </g>
  );
  if (kind.includes('suit') || kind.includes('tuxedo') || kind.includes('velvet')) return (
    <g>
      <path d={`M${120 - 25} 136 L120 196 L${120 + 25} 136 L${120 + 13} 132 L120 156 L${120 - 13} 132 Z`} fill="#f2ead8" />
      <path d={`M${120 - 25} 136 L120 196 L${120 - 8} 252 L${120 - waist - 2} 252 C ${120 - waist} 204 ${120 - bw * 0.72} 162 ${120 - 25} 136Z`} fill={dark} opacity="0.85" />
      <path d={`M${120 + 25} 136 L120 196 L${120 + 8} 252 L${120 + waist + 2} 252 C ${120 + waist} 204 ${120 + bw * 0.72} 162 ${120 + 25} 136Z`} fill={dark} opacity="0.85" />
      <path d={`M${120 - 25} 136 L120 196 M${120 + 25} 136 L120 196`} stroke={lite} strokeWidth="2" opacity="0.7" />
      {kind.includes('tuxedo')
        ? <g fill={accent}><path d="M120 152 L104 144 L104 160 Z" /><path d="M120 152 L136 144 L136 160 Z" /><circle cx="120" cy="152" r="3.6" /></g>
        : <g><path d="M115 146 L125 146 L122.5 196 L120 206 L117.5 196 Z" fill={accent} /><rect x="114" y="140" width="12" height="9" rx="2" fill={shade(accent, 0.8)} /></g>}
      <path d={`M${120 + bw * 0.42} 196 l16 -4 l-2 10 l-14 2 Z`} fill={accent} opacity="0.9" />
      <circle cx="120" cy="228" r="3.4" fill={accent} />
    </g>
  );
  // casual tee (default)
  return (
    <g>
      <path d={`M${120 - 22} 136 Q120 154 ${120 + 22} 136 L${120 + 18} 150 Q120 164 ${120 - 18} 150 Z`} fill={dark} />
      <path d={`M${120 - bw} 202 L${120 + bw} 202 L${120 + bw - 2} 216 L${120 - bw + 2} 216 Z`} fill={accent} opacity="0.85" />
      <circle cx="120" cy="182" r="11" fill="none" stroke={accent} strokeWidth="3" />
      <path d="M114 182 l4.5 4.5 L127 177" stroke={accent} strokeWidth="3" fill="none" strokeLinecap="round" />
      {f && <path d={`M${120 - waist} 224 Q120 236 ${120 + waist} 224`} stroke={dark} strokeWidth="3" fill="none" opacity="0.6" />}
      {full && <path d={`M${120 - waist - 2} 248 L${120 + waist + 2} 248`} stroke={dark} strokeWidth="5" />}
    </g>
  );
}

function Chain({ visual }: { visual: Item['visual'] }) {
  const kind = (visual.variant ?? visual.icon).toLowerCase();
  if (kind.includes('pearl')) return (
    <g fill={visual.c1} stroke={shade(visual.c1, 0.8)} strokeWidth="0.7">
      {[-24, -18, -12, -6, 0, 6, 12, 18, 24].map(dx =>
        <circle key={dx} cx={120 + dx} cy={150 + (24 - Math.abs(dx)) * 0.62} r="4" />)}
    </g>
  );
  return (
    <g>
      <path d="M94 140 Q120 176 146 140" stroke={visual.c1} strokeWidth="4.4" fill="none" strokeLinecap="round" />
      <path d="M94 140 Q120 176 146 140" stroke={shade(visual.c1, 1.4)} strokeWidth="1.6" fill="none" strokeDasharray="4 5" />
      {(kind.includes('pendant') || kind.includes('necklace') || kind.includes('star')) && (
        <g>
          <path d="M120 162 L129 176 L120 192 L111 176 Z" fill={visual.c1} stroke={visual.c2} strokeWidth="1.6" />
          <path d="M120 162 L124 176 L120 192 L116 176 Z" fill="#fff" opacity="0.35" />
        </g>
      )}
    </g>
  );
}

function Glasses({ visual, eyeY, eyeDX }: { visual: Item['visual']; eyeY: number; eyeDX: number }) {
  const kind = (visual.variant ?? visual.icon).toLowerCase();
  const L = 120 - eyeDX, R = 120 + eyeDX;
  if (kind.includes('monocle')) return (
    <g>
      <circle cx={R} cy={eyeY} r="13" fill={visual.c2} fillOpacity="0.25" stroke={visual.c1} strokeWidth="3" />
      <path d={`M${R + 10} ${eyeY + 9} Q ${R + 22} ${eyeY + 34} ${R + 14} ${eyeY + 58}`} stroke={visual.c1} strokeWidth="2" fill="none" />
      <path d={`M${L - 12} ${eyeY - 8} L${R - 13} ${eyeY - 6}`} stroke={visual.c1} strokeWidth="2" opacity="0.6" />
    </g>
  );
  if (kind.includes('vr')) return (
    <g>
      <rect x="82" y={eyeY - 15} width="76" height="30" rx="12" fill={visual.c1} stroke={visual.c2} strokeWidth="2.4" />
      <rect x="90" y={eyeY - 8} width="60" height="14" rx="7" fill={visual.c2} opacity="0.55" />
      <circle cx="120" cy={eyeY - 1} r="3" fill="#fff" />
    </g>
  );
  if (kind.includes('heart')) return (
    <g fill={visual.c1} fillOpacity="0.88" stroke={shade(visual.c1, 0.7)} strokeWidth="2">
      {[L, R].map(cx => (
        <path key={cx} d={`M${cx} ${eyeY + 10} C ${cx - 15} ${eyeY - 2} ${cx - 8} ${eyeY - 14} ${cx} ${eyeY - 6}
          C ${cx + 8} ${eyeY - 14} ${cx + 15} ${eyeY - 2} ${cx} ${eyeY + 10} Z`} />
      ))}
      <path d={`M${L + 11} ${eyeY - 7} L${R - 11} ${eyeY - 7}`} stroke={visual.c1} strokeWidth="3.4" />
    </g>
  );
  if (kind.includes('round') || kind.includes('steampunk')) return (
    <g fill={visual.c2} fillOpacity="0.72" stroke={visual.c1} strokeWidth="3.2">
      <circle cx={L} cy={eyeY} r="13.5" /><circle cx={R} cy={eyeY} r="13.5" />
      <path d={`M${L + 13} ${eyeY - 3} Q120 ${eyeY - 8} ${R - 13} ${eyeY - 3}`} fill="none" />
      <path d={`M${L - 13} ${eyeY - 4} L${L - 24} ${eyeY - 8} M${R + 13} ${eyeY - 4} L${R + 24} ${eyeY - 8}`} fill="none" />
      {kind.includes('steampunk') && <g fill="none" stroke={visual.c1} strokeWidth="1.8">
        <circle cx={L} cy={eyeY} r="9" strokeDasharray="3 3" /><circle cx={R} cy={eyeY} r="9" strokeDasharray="3 3" /></g>}
    </g>
  );
  // aviator / neon / diamond / shades
  return (
    <g>
      <path d={`M${L - 15} ${eyeY - 10} L${L + 14} ${eyeY - 10} L${L + 10} ${eyeY + 11} Q${L} ${eyeY + 16} ${L - 10} ${eyeY + 10} Z`}
        fill={visual.c2} fillOpacity="0.88" stroke={visual.c1} strokeWidth="2.8" />
      <path d={`M${R - 14} ${eyeY - 10} L${R + 15} ${eyeY - 10} L${R + 10} ${eyeY + 10} Q${R} ${eyeY + 16} ${R - 10} ${eyeY + 11} Z`}
        fill={visual.c2} fillOpacity="0.88" stroke={visual.c1} strokeWidth="2.8" />
      <path d={`M${L + 14} ${eyeY - 8} Q120 ${eyeY - 13} ${R - 14} ${eyeY - 8}`} stroke={visual.c1} strokeWidth="3" fill="none" />
      <path d={`M${L - 15} ${eyeY - 8} L${L - 26} ${eyeY - 12} M${R + 15} ${eyeY - 8} L${R + 26} ${eyeY - 12}`} stroke={visual.c1} strokeWidth="2.6" />
      <path d={`M${L - 8} ${eyeY + 8} L${L + 3} ${eyeY - 8} M${R - 8} ${eyeY + 8} L${R + 3} ${eyeY - 8}`}
        stroke="#fff" strokeWidth="3.4" opacity="0.35" strokeLinecap="round" />
    </g>
  );
}

function Mask({ visual, fw, eyeY, eyeDX }: { visual: Item['visual']; fw: number; eyeY: number; eyeDX: number }) {
  const kind = (visual.variant ?? visual.icon).toLowerCase();
  return (
    <g>
      {(kind.includes('fox') || kind.includes('owl') || kind.includes('dragon')) && (
        <g fill={visual.c1} stroke={visual.c2} strokeWidth="1.6">
          <path d={`M${120 - fw + 2} 48 L${120 - fw - 4} 18 L${120 - 14} 38 Z`} />
          <path d={`M${120 + fw - 2} 48 L${120 + fw + 4} 18 L${120 + 14} 38 Z`} />
        </g>
      )}
      <path d={`M${120 - fw - 3} ${eyeY - 12} Q120 ${eyeY - 30} ${120 + fw + 3} ${eyeY - 12}
        Q${120 + fw} ${eyeY + 18} ${120 + 16} ${eyeY + 14} Q120 ${eyeY + 4} ${120 - 16} ${eyeY + 14}
        Q${120 - fw} ${eyeY + 18} ${120 - fw - 3} ${eyeY - 12} Z`}
        fill={visual.c1} stroke={visual.c2} strokeWidth="2.2" />
      <ellipse cx={120 - eyeDX} cy={eyeY} rx="8.6" ry="4.6" fill="#0a0a10" />
      <ellipse cx={120 + eyeDX} cy={eyeY} rx="8.6" ry="4.6" fill="#0a0a10" />
      <circle cx="120" cy={eyeY - 17} r="3.6" fill={visual.c2} />
      <path d={`M${120 - fw + 6} ${eyeY - 8} Q120 ${eyeY - 22} ${120 + fw - 6} ${eyeY - 8}`}
        stroke={visual.c2} strokeWidth="1.6" fill="none" opacity="0.8" />
      {kind.includes('skull') && <path d={`M120 ${eyeY + 8} l-4 8 l8 0 Z`} fill={visual.c2} />}
    </g>
  );
}

function Hat({ visual, fw }: { visual: Item['visual']; fw: number }) {
  const kind = (visual.variant ?? visual.icon).toLowerCase();
  const c1 = visual.c1, c2 = visual.c2;
  if (kind.includes('crown')) return (
    <g>
      <path d={`M${120 - fw + 2} 42 L${120 - fw + 6} 12 L${120 - 15} 30 L120 6 L${120 + 15} 30 L${120 + fw - 6} 12 L${120 + fw - 2} 42 Q120 50 ${120 - fw + 2} 42Z`}
        fill={c1} stroke={shade(c1, 0.7)} strokeWidth="2" />
      <circle cx={120 - 18} cy="36" r="3.6" fill="#c62f35" /><circle cx="120" cy="33" r="4.2" fill="#2e6e9e" />
      <circle cx={120 + 18} cy="36" r="3.6" fill="#1f8a5a" />
    </g>
  );
  if (kind.includes('halo')) return (
    <ellipse cx="120" cy="14" rx="26" ry="7" fill="none" stroke={c1} strokeWidth="5" opacity="0.95" />
  );
  if (kind.includes('top')) return (
    <g>
      <rect x={120 - fw + 4} y="-16" width={(fw - 4) * 2} height="52" rx="4" fill={c1} />
      <rect x={120 - fw + 4} y="24" width={(fw - 4) * 2} height="10" fill={c2} />
      <ellipse cx="120" cy="38" rx={fw + 15} ry="7" fill={c1} stroke={shade(c1, 1.5)} />
    </g>
  );
  if (kind.includes('cap')) return (
    <g>
      <path d={`M${120 - fw - 2} 46 C ${120 - fw} 20 ${120 + fw} 20 ${120 + fw + 2} 46 Z`} fill={c1} />
      <path d={`M${120 + fw - 8} 44 Q ${120 + fw + 26} 42 ${120 + fw + 30} 52 Q ${120 + fw + 8} 58 ${120 + fw - 6} 54 Z`} fill={c2} />
      <circle cx="120" cy="24" r="4" fill={c2} />
      <path d={`M120 24 L120 44 M${120 - 18} 28 L${120 - 16} 45 M${120 + 18} 28 L${120 + 16} 45`} stroke={shade(c1, 0.7)} strokeWidth="1.8" />
    </g>
  );
  if (kind.includes('beret')) return (
    <g>
      <ellipse cx="126" cy="32" rx={fw + 8} ry="15" fill={c1} transform="rotate(-7 126 32)" />
      <rect x="122" y="14" width="5" height="8" rx="2" fill={c2} transform="rotate(-7 124 18)" />
    </g>
  );
  if (kind.includes('cowboy')) return (
    <g>
      <path d={`M${120 - fw - 16} 48 Q120 34 ${120 + fw + 16} 48 Q${120 + fw + 10} 58 120 54 Q${120 - fw - 10} 58 ${120 - fw - 16} 48Z`} fill={c1} />
      <path d={`M${120 - 24} 46 C ${120 - 26} 22 ${120 - 8} 16 120 22 C ${120 + 8} 16 ${120 + 26} 22 ${120 + 24} 46 Q120 40 ${120 - 24} 46Z`} fill={c1} />
      <path d={`M${120 - 24} 42 Q120 36 ${120 + 24} 42 L${120 + 24} 47 Q120 41 ${120 - 24} 47Z`} fill={c2} />
    </g>
  );
  if (kind.includes('pirate')) return (
    <g>
      <path d={`M${120 - fw - 14} 50 Q${120 - fw} 12 120 16 Q${120 + fw} 12 ${120 + fw + 14} 50 Q120 38 ${120 - fw - 14} 50Z`} fill={c1} stroke={c2} strokeWidth="2.4" />
      <circle cx="120" cy="32" r="7" fill="#f5f0e6" />
      <circle cx="117.4" cy="31" r="1.8" fill="#14141c" /><circle cx="122.6" cy="31" r="1.8" fill="#14141c" />
      <path d="M112 42 l16 -5 M112 37 l16 5" stroke="#f5f0e6" strokeWidth="2.6" strokeLinecap="round" />
    </g>
  );
  if (kind.includes('wizard')) return (
    <g>
      <path d={`M${120 - 24} 44 C ${120 - 14} 14 ${120 + 2} -6 ${120 + 22} -14 C ${120 + 14} 6 ${120 + 20} 26 ${120 + 24} 44 Z`} fill={c1} />
      <ellipse cx="120" cy="46" rx={fw + 14} ry="7" fill={c1} stroke={c2} strokeWidth="1.6" />
      <g fill={c2}><circle cx="112" cy="18" r="2.6" /><circle cx="126" cy="30" r="2" />
        <path d="M118 2 l1.8 4 l4 1.8 l-4 1.8 l-1.8 4 l-1.8 -4 l-4 -1.8 l4 -1.8 Z" /></g>
    </g>
  );
  if (kind.includes('samurai')) return (
    <g fill={c1} stroke={c2} strokeWidth="1.8">
      <path d={`M${120 - fw - 2} 52 C ${120 - fw - 4} 24 ${120 + fw + 4} 24 ${120 + fw + 2} 52 L${120 + fw - 8} 52 C ${120 + fw - 10} 36 ${120 - fw + 10} 36 ${120 - fw + 8} 52 Z`} />
      <path d="M120 24 L104 2 Q120 -4 136 2 Z" fill={c2} />
      <circle cx="120" cy="34" r="5" fill={c2} stroke="none" />
    </g>
  );
  if (kind.includes('pharaoh')) return (
    <g>
      <path d={`M${120 - fw - 6} 96 L${120 - fw + 2} 30 Q120 14 ${120 + fw - 2} 30 L${120 + fw + 6} 96 L${120 + fw - 8} 96 L${120 + fw - 10} 48 Q120 38 ${120 - fw + 10} 48 L${120 - fw + 8} 96 Z`} fill={c1} />
      <g stroke={c2} strokeWidth="3.4">
        <path d={`M${120 - fw - 2} 62 L${120 - fw + 9} 62 M${120 + fw - 9} 62 L${120 + fw + 2} 62`} />
        <path d={`M${120 - fw} 78 L${120 - fw + 9} 78 M${120 + fw - 9} 78 L${120 + fw} 78`} />
      </g>
      <circle cx="120" cy="30" r="5" fill={c2} />
    </g>
  );
  // fedora / generic
  return (
    <g>
      <path d={`M${120 - 26} 44 C ${120 - 28} 20 ${120 + 28} 20 ${120 + 26} 44 Z`} fill={c1} />
      <rect x={120 - 27} y="36" width="54" height="8" fill={c2} />
      <ellipse cx="120" cy="47" rx={fw + 17} ry="7.5" fill={c1} stroke={shade(c1, 1.45)} strokeWidth="1.4" />
    </g>
  );
}

function Accessory({ visual, bw }: { visual: Item['visual']; bw: number }) {
  const kind = (visual.variant ?? visual.icon).toLowerCase();
  const x = 120 + bw + 22;
  if (kind.includes('cane')) return (
    <g>
      <path d={`M${x} 262 L${x - 8} 168`} stroke={visual.c1} strokeWidth="6" strokeLinecap="round" />
      <path d={`M${x - 8} 168 Q${x - 22} 158 ${x - 14} 148`} stroke={visual.c2} strokeWidth="6" fill="none" strokeLinecap="round" />
      <circle cx={x - 8} cy="166" r="6" fill={visual.c2} />
    </g>
  );
  if (kind.includes('fan')) return (
    <g>
      <path d={`M${x - 4} 262 L${x - 34} 206 A40 40 0 0 1 ${x + 30} 210 Z`} fill={visual.c1} stroke={visual.c2} strokeWidth="2" />
      <g stroke={visual.c2} strokeWidth="1.6"><path d={`M${x - 4} 262 L${x - 24} 208`} /><path d={`M${x - 4} 262 L${x - 2} 204`} /><path d={`M${x - 4} 262 L${x + 20} 210`} /></g>
    </g>
  );
  if (kind.includes('chips')) return (
    <g>{[0, 1, 2, 3, 4].map(i => (
      <g key={i}>
        <ellipse cx={x - 4} cy={256 - i * 10} rx="19" ry="6.5" fill={i % 2 ? visual.c2 : visual.c1} stroke="#0a0a10" strokeDasharray="5 4" strokeWidth="2.4" />
      </g>))}
    </g>
  );
  if (kind.includes('umbrella')) return (
    <g>
      <path d={`M${x - 40} 150 Q${x} 104 ${x + 40} 150 Q${x + 26} 140 ${x + 13} 150 Q${x} 140 ${x - 13} 150 Q${x - 26} 140 ${x - 40} 150Z`} fill={visual.c1} stroke={visual.c2} strokeWidth="2" />
      <path d={`M${x} 122 L${x} 236 Q${x} 250 ${x - 12} 246`} stroke={visual.c2} strokeWidth="4" fill="none" strokeLinecap="round" />
    </g>
  );
  if (kind.includes('briefcase')) return (
    <g>
      <rect x={x - 30} y="238" width="58" height="42" rx="6" fill={visual.c1} stroke={shade(visual.c1, 0.6)} strokeWidth="2" />
      <path d={`M${x - 12} 238 Q${x} 222 ${x + 12} 238`} stroke={visual.c1} strokeWidth="5" fill="none" />
      <rect x={x - 30} y="254" width="58" height="5" fill={visual.c2} />
      <rect x={x - 7} y="250" width="14" height="11" rx="2" fill={visual.c2} />
    </g>
  );
  if (kind.includes('guitar')) return (
    <g transform={`rotate(-24 ${x - 6} 226)`}>
      <ellipse cx={x - 8} cy="240" rx="24" ry="20" fill={visual.c1} />
      <ellipse cx={x - 2} cy="220" rx="17" ry="15" fill={visual.c1} />
      <circle cx={x - 5} cy="231" r="7" fill="#1a120a" />
      <rect x={x - 2} y="164" width="8" height="52" fill={shade(visual.c1, 0.6)} />
      <rect x={x - 4} y="152" width="12" height="16" rx="3" fill={visual.c2} />
    </g>
  );
  if (kind.includes('cat')) return (
    <g fill={visual.c1}>
      <ellipse cx={x - 6} cy="252" rx="20" ry="13" />
      <circle cx={x - 22} cy="238" r="11" />
      <path d={`M${x - 31} 232 L${x - 33} 220 L${x - 24} 227 Z M${x - 14} 228 L${x - 11} 217 L${x - 6} 228 Z`} />
      <path d={`M${x + 12} 250 Q${x + 28} 238 ${x + 24} 220`} stroke={visual.c1} strokeWidth="6" fill="none" strokeLinecap="round" />
      <circle cx={x - 25} cy="237" r="1.9" fill={visual.c2} /><circle cx={x - 18} cy="237" r="1.9" fill={visual.c2} />
    </g>
  );
  if (kind.includes('drone')) return (
    <g>
      <ellipse cx={x - 16} cy="150" rx="17" ry="4" fill={visual.c1} opacity="0.75" />
      <ellipse cx={x + 16} cy="150" rx="17" ry="4" fill={visual.c1} opacity="0.75" />
      <rect x={x - 15} y="152" width="30" height="15" rx="7" fill={visual.c1} />
      <circle cx={x} cy="170" r="5.4" fill={visual.c2} /><circle cx={x} cy="170" r="2.4" fill="#0a0a10" />
    </g>
  );
  return null;
}
