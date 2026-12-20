import { describe, expect, it } from 'vitest';
import {
  SEATED_GUESTS, seatedPoseAt, tableSeat, type SeatedKind,
} from '../../client/src/world3d/seated';
import { ROOMS, WORLD3D_OBJECTS } from '../../client/src/world3d/layout';

describe('10.8 living casino seated guests', () => {
  it('seats a labelled NPC guest in every gaming room and the bar', () => {
    expect(SEATED_GUESTS.length).toBeGreaterThanOrEqual(14);
    expect(new Set(SEATED_GUESTS.map(g => g.id)).size).toBe(SEATED_GUESTS.length);
    for (const roomId of ['poker', 'card', 'main', 'slots', 'vip', 'bar']) {
      expect(SEATED_GUESTS.some(g => g.roomId === roomId), roomId).toBe(true);
    }
    for (const g of SEATED_GUESTS) {
      // Clearly NPC — never presented as a real player.
      expect(g.name).toContain('NPC');
      expect(g.greet.length).toBeGreaterThanOrEqual(2);
      expect(g.ambient.length).toBeGreaterThanOrEqual(2);
      expect(g.seatDrop).toBeGreaterThan(0.15);
      expect(g.seatDrop).toBeLessThan(0.5);
    }
  });

  it('every seat is inside its room and faces its table / machine / bar', () => {
    for (const g of SEATED_GUESTS) {
      const room = ROOMS.find(r => r.id === g.roomId);
      expect(room, g.id).toBeTruthy();
      expect(g.x).toBeGreaterThan(room!.x1 + 0.4);
      expect(g.x).toBeLessThan(room!.x2 - 0.4);
      expect(g.z).toBeGreaterThan(room!.z1 + 0.4);
      expect(g.z).toBeLessThan(room!.z2 - 0.4);
      // Facing vector points at the thing they play at.
      const dx = g.faceX - g.x, dz = g.faceZ - g.z;
      const dist = Math.hypot(dx, dz);
      expect(dist, g.id).toBeGreaterThan(0.7);
      expect(dist, g.id).toBeLessThan(2.6);
      const dot = (Math.sin(g.ry) * dx + Math.cos(g.ry) * dz) / dist;
      expect(dot, g.id).toBeGreaterThan(0.98);
    }
  });

  it('guests do not sit on top of each other or inside a table', () => {
    for (let i = 0; i < SEATED_GUESTS.length; i++) {
      for (let j = i + 1; j < SEATED_GUESTS.length; j++) {
        const a = SEATED_GUESTS[i], b = SEATED_GUESTS[j];
        expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id}/${b.id}`)
          .toBeGreaterThan(0.9);
      }
    }
    // Seat is outside the collision box core of the object they face.
    for (const g of SEATED_GUESTS) {
      const obj = WORLD3D_OBJECTS.find(o =>
        Math.abs(o.x - g.faceX) < 0.01 && Math.abs(o.z - g.faceZ) < 0.01);
      if (!obj) continue; // bar counter face point is offset from centre
      const insideCore = Math.abs(g.x - obj.x) < obj.collide[0] / 2 - 0.35
        && Math.abs(g.z - obj.z) < obj.collide[1] / 2 - 0.35;
      expect(insideCore, g.id).toBe(false);
    }
  });

  it('table seats match the chair ring World3D places', () => {
    const s = tableSeat(-6, -3.5, 0, 6, 2.1, 1.5);
    expect(s.x).toBeCloseTo(-6 + Math.cos(0.26) * 2.1);
    expect(s.z).toBeCloseTo(-3.5 + Math.sin(0.26) * 1.5);
    const poker = SEATED_GUESTS.filter(g => g.id.startsWith('poker-'));
    expect(poker.length).toBe(4);
    for (const g of poker) expect(g.chair).toBe('existing');
  });

  it('seated pose stays in anatomical bounds and actually gestures', () => {
    const kinds: SeatedKind[] = ['cards', 'roulette', 'slots', 'bar'];
    for (const kind of kinds) {
      let minArmR = Infinity, maxArmR = -Infinity, maxLean = 0;
      for (let t = 0; t < 30; t += 0.1) {
        const p = seatedPoseAt(kind, 11, t);
        expect(p.lean).toBeGreaterThanOrEqual(0);
        expect(p.lean).toBeLessThanOrEqual(0.4);
        expect(Math.abs(p.headYaw)).toBeLessThanOrEqual(0.6);
        for (const v of [p.armL, p.armR, p.elbowL, p.elbowR]) {
          expect(v).toBeGreaterThanOrEqual(-1.6);
          expect(v).toBeLessThanOrEqual(0.2);
        }
        expect(p.bounce).toBeGreaterThanOrEqual(0);
        expect(p.bounce).toBeLessThan(0.02);
        minArmR = Math.min(minArmR, p.armR);
        maxArmR = Math.max(maxArmR, p.armR);
        maxLean = Math.max(maxLean, p.lean);
      }
      // The right arm really moves through its gesture, not a frozen pose.
      expect(maxArmR - minArmR, kind).toBeGreaterThan(0.25);
      expect(maxLean, kind).toBeGreaterThan(0.05);
      // Deterministic: same inputs, same pose.
      expect(seatedPoseAt(kind, 11, 3.3)).toEqual(seatedPoseAt(kind, 11, 3.3));
    }
  });
});
