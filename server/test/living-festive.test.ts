import { describe, expect, it } from 'vitest';
import {
  isFestiveSeason, withFestiveLines, TREE_POS, TREE_GO, TREE_RADIUS,
  GARLAND_SPANS, garlandBulbs, snowFlake, SNOW_AREA,
  FESTIVE_GREET_LINES, FESTIVE_AMBIENT_LINES,
} from '../../client/src/world3d/festive';
import { CASINO_EVENTS, EVENT_DURATION_MS, eventAt, TREE_LIGHTING_EVENT }
  from '../../client/src/world3d/events';
import { ROOMS } from '../../client/src/world3d/layout';

const local = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

describe('10.8 festive season', () => {
  it('decor is on 15 Dec – 10 Jan and off the rest of the year', () => {
    expect(isFestiveSeason(local(2026, 12, 14))).toBe(false);
    expect(isFestiveSeason(local(2026, 12, 15))).toBe(true);
    expect(isFestiveSeason(local(2026, 12, 25))).toBe(true);
    expect(isFestiveSeason(local(2026, 12, 31))).toBe(true);
    expect(isFestiveSeason(local(2027, 1, 1))).toBe(true);
    expect(isFestiveSeason(local(2027, 1, 10))).toBe(true);
    expect(isFestiveSeason(local(2027, 1, 11))).toBe(false);
    expect(isFestiveSeason(local(2026, 6, 21))).toBe(false);
    expect(isFestiveSeason(local(2026, 11, 30))).toBe(false);
  });

  it('tree stands in the hall by the fountain, clear of the NPC loops', () => {
    const hall = ROOMS.find(r => r.id === 'hall')!;
    expect(TREE_POS.x).toBeGreaterThan(hall.x1 + TREE_RADIUS);
    expect(TREE_POS.x).toBeLessThan(hall.x2 - TREE_RADIUS);
    expect(TREE_POS.z).toBeGreaterThan(hall.z1 + TREE_RADIUS);
    expect(TREE_POS.z).toBeLessThan(hall.z2 - TREE_RADIUS);
    // fountain basin radius 2.5 at (0,10) — tree does not intersect it
    expect(Math.hypot(TREE_POS.x, TREE_POS.z - 10)).toBeGreaterThan(2.5 + TREE_RADIUS);
    // walking loops run at x = ±6 and z = 6/14.5 around the fountain
    expect(TREE_POS.x - TREE_RADIUS).toBeGreaterThan(6);
    expect(TREE_GO.x).toBeGreaterThan(hall.x1);
    expect(TREE_GO.x).toBeLessThan(hall.x2);
    expect(Math.hypot(TREE_GO.x - TREE_POS.x, TREE_GO.z - TREE_POS.z))
      .toBeGreaterThan(TREE_RADIUS + .6);
  });

  it('tree lighting replaces the fountain slot, cycle unchanged', () => {
    const t0 = EVENT_DURATION_MS * 1000;
    const plain = CASINO_EVENTS.map((_, i) => eventAt(t0 + i * EVENT_DURATION_MS).event.id);
    const fest = CASINO_EVENTS.map((_, i) => eventAt(t0 + i * EVENT_DURATION_MS, true).event.id);
    expect(fest).toEqual(plain.map(id => (id === 'fountain-show' ? 'tree-lighting' : id)));
    expect(new Set(fest).size).toBe(CASINO_EVENTS.length);
    // remaining time / slot identical with and without the season
    const a = eventAt(t0 + 12345), b = eventAt(t0 + 12345, true);
    expect(b.slot).toBe(a.slot);
    expect(b.remainingMs).toBe(a.remainingMs);
    expect(TREE_LIGHTING_EVENT.roomId).toBe('hall');
    expect(TREE_LIGHTING_EVENT.npcLines.length).toBeGreaterThanOrEqual(2);
  });

  it('garland bulbs sag between endpoints and stay inside the building', () => {
    expect(GARLAND_SPANS.length).toBeGreaterThanOrEqual(6);
    for (const span of GARLAND_SPANS) {
      const bulbs = garlandBulbs(span);
      expect(bulbs.length).toBeGreaterThan(4);
      for (const b of bulbs) {
        expect(b.x).toBeGreaterThanOrEqual(-12);
        expect(b.x).toBeLessThanOrEqual(12);
        expect(b.z).toBeGreaterThanOrEqual(2);
        expect(b.z).toBeLessThanOrEqual(32);
        expect(b.y).toBeLessThanOrEqual(Math.max(span.ay, span.by));
        expect(b.y).toBeGreaterThan(Math.max(span.ay, span.by) - span.sag - .01);
        expect(b.y).toBeGreaterThan(3); // above heads, below the ceiling line
      }
      // middle bulb sags the most
      const mid = bulbs[Math.floor(bulbs.length / 2)];
      expect(mid.y).toBeLessThan(bulbs[0].y);
      expect(garlandBulbs(span)).toEqual(bulbs); // deterministic
    }
  });

  it('snowflakes fall inside the entrance/hall volume and wrap', () => {
    for (let i = 0; i < 200; i++) {
      for (const t of [0, 3.7, 41.2, 600]) {
        const [x, y, z] = snowFlake(i, t);
        expect(x).toBeGreaterThanOrEqual(SNOW_AREA.x1 - .25);
        expect(x).toBeLessThanOrEqual(SNOW_AREA.x2 + .25);
        expect(z).toBeGreaterThanOrEqual(SNOW_AREA.z1 - .15);
        expect(z).toBeLessThanOrEqual(SNOW_AREA.z2 + .15);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(SNOW_AREA.top);
      }
      // a flake is lower a second later, unless it wrapped to the top
      const y0 = snowFlake(i, 10)[1], y1 = snowFlake(i, 11)[1];
      expect(y1 < y0 || y1 > SNOW_AREA.top - .7).toBe(true);
      expect(snowFlake(i, 5)).toEqual(snowFlake(i, 5)); // deterministic
    }
  });

  it('festive lines are appended only in season, originals first', () => {
    const def = { greet: ['Привет'], ambient: ['Тихо'] };
    expect(withFestiveLines(def, false)).toBe(def);
    const fest = withFestiveLines(def, true);
    expect(fest.greet[0]).toBe('Привет');
    expect(fest.greet).toContain(FESTIVE_GREET_LINES[0]);
    expect(fest.ambient).toContain(FESTIVE_AMBIENT_LINES[0]);
    expect(def.greet).toEqual(['Привет']); // input untouched
  });
});
