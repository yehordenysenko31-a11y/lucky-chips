// Lucky Chips 9.0 — billiard: deterministic physics + 8/9 Ball rules + bots.
//
// Pure TypeScript, no imports: the same module runs on the server (source of
// truth for online matches) and can be copied/imported by the client for
// local training and shot preview. Given identical input state and shot
// parameters the result is bit-for-bit identical (fixed timestep, no RNG
// inside the simulation, no Date/Math.random), which is what makes online
// synchronisation by shot parameters possible.
//
// Table coordinates are metres, origin at a corner pocket, x along the long
// rail. Playing field 2.54 x 1.27 m, ball radius 0.028575 m (57.15 mm).
//
// Physics model (fixed step DT = 1/240 s):
//  - each ball carries linear velocity and angular velocity (wx, wy, wz);
//  - sliding friction (mu_s) acts on the contact-point slip velocity and
//    torques the ball until it rolls without slipping — this is what makes
//    follow/draw emerge after cue-ball contact instead of being scripted;
//  - rolling resistance decelerates rolling balls linearly;
//  - ball-ball collisions are equal-mass impulses with restitution 0.95 and
//    positional de-penetration (no overlap survives a step);
//  - cushions reflect with restitution 0.75, tangential friction, and side
//    spin (english, wz) throws the rebound;
//  - pockets capture by centre distance; pocket jaws let balls pass the
//    rail line only inside the mouth, otherwise the cushion reflects them.

export const TABLE_W = 2.54;
export const TABLE_H = 1.27;
export const BALL_R = 0.028575;
export const DT = 1 / 240;
export const POCKETS: { x: number; y: number; capture: number; corner: boolean }[] = [
  { x: 0, y: 0, capture: 0.066, corner: true },
  { x: TABLE_W / 2, y: 0, capture: 0.06, corner: false },
  { x: TABLE_W, y: 0, capture: 0.066, corner: true },
  { x: 0, y: TABLE_H, capture: 0.066, corner: true },
  { x: TABLE_W / 2, y: TABLE_H, capture: 0.06, corner: false },
  { x: TABLE_W, y: TABLE_H, capture: 0.066, corner: true },
];
const MU_SLIDE = 0.2;          // sliding friction coefficient
const G = 9.81;
const ROLL_DECEL = 0.32;       // m/s^2 rolling resistance
const BALL_RESTITUTION = 0.95;
const CUSHION_RESTITUTION = 0.75;
const CUSHION_TANGENTIAL = 0.82;
const STOP_SPEED = 0.015;      // m/s, below this a rolling ball sleeps
const MAX_SHOT_SECONDS = 40;
export const MAX_CUE_SPEED = 8.5; // m/s at power = 1 (break speed)

export type BilliardMode = 8 | 9;
export type BotDifficulty = 'novice' | 'amateur' | 'pro' | 'master';

export interface BallState { id: number; x: number; y: number; onTable: boolean }
export interface ShotParams {
  angle: number;              // radians, direction of the cue ball
  power: number;              // 0..1
  spinX?: number;             // -1..1 side spin (english)
  spinY?: number;             // -1..1 back(-)/top(+) spin
  cuePos?: { x: number; y: number }; // ball-in-hand / break placement
  calledPocket?: number;      // 0..5, required declaration for the 8 ball
}
export interface ShotEvents {
  firstContact: number | null;
  pocketed: number[];         // in order, cue ball is 0
  pocketedPockets: { id: number; pocket: number }[];
  cuePocketed: boolean;
  railAfterContact: boolean;
  anyRail: boolean;
  collisions: number;
  railHits: number;
  duration: number;
}
export interface Frame { t: number; balls: [number, number, number][] } // [id,x,y]

interface PhysBall {
  id: number; x: number; y: number; vx: number; vy: number;
  wx: number; wy: number; wz: number; onTable: boolean; moving: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const speed = (b: PhysBall) => Math.hypot(b.vx, b.vy);

/** Equal-mass impulse collision. Exported for physics tests. */
export function collideBalls(
  a: { x: number; y: number; vx: number; vy: number },
  b: { x: number; y: number; vx: number; vy: number },
  restitution = BALL_RESTITUTION,
): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist === 0 || dist >= 2 * BALL_R) return false;
  const nx = dx / dist, ny = dy / dist;
  const overlap = 2 * BALL_R - dist;
  a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
  b.x += nx * overlap / 2; b.y += ny * overlap / 2;
  const rvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rvn >= 0) return true; // already separating, de-penetration only
  const impulse = -(1 + restitution) * rvn / 2;
  a.vx -= impulse * nx; a.vy -= impulse * ny;
  b.vx += impulse * nx; b.vy += impulse * ny;
  return true;
}

function pocketAt(x: number, y: number): number {
  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];
    if (Math.hypot(x - p.x, y - p.y) <= p.capture) return i;
  }
  return -1;
}
/** Is the crossing point inside a pocket mouth on this rail? */
function inPocketMouth(x: number, y: number): boolean {
  for (const p of POCKETS) if (Math.hypot(x - p.x, y - p.y) < 0.095) return true;
  return false;
}

export interface SimResult {
  balls: BallState[];
  events: ShotEvents;
  frames: Frame[];
}

/**
 * Simulate one shot from a resting layout. Pure and deterministic.
 * `sampleEvery` seconds between trajectory frames (0 = no frames).
 */
export function simulateShot(
  layout: BallState[],
  shot: ShotParams,
  opts: { sampleEvery?: number } = {},
): SimResult {
  const sampleEvery = opts.sampleEvery ?? 1 / 30;
  const balls: PhysBall[] = layout.map(b => ({
    id: b.id, x: b.x, y: b.y, vx: 0, vy: 0, wx: 0, wy: 0, wz: 0,
    onTable: b.onTable, moving: false,
  }));
  const cue = balls.find(b => b.id === 0)!;
  if (shot.cuePos) { cue.x = shot.cuePos.x; cue.y = shot.cuePos.y; cue.onTable = true; }
  const v0 = clamp(shot.power, 0, 1) * MAX_CUE_SPEED;
  cue.vx = Math.cos(shot.angle) * v0;
  cue.vy = Math.sin(shot.angle) * v0;
  cue.moving = v0 > 0;
  // Strike spin: top/back scales the rolling angular velocity (full back
  // spin reverses it, full top doubles it); side spin is vertical-axis.
  const spinY = clamp(shot.spinY ?? 0, -1, 1);
  const spinX = clamp(shot.spinX ?? 0, -1, 1);
  const rollFactor = 1 + 2 * spinY;
  cue.wx = (-cue.vy / BALL_R) * rollFactor;
  cue.wy = (cue.vx / BALL_R) * rollFactor;
  cue.wz = spinX * (v0 / BALL_R) * 0.45;

  const events: ShotEvents = {
    firstContact: null, pocketed: [], pocketedPockets: [], cuePocketed: false,
    railAfterContact: false, anyRail: false, collisions: 0, railHits: 0, duration: 0,
  };
  const frames: Frame[] = [];
  const snapshot = (t: number) => {
    if (sampleEvery > 0) frames.push({
      t: Math.round(t * 1000) / 1000,
      balls: balls.filter(b => b.onTable).map(b => [b.id, Math.round(b.x * 10000) / 10000, Math.round(b.y * 10000) / 10000] as [number, number, number]),
    });
  };
  snapshot(0);
  let nextSample = sampleEvery;
  const maxSteps = Math.floor(MAX_SHOT_SECONDS / DT);

  for (let step = 0; step < maxSteps; step++) {
    const t = step * DT;
    let anyMoving = false;

    for (const b of balls) {
      if (!b.onTable || !b.moving) continue;
      anyMoving = true;
      // Contact-point slip velocity.
      const sx = b.vx - BALL_R * b.wy;
      const sy = b.vy + BALL_R * b.wx;
      const slip = Math.hypot(sx, sy);
      if (slip > 0.02) {
        // Sliding: kinetic friction opposes slip, torques toward rolling.
        const a = MU_SLIDE * G;
        const ax = -a * sx / slip, ay = -a * sy / slip;
        b.vx += ax * DT; b.vy += ay * DT;
        b.wx += 2.5 * ay / BALL_R * DT;
        b.wy += -2.5 * ax / BALL_R * DT;
      } else {
        // Rolling: snap angular velocity to rolling, apply resistance.
        b.wx = -b.vy / BALL_R; b.wy = b.vx / BALL_R;
        const sp = speed(b);
        if (sp > 0) {
          const ns = Math.max(0, sp - ROLL_DECEL * DT);
          b.vx *= ns / sp; b.vy *= ns / sp;
          b.wx = -b.vy / BALL_R; b.wy = b.vx / BALL_R;
        }
      }
      b.wz *= Math.exp(-0.6 * DT); // english decays
      b.x += b.vx * DT;
      b.y += b.vy * DT;

      // Pockets first: capture by centre distance.
      let pk = pocketAt(b.x, b.y);
      // Jaw funnel: a ball already past the rail line inside a pocket mouth
      // drops instead of resting in the jaws.
      if (pk < 0 && (b.x < BALL_R || b.x > TABLE_W - BALL_R || b.y < BALL_R || b.y > TABLE_H - BALL_R)) {
        for (let i = 0; i < POCKETS.length; i++)
          if (Math.hypot(b.x - POCKETS[i].x, b.y - POCKETS[i].y) < 0.105) { pk = i; break; }
      }
      if (pk >= 0) {
        b.onTable = false; b.moving = false; b.vx = b.vy = 0;
        events.pocketed.push(b.id); events.pocketedPockets.push({ id: b.id, pocket: pk });
        if (b.id === 0) events.cuePocketed = true;
        continue;
      }
      // Cushions (skipped inside pocket mouths so balls can drop).
      let rail = false;
      if (b.x < BALL_R && b.vx < 0 && !inPocketMouth(b.x, b.y)) {
        b.x = BALL_R; b.vx = -b.vx * CUSHION_RESTITUTION;
        b.vy = b.vy * CUSHION_TANGENTIAL + b.wz * BALL_R * 0.35; rail = true;
      } else if (b.x > TABLE_W - BALL_R && b.vx > 0 && !inPocketMouth(b.x, b.y)) {
        b.x = TABLE_W - BALL_R; b.vx = -b.vx * CUSHION_RESTITUTION;
        b.vy = b.vy * CUSHION_TANGENTIAL - b.wz * BALL_R * 0.35; rail = true;
      }
      if (b.y < BALL_R && b.vy < 0 && !inPocketMouth(b.x, b.y)) {
        b.y = BALL_R; b.vy = -b.vy * CUSHION_RESTITUTION;
        b.vx = b.vx * CUSHION_TANGENTIAL - b.wz * BALL_R * 0.35; rail = true;
      } else if (b.y > TABLE_H - BALL_R && b.vy > 0 && !inPocketMouth(b.x, b.y)) {
        b.y = TABLE_H - BALL_R; b.vy = -b.vy * CUSHION_RESTITUTION;
        b.vx = b.vx * CUSHION_TANGENTIAL + b.wz * BALL_R * 0.35; rail = true;
      }
      // Jaw safety: a ball that slipped past the rail line inside a mouth
      // but missed the capture circle is turned back, never lost.
      if (b.x < -BALL_R || b.x > TABLE_W + BALL_R || b.y < -BALL_R || b.y > TABLE_H + BALL_R) {
        b.x = clamp(b.x, BALL_R, TABLE_W - BALL_R);
        b.y = clamp(b.y, BALL_R, TABLE_H - BALL_R);
        b.vx = -b.vx * 0.4; b.vy = -b.vy * 0.4; rail = true;
      }
      if (rail) {
        events.anyRail = true; events.railHits++;
        if (events.firstContact !== null) events.railAfterContact = true;
        b.wz *= 0.55;
        // Rebound leaves the ball sliding; friction model handles the rest.
      }
      if (speed(b) < STOP_SPEED && Math.hypot(b.vx - BALL_R * b.wy, b.vy + BALL_R * b.wx) < 0.05) {
        b.vx = b.vy = b.wx = b.wy = b.wz = 0; b.moving = false;
      }
    }

    // Ball-ball collisions (only pairs with at least one moving ball).
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (!a.onTable) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (!b.onTable || (!a.moving && !b.moving)) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        if (dx * dx + dy * dy >= 4 * BALL_R * BALL_R) continue;
        const wasMovingA = a.moving, wasMovingB = b.moving;
        if (collideBalls(a, b)) {
          events.collisions++;
          if (a.id === 0 && events.firstContact === null) events.firstContact = b.id;
          if (b.id === 0 && events.firstContact === null) events.firstContact = a.id;
          if (speed(a) >= STOP_SPEED) a.moving = true; else if (!wasMovingA) { a.vx = a.vy = 0; }
          if (speed(b) >= STOP_SPEED) b.moving = true; else if (!wasMovingB) { b.vx = b.vy = 0; }
          // A struck ball starts sliding (no spin), friction rolls it out.
          if (!wasMovingB && b.moving) { b.wx = b.wy = b.wz = 0; }
          if (!wasMovingA && a.moving) { a.wx = a.wy = a.wz = 0; }
        }
      }
    }

    if (sampleEvery > 0 && t >= nextSample) { snapshot(t); nextSample += sampleEvery; }
    if (!anyMoving && !balls.some(b => b.onTable && b.moving)) {
      events.duration = Math.round(t * 1000) / 1000;
      break;
    }
    if (step === maxSteps - 1) events.duration = MAX_SHOT_SECONDS;
  }
  snapshot(events.duration);
  return {
    balls: balls.map(b => ({ id: b.id, x: Math.round(b.x * 1e6) / 1e6, y: Math.round(b.y * 1e6) / 1e6, onTable: b.onTable })),
    events, frames,
  };
}

// ------------------------------------------------------------------ racks
export function rackBalls(mode: BilliardMode): BallState[] {
  const balls: BallState[] = [{ id: 0, x: TABLE_W / 4, y: TABLE_H / 2, onTable: true }];
  const apexX = TABLE_W * 0.75, cy = TABLE_H / 2;
  const dx = 2 * BALL_R * 0.87, dy = 2 * BALL_R * 1.002;
  if (mode === 8) {
    // 8 in the centre, one solid + one stripe in the back corners.
    const order = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];
    let k = 0;
    for (let row = 0; row < 5; row++)
      for (let i = 0; i <= row; i++)
        balls.push({ id: order[k++], x: apexX + row * dx, y: cy + (i - row / 2) * dy, onTable: true });
  } else {
    const rows = [[1], [2, 3], [4, 9, 5], [6, 7], [8]];
    rows.forEach((row, r) => row.forEach((id, i) =>
      balls.push({ id, x: apexX + r * dx, y: cy + (i - (row.length - 1) / 2) * dy, onTable: true })));
  }
  return balls.sort((a, b) => a.id - b.id);
}

// ------------------------------------------------------------------ rules
export type Group = 'solid' | 'stripe';
export interface GameState {
  mode: BilliardMode;
  balls: BallState[];
  turn: 0 | 1;
  groups: [Group | null, Group | null];
  openTable: boolean;
  ballInHand: boolean;
  breakShot: boolean;
  shotNumber: number;
  winner: 0 | 1 | null;
  foulCounts: [number, number];
  pocketedBy: [number[], number[]];
  lastMessage: string;
}
export function newGame(mode: BilliardMode): GameState {
  return {
    mode, balls: rackBalls(mode), turn: 0, groups: [null, null], openTable: true,
    ballInHand: false, breakShot: true, shotNumber: 0, winner: null,
    foulCounts: [0, 0], pocketedBy: [[], []], lastMessage: 'Разбой',
  };
}
export const groupOf = (id: number): Group | null => id >= 1 && id <= 7 ? 'solid' : id >= 9 && id <= 15 ? 'stripe' : null;
export function legalTargets(state: GameState, player: 0 | 1): number[] {
  const on = state.balls.filter(b => b.onTable && b.id !== 0).map(b => b.id);
  if (state.mode === 9) return on.length ? [Math.min(...on)] : [];
  if (state.openTable) return on.filter(id => id !== 8);
  const g = state.groups[player];
  const mine = on.filter(id => groupOf(id) === g);
  return mine.length ? mine : (on.includes(8) ? [8] : []);
}
function respot(state: GameState, id: number) {
  const b = state.balls.find(x => x.id === id)!;
  b.onTable = true;
  // Foot spot, nudged toward the head rail until free.
  for (let x = TABLE_W * 0.75; x > BALL_R * 2; x -= BALL_R) {
    if (!state.balls.some(o => o !== b && o.onTable && Math.hypot(o.x - x, o.y - TABLE_H / 2) < 2 * BALL_R)) {
      b.x = x; b.y = TABLE_H / 2; return;
    }
  }
  b.x = TABLE_W / 2; b.y = TABLE_H / 2;
}

export interface ShotOutcome {
  state: GameState;
  events: ShotEvents;
  frames: Frame[];
  foul: string | null;
  pocketed: number[];
  message: string;
}

/** Apply one shot with full rules. Pure: input state is not mutated. */
export function applyShot(prev: GameState, shot: ShotParams): ShotOutcome {
  const state: GameState = JSON.parse(JSON.stringify(prev));
  const me = state.turn, opp = (1 - me) as 0 | 1;
  const sim = simulateShot(state.balls, shot);
  state.balls = sim.balls;
  state.shotNumber++;
  const ev = sim.events;
  const pocketed = ev.pocketed.filter(id => id !== 0);
  let foul: string | null = null;
  let message = '';
  const wasBreak = state.breakShot;
  state.breakShot = false;

  const legal = legalTargets(prev, me);
  if (ev.firstContact === null) foul = 'Нет касания шара';
  else if (!wasBreak && !legal.includes(ev.firstContact))
    foul = state.mode === 9 ? 'Первое касание не по младшему шару' : 'Первое касание не по своей группе';
  else if (wasBreak && state.mode === 8 && ev.firstContact === 8) foul = null; // break contact is free
  if (ev.cuePocketed) foul = 'Биток в лузе';
  if (!foul && pocketed.length === 0 && !ev.railAfterContact && ev.firstContact !== null)
    foul = 'После касания нет борта и нет забитого шара';

  if (state.mode === 8) {
    const eightPocketed = pocketed.includes(8);
    const myGroup = state.groups[me];
    const clearedBefore = !state.openTable && myGroup !== null &&
      prev.balls.filter(b => b.onTable && groupOf(b.id) === myGroup).length === 0;
    if (eightPocketed && wasBreak) {
      respot(state, 8); message = 'Восьмёрка на разбое возвращена на стол';
    } else if (eightPocketed) {
      const eightPocket = ev.pocketedPockets.find(p => p.id === 8)?.pocket;
      const wrongPocket = shot.calledPocket !== undefined && shot.calledPocket !== null &&
        eightPocket !== undefined && eightPocket !== shot.calledPocket;
      if (!clearedBefore || ev.cuePocketed || foul || wrongPocket) {
        state.winner = opp;
        message = !clearedBefore ? 'Восьмёрка забита раньше времени' : 'Фол при забитии восьмёрки';
      } else {
        state.winner = me; message = 'Восьмёрка забита — победа';
      }
    }
    if (state.winner === null) {
      // Group assignment on the first ball pocketed after the break.
      if (state.openTable && !wasBreak && pocketed.some(id => id !== 8) && !foul) {
        const first = pocketed.find(id => id !== 8)!;
        const g = groupOf(first)!;
        state.groups[me] = g;
        state.groups[opp] = g === 'solid' ? 'stripe' : 'solid';
        state.openTable = false;
        message = g === 'solid' ? 'Сплошные против полосатых' : 'Полосатые против сплошных';
      }
      const legalPocketed = pocketed.filter(id => id !== 8 &&
        (state.openTable || groupOf(id) === state.groups[me]));
      state.pocketedBy[me].push(...pocketed);
      if (!foul && legalPocketed.length > 0) {
        message = message || 'Забит шар — ход продолжается';
      } else {
        state.turn = opp;
      }
    } else {
      state.pocketedBy[me].push(...pocketed);
    }
  } else {
    // 9 Ball
    const ninePocketed = pocketed.includes(9);
    state.pocketedBy[me].push(...pocketed);
    if (ninePocketed && !foul) {
      state.winner = me; message = 'Девятка забита — победа';
    } else {
      if (ninePocketed) { respot(state, 9); message = 'Девятка возвращена после фола'; }
      if (!foul && pocketed.length > 0) message = message || 'Забит шар — ход продолжается';
      else state.turn = opp;
    }
  }

  if (foul && state.winner === null) {
    state.foulCounts[me]++;
    if (state.mode === 9 && state.foulCounts[me] >= 3) {
      state.winner = opp; message = 'Три фола подряд — поражение';
    } else {
      state.ballInHand = true;
      if (state.turn === me) state.turn = opp;
      message = `Фол: ${foul}. Биток с руки`;
    }
  } else {
    if (!foul) state.foulCounts[me] = 0;
    state.ballInHand = false;
  }
  if (ev.cuePocketed && state.winner === null) {
    const cue = state.balls.find(b => b.id === 0)!;
    cue.onTable = true; cue.x = TABLE_W / 4; cue.y = TABLE_H / 2;
    state.ballInHand = true;
  }
  state.lastMessage = message || (foul ? `Фол: ${foul}` : 'Ход соперника');
  return { state, events: ev, frames: sim.frames, foul, pocketed, message: state.lastMessage };
}
// ------------------------------------------------------------------ bots
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const BOT_ERROR: Record<BotDifficulty, number> = {
  novice: 0.028, amateur: 0.014, pro: 0.006, master: 0.0025,
};
function segmentBlocked(
  x1: number, y1: number, x2: number, y2: number,
  balls: BallState[], ignore: number[],
): boolean {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return false;
  for (const b of balls) {
    if (!b.onTable || ignore.includes(b.id)) continue;
    const t = clamp(((b.x - x1) * dx + (b.y - y1) * dy) / len2, 0, 1);
    const px = x1 + t * dx, py = y1 + t * dy;
    if (Math.hypot(b.x - px, b.y - py) < 2 * BALL_R * 0.92) return true;
  }
  return false;
}

/**
 * Choose a bot shot: ghost-ball aiming at the best legal target/pocket,
 * difficulty scales aiming error. Deterministic for a given seed.
 */
export function botShot(state: GameState, difficulty: BotDifficulty, seed: number): ShotParams {
  const rnd = mulberry32(seed);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5; // ~N(0, 0.33)
  const cue = state.balls.find(b => b.id === 0)!;
  if (state.breakShot) {
    const apex = state.balls.filter(b => b.onTable && b.id !== 0)
      .sort((a, b) => a.x - b.x)[0];
    const angle = Math.atan2(apex.y - cue.y, apex.x - cue.x) + gauss() * BOT_ERROR[difficulty] * 0.5;
    return { angle, power: difficulty === 'novice' ? 0.75 : 0.95, spinY: 0.2 };
  }
  const targets = legalTargets(state, state.turn);
  // In 9-ball combinations: aim the lowest ball toward any other ball/pocket
  // is approximated by also allowing pocketing the lowest directly; the
  // direct line is what the bot evaluates.
  let best: { angle: number; power: number; score: number; calledPocket?: number } | null = null;
  for (const id of targets) {
    const target = state.balls.find(b => b.id === id)!;
    for (let pi = 0; pi < POCKETS.length; pi++) {
      const p = POCKETS[pi];
      const toPocket = Math.atan2(p.y - target.y, p.x - target.x);
      const ghostX = target.x - Math.cos(toPocket) * 2 * BALL_R;
      const ghostY = target.y - Math.sin(toPocket) * 2 * BALL_R;
      if (ghostX < BALL_R || ghostX > TABLE_W - BALL_R || ghostY < BALL_R || ghostY > TABLE_H - BALL_R) continue;
      const cueDist = Math.hypot(ghostX - cue.x, ghostY - cue.y);
      const pocketDist = Math.hypot(p.x - target.x, p.y - target.y);
      const aimAngle = Math.atan2(ghostY - cue.y, ghostX - cue.x);
      const cut = Math.abs(((aimAngle - toPocket + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (cut > 1.35) continue; // >77 degrees is not a real shot
      if (segmentBlocked(cue.x, cue.y, ghostX, ghostY, state.balls, [0, id])) continue;
      if (segmentBlocked(target.x, target.y, p.x, p.y, state.balls, [0, id])) continue;
      const score = cueDist + pocketDist * 1.2 + cut * 1.6;
      if (!best || score < best.score) {
        best = {
          angle: aimAngle,
          power: clamp(0.22 + (cueDist + pocketDist) * 0.22, 0.25, 0.85),
          score,
          calledPocket: id === 8 ? pi : undefined,
        };
      }
    }
  }
  const err = BOT_ERROR[difficulty];
  if (best) {
    return {
      angle: best.angle + gauss() * err * 3,
      power: clamp(best.power * (1 + gauss() * err * 4), 0.08, 1),
      spinY: difficulty === 'master' || difficulty === 'pro' ? 0.25 : 0,
      calledPocket: best.calledPocket,
    };
  }
  // No pocket available: soft safety toward the legal target.
  const target = state.balls.find(b => b.id === targets[0]) ?? cue;
  return {
    angle: Math.atan2(target.y - cue.y, target.x - cue.x) + gauss() * err * 2,
    power: 0.3,
  };
}
