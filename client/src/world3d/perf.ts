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

// ---------- 10.9 distance LOD: labels and pose updates ----------
// Nameplates render with depthTest off (readable through a crowd), which
// means every object and NPC label in the building used to draw through
// walls at once — a wall of gold pills from across the casino. Labels now
// fade out with distance: nearby ones stay crisp, far ones disappear
// instead of cluttering the screen (the minimap and event banner still
// guide the player to far places). Pose updates for far characters are
// throttled the same way: a seated guest 40 m away does not need a fresh
// pose every frame, and spreading the updates by index avoids spikes.

export type LabelKind = 'object' | 'person' | 'bubble';

/** [full-opacity distance, fully hidden distance] in metres per label kind. */
export const LABEL_FADE: Record<LabelKind, [number, number]> = {
  object: [18, 30],  // tables/slots: readable across their own room
  person: [14, 24],  // NPC / remote player nameplates
  bubble: [10, 16],  // speech bubbles: only when you could hear them
};

/** Label opacity at a distance: 1 nearby, smoothstep fade, 0 far away. */
export function labelOpacity(kind: LabelKind, dist: number): number {
  const [near, far] = LABEL_FADE[kind];
  if (!Number.isFinite(dist) || dist <= near) return 1;
  if (dist >= far) return 0;
  const k = (dist - near) / (far - near);
  return 1 - k * k * (3 - 2 * k); // smoothstep, no visible pop at either end
}

/**
 * How often a character's pose is recomputed, as a frame stride:
 * every frame nearby, every 3rd frame mid-range, every 6th far away.
 * Movement itself (position/heading) is never throttled — only the
 * limb pose, which is invisible detail at distance.
 */
export function poseStride(dist: number): number {
  if (!Number.isFinite(dist) || dist < 20) return 1;
  if (dist < 35) return 3;
  return 6;
}

/** Whether character `index` gets a pose update on frame `frame` at this
 *  distance. The index offset spreads far updates across frames. */
export function shouldPose(frame: number, index: number, dist: number): boolean {
  const stride = poseStride(dist);
  return stride === 1 || (frame + index) % stride === 0;
}
