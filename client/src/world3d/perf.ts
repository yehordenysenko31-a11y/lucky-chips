// 10.9 Final Polish — frame pacing and adaptive resolution governor.
// Pure math (no THREE/DOM): World3D feeds real frame times in and applies
// the returned render scale to the renderer's pixel ratio. The goal is a
// steady frame rate on weaker phones: when frames run long, resolution
// steps down (the world stays the same, just softer); when there is clear
// headroom for a while, it steps back up. Hysteresis + cooldowns keep it
// from oscillating.

export const SCALE_STEPS = [1, 0.85, 0.7, 0.55] as const;

export interface GovernorState {
  step: number;        // index into SCALE_STEPS
  emaMs: number;       // smoothed frame time
  warmupSec: number;   // ignore the first seconds (shader compile, textures)
  slowForSec: number;  // how long frames have been over budget
  fastForSec: number;  // how long frames have had clear headroom
  sinceChangeSec: number;
}

export const createGovernor = (): GovernorState => ({
  step: 0, emaMs: 16.7, warmupSec: 0, slowForSec: 0, fastForSec: 0, sinceChangeSec: 99,
});

/** Frame budget the governor defends: the player's FPS limit, or 60 when
 *  the limit is off (a 120 Hz screen should not force a downscale). */
export const governorTargetFps = (fpsLimit: number): number =>
  fpsLimit > 0 ? fpsLimit : 60;

/**
 * Feed one rendered frame. Returns the render scale to use (1 = full).
 * Spikes over 100 ms (tab switch, GC pause, incoming call) are ignored —
 * one hitch must not blur the world.
 */
export function stepGovernor(
  s: GovernorState, frameMs: number, dtSec: number, fpsLimit: number,
): number {
  const budgetMs = 1000 / governorTargetFps(fpsLimit);
  s.warmupSec += dtSec;
  s.sinceChangeSec += dtSec;
  if (frameMs > 0 && frameMs <= 100) {
    // EMA with ~0.5 s horizon at 60 fps.
    const k = Math.min(1, dtSec * 4);
    s.emaMs += (frameMs - s.emaMs) * k;
  }
  if (s.warmupSec < 2) return SCALE_STEPS[s.step];

  if (s.emaMs > budgetMs * 1.3) { s.slowForSec += dtSec; s.fastForSec = 0; }
  else if (s.emaMs < budgetMs * 0.62) { s.fastForSec += dtSec; s.slowForSec = 0; }
  else { s.slowForSec = 0; s.fastForSec = 0; }

  if (s.slowForSec >= 1.5 && s.sinceChangeSec >= 2 && s.step < SCALE_STEPS.length - 1) {
    s.step++; s.slowForSec = 0; s.sinceChangeSec = 0;
    // Pretend the cheaper frame already helped a little, so the next
    // decision judges the new scale, not the old one's numbers.
    s.emaMs = Math.min(s.emaMs, budgetMs * 1.15);
  } else if (s.fastForSec >= 6 && s.sinceChangeSec >= 6 && s.step > 0) {
    s.step--; s.fastForSec = 0; s.sinceChangeSec = 0;
  }
  return SCALE_STEPS[s.step];
}

/** Frame pacing for the FPS limit setting (0 = unlimited). A small epsilon
 *  keeps a 60 Hz screen from dropping to 30 when the limit is 60. */
export function shouldRenderFrame(nowMs: number, lastRenderMs: number, fpsLimit: number): boolean {
  if (fpsLimit <= 0) return true;
  return nowMs - lastRenderMs >= 1000 / fpsLimit - 1.5;
}

/** Pixel ratio actually handed to the renderer: quality cap × governor
 *  scale, never below 0.5 (below that text sprites turn to mush). */
export const effectivePixelRatio = (baseRatio: number, scale: number): number =>
  Math.max(0.5, Math.round(baseRatio * scale * 100) / 100);

/** FPS badge colour: green near the limit, amber playable, red struggling. */
export function fpsBadgeColor(fps: number, fpsLimit: number): string {
  const target = governorTargetFps(fpsLimit);
  if (fps >= target * 0.85) return '#9fe8b0';
  if (fps >= target * 0.55) return '#ffd98a';
  return '#ff9d8a';
}
