import { describe, expect, it } from 'vitest';
import {
  ROOM_SOUNDSCAPES, soundscapeForRoom, blendSoundscape,
  chooseAmbientEvent, nextEventDelay,
} from '../../client/src/world3d/soundscape';
import { ROOMS } from '../../client/src/world3d/layout';

describe('10.8 hall soundscapes', () => {
  it('every room has its own soundscape, levels stay quiet and sane', () => {
    for (const room of ROOMS) {
      const p = ROOM_SOUNDSCAPES[room.id];
      expect(p, room.id).toBeTruthy();
      expect(p.label.length).toBeGreaterThan(3);
      for (const v of [p.crowd, p.roomTone, p.fountain]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(p.brightness).toBeGreaterThanOrEqual(300);
      expect(p.brightness).toBeLessThanOrEqual(900);
      expect(p.eventEvery[0]).toBeGreaterThanOrEqual(3);
      expect(p.eventEvery[1]).toBeGreaterThan(p.eventEvery[0]);
      expect(p.eventEvery[1]).toBeLessThanOrEqual(25);
      const weights = Object.values(p.weights);
      expect(weights.length).toBeGreaterThan(0);
      for (const w of weights) expect(w).toBeGreaterThan(0);
    }
    expect(new Set(Object.values(ROOM_SOUNDSCAPES).map(p => p.label)).size)
      .toBe(Object.keys(ROOM_SOUNDSCAPES).length);
    expect(soundscapeForRoom('nope')).toBe(ROOM_SOUNDSCAPES.hall);
  });

  it('rooms actually sound different: fountain only in the hall, VIP quietest', () => {
    expect(ROOM_SOUNDSCAPES.hall.fountain).toBeGreaterThan(.8);
    for (const id of ['main', 'slots', 'poker', 'card', 'billiard', 'bar', 'vip'])
      expect(ROOM_SOUNDSCAPES[id].fountain, id).toBe(0);
    const crowds = Object.entries(ROOM_SOUNDSCAPES).map(([id, p]) => [id, p.crowd] as const);
    expect(crowds.sort((a, b) => a[1] - b[1])[0][0]).toBe('vip');
    expect(ROOM_SOUNDSCAPES.main.crowd).toBeGreaterThan(ROOM_SOUNDSCAPES.poker.crowd);
    // Signature sounds dominate their rooms.
    expect(ROOM_SOUNDSCAPES.slots.weights.slots).toBeGreaterThan(ROOM_SOUNDSCAPES.slots.weights.chips!);
    expect(ROOM_SOUNDSCAPES.billiard.weights.billiard).toBeGreaterThan(3);
    expect(ROOM_SOUNDSCAPES.bar.weights.glass).toBeGreaterThan(ROOM_SOUNDSCAPES.bar.weights.voice!);
    expect(ROOM_SOUNDSCAPES.vip.eventEvery[0]).toBeGreaterThan(ROOM_SOUNDSCAPES.main.eventEvery[0]);
  });

  it('blend endpoints/midpoint are exact, k is clamped, weights merge', () => {
    const a = ROOM_SOUNDSCAPES.hall, b = ROOM_SOUNDSCAPES.vip;
    expect(blendSoundscape(a, b, 0).crowd).toBeCloseTo(a.crowd);
    expect(blendSoundscape(a, b, 1).crowd).toBeCloseTo(b.crowd);
    expect(blendSoundscape(a, b, .5).fountain).toBeCloseTo((a.fountain + b.fountain) / 2);
    expect(blendSoundscape(a, b, -2).brightness).toBeCloseTo(a.brightness);
    expect(blendSoundscape(a, b, 5).brightness).toBeCloseTo(b.brightness);
    const mid = blendSoundscape(a, b, .5);
    expect(mid.weights.wheel).toBeCloseTo((a.weights.wheel ?? 0) / 2);
    expect(mid.weights.chips).toBeCloseTo(((a.weights.chips ?? 0) + (b.weights.chips ?? 0)) / 2);
    expect(mid.eventEvery[0]).toBeCloseTo((a.eventEvery[0] + b.eventEvery[0]) / 2);
  });

  it('weighted event choice covers every kind and respects the weights', () => {
    for (const room of ROOMS) {
      const p = ROOM_SOUNDSCAPES[room.id];
      const seen = new Set<string>();
      for (let i = 0; i < 2000; i++) {
        const kind = chooseAmbientEvent(p, i / 2000);
        expect(kind).toBeTruthy();
        seen.add(kind!);
      }
      expect(seen.size, room.id).toBe(Object.keys(p.weights).length);
    }
    // Slots chime is the most frequent event in the slots hall.
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i++) {
      const k = chooseAmbientEvent(ROOM_SOUNDSCAPES.slots, i / 4000)!;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    expect(counts.get('slots')).toBeGreaterThan(counts.get('chips')!);
    expect(chooseAmbientEvent({ ...ROOM_SOUNDSCAPES.hall, weights: {} }, .5)).toBeNull();
    expect(chooseAmbientEvent(ROOM_SOUNDSCAPES.hall, -1)).toBeTruthy();
    expect(chooseAmbientEvent(ROOM_SOUNDSCAPES.hall, 2)).toBeTruthy();
  });

  it('event delay stays inside the room range and clamps the roll', () => {
    for (const room of ROOMS) {
      const p = ROOM_SOUNDSCAPES[room.id];
      expect(nextEventDelay(p, 0)).toBeCloseTo(p.eventEvery[0]);
      expect(nextEventDelay(p, 1)).toBeCloseTo(p.eventEvery[1]);
      expect(nextEventDelay(p, -3)).toBeCloseTo(p.eventEvery[0]);
      expect(nextEventDelay(p, 9)).toBeCloseTo(p.eventEvery[1]);
      expect(nextEventDelay(p, .5)).toBeGreaterThan(p.eventEvery[0]);
      expect(nextEventDelay(p, .5)).toBeLessThan(p.eventEvery[1]);
    }
  });
});
