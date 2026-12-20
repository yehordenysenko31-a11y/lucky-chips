import { describe, expect, it } from 'vitest';
import {
  createLivingState, stepLiving, type LivingDef,
} from '../../client/src/world3d/living';

const walker: LivingDef = {
  x: 0, z: 0, ry: 0,
  route: [
    { x: 0, z: 0, lookX: 0, lookZ: 5 },
    { x: 6, z: 0, lookX: 6, lookZ: 5 },
    { x: 6, z: 6 },
  ],
  greet: ['Добрый вечер!', 'Рады видеть вас.'],
  ambient: ['Какая люстра…'],
  speed: 1.5,
};

const run = (s: ReturnType<typeof createLivingState>, seconds: number,
  player: { x: number; z: number } | null = null) => {
  for (let t = 0; t < seconds; t += 0.1) stepLiving(s, 0.1, player);
  return s;
};

describe('10.8 living NPC brain', () => {
  it('walker leaves the first waypoint, walks the loop and pauses', () => {
    const s = createLivingState(walker, 1);
    let maxDist = 0;
    for (let t = 0; t < 30; t += 0.1) {
      stepLiving(s, 0.1, null);
      maxDist = Math.max(maxDist, Math.hypot(s.x, s.z));
    }
    // In 30 s it must have covered real ground and visited waypoint 2.
    expect(maxDist).toBeGreaterThan(3);
    expect(s.pauseCount).toBeGreaterThanOrEqual(2);
  });

  it('walker never teleports: movement is bounded by speed', () => {
    const s = createLivingState(walker, 2);
    let px = s.x, pz = s.z;
    for (let t = 0; t < 60; t += 0.1) {
      stepLiving(s, 0.1, null);
      expect(Math.hypot(s.x - px, s.z - pz)).toBeLessThanOrEqual(1.5 * 0.1 + 1e-9);
      px = s.x; pz = s.z;
    }
  });

  it('greets a nearby player once, faces them, then resumes', () => {
    const s = createLivingState(walker, 3);
    run(s, 1, { x: 1, z: 1 });
    expect(s.mode).toBe('greet');
    expect(s.bubble).toBe('Добрый вечер!');
    expect(s.heading).toBeCloseTo(Math.atan2(1, 1), 5);
    // Cooldown: standing next to the NPC does not re-trigger greetings.
    run(s, 20, { x: s.x + 1, z: s.z + 1 });
    expect(s.greetIdx).toBe(1);
    // After the cooldown a new greeting cycles to the next line.
    run(s, 40, { x: s.x + 1, z: s.z });
    expect(s.greetIdx).toBeGreaterThanOrEqual(2);
  });

  it('post NPC stays put, watches the player, scans when alone', () => {
    const post: LivingDef = {
      x: 3, z: 29.5, ry: Math.PI,
      greet: ['Добрый вечер.'], ambient: [],
    };
    const s = createLivingState(post, 4);
    run(s, 5, { x: 3, z: 25 });
    expect(s.x).toBe(3); expect(s.z).toBe(29.5);
    expect(s.moving).toBe(false);
    // Player to the north (-z): heading points that way.
    expect(Math.abs(Math.abs(s.heading) - Math.PI)).toBeLessThan(0.01);
    const alone = createLivingState(post, 4);
    run(alone, 5, null);
    expect(Math.abs(alone.heading - Math.PI)).toBeLessThanOrEqual(0.36);
    expect(alone.bubble).toBeNull();
  });

  it('ambient lines appear during pauses without a player', () => {
    const s = createLivingState(walker, 5);
    let sawBubble = false;
    for (let t = 0; t < 90; t += 0.1) {
      stepLiving(s, 0.1, null);
      if (s.bubble === 'Какая люстра…') sawBubble = true;
    }
    expect(sawBubble).toBe(true);
    expect(s.greetIdx).toBe(0);
  });

  it('is deterministic for the same seed', () => {
    const a = run(createLivingState(walker, 7), 45);
    const b = run(createLivingState(walker, 7), 45);
    expect([a.x, a.z, a.mode, a.wp]).toEqual([b.x, b.z, b.mode, b.wp]);
  });
});
