import { describe, it, expect } from 'vitest';
import {
  SCALE_STEPS, createGovernor, stepGovernor, shouldRenderFrame,
  effectivePixelRatio, fpsBadgeColor, governorTargetFps,
} from '../../client/src/world3d/perf';

// Simulate `seconds` of frames at a steady frame time.
function run(frameMs: number, seconds: number, fpsLimit = 60, s = createGovernor()) {
  let scale = 1;
  const dt = Math.min(0.05, frameMs / 1000);
  for (let t = 0; t < seconds; t += dt) scale = stepGovernor(s, frameMs, dt, fpsLimit);
  return { scale, s };
}

describe('10.9 adaptive resolution governor', () => {
  it('keeps full resolution when frames meet the budget', () => {
    expect(run(16.7, 20).scale).toBe(1);
    expect(run(12, 20).scale).toBe(1);
  });

  it('steps down under sustained slow frames, to the floor at worst', () => {
    const { scale } = run(33, 30); // ~30 fps against a 60 limit
    expect(scale).toBeLessThan(1);
    expect(SCALE_STEPS).toContain(scale as any);
    expect(run(50, 60).scale).toBe(SCALE_STEPS[SCALE_STEPS.length - 1]);
  });

  it('does not react during warmup or to single spikes', () => {
    const s = createGovernor();
    // 1.5 s of terrible frames right after entering the world: still full.
    expect(run(50, 1.5, 60, s).scale).toBe(1);
    // A 500 ms tab-switch spike after warmup changes nothing.
    const good = run(16.7, 5).s;
    expect(stepGovernor(good, 500, 0.05, 60)).toBe(1);
    expect(run(16.7, 5, 60, good).scale).toBe(1);
  });

  it('recovers resolution after sustained headroom, without oscillating', () => {
    const slow = run(40, 30);
    expect(slow.scale).toBeLessThan(1);
    // Fast frames again: climbs back, but only after seconds of headroom.
    expect(run(8, 3, 60, slow.s).scale).toBeLessThan(1);
    expect(run(8, 40, 60, slow.s).scale).toBe(1);
  });

  it('defends a 30 fps power-saving budget without downscaling', () => {
    expect(governorTargetFps(30)).toBe(30);
    expect(governorTargetFps(0)).toBe(60);
    expect(run(33.3, 20, 30).scale).toBe(1); // exactly at the 30 fps budget
  });
});

describe('10.9 frame pacing and badge', () => {
  it('paces frames to the FPS limit, unlimited always renders', () => {
    expect(shouldRenderFrame(1016, 1000, 60)).toBe(true);  // ~60 Hz tick
    expect(shouldRenderFrame(1008, 1000, 60)).toBe(false); // 120 Hz extra tick
    expect(shouldRenderFrame(1033, 1000, 30)).toBe(true);
    expect(shouldRenderFrame(1016, 1000, 30)).toBe(false);
    expect(shouldRenderFrame(1001, 1000, 0)).toBe(true);
  });

  it('pixel ratio is capped by quality, scaled by governor, floored', () => {
    expect(effectivePixelRatio(2, 1)).toBe(2);
    expect(effectivePixelRatio(2, 0.55)).toBe(1.1);
    expect(effectivePixelRatio(1, 0.55)).toBe(0.55);
    expect(effectivePixelRatio(0.8, 0.55)).toBe(0.5);
  });

  it('badge colour tracks fps against the limit', () => {
    expect(fpsBadgeColor(60, 60)).toBe('#9fe8b0');
    expect(fpsBadgeColor(40, 60)).toBe('#ffd98a');
    expect(fpsBadgeColor(20, 60)).toBe('#ff9d8a');
    expect(fpsBadgeColor(30, 30)).toBe('#9fe8b0'); // power saving is not "slow"
  });
});

import { labelOpacity, poseStride, shouldPose, LABEL_FADE } from '../../client/src/world3d/perf';

describe('10.9 distance LOD for labels and poses', () => {
  it('labels are fully opaque nearby and gone far away, per kind', () => {
    for (const kind of ['object', 'person', 'bubble'] as const) {
      const [near, far] = LABEL_FADE[kind];
      expect(labelOpacity(kind, 0)).toBe(1);
      expect(labelOpacity(kind, near)).toBe(1);
      expect(labelOpacity(kind, far)).toBe(0);
      expect(labelOpacity(kind, far + 40)).toBe(0);
      const mid = labelOpacity(kind, (near + far) / 2);
      expect(mid).toBeGreaterThan(0.3);
      expect(mid).toBeLessThan(0.7);
    }
    // Objects stay readable further than people, bubbles fade first.
    expect(LABEL_FADE.object[1]).toBeGreaterThan(LABEL_FADE.person[1]);
    expect(LABEL_FADE.person[1]).toBeGreaterThan(LABEL_FADE.bubble[1]);
  });

  it('label fade is monotonic — no pop or flicker band', () => {
    for (const kind of ['object', 'person', 'bubble'] as const) {
      let prev = 1;
      for (let d = 0; d <= 60; d += 0.5) {
        const o = labelOpacity(kind, d);
        expect(o).toBeLessThanOrEqual(prev + 1e-9);
        expect(o).toBeGreaterThanOrEqual(0);
        prev = o;
      }
    }
    expect(labelOpacity('person', NaN)).toBe(1); // never hide on bad input
  });

  it('pose updates throttle with distance but never stop', () => {
    expect(poseStride(5)).toBe(1);
    expect(poseStride(25)).toBe(3);
    expect(poseStride(60)).toBe(6);
    // Nearby: every frame. Far: exactly 1 in stride frames, spread by index.
    for (let f = 0; f < 12; f++) expect(shouldPose(f, 3, 5)).toBe(true);
    const farHits = Array.from({ length: 60 }, (_, f) => shouldPose(f, 0, 60)).filter(Boolean).length;
    expect(farHits).toBe(10);
    const midHits = Array.from({ length: 60 }, (_, f) => shouldPose(f, 1, 25)).filter(Boolean).length;
    expect(midHits).toBe(20);
    // Different characters update on different frames (no synchronized spike).
    const onFrame0 = Array.from({ length: 12 }, (_, i) => shouldPose(0, i, 60)).filter(Boolean).length;
    expect(onFrame0).toBe(2);
  });
});
