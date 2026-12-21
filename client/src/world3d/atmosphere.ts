// 10.8 Living Casino — hall atmosphere: every room has its own light mood
// (hemisphere/ambient tint, accent glow around the player, exposure and
// golden dust in the air). Pure module, no THREE/DOM: World3D only applies
// the numbers. Moods blend smoothly as the player crosses between rooms,
// so walking from the bright entrance into the Black Room feels like
// entering a different place instead of the same flat light everywhere.

export type Rgb = [number, number, number];

export interface RoomMood {
  /** Human label of the mood (shown nowhere critical; for logs/tests). */
  label: string;
  sky: Rgb;        // hemisphere light, from above
  ground: Rgb;     // hemisphere light, bounce from below
  hemiI: number;   // hemisphere intensity
  ambient: Rgb;    // ambient light colour
  ambI: number;    // ambient intensity
  accent: Rgb;     // warm glow that follows the player in this room
  accentI: number; // accent point-light intensity
  exposure: number;// renderer tone-mapping exposure
  dust: Rgb;       // colour of the floating dust motes
  dustRate: number;// 0..1 — how visible the dust is in this room
}

const hex = (h: string): Rgb => [
  parseInt(h.slice(1, 3), 16) / 255,
  parseInt(h.slice(3, 5), 16) / 255,
  parseInt(h.slice(5, 7), 16) / 255,
];

/** One mood per room id from layout.ts. Ranges stay subtle on purpose:
 *  the casino must remain readable, this is tint, not a light show. */
export const ROOM_MOODS: Record<string, RoomMood> = {
  entrance: { label: 'Тёплый мрамор входа', sky: hex('#fff1d6'), ground: hex('#2a2118'), hemiI: .95, ambient: hex('#7a6a4a'), ambI: .34, accent: hex('#ffd9a0'), accentI: 26, exposure: 1.16, dust: hex('#ffe9bd'), dustRate: .5 },
  hall:     { label: 'Золото центрального холла', sky: hex('#ffe8c4'), ground: hex('#141126'), hemiI: .85, ambient: hex('#5a4a7a'), ambI: .32, accent: hex('#ffd76a'), accentI: 30, exposure: 1.13, dust: hex('#ffd76a'), dustRate: .8 },
  main:     { label: 'Зелёное сукно главного зала', sky: hex('#e6f2d8'), ground: hex('#0e2418'), hemiI: .78, ambient: hex('#3d5a44'), ambI: .3, accent: hex('#bfe8a8'), accentI: 24, exposure: 1.1, dust: hex('#d8f0b8'), dustRate: .55 },
  slots:    { label: 'Неон зала автоматов', sky: hex('#d8e2ff'), ground: hex('#160f2e'), hemiI: .72, ambient: hex('#4a3d7a'), ambI: .34, accent: hex('#9ab8ff'), accentI: 32, exposure: 1.12, dust: hex('#b8ccff'), dustRate: .7 },
  poker:    { label: 'Тихий свет покерного клуба', sky: hex('#f2e2c4'), ground: hex('#1c1409'), hemiI: .7, ambient: hex('#5f4a2e'), ambI: .28, accent: hex('#ffcf87'), accentI: 22, exposure: 1.07, dust: hex('#f5d9a0'), dustRate: .45 },
  card:     { label: 'Камерный карточный клуб', sky: hex('#eeddc0'), ground: hex('#1a120a'), hemiI: .72, ambient: hex('#5a4630'), ambI: .28, accent: hex('#ffc98a'), accentI: 22, exposure: 1.08, dust: hex('#f0d5a8'), dustRate: .45 },
  billiard: { label: 'Лампы над бильярдными столами', sky: hex('#e2f0dc'), ground: hex('#0d2013'), hemiI: .68, ambient: hex('#38543e'), ambI: .27, accent: hex('#a8e6b0'), accentI: 24, exposure: 1.06, dust: hex('#c8ecc8'), dustRate: .4 },
  bar:      { label: 'Янтарный лаунж бара', sky: hex('#ffe3b8'), ground: hex('#241108'), hemiI: .76, ambient: hex('#6e4426'), ambI: .3, accent: hex('#ffb066'), accentI: 30, exposure: 1.11, dust: hex('#ffcf96'), dustRate: .85 },
  boutique: { label: 'Витринный свет бутика', sky: hex('#fff4e0'), ground: hex('#26201a'), hemiI: .98, ambient: hex('#7d7264'), ambI: .36, accent: hex('#fff0cc'), accentI: 26, exposure: 1.17, dust: hex('#fff0d0'), dustRate: .35 },
  vip:      { label: 'Полумрак Black Room', sky: hex('#cfc4e8'), ground: hex('#07060f'), hemiI: .5, ambient: hex('#332a52'), ambI: .22, accent: hex('#c9a44a'), accentI: 34, exposure: 1.02, dust: hex('#e8c766'), dustRate: 1 },
};

export const moodForRoom = (roomId: string): RoomMood =>
  ROOM_MOODS[roomId] ?? ROOM_MOODS.hall;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpRgb = (a: Rgb, b: Rgb, k: number): Rgb =>
  [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** Blend two moods; k is clamped to 0..1, endpoints return the inputs' values. */
export function blendMood(a: RoomMood, b: RoomMood, k: number): RoomMood {
  const t = Math.min(1, Math.max(0, k));
  return {
    label: t < .5 ? a.label : b.label,
    sky: lerpRgb(a.sky, b.sky, t), ground: lerpRgb(a.ground, b.ground, t),
    hemiI: lerp(a.hemiI, b.hemiI, t),
    ambient: lerpRgb(a.ambient, b.ambient, t), ambI: lerp(a.ambI, b.ambI, t),
    accent: lerpRgb(a.accent, b.accent, t), accentI: lerp(a.accentI, b.accentI, t),
    exposure: lerp(a.exposure, b.exposure, t),
    dust: lerpRgb(a.dust, b.dust, t), dustRate: lerp(a.dustRate, b.dustRate, t),
  };
}

/** One frame of exponential smoothing toward the target mood.
 *  tau ~1.1 s: crossing a doorway takes a breath, not a hard cut,
 *  and the blend never overshoots however large dt is. */
export const MOOD_TAU = 1.1;
export function stepMood(current: RoomMood, target: RoomMood, dt: number): RoomMood {
  if (!(dt > 0)) return current;
  return blendMood(current, target, 1 - Math.exp(-dt / MOOD_TAU));
}

/* ------------------------------------------------------------------ dust */

/** Deterministic PRNG so the dust field is the same on every load. */
function mulberry32(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Base positions of dust motes across the whole building (72×64, h 4.6). */
export function dustField(count: number, seed = 20261221): Float32Array {
  const rnd = mulberry32(seed);
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    out[i * 3] = -35 + rnd() * 70;
    out[i * 3 + 1] = .3 + rnd() * 3.9;
    out[i * 3 + 2] = -31 + rnd() * 62;
  }
  return out;
}

/** Slow drift offset for mote i at time t (seconds). Bounded and smooth:
 *  motes hang in the light, they do not fly around. */
export function dustDrift(i: number, t: number): [number, number, number] {
  const p = i * 2.39996; // golden-angle phase spread
  return [
    Math.sin(t * .11 + p) * .45,
    Math.sin(t * .07 + p * 1.7) * .28,
    Math.cos(t * .09 + p * .6) * .45,
  ];
}
