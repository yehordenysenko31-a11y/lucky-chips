import { describe, expect, it } from 'vitest';
import {
  ROOM_MOODS, moodForRoom, blendMood, stepMood, dustField, dustDrift,
} from '../../client/src/world3d/atmosphere';
import { ROOMS } from '../../client/src/world3d/layout';

describe('10.8 hall atmosphere', () => {
  it('every room has its own mood, values stay in readable ranges', () => {
    for (const room of ROOMS) {
      const m = ROOM_MOODS[room.id];
      expect(m, room.id).toBeTruthy();
      expect(m.label.length).toBeGreaterThan(3);
      for (const c of [m.sky, m.ground, m.ambient, m.accent, m.dust])
        for (const v of c) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      expect(m.hemiI).toBeGreaterThanOrEqual(.4); expect(m.hemiI).toBeLessThanOrEqual(1.1);
      expect(m.ambI).toBeGreaterThanOrEqual(.15); expect(m.ambI).toBeLessThanOrEqual(.45);
      expect(m.accentI).toBeGreaterThan(0); expect(m.accentI).toBeLessThanOrEqual(40);
      expect(m.exposure).toBeGreaterThanOrEqual(.95); expect(m.exposure).toBeLessThanOrEqual(1.25);
      expect(m.dustRate).toBeGreaterThan(0); expect(m.dustRate).toBeLessThanOrEqual(1);
    }
    // Moods actually differ: VIP is the darkest, boutique/entrance brightest.
    expect(ROOM_MOODS.vip.exposure).toBeLessThan(ROOM_MOODS.entrance.exposure);
    expect(ROOM_MOODS.vip.hemiI).toBeLessThan(ROOM_MOODS.boutique.hemiI);
    expect(new Set(Object.values(ROOM_MOODS).map(m => m.label)).size)
      .toBe(Object.keys(ROOM_MOODS).length);
    expect(moodForRoom('nope')).toBe(ROOM_MOODS.hall);
  });

  it('blend endpoints and midpoint are exact, k is clamped', () => {
    const a = ROOM_MOODS.entrance, b = ROOM_MOODS.vip;
    expect(blendMood(a, b, 0).exposure).toBeCloseTo(a.exposure);
    expect(blendMood(a, b, 1).exposure).toBeCloseTo(b.exposure);
    expect(blendMood(a, b, .5).exposure).toBeCloseTo((a.exposure + b.exposure) / 2);
    expect(blendMood(a, b, -3).hemiI).toBeCloseTo(a.hemiI);
    expect(blendMood(a, b, 7).hemiI).toBeCloseTo(b.hemiI);
    const mid = blendMood(a, b, .5);
    expect(mid.sky[0]).toBeCloseTo((a.sky[0] + b.sky[0]) / 2);
  });

  it('stepMood converges smoothly and never overshoots', () => {
    let cur = ROOM_MOODS.entrance;
    const target = ROOM_MOODS.vip;
    let prev = Math.abs(cur.exposure - target.exposure);
    for (let i = 0; i < 600; i++) { // 10 s at 60 fps
      cur = stepMood(cur, target, 1 / 60);
      const d = Math.abs(cur.exposure - target.exposure);
      expect(d).toBeLessThanOrEqual(prev + 1e-12);
      expect(cur.exposure).toBeGreaterThanOrEqual(target.exposure - 1e-9);
      prev = d;
    }
    expect(cur.exposure).toBeCloseTo(target.exposure, 3);
    expect(cur.accentI).toBeCloseTo(target.accentI, 1);
    // A huge dt (tab was hidden) lands on the target, not beyond it.
    const jumped = stepMood(ROOM_MOODS.entrance, target, 60);
    expect(jumped.exposure).toBeCloseTo(target.exposure, 6);
    expect(stepMood(cur, target, 0)).toBe(cur);
  });

  it('dust field is deterministic and inside the building', () => {
    const a = dustField(700), b = dustField(700);
    expect(a.length).toBe(2100);
    expect(Array.from(a)).toEqual(Array.from(b));
    for (let i = 0; i < 700; i++) {
      expect(a[i * 3]).toBeGreaterThanOrEqual(-35); expect(a[i * 3]).toBeLessThanOrEqual(35);
      expect(a[i * 3 + 1]).toBeGreaterThanOrEqual(.3); expect(a[i * 3 + 1]).toBeLessThanOrEqual(4.2);
      expect(a[i * 3 + 2]).toBeGreaterThanOrEqual(-31); expect(a[i * 3 + 2]).toBeLessThanOrEqual(31);
    }
    expect(Array.from(dustField(10, 1))).not.toEqual(Array.from(dustField(10, 2)));
  });

  it('dust drift is bounded, smooth and actually moves', () => {
    for (const i of [0, 1, 17, 350, 699]) {
      for (const t of [0, 3.3, 40, 500]) {
        const [dx, dy, dz] = dustDrift(i, t);
        expect(Math.abs(dx)).toBeLessThanOrEqual(.45);
        expect(Math.abs(dy)).toBeLessThanOrEqual(.28);
        expect(Math.abs(dz)).toBeLessThanOrEqual(.45);
      }
      const d0 = dustDrift(i, 0), d1 = dustDrift(i, 8);
      expect(Math.hypot(d1[0] - d0[0], d1[2] - d0[2])).toBeGreaterThan(.05);
      // No teleporting between frames.
      const f0 = dustDrift(i, 10), f1 = dustDrift(i, 10 + 1 / 60);
      expect(Math.hypot(f1[0] - f0[0], f1[1] - f0[1], f1[2] - f0[2])).toBeLessThan(.01);
    }
  });
});
