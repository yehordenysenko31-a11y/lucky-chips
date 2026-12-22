import React, { useId } from 'react';

export interface Item {
  id: string; name: string; category: string; rarity: string;
  priceChips: number; pricePearls: number; levelReq: number;
  visual: { icon: string; c1: string; c2: string; variant?: string; hue?: number };
}

export interface Appearance {
  gender: 'm' | 'f';
  skin: number;          // 0..9 (see SKIN_TONES; 8 = porcelain, 9 = very deep)
  faceShape: number;     // 0..11 (see FACE_SHAPES; 0..2 legacy oval/round/angular)
  hairStyle: number;     // 0..31 (0..11 legacy, 12..31 new; see HAIR_STYLES_M/F)
  hairColor: string;
  eyeColor: string;
  eyeShape: 0 | 1 | 2;   // almond / round / narrow
  brows: 0 | 1 | 2;      // straight / arched / thick
  nose: 0 | 1 | 2;       // small / straight / wide
  lips: 0 | 1 | 2;       // thin / medium / full
  beard: 0 | 1 | 2 | 3;  // none / stubble / short / full
  mustache: boolean;
  body: number;          // 0..7 very slim -> very large (see BODY_TYPES)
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
  outfit?: string;            // bot/shop outfit key (see OUTFITS in render)
  accessory?: string;         // base accessory key (see ACCESSORY_OPTIONS); shop items win
  accessory2?: string;        // second base accessory; same slot as accessory -> first wins
  hat?: string;               // base hat key (see HAT_OPTIONS); equipped shop hat wins
  // 10.7 Character Creator (additive; old saves lack these -> defaults)
  height?: 0 | 1 | 2 | 3 | 4;        // see HEIGHTS_CM, default 2 (178 cm)
  piercing?: 0 | 1 | 2 | 3 | 4;      // none / nose ring / brow / lip / septum
  mark?: 0 | 1 | 2 | 3;              // none / mole by lips / cheek mole / brow scar
  tattooColor?: string;              // hex, default '#23283e'
  tattooMotif?: 0|1|2|3|4|5|6|7;    // waves/rose/spade/crown/moon/flame/dice/geometry
  hairAccent?: string;               // hex colour of the accent strand
  hairAccentStyle?: 0 | 1 | 2;       // none / front strand / tips
}

/** Height steps in cm; index = Appearance.height (178 = neutral scale). */
export const HEIGHTS_CM = [162, 170, 178, 186, 194] as const;
export const PIERCING_NAMES = ['Нет', 'Кольцо в носу', 'Бровь', 'Губа', 'Септум'];
export const MARK_NAMES = ['Нет', 'Родинка у губ', 'Родинка на щеке', 'Шрам на брови'];
export const HAIR_ACCENT_STYLE_NAMES = ['Нет', 'Прядь спереди', 'Кончики'];
export const TATTOO_COLORS = [
  '#23283e', '#101018', '#5b3a8a', '#274b73',
  '#1f7a6a', '#8e2f3f', '#b06a35', '#c9a44a',
];

export const DEFAULT_APPEARANCE: Appearance = {
  gender: 'm', skin: 2, faceShape: 0, hairStyle: 1, hairColor: '#6e4423',
  eyeColor: '#4a2f1d', eyeShape: 0, brows: 0, nose: 1, lips: 1,
  beard: 0, mustache: false, body: 4, tattoo: 0, freckles: false,
  bust: 1, muscle: 1, makeup: 0, cheekbones: 1, jaw: 1, lashes: 0, lipColor: '',
  height: 2, piercing: 0, mark: 0, tattooColor: '#23283e', tattooMotif: 0,
  hairAccent: '#7c2d4e', hairAccentStyle: 0,
};

export const LIP_COLORS = [
  '#d98a94', '#c05a68', '#a83a4e', '#8e2f3f', '#b85c5c',
  '#c97b6a', '#9e5a6e', '#7c3a54', '#d4a0a8', '#a66a5e',
];

export const TATTOO_NAMES = [
  'Нет', 'На шее', 'Рукав', 'На лице', 'На груди (с топом)',
  'На плече', 'Предплечье', 'Ключица (с топом)', 'Лопатка (с топом)', 'Оба рукава',
];
/** Tattoo drawing, independent of placement (tattoo). 0 = classic waves. */
export const TATTOO_MOTIF_NAMES = [
  'Волны', 'Роза', 'Пика', 'Корона', 'Луна', 'Пламя', 'Кубик', 'Геометрия',
];

/** Motif glyph centred on (0,0), roughly 24x24. Motif 0 renders nothing:
 *  the classic wave artwork is drawn by the placement code itself. */
export function TattooMotifGlyph({ motif, color, x, y, s = 1 }:
  { motif: number; color: string; x: number; y: number; s?: number }) {
  if (!motif) return null;
  const st = { stroke: color, fill: 'none', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const fl = { fill: color, stroke: 'none', opacity: 0.92 };
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} opacity="0.95" data-tattoo-motif={motif}>
      {motif === 1 && (<> {/* rose: spiral bloom + leaves */}
        <circle cx="0" cy="-2" r="8" {...st} /><circle cx="0" cy="-2" r="4.6" {...st} />
        <path d="M-2 -2 a2.2 2.2 0 1 1 4.4 0 a2.2 2.2 0 1 1 -4.4 0" {...st} />
        <path d="M0 6 q-1 4 -4 6 M0 7 q5 1 8 -3 q-6 -1 -8 3 M-1 9 q-5 1 -8 -2 q5 -2 8 2" {...st} />
      </>)}
      {motif === 2 && (<> {/* spade */}
        <path d="M0 -11 C 3 -5 10 -2 10 3 a5.4 5.4 0 0 1 -9 4 q1 3 3.4 5 h-8.8 q2.4 -2 3.4 -5 a5.4 5.4 0 0 1 -9 -4 c0 -5 7 -8 10 -14Z" {...fl} />
      </>)}
      {motif === 3 && (<> {/* crown */}
        <path d="M-10 7 L-11 -5 L-4 1 L0 -9 L4 1 L11 -5 L10 7 Z" {...fl} />
        <rect x="-10" y="8.5" width="20" height="2.6" rx="1.3" {...fl} />
        <circle cx="-11" cy="-7.5" r="2" {...fl} /><circle cx="0" cy="-11" r="2.2" {...fl} /><circle cx="11" cy="-7.5" r="2" {...fl} />
      </>)}
      {motif === 4 && (<> {/* crescent + star */}
        <path d="M7 -10 A11 11 0 1 0 7 10 A8.6 8.6 0 1 1 7 -10Z" {...fl} />
        <path d="M8 -8 l1.3 3.2 3.2 1.3 -3.2 1.3 L8 1 l-1.3 -3.2 L3.5 -4.5 l3.2 -1.3Z" {...fl} />
      </>)}
      {motif === 5 && (<> {/* flame */}
        <path d="M0 -12 C 2 -6 8 -4 8 2 a8 8.6 0 0 1 -16 0 c0 -4 3 -6 4.6 -9 .8 2.4 2 3.6 3.4 4.4 C -1 -7 -0.4 -9.6 0 -12Z" {...fl} />
      </>)}
      {motif === 6 && (<> {/* dice */}
        <rect x="-9.5" y="-9.5" width="19" height="19" rx="4" {...st} strokeWidth={2.4} />
        {[[-4.6,-4.6],[4.6,-4.6],[0,0],[-4.6,4.6],[4.6,4.6]].map(([cx,cy]) => (
          <circle key={`${cx},${cy}`} cx={cx} cy={cy} r="2.1" {...fl} />))}
      </>)}
      {motif === 7 && (<> {/* geometry: triangle in circle */}
        <circle cx="0" cy="0" r="10" {...st} />
        <path d="M0 -10 L8.7 5 L-8.7 5 Z" {...st} />
        <circle cx="0" cy="0.6" r="2" {...fl} />
      </>)}
    </g>
  );
}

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
  ['#fff0dd', '#ffe0c2', '#e8b98d'], // 8 porcelain (very light)
  ['#5e3a1e', '#40250f', '#261405'], // 9 very deep
];
export const SKIN_TONE_NAMES = [
  'Светлый', 'Светлый тёплый', 'Средне-светлый', 'Средний', 'Смуглый',
  'Тёмно-смуглый', 'Тёмный', 'Очень тёмный', 'Фарфоровый', 'Глубокий тёмный',
];
/** Display order light -> deep (indices into SKIN_TONES). */
export const SKIN_TONE_ORDER = [8, 0, 1, 2, 3, 4, 5, 6, 7, 9];

export interface FaceShapeDef { name: string; fw: number; jawW: number; chinY: number; forehead: number }
export const FACE_SHAPES: FaceShapeDef[] = [
  { name: 'Овал', fw: 33, jawW: 21, chinY: 120, forehead: 0.92 },
  { name: 'Круг', fw: 37, jawW: 27, chinY: 114, forehead: 0.96 },
  { name: 'Угловатое', fw: 35, jawW: 29, chinY: 118, forehead: 0.9 },
  { name: 'Сердце', fw: 36, jawW: 16, chinY: 122, forehead: 1.0 },
  { name: 'Ромб', fw: 34, jawW: 18, chinY: 121, forehead: 0.8 },
  { name: 'Вытянутое', fw: 30, jawW: 20, chinY: 127, forehead: 0.88 },
  { name: 'Треугольник', fw: 32, jawW: 30, chinY: 117, forehead: 0.78 },
  { name: 'Груша', fw: 31, jawW: 31, chinY: 116, forehead: 0.76 },
  { name: 'Прямоугольник', fw: 35, jawW: 30, chinY: 123, forehead: 0.94 },
  { name: 'Мягкий овал', fw: 34, jawW: 23, chinY: 119, forehead: 0.94 },
  { name: 'Скульптурное', fw: 35, jawW: 26, chinY: 120, forehead: 0.86 },
  { name: 'Трапеция', fw: 33, jawW: 29, chinY: 118, forehead: 0.82 },
];

export const BODY_TYPES = [
  'Очень стройное', 'Стройное', 'Подтянутое', 'Обычное',
  'Крепкое', 'Широкое', 'Крупное', 'Очень крупное',
];

export const HAIR_COLORS = [
  '#17110c', // black
  '#3a2417', // dark brown
  '#5a3a22', // chestnut
  '#7a5230', // rusy / light brown
  '#96613a', // warm brown
  '#b06a35', // copper
  '#c65a2e', // red
  '#d98a5a', // strawberry blond
  '#c9a15c', // dark blond
  '#e3c07f', // blond
  '#f2e3b8', // platinum blond
  '#a8a29a', // ash grey
  '#d9d9de', // silver
  '#f4f4f6', // white
  '#7c2d4e', // burgundy
  '#5b3a8a', // violet
  '#274b73', // blue
  '#1f7a6a', // teal
];
export const HAIR_COLOR_NAMES = [
  'Чёрный', 'Тёмно-русый', 'Каштановый', 'Русый', 'Тёплый коричневый', 'Медный',
  'Рыжий', 'Клубничный блонд', 'Тёмный блонд', 'Блонд', 'Платиновый', 'Пепельный',
  'Серебристый', 'Белый', 'Бордовый', 'Фиолетовый', 'Синий', 'Бирюзовый',
];
export const EYE_COLORS = [
  '#2e1c10', '#4a2f1d', '#6e4a26', '#9a7434', '#3f5a36', '#2e7a5a',
  '#2e5a7a', '#4a7ab5', '#7ab5d9', '#8a8d94', '#5a4a6e', '#b5a642',
];

export const HAIR_STYLES = [
  'Короткая', 'Пробор', 'Ёжик', 'Бокс', 'Длинные', 'Хвост',
  'Пучок', 'Кудри', 'Ирокез', 'Каре', 'Зализанные', 'Лысина',
  'Фейд', 'Андеркат', 'Квифф', 'Шторки', 'Мужской пучок', 'Базз',
  'Афро', 'Короткие кудри', 'Чёлка', 'Пикси', 'Асимметричное каре',
  'Высокий хвост', 'Низкий хвост', 'Два пучка', 'Косы', 'Длинные волны',
  'Длинные прямые', 'Шэг / волк', 'Боковой пробор с чёлкой', 'Фоксхок',
];
export interface HairStyleDef { v: number; name: string }
const hs = (v: number, name?: string): HairStyleDef => ({ v, name: name ?? HAIR_STYLES[v] });
export const HAIR_STYLES_M: HairStyleDef[] = [
  hs(0), hs(1), hs(2), hs(3), hs(12), hs(13), hs(14), hs(15), hs(16), hs(17),
  hs(18), hs(19), hs(7, 'Кудри средние'), hs(4, 'Длинные мужские'), hs(5, 'Хвост мужской'),
  hs(10), hs(8), hs(31), hs(29), hs(30), hs(11),
];
export const HAIR_STYLES_F: HairStyleDef[] = [
  hs(4), hs(27), hs(28), hs(9), hs(22), hs(5), hs(23), hs(24), hs(6), hs(25),
  hs(20), hs(21), hs(26), hs(7), hs(19, 'Кудри короткие'), hs(18, 'Афро женское'),
  hs(1, 'Пробор женский'), hs(29), hs(30), hs(8, 'Ирокез женский'), hs(10, 'Зализанные женские'),
];

export interface PresetDef { name: string; group: string; appearance: Appearance }
const preset = (name: string, patch: Partial<Appearance>, group = 'Модели'): PresetDef =>
  ({ name, group, appearance: { ...DEFAULT_APPEARANCE, ...patch } });

export const PRESETS: PresetDef[] = [
  // --- women ---
  preset('Леди', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 4, hairColor: '#4a2c17', eyeColor: '#2e5a7a', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 2, bust: 2, makeup: 2, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#c05a68' }),
  preset('Блондинка', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 4, hairColor: '#e3c07f', eyeColor: '#4a7ab5', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 2, bust: 2, makeup: 2, cheekbones: 1, jaw: 0, lashes: 2, lipColor: '#d98a94' }),
  preset('Брюнетка', { gender: 'f', skin: 2, faceShape: 0, hairStyle: 4, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 2, bust: 3, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#a83a4e' }),
  preset('Шатенка', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 9, hairColor: '#6e4423', eyeColor: '#3f5a36', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 4, bust: 2, makeup: 1, cheekbones: 2, jaw: 0, lashes: 1, lipColor: '#c97b6a' }),
  preset('Рыжая', { gender: 'f', skin: 0, faceShape: 1, hairStyle: 4, hairColor: '#c65a2e', eyeColor: '#3f5a36', eyeShape: 1, brows: 1, nose: 0, lips: 2, body: 4, bust: 1, makeup: 1, cheekbones: 1, jaw: 0, lashes: 1, lipColor: '#b85c5c', freckles: true }),
  preset('Восточная', { gender: 'f', skin: 3, faceShape: 0, hairStyle: 6, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 1, nose: 0, lips: 1, body: 2, bust: 1, makeup: 2, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#9e5a6e' }),
  preset('Модель', { gender: 'f', skin: 2, faceShape: 2, hairStyle: 10, hairColor: '#2b1c11', eyeColor: '#6e4a26', eyeShape: 2, brows: 1, nose: 0, lips: 2, body: 2, bust: 2, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#8e2f3f' }),
  preset('Голливуд', { gender: 'f', skin: 1, faceShape: 0, hairStyle: 5, hairColor: '#96613a', eyeColor: '#2e6e5a', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 2, bust: 3, makeup: 3, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#a83a4e' }),
  preset('Смуглая', { gender: 'f', skin: 5, faceShape: 0, hairStyle: 7, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 1, lips: 2, body: 4, bust: 2, makeup: 2, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#9e5a6e' }),
  preset('Кудрявая', { gender: 'f', skin: 4, faceShape: 1, hairStyle: 7, hairColor: '#2b1c11', eyeColor: '#4a2f1d', eyeShape: 1, brows: 1, nose: 1, lips: 2, body: 4, bust: 2, makeup: 1, cheekbones: 1, jaw: 0, lashes: 1, lipColor: '#c05a68' }),
  preset('Серебристая', { gender: 'f', skin: 0, faceShape: 0, hairStyle: 4, hairColor: '#d9d9de', eyeColor: '#7a8a94', eyeShape: 2, brows: 1, nose: 0, lips: 1, body: 2, bust: 1, makeup: 2, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#7c3a54', tattoo: 7 }),
  preset('Панк-леди', { gender: 'f', skin: 2, faceShape: 2, hairStyle: 8, hairColor: '#7c2d4e', eyeColor: '#5a4a6e', eyeShape: 2, brows: 0, nose: 1, lips: 2, body: 2, bust: 1, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#7c3a54', tattoo: 9, tattooMotif: 1, accessory: 'earrings_gold', accessory2: 'chain_silver', hat: 'beanie' }),
  // --- men ---
  preset('Джентльмен', { gender: 'm', skin: 2, faceShape: 0, hairStyle: 1, hairColor: '#6e4423', eyeColor: '#4a2f1d', eyeShape: 0, brows: 0, nose: 1, lips: 1, beard: 1, body: 4, muscle: 1, cheekbones: 1, jaw: 2 }),
  preset('Брутальный', { gender: 'm', skin: 3, faceShape: 2, hairStyle: 3, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 2, nose: 2, lips: 0, beard: 3, mustache: true, body: 6, muscle: 3, cheekbones: 1, jaw: 2, tattoo: 9 }),
  preset('Стильный', { gender: 'm', skin: 5, faceShape: 0, hairStyle: 10, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 2, body: 4, muscle: 2, cheekbones: 2, jaw: 2, tattoo: 1, tattooMotif: 2 }),
  preset('Атлет', { gender: 'm', skin: 3, faceShape: 2, hairStyle: 0, hairColor: '#2b1c11', eyeColor: '#4a2f1d', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 1, body: 6, muscle: 3, cheekbones: 1, jaw: 2 }),
  preset('Спортсмен', { gender: 'm', skin: 2, faceShape: 0, hairStyle: 2, hairColor: '#4a2c17', eyeColor: '#2e5a7a', eyeShape: 0, brows: 0, nose: 1, lips: 1, beard: 0, body: 4, muscle: 2, cheekbones: 1, jaw: 1 }),
  preset('Классик', { gender: 'm', skin: 1, faceShape: 0, hairStyle: 1, hairColor: '#6e4423', eyeColor: '#4a7ab5', eyeShape: 0, brows: 0, nose: 1, lips: 1, beard: 1, body: 4, muscle: 1, cheekbones: 2, jaw: 2 }),
  preset('Блондин', { gender: 'm', skin: 1, faceShape: 0, hairStyle: 1, hairColor: '#e3c07f', eyeColor: '#4a7ab5', eyeShape: 0, brows: 0, nose: 0, lips: 1, beard: 1, body: 4, muscle: 2, cheekbones: 2, jaw: 1 }),
  preset('Кудрявый', { gender: 'm', skin: 6, faceShape: 1, hairStyle: 7, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 1, brows: 2, nose: 2, lips: 2, beard: 1, body: 4, muscle: 2, cheekbones: 1, jaw: 1 }),
  preset('Бородач', { gender: 'm', skin: 4, faceShape: 2, hairStyle: 10, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 2, nose: 1, lips: 1, beard: 3, mustache: true, body: 6, muscle: 2, cheekbones: 1, jaw: 2, tattoo: 5 }),
  preset('Рокер', { gender: 'm', skin: 1, faceShape: 2, hairStyle: 4, hairColor: '#17110c', eyeColor: '#3f5a36', eyeShape: 2, brows: 0, nose: 1, lips: 1, beard: 1, body: 2, muscle: 1, cheekbones: 2, jaw: 2, tattoo: 6, tattooMotif: 5, accessory: 'chain_silver', accessory2: 'watch_classic', hat: 'cap_black' }),
  preset('Седой магнат', { gender: 'm', skin: 2, faceShape: 2, hairStyle: 10, hairColor: '#d9d9de', eyeColor: '#7a8a94', eyeShape: 2, brows: 2, nose: 1, lips: 0, beard: 2, mustache: true, body: 6, muscle: 1, cheekbones: 1, jaw: 2, accessory: 'monocle', accessory2: 'watch_gold', hat: 'top_hat' }),
  preset('Южный красавец', { gender: 'm', skin: 4, faceShape: 0, hairStyle: 10, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 1, lips: 2, beard: 1, body: 4, muscle: 2, cheekbones: 2, jaw: 2, lashes: 1 }),
];


/** Ready-made archetypes for the shop / character creation. All fictional. */
export const ARCHETYPES: PresetDef[] = [
  ...PRESETS,
  // --- Чады (men) ---
  preset('Чад Классик', { gender: 'm', skin: 2, faceShape: 10, hairStyle: 14, hairColor: '#3a2417', eyeColor: '#2e5a7a', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 1, body: 5, muscle: 3, cheekbones: 2, jaw: 2 , outfit: 'suit'}, 'Чады'),
  preset('Чад Атлет', { gender: 'm', skin: 3, faceShape: 8, hairStyle: 12, hairColor: '#17110c', eyeColor: '#4a2f1d', eyeShape: 2, brows: 2, nose: 1, lips: 1, beard: 1, body: 6, muscle: 3, cheekbones: 2, jaw: 2, tattoo: 5 , outfit: 'tee_white'}, 'Чады'),
  preset('Чад Блонд', { gender: 'm', skin: 8, faceShape: 10, hairStyle: 15, hairColor: '#e3c07f', eyeColor: '#4a7ab5', eyeShape: 0, brows: 1, nose: 0, lips: 1, beard: 0, body: 5, muscle: 2, cheekbones: 2, jaw: 2 , outfit: 'shirt'}, 'Чады'),
  preset('Чад Люкс', { gender: 'm', skin: 1, faceShape: 4, hairStyle: 10, hairColor: '#5a3a22', eyeColor: '#3f5a36', eyeShape: 2, brows: 2, nose: 1, lips: 1, beard: 2, body: 4, muscle: 2, cheekbones: 2, jaw: 2 , outfit: 'tuxedo', accessory: 'watch_gold'}, 'Чады'),
  preset('Чад Стрит', { gender: 'm', skin: 5, faceShape: 2, hairStyle: 13, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 2, lips: 2, beard: 1, body: 5, muscle: 3, cheekbones: 1, jaw: 2, tattoo: 9 , outfit: 'hoodie_blue'}, 'Чады'),
  preset('Чад Рыжий', { gender: 'm', skin: 0, faceShape: 9, hairStyle: 19, hairColor: '#c65a2e', eyeColor: '#2e7a5a', eyeShape: 1, brows: 1, nose: 1, lips: 1, beard: 2, body: 5, muscle: 2, cheekbones: 2, jaw: 1, freckles: true , outfit: 'hoodie'}, 'Чады'),
  // --- Модели (extra women + men) ---
  preset('Модель Вечерняя', { gender: 'f', skin: 8, faceShape: 3, hairStyle: 27, hairColor: '#7a5230', eyeColor: '#2e7a5a', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 2, bust: 2, makeup: 3, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#a83a4e' , outfit: 'dress_elegant', accessory: 'necklace_pearl', accessory2: 'earrings_pearl'}, 'Модели'),
  preset('Модель Спорт', { gender: 'f', skin: 3, faceShape: 9, hairStyle: 23, hairColor: '#96613a', eyeColor: '#6e4a26', eyeShape: 1, brows: 1, nose: 1, lips: 2, body: 3, bust: 1, muscle: 2, makeup: 1, cheekbones: 2, jaw: 1, lashes: 1, lipColor: '#c97b6a' , outfit: 'tee_pink'}, 'Модели'),
  preset('Модель Люкс', { gender: 'f', skin: 9, faceShape: 4, hairStyle: 28, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 2, brows: 2, nose: 1, lips: 2, body: 2, bust: 3, makeup: 3, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#8e2f3f' , outfit: 'dress_couture'}, 'Модели'),
  preset('Модель Улица', { gender: 'f', skin: 2, faceShape: 10, hairStyle: 29, hairColor: '#b06a35', eyeColor: '#9a7434', eyeShape: 0, brows: 1, nose: 0, lips: 2, body: 3, bust: 2, makeup: 2, cheekbones: 2, jaw: 1, lashes: 2, lipColor: '#b85c5c', tattoo: 6 , outfit: 'hoodie_pink'}, 'Модели'),
  preset('Модель Мужчина Люкс', { gender: 'm', skin: 8, faceShape: 4, hairStyle: 30, hairColor: '#7a5230', eyeColor: '#7ab5d9', eyeShape: 2, brows: 1, nose: 0, lips: 1, beard: 1, body: 3, muscle: 2, cheekbones: 2, jaw: 2 , outfit: 'suit_white'}, 'Модели'),
  preset('Модель Мужчина Спорт', { gender: 'm', skin: 4, faceShape: 10, hairStyle: 17, hairColor: '#3a2417', eyeColor: '#4a2f1d', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 0, body: 5, muscle: 3, cheekbones: 2, jaw: 2 , outfit: 'tee'}, 'Модели'),
  preset('Модель Мужчина Вечер', { gender: 'm', skin: 6, faceShape: 9, hairStyle: 16, hairColor: '#17110c', eyeColor: '#2e1c10', eyeShape: 0, brows: 2, nose: 2, lips: 2, beard: 2, body: 4, muscle: 2, cheekbones: 2, jaw: 2 , outfit: 'tuxedo'}, 'Модели'),
  preset('Модель Мужчина Стрит', { gender: 'm', skin: 1, faceShape: 3, hairStyle: 29, hairColor: '#c9a15c', eyeColor: '#3f5a36', eyeShape: 1, brows: 1, nose: 0, lips: 2, beard: 0, body: 3, muscle: 1, cheekbones: 2, jaw: 1, lashes: 1 , outfit: 'hoodie_blue'}, 'Модели'),
  // --- Мем-образы (fun, friendly, no mockery) ---
  preset('Sub 3', { gender: 'm', skin: 2, faceShape: 1, hairStyle: 2, hairColor: '#7a5230', eyeColor: '#6e4a26', eyeShape: 1, brows: 1, nose: 1, lips: 1, beard: 1, body: 3, muscle: 1, cheekbones: 1, jaw: 1 , outfit: 'hoodie'}, 'Мем-образы'),
  preset('Sub 5', { gender: 'm', skin: 1, faceShape: 9, hairStyle: 1, hairColor: '#5a3a22', eyeColor: '#2e5a7a', eyeShape: 0, brows: 1, nose: 1, lips: 1, beard: 0, body: 4, muscle: 1, cheekbones: 1, jaw: 1 , outfit: 'tee_plain'}, 'Мем-образы'),
  preset('Нормис', { gender: 'm', skin: 2, faceShape: 0, hairStyle: 0, hairColor: '#96613a', eyeColor: '#4a2f1d', eyeShape: 1, brows: 0, nose: 1, lips: 1, beard: 0, body: 4, muscle: 1, cheekbones: 1, jaw: 1 , outfit: 'shirt_casual'}, 'Мем-образы'),
  preset('Чад', { gender: 'm', skin: 3, faceShape: 10, hairStyle: 14, hairColor: '#c9a15c', eyeColor: '#4a7ab5', eyeShape: 0, brows: 2, nose: 1, lips: 1, beard: 1, body: 6, muscle: 3, cheekbones: 2, jaw: 2 , outfit: 'suit'}, 'Мем-образы'),
  preset('Стильная Норми', { gender: 'f', skin: 1, faceShape: 9, hairStyle: 22, hairColor: '#7a5230', eyeColor: '#3f5a36', eyeShape: 1, brows: 1, nose: 0, lips: 1, body: 3, bust: 1, makeup: 1, cheekbones: 1, jaw: 0, lashes: 1, lipColor: '#d98a94' , outfit: 'dress_casual'}, 'Мем-образы'),
];
export const ARCHETYPE_GROUPS = ['Чады', 'Модели', 'Мем-образы'];

export const OUTFIT_KEYS = [
  'tee_plain', 'tee', 'tee_white', 'tee_pink', 'hoodie', 'hoodie_pink', 'hoodie_blue',
  'shirt_casual', 'shirt', 'blazer', 'suit', 'suit_white', 'tuxedo', 'jacket_old',
  'dress_casual', 'dress_elegant', 'dress_couture',
  // 10.7 second slice: free base outfits selectable in the editor
  'jacket_denim', 'jacket_leather', 'suit_burgundy', 'coat_camel',
  'dress_emerald', 'dress_black',
  // 10.8 festive slice: Christmas sweater (free base outfit)
  'sweater_festive',
] as const;

/** Base outfits for the character editor (shop clothing, when equipped, wins). */
export const OUTFIT_OPTIONS: { v: string; name: string }[] = [
  { v: 'tee_plain', name: 'Футболка серая' }, { v: 'tee', name: 'Футболка синяя' },
  { v: 'tee_white', name: 'Футболка белая' }, { v: 'tee_pink', name: 'Футболка розовая' },
  { v: 'hoodie', name: 'Худи зелёное' }, { v: 'hoodie_pink', name: 'Худи розовое' },
  { v: 'hoodie_blue', name: 'Худи синее' },
  { v: 'shirt_casual', name: 'Рубашка повседневная' }, { v: 'shirt', name: 'Рубашка белая' },
  { v: 'jacket_denim', name: 'Джинсовая куртка' }, { v: 'jacket_leather', name: 'Кожаная куртка' },
  { v: 'jacket_old', name: 'Куртка винтаж' }, { v: 'coat_camel', name: 'Пальто верблюжье' },
  { v: 'blazer', name: 'Блейзер' }, { v: 'suit', name: 'Костюм тёмный' },
  { v: 'suit_white', name: 'Костюм белый' }, { v: 'suit_burgundy', name: 'Костюм бордовый' },
  { v: 'tuxedo', name: 'Смокинг' },
  { v: 'dress_casual', name: 'Платье повседневное' }, { v: 'dress_elegant', name: 'Платье вечернее' },
  { v: 'dress_emerald', name: 'Платье изумрудное' }, { v: 'dress_black', name: 'Платье чёрное' },
  { v: 'dress_couture', name: 'Платье кутюр' },
  { v: 'sweater_festive', name: 'Свитер рождественский' },
];

/** Free base accessories for the editor (one at a time; equipped shop
 *  glasses/jewelry/watch/accessory items override it). Legacy bot keys
 *  'glasses'/'chain'/'earrings'/'watch' render as the first of each kind. */
export const ACCESSORY_OPTIONS: { v: string; name: string }[] = [
  { v: 'glasses_aviator', name: 'Очки-авиаторы' }, { v: 'glasses_round', name: 'Очки круглые' },
  { v: 'glasses_heart', name: 'Очки-сердечки' }, { v: 'monocle', name: 'Монокль' },
  { v: 'earrings_gold', name: 'Серьги золотые' }, { v: 'earrings_pearl', name: 'Серьги жемчужные' },
  { v: 'chain_gold', name: 'Цепочка золотая' }, { v: 'chain_silver', name: 'Цепочка серебряная' },
  { v: 'necklace_pearl', name: 'Ожерелье жемчужное' },
  { v: 'watch_classic', name: 'Часы классические' }, { v: 'watch_gold', name: 'Часы золотые' },
];
export const ACCESSORY_KEYS = ACCESSORY_OPTIONS.map(o => o.v);
/** Worn slot per accessory key — two base accessories in one slot don't stack. */
export const ACCESSORY_SLOT: Record<string, string> = {
  glasses_aviator: 'glasses', glasses_round: 'glasses', glasses_heart: 'glasses', monocle: 'glasses',
  earrings_gold: 'earrings', earrings_pearl: 'earrings',
  chain_gold: 'chain', chain_silver: 'chain', necklace_pearl: 'chain',
  watch_classic: 'watch', watch_gold: 'watch',
};

/** Free base hats for the editor (equipped shop hat overrides). */
export const HAT_OPTIONS: { v: string; name: string }[] = [
  { v: 'cap_black', name: 'Кепка чёрная' }, { v: 'beanie', name: 'Шапка-бини' },
  { v: 'beret', name: 'Берет' }, { v: 'fedora_black', name: 'Федора чёрная' },
  { v: 'panama', name: 'Панама' }, { v: 'top_hat', name: 'Цилиндр' },
  { v: 'cowboy', name: 'Ковбойская' }, { v: 'ushanka', name: 'Ушанка' },
  { v: 'santa_hat', name: 'Колпак Санты' },
];
export const HAT_KEYS = HAT_OPTIONS.map(o => o.v);

export interface RandomOptions { gender?: 'm' | 'f' | 'any'; exclude?: Appearance | null }

const appearanceKey = (a: Appearance) => JSON.stringify(a);

/**
 * Uniform random appearance: every parameter is picked uniformly from its
 * full set (no weighted pools, no dark defaults). Deterministic from a
 * numeric/string seed (bots, defaults); pass gender 'm'/'f'/'any' or
 * options {gender, exclude} — exclude avoids repeating the same look twice.
 */
export function randomAppearance(
  seed?: number | string,
  genderOrOptions?: 'm' | 'f' | 'any' | RandomOptions,
): Appearance {
  const opts: RandomOptions = typeof genderOrOptions === 'object' && genderOrOptions !== null
    ? genderOrOptions
    : { gender: genderOrOptions };
  const gen = (seedValue: number | string): Appearance => {
    let h = 2166136261;
    const str = String(seedValue);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    // mulberry32 — well-distributed for sequential seeds too
    const rnd = () => {
      h = (h + 0x6D2B79F5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rnd() * arr.length)];
    const int = (n: number) => Math.floor(rnd() * n);
    const g: 'm' | 'f' = opts.gender === 'm' || opts.gender === 'f'
      ? opts.gender
      : (rnd() < 0.5 ? 'm' : 'f');
    const f = g === 'f';
    const hairStyles = f ? HAIR_STYLES_F : HAIR_STYLES_M;
    const acc1 = pick(['', '', '', ...ACCESSORY_KEYS]) || undefined;
    const acc2Pool = ACCESSORY_KEYS.filter(k => ACCESSORY_SLOT[k] !== ACCESSORY_SLOT[acc1 ?? '']);
    const acc2 = acc1 ? pick(['', '', ...acc2Pool]) || undefined : undefined;
    return {
      gender: g,
      skin: int(SKIN_TONES.length),
      faceShape: int(FACE_SHAPES.length),
      hairStyle: pick(hairStyles).v,
      hairColor: pick(HAIR_COLORS),
      eyeColor: pick(EYE_COLORS),
      eyeShape: int(3) as 0 | 1 | 2,
      brows: int(3) as 0 | 1 | 2,
      nose: int(3) as 0 | 1 | 2,
      lips: int(3) as 0 | 1 | 2,
      beard: f ? 0 : int(4) as 0 | 1 | 2 | 3,
      mustache: !f && rnd() < 0.5,
      body: int(BODY_TYPES.length),
      tattoo: int(10) as Appearance['tattoo'],
      freckles: rnd() < 0.5,
      bust: f ? int(4) as 0 | 1 | 2 | 3 : 1,
      muscle: int(4) as 0 | 1 | 2 | 3,
      makeup: f ? int(4) as 0 | 1 | 2 | 3 : 0,
      cheekbones: int(3) as 0 | 1 | 2,
      jaw: int(3) as 0 | 1 | 2,
      lashes: int(3) as 0 | 1 | 2,
      lipColor: f ? pick(['', ...LIP_COLORS]) : '',
      outfit: pick(OUTFIT_KEYS),
      accessory: acc1,
      accessory2: acc2,
      hat: pick(['', '', '', '', ...HAT_KEYS]) || undefined,
      // 10.7: height uniform; piercing/mark/accent weighted toward "none"
      height: int(HEIGHTS_CM.length) as Appearance['height'],
      piercing: pick([0, 0, 0, 1, 2, 3, 4]) as Appearance['piercing'],
      mark: pick([0, 0, 0, 1, 2, 3]) as Appearance['mark'],
      tattooColor: pick(TATTOO_COLORS),
      tattooMotif: int(TATTOO_MOTIF_NAMES.length) as Appearance['tattooMotif'],
      hairAccent: pick(HAIR_COLORS),
      hairAccentStyle: pick([0, 0, 1, 2]) as Appearance['hairAccentStyle'],
    };
  };
  let attempt = 0;
  for (;;) {
    const seedValue = seed === undefined
      ? `${Math.random()}-${Date.now()}-${attempt}`
      : attempt === 0 ? seed : `${seed}#${attempt}`;
    const a = gen(seedValue);
    if (!opts.exclude || appearanceKey(a) !== appearanceKey(opts.exclude) || attempt >= 24) return a;
    attempt++;
  }
}

export interface DistributionEntry { counts: Record<string, number>; chiSquare: number; df: number }
export interface DistributionReport {
  n: number;
  params: Record<string, DistributionEntry>;
  /** true when every chi-square is below the 0.1% critical value approx. */
  uniform: boolean;
}

/** 1000-generation uniformity check (node/tsx friendly, no DOM). */
export function distributionReport(n = 1000): DistributionReport {
  const buckets: Record<string, Map<string, number>> = {};
  const add = (param: string, value: string | number) => {
    const m = buckets[param] ?? (buckets[param] = new Map());
    m.set(String(value), (m.get(String(value)) ?? 0) + 1);
  };
  for (let i = 0; i < n; i++) {
    const a = randomAppearance(`dist-${i}`, 'any');
    add('gender', a.gender);
    add('skin', a.skin);
    add('faceShape', a.faceShape);
    add(a.gender === 'm' ? 'hairStyleM' : 'hairStyleF', a.hairStyle);
    add('hairColor', a.hairColor);
    add('eyeColor', a.eyeColor);
    add('eyeShape', a.eyeShape);
    add('brows', a.brows);
    add('nose', a.nose);
    add('lips', a.lips);
    add('body', a.body);
    add('cheekbones', a.cheekbones ?? -1);
    add('jaw', a.jaw ?? -1);
    add('lashes', a.lashes ?? -1);
    add('tattoo', a.tattoo);
    add('outfit', a.outfit ?? 'none');
  }
  const params: Record<string, DistributionEntry> = {};
  let uniform = true;
  for (const [param, m] of Object.entries(buckets)) {
    const counts = Object.fromEntries([...m.entries()].sort((x, y) => x[0].localeCompare(y[0], 'en', { numeric: true })));
    const k = m.size;
    const total = [...m.values()].reduce((x, y) => x + y, 0);
    const expected = total / k;
    let chi = 0;
    for (const c of m.values()) chi += ((c - expected) ** 2) / expected;
    const df = k - 1;
    // rough 0.1% critical value: df + 3.3*sqrt(2df) + 11
    if (chi > df + 3.3 * Math.sqrt(2 * df) + 11) uniform = false;
    params[param] = { counts, chiSquare: Math.round(chi * 100) / 100, df };
  }
  return { n, params, uniform };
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
    tee_white: { icon: 'tee', c1: '#f0ead8', c2: '#c9a44a', variant: 'tee' },
    tee_pink: { icon: 'tee', c1: '#e8a0b4', c2: '#ffffff', variant: 'tee' },
    hoodie_pink: { icon: 'hoodie', c1: '#d98aa8', c2: '#ffffff', variant: 'hoodie' },
    hoodie_blue: { icon: 'hoodie', c1: '#3a6ea8', c2: '#ffd76a', variant: 'hoodie' },
    jacket_denim: { icon: 'jacket', c1: '#33526e', c2: '#d9a05b', variant: 'jacket' },
    jacket_leather: { icon: 'jacket', c1: '#1c1a1e', c2: '#c0c6ce', variant: 'leather' },
    suit_burgundy: { icon: 'suit', c1: '#4a1420', c2: '#d4af37', variant: 'velvet' },
    coat_camel: { icon: 'coat', c1: '#b08954', c2: '#5a3d22', variant: 'coat' },
    dress_emerald: { icon: 'dress', c1: '#0d4d3a', c2: '#ffd76a', variant: 'dress' },
    dress_black: { icon: 'dress', c1: '#141418', c2: '#d4af37', variant: 'dress' },
    sweater_festive: { icon: 'sweater', c1: '#8c1d2f', c2: '#f2ead8', variant: 'sweater' },
  };
  const outfitVisual = OUTFITS[String((a as any).outfit ?? '')];
  // base accessory (editor choice / bot wealth tier) — equipped shop items win.
  // Legacy bot keys glasses/chain/earrings/watch map to the first of each kind.
  const BASE_ACCESSORIES: Record<string, { slot: string; visual: Item['visual'] }> = {
    glasses: { slot: 'glasses', visual: { icon: 'glasses', c1: '#1a1a1a', c2: '#d4af37', variant: 'aviator' } },
    glasses_aviator: { slot: 'glasses', visual: { icon: 'glasses', c1: '#14141c', c2: '#2a3444', variant: 'aviator' } },
    glasses_round: { slot: 'glasses', visual: { icon: 'glasses', c1: '#3a2a18', c2: '#b8c9d9', variant: 'round' } },
    glasses_heart: { slot: 'glasses', visual: { icon: 'glasses', c1: '#d94f7a', c2: '#ffb3c9', variant: 'heart' } },
    monocle: { slot: 'glasses', visual: { icon: 'glasses', c1: '#c9a44a', c2: '#d9e6f2', variant: 'monocle' } },
    earrings: { slot: 'earrings', visual: { icon: 'earrings', c1: '#d4af37', c2: '#8a6d1f', variant: 'earrings' } },
    earrings_gold: { slot: 'earrings', visual: { icon: 'earrings', c1: '#d4af37', c2: '#8a6d1f', variant: 'earrings' } },
    earrings_pearl: { slot: 'earrings', visual: { icon: 'earrings', c1: '#f2ead8', c2: '#c9bfa8', variant: 'earrings' } },
    chain: { slot: 'chain', visual: { icon: 'chain', c1: '#d4af37', c2: '#fff2c4', variant: 'pendant' } },
    chain_gold: { slot: 'chain', visual: { icon: 'chain', c1: '#d4af37', c2: '#fff2c4', variant: 'pendant' } },
    chain_silver: { slot: 'chain', visual: { icon: 'chain', c1: '#c0c6ce', c2: '#ffffff', variant: 'pendant' } },
    necklace_pearl: { slot: 'chain', visual: { icon: 'chain', c1: '#f2ead8', c2: '#d9cdb4', variant: 'pearl' } },
    watch: { slot: 'watch', visual: { icon: 'watch', c1: '#2b3a55', c2: '#6e4a26', variant: 'watch' } },
    watch_classic: { slot: 'watch', visual: { icon: 'watch', c1: '#2b3a55', c2: '#6e4a26', variant: 'watch' } },
    watch_gold: { slot: 'watch', visual: { icon: 'watch', c1: '#c9a44a', c2: '#8a6d1f', variant: 'watch' } },
  };
  const baseAccs = [a.accessory, a.accessory2]
    .map(k => BASE_ACCESSORIES[String(k ?? '')]).filter(Boolean);
  const baseSlot = (slot: string) => baseAccs.find(x => x.slot === slot)?.visual;
  const BASE_HATS: Record<string, Item['visual']> = {
    cap_black: { icon: 'hat', c1: '#1c1c22', c2: '#c9a44a', variant: 'cap' },
    beanie: { icon: 'hat', c1: '#37474f', c2: '#90a4ae', variant: 'beanie' },
    beret: { icon: 'hat', c1: '#5c1220', c2: '#2a0a10', variant: 'beret' },
    fedora_black: { icon: 'hat', c1: '#141418', c2: '#c9a44a', variant: 'fedora' },
    panama: { icon: 'hat', c1: '#e8dcc0', c2: '#5a3d22', variant: 'fedora' },
    top_hat: { icon: 'hat', c1: '#101014', c2: '#c9a44a', variant: 'top' },
    cowboy: { icon: 'hat', c1: '#6e4a26', c2: '#3a2410', variant: 'cowboy' },
    ushanka: { icon: 'hat', c1: '#4a3a2a', c2: '#8a7a5e', variant: 'ushanka' },
    santa_hat: { icon: 'hat', c1: '#b02334', c2: '#f5f0e6', variant: 'santa' },
  };
  const baseHat = BASE_HATS[String((a as any).hat ?? '')];
  const clothing = get('clothing') ?? outfitVisual,
    glasses = get('glasses') ?? baseSlot('glasses'),
    hat = get('hat') ?? baseHat,
    jewelry = get('jewelry'), accessory = get('accessory'), bg = get('background'),
    frame = get('frame'), avatar = get('avatar'), emoji = get('emoji'),
    mask = get('mask'), watch = get('watch') ?? (jewelry?.icon === 'watch' ? jewelry : undefined) ?? baseSlot('watch'),
    chain = get('chain') ?? (jewelry && jewelry.icon !== 'watch' && jewelry.variant !== 'earrings' ? jewelry : undefined) ?? baseSlot('chain'),
    earrings = get('earrings') ?? (jewelry?.variant === 'earrings' ? jewelry : undefined) ?? baseSlot('earrings'),
    gloves = get('gloves') ?? (accessory?.icon === 'gloves' ? accessory : undefined),
    pants = get('pants'), shoes = get('shoes'), bag = get('bag'), aura = get('aura');

  const [skinHi, skin, skinSh] = SKIN_TONES[Math.max(0, Math.min(SKIN_TONES.length - 1, Math.round(a.skin) || 0))];
  const hair = a.hairColor, hairSh = shade(hair, 0.62), hairHi = shade(hair, 1.16);
  const cloth = clothing?.c1 ?? '#3d5478';
  const accent = clothing?.c2 ?? '#d4af37';
  const clothKind = (clothing?.variant ?? clothing?.icon ?? 'tee').toLowerCase();
  const bg1 = bg?.c1 ?? '#232c42', bg2 = bg?.c2 ?? '#d4af37';

  const f = a.gender === 'f';
  const raw = props.appearance ?? {};
  const clamp3 = (v: number | undefined, dflt: number) => Math.max(0, Math.min(3, v ?? dflt));
  const clamp2 = (v: number | undefined, dflt: number) => Math.max(0, Math.min(2, v ?? dflt));
  const bust = f ? clamp3(raw.bust, 1) : 0;
  const bodyIdx = Math.max(0, Math.min(7, Math.round(a.body) || 0));
  const muscle = clamp3(raw.muscle, f ? 0 : bodyIdx >= 5 ? 2 : 1);
  const makeup = clamp3(raw.makeup, f ? 1 : 0);
  const cheek = clamp2(raw.cheekbones, 1);
  const jaw = clamp2(raw.jaw, f ? 0 : 1);
  const lashes = clamp2(raw.lashes, f ? 1 : 0);
  const lipColor = raw.lipColor || (f ? '#c05a68' : shade(skinSh, 0.82));
  // 10.7 fields (old saves -> defaults via DEFAULT_APPEARANCE merge above)
  const clampN = (v: number | undefined, hi: number, dflt: number) =>
    Math.max(0, Math.min(hi, Math.round(v ?? dflt) || 0));
  const piercing = clampN(a.piercing, 4, 0);
  const mark = clampN(a.mark, 3, 0);
  const hexOr = (v: string | undefined, dflt: string) =>
    v && /^#[0-9a-f]{6}$/i.test(v) ? v : dflt;
  const tattooColor = hexOr(a.tattooColor, '#23283e');
  const tattooMotif = clampN(a.tattooMotif, 7, 0);
  const hairAccent = hexOr(a.hairAccent, '#7c2d4e');
  const hairAccentStyle = clampN(a.hairAccentStyle, 2, 0);
  const topKind = [clothing?.variant, clothing?.icon]
    .find(v => typeof v === 'string' && v.toLowerCase().startsWith('top'))?.toLowerCase();
  const isTop = !!topKind;
  const muscleEff = f ? muscle * 0.5 : muscle;
  const bw = [42, 47, 52, 57, 62, 68, 74, 81][bodyIdx] - (f ? 6 : 0) + muscleEff * 3.2 + bust * 0.7; // shoulder half-width
  const waist = bw * (f ? 0.6 + bodyIdx * 0.012 : 0.74 + bodyIdx * 0.014) - muscleEff * 1.5;
  const neckW = [8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5, 15.5][bodyIdx] - (f ? 2 : 0) + muscleEff * 1.6;
  // face geometry
  const faceDef = FACE_SHAPES[Math.max(0, Math.min(FACE_SHAPES.length - 1, Math.round(a.faceShape) || 0))];
  const fw = faceDef.fw - (f ? 2 : 0) + cheek * 1.1; // face half-width at cheeks
  const jawW = faceDef.jawW - (f ? 3 : 0) + jaw * (f ? 1.2 : 2.6);
  const chinY = faceDef.chinY;
  const eyeY = 76, eyeDX = 14.5;
  const mouthY = chinY - 17;

  const facePath = `M120 26
    C ${120 + fw * faceDef.forehead} 26 ${120 + fw} 44 ${120 + fw} 66
    C ${120 + fw} 88 ${120 + jawW + 4} ${chinY - 16} ${120 + jawW * 0.55} ${chinY - 3}
    Q 120 ${chinY + 3} ${120 - jawW * 0.55} ${chinY - 3}
    C ${120 - jawW - 4} ${chinY - 16} ${120 - fw} 88 ${120 - fw} 66
    C ${120 - fw} 44 ${120 - fw * faceDef.forehead} 26 120 26 Z`;

  const longHair = [4, 9, 22, 26, 27, 28].includes(a.hairStyle);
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
            <stop offset="100%" stopColor="#101623" />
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
        {bg && <BackgroundScene visual={bg} uid={uid} />}
        {!bare && <circle cx="120" cy="104" r="86" fill="none" stroke={bg2} strokeOpacity="0.22" />}
        {aura && (
          <g>
            <ellipse cx="120" cy="150" rx="92" ry="118" fill={aura.c1} opacity="0.16" />
            <ellipse cx="120" cy="150" rx="76" ry="102" fill="none" stroke={aura.c2} strokeWidth="2.4" opacity="0.65" strokeDasharray="3 7" />
            {[0, 60, 120, 180, 240, 300].map(deg => {
              const rad = (deg * Math.PI) / 180;
              return <circle key={deg} cx={120 + 84 * Math.cos(rad)} cy={150 + 110 * Math.sin(rad)} r="3.2" fill={aura.c2} opacity="0.9" />;
            })}
          </g>
        )}
        {variant === 'full' && <ellipse cx="120" cy="352" rx="72" ry="8" fill="#000" opacity="0.45" />}

        {/* long hair behind body */}
        {longHair && (
          <path d={`M${120 - fw - 9} 60 C ${120 - fw - 13} 130 ${120 - fw - 6} 196 ${120 - fw + 2} 214
            L ${120 + fw - 2} 214 C ${120 + fw + 6} 196 ${120 + fw + 13} 130 ${120 + fw + 9} 60
            C ${120 + fw} 30 ${120 - fw} 30 ${120 - fw - 9} 60 Z`} fill={`url(#hair${uid})`} />
        )}
        {(a.hairStyle === 23 || a.hairStyle === 24) && (
          <path d={a.hairStyle === 23
            ? `M${120 + fw - 8} 26 C ${120 + fw + 26} 60 ${120 + fw + 20} 160 ${120 + fw + 6} 210 C ${120 + fw - 6} 150 ${120 + fw - 10} 70 ${120 + fw - 16} 34 Z`
            : `M${120 + fw - 10} 44 C ${120 + fw + 18} 90 ${120 + fw + 14} 170 ${120 + fw + 2} 206 C ${120 + fw - 8} 150 ${120 + fw - 12} 90 ${120 + fw - 18} 52 Z`}
            fill={`url(#hair${uid})`} />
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
                  <g stroke={tattooColor} strokeWidth="2.4" fill="none" opacity="0.85">
                    <path d={`M${hx - 8} 186 q8 8 16 0 q-8 10 -16 2 q10 6 16 -2`} />
                    <circle cx={hx} cy={212} r="6" />
                    <path d={`M${hx - 8} 226 l16 6 M${hx + 8} 226 l-16 6`} />
                    <path d={`M${hx - 7} 242 q7 5 14 0`} strokeWidth="2" />
                  </g>
                )}
                {!sleeveLong && a.tattoo === 5 && side === -1 && (
                  <g stroke={tattooColor} fill="none" opacity="0.9">
                    <circle cx={sx - 6} cy="176" r="7" strokeWidth="2.2" />
                    <path d={`M${sx - 6} 164 l2.6 7 l7.4 .6 l-5.6 4.8 l1.8 7.2 l-6.2 -4 l-6.2 4 l1.8 -7.2 l-5.6 -4.8 l7.4 -.6 Z`}
                      fill={tattooColor} stroke="none" opacity="0.85" />
                    <path d={`M${sx - 14} 190 q8 6 16 0`} strokeWidth="2" />
                  </g>
                )}
                {!sleeveLong && a.tattoo === 6 && side === -1 && (
                  <g stroke={tattooColor} fill="none" opacity="0.9" strokeLinecap="round">
                    <path d={`M${hx - 8} 222 q8 -5 16 0 M${hx - 7} 231 q7 -4 14 0`} strokeWidth="2" />
                    <circle cx={hx} cy="242" r="3.4" fill={tattooColor} stroke="none" opacity="0.85" />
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
            <g stroke={tattooColor} fill="none" opacity="0.9" strokeLinecap="round">
              <path d="M104 156 Q116 166 112 180 Q124 172 132 182" strokeWidth="2.2" />
              <circle cx="106" cy="158" r="4.4" fill={tattooColor} stroke="none" opacity="0.85" />
              <circle cx="130" cy="180" r="3.6" fill={tattooColor} stroke="none" opacity="0.85" />
              <path d="M112 168 q-7 -2 -9 -8 M120 174 q6 -5 12 -4" strokeWidth="1.8" />
            </g>
          )}
          {isTop && a.tattoo === 7 && (
            <g stroke={tattooColor} fill="none" opacity="0.9" strokeLinecap="round">
              <path d="M92 150 q6 -4 10 0 q4 4 9 1 q5 -3 9 1" strokeWidth="2" />
              <circle cx="124" cy="152" r="1.8" fill={tattooColor} stroke="none" />
            </g>
          )}
          {isTop && a.tattoo === 8 && (
            <g stroke={tattooColor} fill="none" opacity="0.9" strokeLinecap="round">
              <path d={`M${120 - bw * 0.72} 148 q13 -9 24 -4 q-10 3 -13 11 q-8 -5 -11 -7Z`} fill={tattooColor} stroke="none" opacity="0.8" />
              <path d={`M${120 - bw * 0.66} 154 q10 4 19 2`} strokeWidth="1.8" />
            </g>
          )}

          {/* neck */}
          <path d={`M${120 - neckW} 104 L${120 + neckW} 104 L${120 + neckW - 1} 142 Q120 150 ${120 - neckW + 1} 142 Z`} fill={skinSh} />
          <path d={`M${120 - neckW} 104 L${120 + neckW} 104 L${120 + neckW - 2} 120 Q120 128 ${120 - neckW + 2} 120 Z`} fill="#000" opacity="0.18" />
          {a.tattoo === 1 && (
            <g stroke={tattooColor} strokeWidth="2" fill="none" opacity="0.9">
              <path d={`M${120 + neckW - 9} 112 q6 5 2 12 q-4 6 3 10`} />
              <circle cx={120 + neckW - 4} cy="118" r="2.6" fill={tattooColor} stroke="none" />
            </g>
          )}

          {/* 10.7 tattoo motif glyph at the placement anchor (motif 0 = waves above) */}
          {tattooMotif > 0 && a.tattoo === 1 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor} x={120 + neckW - 5} y={123} s={0.55} />)}
          {tattooMotif > 0 && !sleeveLong && (a.tattoo === 2 || a.tattoo === 9) && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor}
              x={120 + (bw + 13 + muscleEff * 2)} y={212} s={0.95} />)}
          {tattooMotif > 0 && !sleeveLong && a.tattoo === 9 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor}
              x={120 - (bw + 13 + muscleEff * 2)} y={212} s={0.95} />)}
          {tattooMotif > 0 && !sleeveLong && a.tattoo === 5 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor} x={120 - bw - 6} y={176} s={0.9} />)}
          {tattooMotif > 0 && !sleeveLong && a.tattoo === 6 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor}
              x={120 - (bw + 13 + muscleEff * 2)} y={230} s={0.85} />)}
          {tattooMotif > 0 && isTop && a.tattoo === 4 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor} x={118} y={168} s={1.15} />)}
          {tattooMotif > 0 && isTop && a.tattoo === 7 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor} x={106} y={151} s={0.6} />)}
          {tattooMotif > 0 && isTop && a.tattoo === 8 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor} x={120 - bw * 0.55} y={150} s={0.8} />)}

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
              fill={shade(hair, 0.82)} opacity={a.beard === 1 ? 0.32 : 0.96} />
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
            <g stroke={tattooColor} strokeWidth="1.7" fill="none" opacity="0.9">
              <path d={`M${120 + fw - 13} 62 l7 7 M${120 + fw - 6} 62 l-7 7`} />
              <circle cx={120 - fw + 12} cy="90" r="2.2" fill={tattooColor} stroke="none" />
            </g>
          )}

          {tattooMotif > 0 && a.tattoo === 3 && (
            <TattooMotifGlyph motif={tattooMotif} color={tattooColor} x={120 + fw - 10} y={68} s={0.5} />)}

          {/* 10.7 face mark: mole by lips / cheek mole / brow scar */}
          {mark === 1 && <circle cx="134.5" cy={mouthY - 4.5} r="1.8" fill="#3a2417" />}
          {mark === 2 && <circle cx={120 + fw * 0.62} cy="92" r="1.9" fill="#3a2417" />}
          {mark === 3 && (
            <g strokeLinecap="round" fill="none">
              <path d={`M${120 - eyeDX + 1} ${eyeY - 17} L${120 - eyeDX + 7} ${eyeY - 8}`}
                stroke={shade(skin, 1.22)} strokeWidth="2.4" />
              <path d={`M${120 - eyeDX + 1} ${eyeY - 17} L${120 - eyeDX + 7} ${eyeY - 8}`}
                stroke={shade(skinSh, 0.85)} strokeWidth="0.9" opacity="0.7" />
            </g>
          )}

          {/* soft studio light: forehead + nose bridge highlights */}
          <ellipse cx="112" cy="52" rx="17" ry="11" fill="#fff" opacity="0.13" />
          <path d="M119 78 L118 92" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.16" />
          {/* hair front */}
          <Hair style={a.hairStyle} uid={uid} fw={fw} hair={hair} hairSh={hairSh} />
          {a.hairStyle !== 11 && a.hairStyle !== 17 && (
            <path d={`M${120 - fw * 0.62} 40 Q120 ${24} ${120 + fw * 0.55} 38`}
              stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" opacity="0.10" />
          )}
          {/* 10.7 hair accent strand / tips (overlay, over the hairstyle) */}
          {hairAccentStyle === 1 && a.hairStyle !== 11 && (
            <path d={`M${120 + fw * 0.52} 30 C ${120 + fw * 0.86} 44 ${120 + fw * 0.88} 74 ${120 + fw * 0.74} ${longHair ? 132 : 96}
              C ${120 + fw * 0.6} ${longHair ? 96 : 72} ${120 + fw * 0.58} 52 ${120 + fw * 0.38} 36 Z`}
              fill={hairAccent} opacity="0.96" />
          )}
          {hairAccentStyle === 2 && a.hairStyle !== 11 && ([-1, 1] as const).map(side => (
            <path key={side}
              d={`M${120 + side * (fw + 3)} ${longHair ? 96 : 58}
                C ${120 + side * (fw + 5)} ${longHair ? 138 : 84} ${120 + side * (fw - 1)} ${longHair ? 168 : 98} ${120 + side * (fw - 7)} ${longHair ? 176 : 100}
                C ${120 + side * (fw - 4)} ${longHair ? 132 : 80} ${120 + side * (fw - 5)} ${longHair ? 108 : 66} ${120 + side * (fw - 6)} ${longHair ? 92 : 54} Z`}
              fill={hairAccent} opacity="0.96" />
          ))}

          {/* 10.7 piercing: small metal rings/studs */}
          {piercing > 0 && (
            <g fill="none" strokeLinecap="round">
              {piercing === 1 && (<>
                <circle cx="112.5" cy="97.5" r="3.3" stroke="#8a8d94" strokeWidth="2.1" />
                <circle cx="112.5" cy="97.5" r="3.3" stroke="#e8e8ee" strokeWidth="1.1" />
                <circle cx="114" cy="94.6" r="1.3" fill="#e8e8ee" stroke="none" />
              </>)}
              {piercing === 2 && (<>
                <circle cx={120 + eyeDX + 8} cy={eyeY - 8.5} r="2.9" stroke="#8a8d94" strokeWidth="2" />
                <circle cx={120 + eyeDX + 8} cy={eyeY - 8.5} r="2.9" stroke="#e8e8ee" strokeWidth="1" />
                <circle cx={120 + eyeDX + 8} cy={eyeY - 12.6} r="1.3" fill="#e8e8ee" stroke="none" />
              </>)}
              {piercing === 3 && (<>
                <circle cx="111.5" cy={mouthY + 7.5} r="2.9" stroke="#8a8d94" strokeWidth="2" />
                <circle cx="111.5" cy={mouthY + 7.5} r="2.9" stroke="#e8e8ee" strokeWidth="1" />
                <circle cx="111.5" cy={mouthY + 3.4} r="1.3" fill="#e8e8ee" stroke="none" />
              </>)}
              {piercing === 4 && (<>
                <circle cx="120" cy="99.5" r="3.6" stroke="#8a8d94" strokeWidth="2.1" />
                <circle cx="120" cy="99.5" r="3.6" stroke="#e8e8ee" strokeWidth="1.1" />
              </>)}
            </g>
          )}
          {glasses && <Glasses visual={glasses} eyeY={eyeY} eyeDX={eyeDX} />}
          {mask && <Mask visual={mask} fw={fw} eyeY={eyeY} eyeDX={eyeDX} />}
          {hat && <Hat visual={hat} fw={fw} />}
        </g>

        </g>
        {accessory && accessory.icon !== 'gloves' && <Accessory visual={accessory} bw={bw} />}
        {bag && (
          <g>
            <path d={`M${120 + bw + 6} 196 Q${120 + bw + 24} 176 ${120 + bw + 34} 198`} fill="none" stroke={bag.c2} strokeWidth="4" />
            <rect x={120 + bw + 2} y="196" width="42" height="34" rx="7" fill={bag.c1} stroke={shade(bag.c1, 0.6)} strokeWidth="2" />
            <path d={`M${120 + bw + 2} 208 L${120 + bw + 44} 208`} stroke={bag.c2} strokeWidth="3" />
            <rect x={120 + bw + 18} y="204" width="10" height="9" rx="2" fill={bag.c2} />
          </g>
        )}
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
    case 12: return ( // fade
      <g fill={fill}>
        {cap(21, 50, `C ${120 + fw * 0.62} 38 ${120 - fw * 0.62} 38 ${120 - fw - 2} 50`)}
        <path d={`M${120 - fw - 2} 50 L${120 - fw + 3} 50 L${120 - fw + 3} 62 L${120 - fw - 1} 62 Z M${120 + fw - 3} 50 L${120 + fw + 2} 50 L${120 + fw + 1} 62 L${120 + fw - 3} 62 Z`} opacity="0.45" />
      </g>
    );
    case 13: return ( // undercut
      <g fill={fill}>
        <path d={`M${120 - fw + 4} 52 C ${120 - fw} 24 ${120 - 12} 16 120 16 C ${120 + fw * 0.8} 16 ${120 + fw - 2} 30 ${120 + fw - 4} 52 C ${120 + fw * 0.5} 38 ${120 - fw * 0.5} 38 ${120 - fw + 4} 52Z`} />
        <path d={`M${120 - fw - 1} 46 L${120 - fw + 5} 46 L${120 - fw + 5} 64 L${120 - fw} 64 Z M${120 + fw - 5} 46 L${120 + fw + 1} 46 L${120 + fw} 64 L${120 + fw - 5} 64 Z`} opacity="0.4" />
        <path d={`M${120 - 18} 26 Q120 18 ${120 + 24} 30`} stroke={hairSh} strokeWidth="2.4" fill="none" opacity="0.8" />
      </g>
    );
    case 14: return ( // quiff
      <g fill={fill}>
        <path d={`M${120 - fw - 2} 56 C ${120 - fw - 4} 30 ${120 - 20} 18 ${120 - 6} 12 C ${120 + 14} 4 ${120 + fw} 18 ${120 + fw + 2} 44 L${120 + fw + 2} 56 C ${120 + fw * 0.6} 40 ${120 - fw * 0.6} 42 ${120 - fw - 2} 56Z`} />
        <path d={`M${120 - 16} 26 Q120 12 ${120 + 26} 26`} stroke={hairSh} strokeWidth="2.6" fill="none" opacity="0.75" />
      </g>
    );
    case 15: return ( // curtains
      <g fill={fill}>
        <path d={`M120 20 C ${120 - fw - 4} 22 ${120 - fw - 4} 48 ${120 - fw + 2} 72 C ${120 - fw + 8} 52 ${120 - 12} 40 120 38 Z`} />
        <path d={`M120 20 C ${120 + fw + 4} 22 ${120 + fw + 4} 48 ${120 + fw - 2} 72 C ${120 + fw - 8} 52 ${120 + 12} 40 120 38 Z`} />
      </g>
    );
    case 16: return ( // man bun
      <g fill={fill}>
        <circle cx="120" cy="12" r="11" />
        {cap(24, 54, `C ${120 + fw * 0.55} 40 ${120 - fw * 0.55} 40 ${120 - fw - 2} 54`)}
        <path d="M112 9 Q120 4 128 9" stroke={hairSh} strokeWidth="2.2" fill="none" />
      </g>
    );
    case 17: return ( // buzz
      <path d={`M${120 - fw - 1} 52 C ${120 - fw - 2} 28 ${120 - fw * 0.6} 22 120 22 C ${120 + fw * 0.6} 22 ${120 + fw + 2} 28 ${120 + fw + 1} 52 C ${120 + fw * 0.6} 42 ${120 - fw * 0.6} 42 ${120 - fw - 1} 52Z`}
        fill={fill} opacity="0.72" />
    );
    case 18: { // afro
      const puffs: [number, number, number][] = [];
      for (let i = 0; i < 11; i++) {
        const ang = Math.PI * (0.04 + i * 0.092);
        puffs.push([120 - Math.cos(ang) * (fw + 8), 62 - Math.sin(ang) * 44, 16 - Math.abs(i - 5) * 0.9]);
      }
      return <g fill={fill}>{puffs.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}
        <circle cx="120" cy="24" r="17" /><circle cx="100" cy="32" r="15" /><circle cx="140" cy="32" r="15" /></g>;
    }
    case 19: { // short curls
      const puffs: [number, number, number][] = [];
      for (let i = 0; i < 8; i++) {
        const ang = Math.PI * (0.1 + i * 0.114);
        puffs.push([120 - Math.cos(ang) * (fw + 1), 56 - Math.sin(ang) * 30, 10.5 - Math.abs(i - 3.5) * 0.7]);
      }
      return <g fill={fill}>{puffs.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} />)}
        <circle cx="108" cy="32" r="10" /><circle cx="126" cy="29" r="10.5" /></g>;
    }
    case 20: return ( // bangs
      <g fill={fill}>
        {cap(22, 62, `L ${120 + fw - 4} 50 L ${120 - fw + 4} 50 L ${120 - fw - 2} 62`)}
        <path d={`M${120 - fw + 6} 50 L${120 + fw - 6} 50`} stroke={hairSh} strokeWidth="2" opacity="0.7" />
      </g>
    );
    case 21: return ( // pixie
      <g fill={fill}>
        <path d={`M${120 - fw - 2} 58 C ${120 - fw - 4} 26 ${120 - 10} 18 120 18 C ${120 + fw * 0.9} 18 ${120 + fw + 3} 34 ${120 + fw + 1} 50 C ${120 + fw * 0.4} 34 ${120 - 6} 36 ${120 - fw * 0.55} 46 C ${120 - fw * 0.8} 50 ${120 - fw - 1} 54 ${120 - fw - 2} 58Z`} />
        <path d={`M${120 - 14} 28 Q ${120 + 14} 22 ${120 + fw - 4} 38`} stroke={hairSh} strokeWidth="2.2" fill="none" opacity="0.75" />
      </g>
    );
    case 22: return ( // asymmetric bob
      <g fill={fill}>
        <path d={`M${120 - fw - 6} 96 C ${120 - fw - 9} 38 ${120 - fw * 0.6} 19 120 19 C ${120 + fw * 0.6} 19 ${120 + fw + 9} 38 ${120 + fw + 6} 122 L ${120 + fw - 7} 116 C ${120 + fw - 2} 78 ${120 + fw * 0.7} 52 ${120 + 10} 45 L ${120 - 16} 45 C ${120 - fw * 0.7} 52 ${120 - fw + 2} 72 ${120 - fw + 6} 92 Z`} />
      </g>
    );
    case 23: // high ponytail
    case 24: return ( // low ponytail
      <g fill={fill}>
        {cap(23, 58, `C ${120 + fw * 0.6} 40 ${120 - fw * 0.55} 42 ${120 - fw - 2} 58`)}
        <circle cx={120 + fw - 10} cy={style === 23 ? 28 : 42} r="7.5" fill={hairSh} />
      </g>
    );
    case 25: return ( // double bun
      <g fill={fill}>
        <circle cx={120 - fw + 2} cy="24" r="12" /><circle cx={120 + fw - 2} cy="24" r="12" />
        {cap(25, 56, `C ${120 + fw * 0.55} 42 ${120 - fw * 0.55} 42 ${120 - fw - 2} 56`)}
      </g>
    );
    case 26: return ( // braids
      <g fill={fill}>
        {cap(22, 56, `C ${120 + fw * 0.55} 40 120 38 120 50 C 120 38 ${120 - fw * 0.55} 40 ${120 - fw - 2} 56`)}
        {([-1, 1] as const).map(side => (
          <g key={side}>
            {[0, 1, 2, 3, 4, 5].map(i => (
              <ellipse key={i} cx={120 + side * (fw + 3) + (i % 2 ? side * 3 : -side * 3)} cy={74 + i * 19} rx="8.5" ry="11" />
            ))}
            <circle cx={120 + side * (fw + 3)} cy="192" r="4" fill={hairSh} />
          </g>
        ))}
      </g>
    );
    case 27: return ( // long waves
      <g fill={fill}>
        {cap(21, 64, `C ${120 + fw * 0.5} 40 120 37 120 52 C 120 37 ${120 - fw * 0.5} 40 ${120 - fw - 2} 64`)}
        <path d={`M${120 - fw - 5} 56 q-9 26 0 48 q8 20 -1 42 q-8 20 2 40 l13 -4 q-8 -20 -1 -40 q7 -20 -1 -42 q-7 -20 1 -44 Z`} />
        <path d={`M${120 + fw + 5} 56 q9 26 0 48 q-8 20 1 42 q8 20 -2 40 l-13 -4 q8 -20 1 -40 q-7 -20 1 -42 q7 -20 -1 -44 Z`} />
        <g fill="none" stroke="#fff" strokeWidth="2" opacity="0.2" strokeLinecap="round">
          <path d={`M${120 - fw} 74 q-6 24 1 44 q6 18 0 38`} />
          <path d={`M${120 + fw} 74 q6 24 -1 44 q-6 18 0 38`} />
        </g>
      </g>
    );
    case 28: return ( // long straight
      <g fill={fill}>
        {cap(21, 64, `C ${120 + fw * 0.5} 40 120 37 120 52 C 120 37 ${120 - fw * 0.5} 40 ${120 - fw - 2} 64`)}
        <path d={`M${120 - fw - 5} 56 L${120 - fw - 3} 196 L${120 - fw + 11} 196 L${120 - fw + 7} 66 Z`} />
        <path d={`M${120 + fw + 5} 56 L${120 + fw + 3} 196 L${120 + fw - 11} 196 L${120 + fw - 7} 66 Z`} />
        <g stroke={hairSh} strokeWidth="2" opacity="0.65">
          <path d={`M${120 - fw + 1} 80 L${120 - fw + 3} 188`} /><path d={`M${120 + fw - 1} 80 L${120 + fw - 3} 188`} />
        </g>
      </g>
    );
    case 29: return ( // shag / wolf cut
      <g fill={fill}>
        <path d={`M${120 - fw - 6} 92 L${120 - fw + 1} 78 L${120 - fw - 4} 60 L${120 - fw + 3} 46 C ${120 - fw} 24 ${120 - 14} 16 120 16 C ${120 + fw * 0.85} 16 ${120 + fw + 3} 30 ${120 + fw - 2} 46 L${120 + fw + 5} 62 L${120 + fw - 2} 80 L${120 + fw + 6} 94 L${120 + fw - 6} 88 C ${120 + fw * 0.6} 52 ${120 + 8} 40 120 42 C ${120 - fw * 0.6} 40 ${120 - fw + 5} 54 ${120 - fw + 6} 88 Z`} />
      </g>
    );
    case 30: return ( // side sweep with fringe
      <g fill={fill}>
        <path d={`M${120 - fw - 2} 60 C ${120 - fw - 5} 26 ${120 - 16} 18 120 18 C ${120 + fw * 0.9} 18 ${120 + fw + 4} 34 ${120 + fw + 2} 58 C ${120 + fw - 2} 44 ${120 + 18} 34 ${120 - 4} 38 C ${120 - fw * 0.75} 42 ${120 - fw + 1} 50 ${120 - fw - 2} 60Z`} />
        <path d={`M${120 - 18} 30 Q ${120 + 16} 26 ${120 + fw - 2} 44`} stroke={hairSh} strokeWidth="2.4" fill="none" opacity="0.75" />
      </g>
    );
    case 31: return ( // faux hawk
      <g fill={fill}>
        <path d={`M${120 - 13} 56 C ${120 - 15} 28 ${120 - 8} 10 120 4 C ${120 + 9} 10 ${120 + 15} 28 ${120 + 13} 56 C ${120 + 6} 46 ${120 - 6} 46 ${120 - 13} 56Z`} />
        <path d={`M${120 - fw} 54 C ${120 - fw} 38 ${120 + fw} 38 ${120 + fw} 54 C ${120 + 16} 45 ${120 - 16} 45 ${120 - fw} 54Z`} opacity="0.5" />
      </g>
    );
    default: return cap(23, 54, `C ${120 + fw * 0.6} 42 ${120 - fw * 0.6} 42 ${120 - fw - 2} 54`);
  }
}

/** Premium profile backgrounds (shop items, variant bg_*). */
function BackgroundScene({ visual, uid }: { visual: Item['visual']; uid: string }) {
  const kind = `${visual.variant ?? ''} ${visual.icon}`.toLowerCase();
  const c1 = visual.c1, c2 = visual.c2;
  const stars = [[30, 40], [70, 24], [120, 34], [176, 22], [212, 48], [52, 84], [196, 92], [96, 58], [152, 70], [24, 130], [220, 140]] as const;
  const windows = (x0: number, y0: number, cols: number, rows: number, dx: number, dy: number, color: string) => (
    <g fill={color}>
      {Array.from({ length: cols * rows }, (_, i) => (
        <rect key={i} x={x0 + (i % cols) * dx} y={y0 + Math.floor(i / cols) * dy} width="5" height="7" opacity={0.35 + ((i * 37) % 10) / 16} />
      ))}
    </g>
  );
  let scene: React.ReactNode = (
    <g>
      {stars.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={2 + (i % 3)} fill={c2} opacity="0.35" />)}
      <circle cx="120" cy="120" r="98" fill="none" stroke={c2} strokeWidth="1.6" opacity="0.35" />
      <circle cx="120" cy="120" r="78" fill="none" stroke={c2} strokeWidth="1" opacity="0.22" />
    </g>
  );
  if (/penthouse|night|city|neon|club/.test(kind)) {
    scene = (
      <g>
        <rect x="-40" y="-40" width="320" height="440" fill={shade(c1, 0.55)} opacity="0.55" />
        {stars.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.6" fill="#fff" opacity="0.8" />)}
        <circle cx="204" cy="42" r="15" fill="#f6efdd" opacity="0.9" />
        <g fill={shade(c1, 0.4)}>
          <rect x="-16" y="120" width="52" height="280" /><rect x="42" y="86" width="40" height="314" />
          <rect x="164" y="96" width="44" height="304" /><rect x="212" y="140" width="48" height="260" />
        </g>
        {windows(-6, 136, 4, 10, 11, 22, c2)}{windows(50, 102, 3, 11, 11, 22, '#ffd76a')}
        {windows(172, 112, 3, 10, 11, 22, c2)}{windows(220, 156, 3, 8, 11, 22, '#ffd76a')}
        <rect x="-40" y="318" width="320" height="82" fill="#000" opacity="0.35" />
      </g>
    );
  } else if (/yacht|sea|ocean/.test(kind)) {
    scene = (
      <g>
        <circle cx="196" cy="52" r="24" fill="#ffd76a" opacity="0.95" />
        <circle cx="196" cy="52" r="36" fill="#ffd76a" opacity="0.22" />
        <path d="M-40 252 Q30 232 90 252 T220 252 T320 252 L320 400 L-40 400 Z" fill={shade(c1, 0.8)} opacity="0.8" />
        <path d="M-40 282 Q40 264 110 282 T260 282 L320 282 L320 400 L-40 400 Z" fill={shade(c1, 0.55)} opacity="0.85" />
        <g stroke="#fff" strokeWidth="2.4" fill="none" opacity="0.55" strokeLinecap="round">
          <path d="M6 300 q14 -8 28 0 M60 322 q14 -8 28 0 M170 306 q14 -8 28 0 M216 330 q14 -8 28 0" />
        </g>
        <path d="M18 238 L66 238 L56 252 L28 252 Z" fill="#f6efdd" />
        <path d="M42 238 L42 196 L64 238 Z M40 238 L40 206 L24 238 Z" fill="#fff" opacity="0.92" />
      </g>
    );
  } else if (/paris/.test(kind)) {
    scene = (
      <g>
        {stars.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.5" fill="#fff" opacity="0.75" />)}
        <g fill={shade(c1, 0.35)}>
          <path d="M196 300 L214 130 L222 96 L230 130 L248 300 L232 300 L226 236 L218 236 L212 300 Z" />
          <rect x="208" y="196" width="28" height="6" /><rect x="214" y="150" width="16" height="5" />
          <rect x="-16" y="236" width="70" height="164" /><rect x="252" y="252" width="40" height="148" />
        </g>
        {windows(-6, 252, 4, 5, 13, 24, c2)}
        <circle cx="222" cy="88" r="4" fill="#ffd76a" />
      </g>
    );
  } else if (/space|galaxy|cosmos/.test(kind)) {
    scene = (
      <g>
        {stars.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={1.4 + (i % 3) * 0.7} fill="#fff" opacity="0.9" />)}
        <circle cx="198" cy="66" r="27" fill={c2} opacity="0.9" />
        <ellipse cx="198" cy="66" rx="46" ry="12" fill="none" stroke={c1} strokeWidth="5" opacity="0.8" transform="rotate(-16 198 66)" />
        <circle cx="36" cy="150" r="13" fill={c1} opacity="0.85" />
        <path d="M-40 340 Q120 300 280 340 L280 400 L-40 400 Z" fill={shade(c1, 0.45)} opacity="0.8" />
      </g>
    );
  } else if (/emerald|felt|casino|vip|gold|royal|vault|hall/.test(kind)) {
    scene = (
      <g>
        <g fill={shade(c1, 0.6)} opacity="0.85">
          <rect x="-8" y="40" width="26" height="320" /><rect x="222" y="40" width="26" height="320" />
          <rect x="30" y="64" width="16" height="296" /><rect x="194" y="64" width="16" height="296" />
        </g>
        <g fill={c2} opacity="0.85">
          <rect x="-12" y="30" width="34" height="12" /><rect x="218" y="30" width="34" height="12" />
          <rect x="26" y="54" width="24" height="10" /><rect x="190" y="54" width="24" height="10" />
        </g>
        <path d="M46 40 Q120 -6 194 40" stroke={c2} strokeWidth="4" fill="none" opacity="0.8" />
        <g>
          <path d="M120 6 L120 30" stroke={c2} strokeWidth="2.4" />
          <ellipse cx="120" cy="44" rx="34" ry="10" fill="none" stroke={c2} strokeWidth="2.6" />
          {[88, 104, 120, 136, 152].map(x => <circle key={x} cx={x} cy={44 + Math.abs(x - 120) * 0.14} r="4" fill="#ffd76a" />)}
          <circle cx="120" cy="58" r="5" fill="#ffd76a" />
        </g>
        <ellipse cx="120" cy="352" rx="150" ry="34" fill={c2} opacity="0.14" />
        {stars.slice(0, 6).map(([x, y], i) => <circle key={i} cx={x} cy={y + 60} r="2" fill="#ffd76a" opacity="0.5" />)}
      </g>
    );
  }
  return (
    <g>
      <defs>
        <radialGradient id={`bgscene${uid}`} cx="50%" cy="26%" r="90%">
          <stop offset="0%" stopColor={shade(c1, 1.45)} />
          <stop offset="55%" stopColor={c1} />
          <stop offset="100%" stopColor={shade(c1, 0.42)} />
        </radialGradient>
      </defs>
      <rect x="-40" y="-40" width="320" height="440" fill={`url(#bgscene${uid})`} />
      {scene}
      <rect x="-40" y="-40" width="320" height="440" fill="#fff" opacity="0.04" />
    </g>
  );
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
  if (kind.includes('sweater')) return (
    <g>
      <path d={`M${120 - 26} 138 Q120 156 ${120 + 26} 138 L${120 + 20} 154 Q120 168 ${120 - 20} 154 Z`} fill={accent} />
      <path d={`M${120 - bw} 178 L${120 + bw} 178 L${120 + bw} 190 L${120 - bw} 190 Z`} fill={accent} opacity="0.9" />
      <g fill={accent}>
        {[-36, -18, 0, 18, 36].map(dx => (
          <path key={dx} d={`M${120 + dx} 196 l5 7 l-5 7 l-5 -7 Z`} />
        ))}
      </g>
      <path d={`M${120 - bw} 222 L${120 + bw} 222 L${120 + bw - 2} 234 L${120 - bw + 2} 234 Z`} fill={dark} opacity="0.65" />
      <g stroke={accent} strokeWidth="2" opacity="0.75">
        <path d={`M${120 - bw + 6} 244 l8 -6 l8 6 l8 -6 l8 6 l8 -6 l8 6 l8 -6 l8 6 l8 -6 l8 6`} fill="none" />
      </g>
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
  if (kind.includes('santa')) return (
    <g>
      <path d={`M${120 - fw - 3} 50 C ${120 - fw} 22 ${120 - 8} 8 ${120 + 14} 4 C ${120 + 34} 2 ${120 + fw + 12} 14 ${120 + fw + 8} 30 C ${120 + fw + 4} 42 ${120 + fw - 2} 48 ${120 + fw + 2} 50 Z`} fill={c1} />
      <rect x={120 - fw - 5} y="43" width={(fw + 5) * 2} height="12" rx="6" fill={c2} />
      <circle cx={120 + fw + 8} cy="34" r="8" fill={c2} />
    </g>
  );
  if (kind.includes('beanie')) return (
    <g>
      <path d={`M${120 - fw - 3} 50 C ${120 - fw - 2} 18 ${120 + fw + 2} 18 ${120 + fw + 3} 50 Z`} fill={c1} />
      <rect x={120 - fw - 4} y="44" width={(fw + 4) * 2} height="11" rx="4" fill={c2} />
      <path d={`M${120 - 20} 26 L${120 - 19} 44 M120 22 L120 44 M${120 + 20} 26 L${120 + 19} 44`}
        stroke={shade(c1, 0.7)} strokeWidth="2" />
      <circle cx="120" cy="17" r="5.5" fill={c2} />
    </g>
  );
  if (kind.includes('ushanka')) return (
    <g>
      <path d={`M${120 - fw - 3} 48 C ${120 - fw - 2} 16 ${120 + fw + 2} 16 ${120 + fw + 3} 48 Z`} fill={c1} />
      <rect x={120 - fw - 4} y="40" width={(fw + 4) * 2} height="10" rx="4" fill={c2} />
      <rect x={120 - fw - 9} y="46" width="15" height="34" rx="6" fill={c2} />
      <rect x={120 + fw - 6} y="46" width="15" height="34" rx="6" fill={c2} />
      <circle cx="120" cy="33" r="4.5" fill="#c9a44a" />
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
