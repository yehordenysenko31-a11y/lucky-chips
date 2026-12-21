import { describe, expect, it } from 'vitest';
import {
  STANDING_PLAYERS, standingPoseAt, type StandingKind,
} from '../../client/src/world3d/players';
import { ROOMS, WORLD3D_OBJECTS } from '../../client/src/world3d/layout';

const KINDS: StandingKind[] = ['billiard-shooter', 'billiard-waiting', 'wheel-fan', 'wheel-pointer'];

describe('10.8 living casino standing players', () => {
  it('places labelled NPC players at the billiard tables and the wheel', () => {
    expect(STANDING_PLAYERS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(STANDING_PLAYERS.map(p => p.id)).size).toBe(STANDING_PLAYERS.length);
    // Two billiard shooters, two waiting opponents, two wheel fans.
    expect(STANDING_PLAYERS.filter(p => p.kind === 'billiard-shooter').length).toBe(2);
    expect(STANDING_PLAYERS.filter(p => p.kind === 'billiard-waiting').length).toBe(2);
    expect(STANDING_PLAYERS.filter(p => p.roomId === 'hall').length).toBe(2);
    for (const p of STANDING_PLAYERS) {
      // Clearly NPC — never presented as a real player.
      expect(p.name).toContain('NPC');
      expect(p.greet.length).toBeGreaterThanOrEqual(2);
      expect(p.ambient.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('every player is inside their room and faces their table / wheel', () => {
    for (const p of STANDING_PLAYERS) {
      const room = ROOMS.find(r => r.id === p.roomId);
      expect(room, p.id).toBeTruthy();
      expect(p.x).toBeGreaterThan(room!.x1 + 0.4);
      expect(p.x).toBeLessThan(room!.x2 - 0.4);
      expect(p.z).toBeGreaterThan(room!.z1 + 0.4);
      expect(p.z).toBeLessThan(room!.z2 - 0.4);
      // Facing vector points at the faced point.
      const dx = p.faceX - p.x, dz = p.faceZ - p.z;
      const d = Math.hypot(dx, dz);
      expect(Math.sin(p.ry) * dx / d + Math.cos(p.ry) * dz / d).toBeGreaterThan(0.99);
      expect(d).toBeGreaterThan(1.2);
      expect(d).toBeLessThan(3.2);
    }
  });

  it('billiard players stand clear of the cloth but within cue reach', () => {
    const tables = WORLD3D_OBJECTS.filter(o => o.model === 'billiard');
    expect(tables.length).toBe(3);
    for (const p of STANDING_PLAYERS.filter(q => q.roomId === 'billiard')) {
      // Distance to the nearest table rectangle (cloth 2.8 x 1.5).
      const dists = tables.map(tb => {
        const ox = Math.max(Math.abs(p.x - tb.x) - 1.4, 0);
        const oz = Math.max(Math.abs(p.z - tb.z) - 0.75, 0);
        return Math.hypot(ox, oz);
      });
      const nearest = Math.min(...dists);
      // Not standing inside the table, not too far for the cue to reach.
      expect(nearest, p.id).toBeGreaterThan(0.55);
      expect(nearest, p.id).toBeLessThan(1.35);
    }
    // Wheel fans stand in front of the wheel, clear of its collider.
    const wheel = WORLD3D_OBJECTS.find(o => o.id === 'wheel-1')!;
    for (const p of STANDING_PLAYERS.filter(q => q.roomId === 'hall')) {
      expect(Math.hypot(p.x - wheel.x, p.z - wheel.z)).toBeGreaterThan(1.9);
      expect(Math.hypot(p.x - wheel.x, p.z - wheel.z)).toBeLessThan(3.1);
    }
    // Nobody overlaps anybody else.
    for (let i = 0; i < STANDING_PLAYERS.length; i++)
      for (let j = i + 1; j < STANDING_PLAYERS.length; j++) {
        const a = STANDING_PLAYERS[i], b = STANDING_PLAYERS[j];
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.9);
      }
  });

  it('poses stay in anatomical bounds over a full cycle', () => {
    for (const kind of KINDS) {
      for (let t = 0; t < 30; t += 0.13) {
        const pose = standingPoseAt(kind, 71, t);
        for (const v of Object.values(pose)) expect(Number.isFinite(v)).toBe(true);
        expect(pose.lean).toBeGreaterThanOrEqual(-0.15);
        expect(pose.lean).toBeLessThanOrEqual(0.75);
        expect(Math.abs(pose.headYaw)).toBeLessThanOrEqual(0.6);
        expect(pose.armL).toBeGreaterThanOrEqual(-2.6);
        expect(pose.armR).toBeLessThanOrEqual(0.3);
        expect(pose.cueUpright).toBeGreaterThanOrEqual(0);
        expect(pose.cueUpright).toBeLessThanOrEqual(1);
      }
    }
  });

  it('the shooter really bends, strokes and strikes; gestures move', () => {
    const seed = 71;
    let maxLean = 0, minLean = 1, maxSlide = -1, minSlide = 1, uprightSeen = false, levelSeen = false;
    for (let t = 0; t < 18; t += 0.05) {
      const pose = standingPoseAt('billiard-shooter', seed, t);
      maxLean = Math.max(maxLean, pose.lean);
      minLean = Math.min(minLean, pose.lean);
      maxSlide = Math.max(maxSlide, pose.cueSlide);
      minSlide = Math.min(minSlide, pose.cueSlide);
      if (pose.cueUpright > 0.9) uprightSeen = true;
      if (pose.cueUpright < 0.1) levelSeen = true;
    }
    // Deep stance while aiming, upright between shots, cue pumps and strikes.
    expect(maxLean).toBeGreaterThan(0.45);
    expect(minLean).toBeLessThan(0.15);
    expect(maxSlide - minSlide).toBeGreaterThan(0.15);
    expect(uprightSeen && levelSeen).toBe(true);
    // Waiting player keeps the cue upright and chalks (left arm rises).
    let chalkArm = 0;
    for (let t = 0; t < 16; t += 0.05) {
      const pose = standingPoseAt('billiard-waiting', 72, t);
      expect(pose.cueUpright).toBe(1);
      chalkArm = Math.min(chalkArm, pose.armL);
    }
    expect(chalkArm).toBeLessThan(-0.8);
    // Fan applauds (both arms forward), pointer raises an arm high.
    let clap = 0, point = 0;
    for (let t = 0; t < 14; t += 0.05) {
      clap = Math.min(clap, standingPoseAt('wheel-fan', 81, t).armL);
      point = Math.min(point, standingPoseAt('wheel-pointer', 82, t).armR);
    }
    expect(clap).toBeLessThan(-0.8);
    expect(point).toBeLessThan(-1.8);
  });

  it('pose maths is deterministic', () => {
    for (const kind of KINDS) {
      expect(standingPoseAt(kind, 73, 4.2)).toEqual(standingPoseAt(kind, 73, 4.2));
      expect(standingPoseAt(kind, 73, 4.2)).not.toEqual(standingPoseAt(kind, 74, 4.2));
    }
  });
});
