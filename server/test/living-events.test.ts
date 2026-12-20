import { describe, expect, it } from 'vitest';
import {
  CASINO_EVENTS, EVENT_DURATION_MS, eventAt, formatCountdown,
} from '../../client/src/world3d/events';
import { ROOMS } from '../../client/src/world3d/layout';

describe('10.8 living casino events', () => {
  it('every event sits inside its named room', () => {
    for (const ev of CASINO_EVENTS) {
      const room = ROOMS.find(r => r.id === ev.roomId);
      expect(room, ev.id).toBeTruthy();
      expect(ev.x).toBeGreaterThanOrEqual(room!.x1);
      expect(ev.x).toBeLessThanOrEqual(room!.x2);
      expect(ev.z).toBeGreaterThanOrEqual(room!.z1);
      expect(ev.z).toBeLessThanOrEqual(room!.z2);
      expect(ev.goX).toBeGreaterThanOrEqual(room!.x1);
      expect(ev.goX).toBeLessThanOrEqual(room!.x2);
      expect(ev.goZ).toBeGreaterThanOrEqual(room!.z1);
      expect(ev.goZ).toBeLessThanOrEqual(room!.z2);
      expect(ev.npcLines.length).toBeGreaterThanOrEqual(2);
    }
    expect(new Set(CASINO_EVENTS.map(e => e.id)).size).toBe(CASINO_EVENTS.length);
  });

  it('rotates deterministically every three minutes and wraps around', () => {
    const t0 = EVENT_DURATION_MS * 1000;
    expect(eventAt(t0).event.id).toBe(CASINO_EVENTS[1000 % CASINO_EVENTS.length].id);
    expect(eventAt(t0 + EVENT_DURATION_MS - 1).event.id).toBe(eventAt(t0).event.id);
    expect(eventAt(t0 + EVENT_DURATION_MS).event.id).toBe(eventAt(t0).next.id);
    const cycle = CASINO_EVENTS.map((_, i) => eventAt(t0 + i * EVENT_DURATION_MS).event.id);
    expect(new Set(cycle).size).toBe(CASINO_EVENTS.length);
    expect(eventAt(t0 + CASINO_EVENTS.length * EVENT_DURATION_MS).event.id)
      .toBe(eventAt(t0).event.id);
  });

  it('reports remaining time and progress inside the slot', () => {
    const t0 = EVENT_DURATION_MS * 42;
    const start = eventAt(t0);
    expect(start.remainingMs).toBe(EVENT_DURATION_MS);
    expect(start.progress).toBe(0);
    const mid = eventAt(t0 + EVENT_DURATION_MS / 2);
    expect(mid.remainingMs).toBe(EVENT_DURATION_MS / 2);
    expect(mid.progress).toBeCloseTo(0.5);
    expect(mid.slot).toBe(start.slot);
    expect(eventAt(t0 + EVENT_DURATION_MS).slot).toBe(start.slot + 1);
  });

  it('formats the countdown as m:ss', () => {
    expect(formatCountdown(EVENT_DURATION_MS)).toBe('3:00');
    expect(formatCountdown(61_000)).toBe('1:01');
    expect(formatCountdown(900)).toBe('0:01');
    expect(formatCountdown(0)).toBe('0:00');
  });
});
