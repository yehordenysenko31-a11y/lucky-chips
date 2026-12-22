// 10.8 Living Casino — the room reacts to its live event.
// Pure and deterministic (no THREE/DOM): World3D and the audio engine
// only apply the numbers. A show has an arc — an opening burst, a
// settled middle and a finale — and NPCs near the show watch it and
// applaud in staggered bursts instead of ignoring the spotlights
// standing next to them. Atmosphere only: no chips, no fake results.

const clamp01 = (v: number) =>
  Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/** Finale starts here (last ~25 s of the 3-minute slot). */
export const FINALE_FROM = 0.86;
export const isFinale = (progress: number): boolean => clamp01(progress) >= FINALE_FROM;

/** How excited the room is, 0..1, across one event slot: 1 at the
 *  opening moment, settling to ~0.45 through the middle, rising back
 *  to 1 for the finale. Continuous — no jumps the light/sound would pop on. */
export function eventExcitement(progress: number): number {
  const p = clamp01(progress);
  const opening = 1 - smooth(p / 0.15) * 0.55;          // 1 -> 0.45
  const finale = 0.45 + smooth((p - FINALE_FROM) / (1 - FINALE_FROM)) * 0.55;
  return Math.max(opening, finale);
}

export interface NpcReaction {
  /** 0..1 — how strongly this NPC is watching the show (head/body turn). */
  watch: number;
  /** 0..1 — applause amount right now (bursts, staggered per NPC). */
  clap: number;
}

/** Reaction of one NPC `dist` metres from the show centre. Full
 *  attention inside 4 m, fading to none at 16 m (the announce radius).
 *  Applause comes in ~2.6 s bursts on a per-seed cycle; in the finale
 *  the cycle shortens so the whole room claps more often. */
export function reactionAt(seed: number, dist: number, t: number, progress: number): NpcReaction {
  const proximity = clamp01(1 - (Math.max(0, dist) - 4) / 12);
  if (proximity <= 0) return { watch: 0, clap: 0 };
  const excitement = eventExcitement(progress);
  const watch = proximity * (0.35 + 0.65 * excitement);
  const cycle = (11 + (Math.abs(seed) % 5)) * (isFinale(progress) ? 0.55 : 1);
  const phase = ((t + Math.abs(seed) * 2.7) % cycle + cycle) % cycle;
  const burst = phase < 2.6 ? Math.sin(Math.PI * phase / 2.6) : 0;
  return { watch, clap: watch * burst };
}

export interface ClapPose {
  armLx: number; armRx: number; armLz: number; armRz: number;
  elbowL: number; elbowR: number;
}

/** Applause arm pose blended by `amount` (0 = leave arms alone is the
 *  caller's job; here amount scales the raise). Hands meet in front of
 *  the chest: arms raised forward, spread pulsing shut ~4.5 times a
 *  second, elbows bent. Angles stay in the anatomical ranges the
 *  seated/standing poses already use. */
export function clapPose(seed: number, t: number, amount: number): ClapPose {
  const a = clamp01(amount);
  const meet = 0.5 + 0.5 * Math.sin(t * 9 + seed * 1.7);
  const spread = 0.42 - 0.34 * meet;
  return {
    armLx: -1.05 * a, armRx: -1.05 * a,
    armLz: -spread * a, armRz: spread * a,
    elbowL: -0.55 * a, elbowR: -0.55 * a,
  };
}

/** Head yaw (relative to body facing `ry`) that looks toward a point,
 *  clamped to a natural ±0.65 rad so nobody's head spins to the show
 *  behind them. */
export function headYawTo(x: number, z: number, ry: number, toX: number, toZ: number): number {
  let diff = Math.atan2(toX - x, toZ - z) - ry;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.min(0.65, Math.max(-0.65, diff));
}
