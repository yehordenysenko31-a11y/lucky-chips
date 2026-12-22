import { describe, expect, it } from 'vitest';
import {
  eventExcitement, isFinale, reactionAt, clapPose, headYawTo, FINALE_FROM,
} from '../../client/src/world3d/event-reaction';
import { CASINO_EVENTS, TREE_LIGHTING_EVENT } from '../../client/src/world3d/events';
import { ROOM_SOUNDSCAPES, eventSoundscape } from '../../client/src/world3d/soundscape';

describe('10.8 event reaction', () => {
  it('excitement arcs: opening burst, settled middle, finale peak', () => {
    expect(eventExcitement(0)).toBeCloseTo(1);
    expect(eventExcitement(0.5)).toBeCloseTo(0.45);
    expect(eventExcitement(1)).toBeCloseTo(1);
    expect(eventExcitement(0.04)).toBeGreaterThan(eventExcitement(0.5));
    expect(eventExcitement(0.95)).toBeGreaterThan(eventExcitement(FINALE_FROM));
    // continuous: no step the light or sound would pop on
    for (let p = 0; p < 1; p += 0.01)
      expect(Math.abs(eventExcitement(p + 0.01) - eventExcitement(p))).toBeLessThan(0.06);
    expect(isFinale(0.5)).toBe(false);
    expect(isFinale(0.9)).toBe(true);
    expect(eventExcitement(-1)).toBe(eventExcitement(0));
    expect(eventExcitement(2)).toBe(eventExcitement(1));
  });

  it('nearby NPCs watch and applaud in bursts, far ones ignore the show', () => {
    expect(reactionAt(3, 20, 10, 0.5)).toEqual({ watch: 0, clap: 0 });
    const near = reactionAt(3, 2, 10, 0.5);
    expect(near.watch).toBeGreaterThan(0.5);
    // applause is bursty, not constant, and stronger in the finale
    const samples = (progress: number) =>
      Array.from({ length: 600 }, (_, i) => reactionAt(3, 2, i * 0.1, progress).clap);
    const mid = samples(0.5), finale = samples(0.95);
    expect(Math.max(...mid)).toBeGreaterThan(0.4);
    expect(mid.filter(v => v === 0).length).toBeGreaterThan(200);
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(mean(finale)).toBeGreaterThan(mean(mid));
    // deterministic and staggered between NPCs
    expect(reactionAt(3, 2, 10, 0.5)).toEqual(reactionAt(3, 2, 10, 0.5));
    const a = samples(0.5);
    const b = Array.from({ length: 600 }, (_, i) => reactionAt(7, 2, i * 0.1, 0.5).clap);
    expect(a).not.toEqual(b);
    // watch fades with distance
    expect(reactionAt(3, 3, 0, 0.5).watch).toBeGreaterThan(reactionAt(3, 12, 0, 0.5).watch);
  });

  it('clap pose stays anatomical and hands actually meet', () => {
    const spreads = new Set<number>();
    for (let t = 0; t < 3; t += 0.05) {
      const pose = clapPose(5, t, 1);
      expect(pose.armLx).toBeGreaterThanOrEqual(-1.6);
      expect(pose.armLx).toBeLessThanOrEqual(0);
      expect(pose.armLz).toBeLessThanOrEqual(0);
      expect(pose.armRz).toBeGreaterThanOrEqual(0);
      expect(pose.elbowL).toBeGreaterThanOrEqual(-1);
      spreads.add(Math.round(pose.armRz * 50));
    }
    expect(spreads.size).toBeGreaterThan(4); // spread pulses shut/open
    expect(clapPose(5, 1, 0).armLx).toBeCloseTo(0);
  });

  it('head yaw looks toward the show within natural limits', () => {
    expect(headYawTo(0, 0, 0, 0, 5)).toBeCloseTo(0);       // straight ahead
    expect(headYawTo(0, 0, 0, 5, 0)).toBeCloseTo(0.65);    // clamped right
    expect(headYawTo(0, 0, 0, -5, 0)).toBeCloseTo(-0.65);  // clamped left
    expect(Math.abs(headYawTo(0, 0, Math.PI, 0, 5))).toBeCloseTo(0.65); // behind
  });

  it('event room sounds livelier, scaled by excitement, capped quiet', () => {
    for (const ev of [...CASINO_EVENTS, TREE_LIGHTING_EVENT]) {
      const base = ROOM_SOUNDSCAPES[ev.roomId];
      const boosted = eventSoundscape(base, ev.id, 1);
      expect(boosted.crowd, ev.id).toBeGreaterThan(base.crowd);
      expect(boosted.crowd, ev.id).toBeLessThanOrEqual(0.95);
      expect(boosted.brightness, ev.id).toBeGreaterThan(base.brightness);
      expect(boosted.eventEvery[0], ev.id).toBeLessThan(base.eventEvery[0]);
      expect(boosted.eventEvery[0], ev.id).toBeGreaterThanOrEqual(2.5);
      expect((boosted.weights.voice ?? 0), ev.id).toBeGreaterThan(base.weights.voice ?? 0);
      // base profile untouched, zero excitement / unknown id = unchanged
      expect(eventSoundscape(base, ev.id, 0)).toBe(base);
      expect(eventSoundscape(base, 'no-such-event', 1)).toBe(base);
      expect(eventSoundscape(base, null, 1)).toBe(base);
    }
    const hall = ROOM_SOUNDSCAPES.hall;
    expect(eventSoundscape(hall, 'wheel-hour', 0.4).crowd)
      .toBeLessThan(eventSoundscape(hall, 'wheel-hour', 1).crowd);
    expect(eventSoundscape(hall, 'wheel-hour', 1).weights.wheel!)
      .toBeGreaterThan(hall.weights.wheel!);
  });
});
