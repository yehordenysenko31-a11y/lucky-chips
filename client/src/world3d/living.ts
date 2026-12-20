// 10.8 Living Casino — pure behaviour brain for world NPCs.
// No THREE, no DOM: World3D feeds dt + player position and renders the
// result, so the whole loop is unit-testable (server/test/living-npc.test.ts).
//
// Behaviour:
//  - walkers follow a waypoint loop inside their room, pause at each point
//    and look at a point of interest (or slowly scan the room);
//  - post NPCs (dealers, guards, bartender) stay at their place and turn
//    toward a nearby player;
//  - when the player comes close, an NPC stops, faces the player and says
//    a greeting line (speech bubble), then resumes after a few seconds;
//    greetings have a long cooldown so nobody spams the player;
//  - occasionally a pausing NPC says an ambient line to nobody in
//    particular — the casino talks even when you just walk past.
// All timings are deterministic (seeded by index) — no Math.random, so
// tests and replays are stable.

export interface LivingWaypoint {
  x: number; z: number;
  /** Point of interest to face while pausing here. */
  lookX?: number; lookZ?: number;
}

export interface LivingDef {
  x: number; z: number; ry: number;
  route?: LivingWaypoint[];
  /** Lines said to a nearby player, cycled. */
  greet: string[];
  /** Lines said during pauses, cycled. */
  ambient: string[];
  speed?: number;
}

export type LivingMode = 'pause' | 'walk' | 'greet';

export interface LivingState {
  def: LivingDef;
  x: number; z: number;
  /** Target heading (radians, atan2(dx, dz) convention of the world). */
  heading: number;
  mode: LivingMode;
  moving: boolean;
  /** Walk-cycle phase for animateCharacter. */
  phase: number;
  /** Seconds left in pause / greet. */
  timer: number;
  /** Waypoint we are walking to / pausing at. */
  wp: number;
  /** Seconds until this NPC may greet again. */
  greetCooldown: number;
  /** Current speech-bubble text and seconds left to show it. */
  bubble: string | null;
  bubbleTimer: number;
  greetIdx: number;
  ambientIdx: number;
  pauseCount: number;
  elapsed: number;
  seed: number;
}

const GREET_RADIUS = 3.1;
const GREET_TIME = 2.8;
const GREET_COOLDOWN = 50;
const BUBBLE_TIME = 3.4;

const angleTo = (x: number, z: number, tx: number, tz: number) =>
  Math.atan2(tx - x, tz - z);

export function createLivingState(def: LivingDef, seed = 0): LivingState {
  return {
    def, x: def.x, z: def.z, heading: def.ry,
    // Stagger first pauses so the room does not move in lockstep.
    mode: 'pause', moving: false, phase: seed * 1.7,
    timer: 1 + (seed % 5) * 1.3,
    wp: 0, greetCooldown: 0,
    bubble: null, bubbleTimer: 0,
    greetIdx: 0, ambientIdx: 0, pauseCount: 0,
    elapsed: 0, seed,
  };
}

function say(s: LivingState, lines: string[], kind: 'greet' | 'ambient'): void {
  if (!lines.length) return;
  const idx = kind === 'greet' ? s.greetIdx++ : s.ambientIdx++;
  s.bubble = lines[idx % lines.length];
  s.bubbleTimer = BUBBLE_TIME;
}

function startPause(s: LivingState): void {
  s.mode = 'pause'; s.moving = false;
  // Deterministic 3.5–7.5 s pauses, varied per NPC and per stop.
  s.timer = 3.5 + ((s.seed * 7 + s.pauseCount * 3) % 5);
  s.pauseCount++;
  // Every third pause the NPC remarks on something — ambient life.
  if (s.pauseCount % 3 === 0) say(s, s.def.ambient, 'ambient');
}

/** Advance one NPC. `player` may be null (no greeting checks). */
export function stepLiving(
  s: LivingState, dt: number, player: { x: number; z: number } | null,
): LivingState {
  if (dt <= 0) return s;
  s.elapsed += dt;
  if (s.greetCooldown > 0) s.greetCooldown -= dt;
  if (s.bubbleTimer > 0) {
    s.bubbleTimer -= dt;
    if (s.bubbleTimer <= 0) s.bubble = null;
  }

  const distToPlayer = player
    ? Math.hypot(player.x - s.x, player.z - s.z) : Infinity;

  // Greeting interrupts walking/pausing, but never itself.
  if (s.mode !== 'greet' && distToPlayer < GREET_RADIUS && s.greetCooldown <= 0) {
    s.mode = 'greet'; s.moving = false; s.timer = GREET_TIME;
    s.greetCooldown = GREET_COOLDOWN;
    say(s, s.def.greet, 'greet');
  }

  if (s.mode === 'greet') {
    if (player) s.heading = angleTo(s.x, s.z, player.x, player.z);
    s.timer -= dt;
    if (s.timer <= 0) {
      if (s.def.route?.length) startPause(s);
      else { s.mode = 'pause'; s.timer = 2; }
    }
    return s;
  }

  const route = s.def.route;
  if (!route?.length) {
    // Post NPC: watch a nearby player, otherwise return to post heading
    // with a slow scan so the room never looks frozen.
    s.moving = false;
    s.heading = distToPlayer < 6 && player
      ? angleTo(s.x, s.z, player.x, player.z)
      : s.def.ry + Math.sin(s.elapsed * 0.35 + s.seed) * 0.35;
    return s;
  }

  if (s.mode === 'pause') {
    const wp = route[s.wp];
    s.heading = wp.lookX !== undefined && wp.lookZ !== undefined
      ? angleTo(s.x, s.z, wp.lookX, wp.lookZ)
      : s.heading + Math.sin(s.elapsed * 0.5 + s.seed * 2) * dt * 0.6;
    s.timer -= dt;
    if (s.timer <= 0) {
      s.wp = (s.wp + 1) % route.length;
      s.mode = 'walk';
    }
    return s;
  }

  // Walk toward the current waypoint.
  const wp = route[s.wp];
  const dx = wp.x - s.x, dz = wp.z - s.z;
  const dist = Math.hypot(dx, dz);
  const speed = s.def.speed ?? 1.25;
  if (dist < 0.02) { startPause(s); return s; }
  const step = Math.min(dist, speed * dt);
  s.x += (dx / dist) * step;
  s.z += (dz / dist) * step;
  s.heading = angleTo(s.x, s.z, wp.x, wp.z);
  s.moving = true;
  s.phase += dt * 8.5;
  if (step >= dist) startPause(s);
  return s;
}
