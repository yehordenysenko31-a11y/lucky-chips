// 10.8 Living Casino — standing NPC players at the billiard tables and
// the fortune wheel. Pure data + pose maths (no THREE, no DOM): World3D
// renders them, character3d applies the pose (and builds the cue), and
// the layout is unit-testable (server/test/living-players.test.ts).
//
// Clearly-labelled NPC guests, not fake multiplayer: they hold no chips,
// place no bets, win nothing and have no statistics. The billiard pair
// at each table just aim, strike, chalk the cue and wait their turn;
// the wheel fans watch, point and applaud.

export type StandingKind = 'billiard-shooter' | 'billiard-waiting' | 'wheel-fan' | 'wheel-pointer';

export interface StandingPlayer {
  id: string;
  name: string;
  roomId: string;
  kind: StandingKind;
  x: number; z: number;
  /** Facing, atan2(dx, dz) convention of the world. */
  ry: number;
  /** What the player faces (table / wheel centre). */
  faceX: number; faceZ: number;
  app: Record<string, unknown>;
  greet: string[];
  ambient: string[];
  seed: number;
}

type Def = Omit<StandingPlayer, 'ry' | 'name'> & { name?: string };
const player = (d: Def): StandingPlayer => ({
  name: (d.app.gender === 'f' ? 'Гостья' : 'Гость') + ' · NPC',
  ry: Math.atan2(d.faceX - d.x, d.faceZ - d.z),
  ...d,
});

// Billiard tables: №1 (18.5,-3.5), №2 (29.5,-3.5), №3 (24,-10.5), cloth
// 2.8 x 1.5. Shooters stand ~1 m from the rail so the cue tip reaches
// over the cloth; opponents wait on the far side with the cue upright.
// Fortune wheel at (-8.6, 5.2) rotated PI/4, face toward the hall centre;
// fans stand in front of it, clear of the walking guests' routes.
export const STANDING_PLAYERS: StandingPlayer[] = [
  player({ id: 'billiard-1-shooter', roomId: 'billiard', kind: 'billiard-shooter',
    x: 17.9, z: -1.7, faceX: 18.9, faceZ: -3.6, seed: 71,
    app: { gender: 'm', skin: 4, hairStyle: 2, beard: 1, body: 4, outfit: 'shirt_black', accessory: 'watch_classic' },
    greet: ['Тихо… целюсь в угловую лузу.', 'Партия в девятку, присоединяйтесь к соседнему столу.'],
    ambient: ['От борта — и в лузу.', 'Ещё чуть-чуть мела…'] }),
  player({ id: 'billiard-1-waiting', roomId: 'billiard', kind: 'billiard-waiting',
    x: 19.6, z: -5.35, faceX: 18.5, faceZ: -3.5, seed: 72,
    app: { gender: 'f', skin: 2, hairStyle: 18, hairColor: '#4a2a16', makeup: 2, outfit: 'dress_black', accessory: 'earrings_gold' },
    greet: ['Он уже три шара подряд положил.', 'Мой ход следующий — готовлю кий.'],
    ambient: ['Красивый выход из позиции.', 'Не торопись, прицелься.'] }),
  player({ id: 'billiard-3-shooter', roomId: 'billiard', kind: 'billiard-shooter',
    x: 21.9, z: -10.5, faceX: 24.4, faceZ: -10.3, seed: 73,
    app: { gender: 'f', skin: 5, hairStyle: 21, hairColor: '#17120e', makeup: 3, outfit: 'jacket_leather', hat: 'beret' },
    greet: ['Разбой с этого стола — мой любимый.', 'Смотрите, как ляжет биток.'],
    ambient: ['Винт — и шар сам идёт в лузу.', 'Тишина в бильярдной…'] }),
  player({ id: 'billiard-2-waiting', roomId: 'billiard', kind: 'billiard-waiting',
    x: 30.4, z: -1.7, faceX: 29.5, faceZ: -3.5, seed: 74,
    app: { gender: 'm', skin: 6, hairStyle: 0, beard: 3, body: 6, muscle: 2, outfit: 'suit_burgundy', accessory: 'chain_gold' },
    greet: ['Жду соперника у второго стола.', 'Кий натёрт, сукно быстрое.'],
    ambient: ['Кто-нибудь на партию?', 'Разминка перед турниром.'] }),
  player({ id: 'wheel-fan', roomId: 'hall', kind: 'wheel-fan',
    x: -6.76, z: 6.47, faceX: -8.6, faceZ: 5.2, seed: 81,
    app: { gender: 'f', skin: 3, hairStyle: 16, hairColor: '#b85c2a', makeup: 2, outfit: 'dress_emerald', accessory: 'glasses_heart' },
    greet: ['Колесо вот-вот остановится на джекпоте!', 'Вы тоже ждёте свой сектор?'],
    ambient: ['Крутись, крутись…', 'Почти! Ещё один оборот.'] }),
  player({ id: 'wheel-pointer', roomId: 'hall', kind: 'wheel-pointer',
    x: -7.19, z: 7.89, faceX: -8.6, faceZ: 5.2, seed: 82,
    app: { gender: 'm', skin: 2, hairStyle: 5, beard: 1, outfit: 'hoodie_purple', hat: 'cap' },
    greet: ['Сектор ×5 — мой счастливый.', 'Видите, как блестит колесо?'],
    ambient: ['Давай, джекпот!', 'Стрелка уже замедляется…'] }),
];

// ------------------------------------------------------------ standing pose
export interface StandingPose {
  /** Forward lean of the torso, radians. */
  lean: number;
  headYaw: number;
  headPitch: number;
  /** Shoulder rotation.x per arm (negative = reaching forward). */
  armL: number; armR: number;
  /** Elbow bend per arm (negative = forearm forward/up). */
  elbowL: number; elbowR: number;
  /** Leg stance: rotation.x per leg (negative = stepped forward). */
  legL: number; legR: number;
  /** Small vertical bounce of the torso, metres. */
  bounce: number;
  /** Cue slide along its axis, metres (shooter only; 0 otherwise). */
  cueSlide: number;
  /** 0 = cue levelled at the cloth, 1 = cue upright (waiting). */
  cueUpright: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Deterministic standing animation, pure in (kind, seed, t):
 * - shooter: ~9 s cycle — settle into the stance, aim with small cue
 *   strokes, strike, rise and look at the result, then bend again;
 * - waiting: weight shifts, cue upright, chalks the tip on a slow cycle;
 * - wheel fan: watches the wheel, applauds in bursts;
 * - wheel pointer: one arm raised toward the wheel, cheering bounce.
 */
export function standingPoseAt(kind: StandingKind, seed: number, t: number): StandingPose {
  const ph = seed * 1.37;
  const breathe = Math.sin(t * 1.5 + ph) * 0.012;
  let lean = 0.05, headYaw = Math.sin(t * 0.32 + ph * 2) * 0.3;
  let headPitch = 0.05, armL = -0.15, armR = -0.15;
  let elbowL = -0.25, elbowR = -0.25, legL = -0.06, legR = 0.06;
  let bounce = Math.abs(Math.sin(t * 1.5 + ph)) * 0.005;
  let cueSlide = 0, cueUpright = 0;

  if (kind === 'billiard-shooter') {
    // Cycle 9 s: 0-1.2 bend down, 1.2-6.2 aim (cue strokes), 6.2 strike,
    // 6.2-7.6 rise and watch, 7.6-9 stand and chalk-side pause.
    const c = (t + seed * 2.9) % 9;
    const down = smooth(0, 1.2, c) * (1 - smooth(6.2, 7.0, c));
    const aim = smooth(1.2, 1.8, c) * (1 - smooth(6.0, 6.2, c));
    const strike = Math.exp(-Math.pow((c - 6.25) / 0.09, 2));
    lean = 0.06 + down * 0.52;
    // Bridge arm stretched to the cloth, cue arm pumps then strikes.
    armL = -0.2 - down * 0.95;
    elbowL = -0.25 + down * 0.18;
    armR = -0.25 - down * 0.35 + Math.sin(c * 4.4 + ph) * 0.09 * aim - strike * 0.3;
    elbowR = -0.3 - down * 0.75 + Math.sin(c * 4.4 + ph) * 0.14 * aim + strike * 0.35;
    legL = -0.06 - down * 0.34;
    legR = 0.06 + down * 0.3;
    headYaw = (1 - down) * Math.sin(t * 0.4 + ph) * 0.35;
    headPitch = -0.12 * down + 0.08 * (1 - down);
    cueSlide = Math.sin(c * 4.4 + ph) * 0.07 * aim + strike * 0.16 - down * 0.04;
    cueUpright = 1 - down;
    bounce *= 1 - down * 0.7;
  } else if (kind === 'billiard-waiting') {
    // Cue upright in the right hand; left hand chalks the tip ~every 8 s.
    const cyc = ((t + seed * 3.1) % 8) / 8;
    const chalk = Math.exp(-Math.pow((cyc - 0.5) / 0.14, 2));
    const sway = Math.sin(t * 0.45 + ph);
    lean = 0.04 + sway * 0.015;
    armR = -0.32; elbowR = -0.55; // holding the upright cue
    armL = -0.18 - chalk * 0.85 + Math.sin(t * 7 + ph) * 0.06 * chalk;
    elbowL = -0.3 - chalk * 0.7;
    legL = -0.05 + sway * 0.04;
    legR = 0.05 - sway * 0.04;
    headPitch = 0.05 + chalk * 0.22;
    headYaw = Math.sin(t * 0.28 + ph * 2) * 0.4 * (1 - chalk);
    cueUpright = 1;
  } else if (kind === 'wheel-fan') {
    // Applause bursts on a ~6 s cycle, hands meeting in front.
    const cyc = ((t + seed * 1.9) % 6) / 6;
    const clap = Math.exp(-Math.pow((cyc - 0.5) / 0.16, 2));
    const beat = Math.abs(Math.sin(t * 9 + ph)) * clap;
    lean = 0.05 + clap * 0.06;
    armL = -0.2 - clap * 0.75;
    armR = -0.2 - clap * 0.75;
    elbowL = -0.35 - beat * 0.45;
    elbowR = -0.35 - beat * 0.45;
    headPitch = -0.14; // looking up at the wheel face
    headYaw = Math.sin(t * 0.5 + ph) * 0.18;
    bounce += beat * 0.02;
  } else {
    // Pointer: right arm up at the wheel, small cheering hops.
    const cyc = ((t + seed * 2.3) % 7) / 7;
    const cheer = Math.exp(-Math.pow((cyc - 0.5) / 0.18, 2));
    lean = 0.04 - cheer * 0.05;
    armR = -0.3 - cheer * 1.9 + Math.sin(t * 6 + ph) * 0.08 * cheer;
    elbowR = -0.2 - cheer * 0.25;
    armL = -0.15 - cheer * 0.5;
    elbowL = -0.3 - cheer * 0.5;
    headPitch = -0.18;
    headYaw = Math.sin(t * 0.4 + ph) * 0.2;
    bounce += cheer * Math.abs(Math.sin(t * 7 + ph)) * 0.035;
  }
  return {
    lean: clamp(lean + breathe, -0.15, 0.75),
    headYaw: clamp(headYaw, -0.6, 0.6),
    headPitch: clamp(headPitch, -0.35, 0.45),
    armL: clamp(armL, -2.6, 0.3), armR: clamp(armR, -2.6, 0.3),
    elbowL: clamp(elbowL, -1.8, 0.2), elbowR: clamp(elbowR, -1.8, 0.2),
    legL: clamp(legL, -0.6, 0.6), legR: clamp(legR, -0.6, 0.6),
    bounce: clamp(bounce, 0, 0.06),
    cueSlide: clamp(cueSlide, -0.15, 0.25),
    cueUpright: clamp(cueUpright, 0, 1),
  };
}
