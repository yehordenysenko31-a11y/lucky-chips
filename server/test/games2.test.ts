import { describe, it, expect } from 'vitest';
import {
  hiloProbabilities, hiloStep,
  KENO_DRAW, KENO_TABLES, kenoExactRtp, kenoProbabilities, kenoPayout, drawKeno,
  SCRATCH_TICKETS, generateScratch, scratchExactRtp,
  WHEEL_SEGMENTS, wheelExpectedValue, spinWheel,
  type KenoRisk,
} from '../src/games2.js';

// deterministic rng for simulations
function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('hi-lo', () => {
  it('probabilities sum to 1 and multipliers give EV 0.97', () => {
    for (const current of [2, 5, 8, 11, 14]) {
      for (const seen of [[current], [current, 3, 3, 14], [2, 2, 2, 2, current, 9, 9]]) {
        if (seen.filter(r => r === current).length > 4) continue;
        const p = hiloProbabilities(current, seen);
        expect(p.higher + p.lower + p.tie).toBeCloseTo(1, 10);
        if (p.higher > 0) expect(p.higher * p.multHigher).toBeCloseTo(0.97, 3);
        if (p.lower > 0) expect(p.lower * p.multLower).toBeCloseTo(0.97, 3);
      }
    }
  });
  it('ace high, ties lose', () => {
    expect(hiloStep(13, 14, 'higher')).toBe(true);
    expect(hiloStep(14, 13, 'higher')).toBe(false);
    expect(hiloStep(8, 8, 'higher')).toBe(false);
    expect(hiloStep(8, 8, 'lower')).toBe(false);
    const p = hiloProbabilities(14, [14]);
    expect(p.higher).toBe(0);
    expect(p.multHigher).toBe(0);
  });
});

describe('keno', () => {
  it('draw is exactly 5 unique numbers 1..80 (5.0 format)', () => {
    expect(KENO_DRAW).toBe(5);
    for (let i = 0; i < 200; i++) {
      const d = drawKeno();
      expect(d).toHaveLength(5);
      expect(new Set(d).size).toBe(5);
      expect(Math.min(...d)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...d)).toBeLessThanOrEqual(80);
    }
  });
  it('probabilities sum to 1', () => {
    for (let picks = 1; picks <= 5; picks++) {
      const sum = kenoProbabilities(picks).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 10);
    }
  });
  it('all 15 tables (picks 1..5) have exact RTP 95-97% and monotonic payouts', () => {
    for (const risk of ['low', 'med', 'high'] as KenoRisk[]) {
      for (let picks = 1; picks <= 5; picks++) {
        const rtp = kenoExactRtp(risk, picks);
        expect(rtp, `${risk}/${picks}`).toBeGreaterThanOrEqual(0.95);
        expect(rtp, `${risk}/${picks}`).toBeLessThanOrEqual(0.97);
        const table = KENO_TABLES[risk][picks];
        expect(table).toHaveLength(picks + 1);
        for (let k = 1; k < table.length; k++) {
          expect(table[k]).toBeGreaterThanOrEqual(table[k - 1]);
        }
        expect(kenoPayout(risk, picks, picks)).toBe(table[picks]);
      }
    }
  });
  it('higher risk pays less often but more at the top', () => {
    const payFreq = (risk: KenoRisk, picks: number) =>
      kenoProbabilities(picks).reduce((s, p, k) => s + (KENO_TABLES[risk][picks][k] > 0 ? p : 0), 0);
    expect(payFreq('low', 5)).toBeGreaterThan(payFreq('med', 5));
    expect(payFreq('med', 5)).toBeGreaterThanOrEqual(payFreq('high', 5));
    expect(KENO_TABLES.high[5][5]).toBeGreaterThan(KENO_TABLES.low[5][5]);
    expect(KENO_TABLES.low[6]).toBeUndefined();
  });
});

describe('scratch tickets', () => {
  it('6 tickets with spec prices, exactly 8 cells, exact RTP 95-97%', () => {
    expect(SCRATCH_TICKETS.map(t => t.price)).toEqual([50, 100, 250, 500, 1000, 2500]);
    for (const t of SCRATCH_TICKETS) {
      const rtp = scratchExactRtp(t.id);
      expect(rtp, t.id).toBeGreaterThanOrEqual(0.95);
      expect(rtp, t.id).toBeLessThanOrEqual(0.97);
      const r = generateScratch(t.id);
      expect(r.cells).toHaveLength(8);
    }
  });
  it('displayed symbols match payout exactly; prize symbols never look like pearls/XP cells', () => {
    for (const t of SCRATCH_TICKETS) {
      // 💎/⭐ are the client icons for pearls/XP filler cells — a prize
      // symbol must never reuse them (3 pearls cells looked like a prize)
      for (const p of t.prizes) expect(['💎', '⭐']).not.toContain(p.symbol);
      expect(scratchExactRtp(t.id)).toBeCloseTo(0.96, 10);
      const rng = mulberry(999 + t.price);
      const prizeSymbols = t.prizes.map(p => p.symbol);
      for (let i = 0; i < 5000; i++) {
        const r = generateScratch(t.id, rng);
        const counts = new Map<string, number>();
        for (const c of r.cells) {
          if (c.type === 'symbol') counts.set(String(c.value), (counts.get(String(c.value)) ?? 0) + 1);
          if (c.type === 'pearls' || c.type === 'xp')
            expect(prizeSymbols).not.toContain(String(c.value));
        }
        const triple = [...counts.entries()].find(([, n]) => n >= 3);
        if (!triple) {
          expect(r.payoutChips).toBe(0);
        } else {
          expect(triple[1]).toBe(3);
          const prize = t.prizes.find(p => p.symbol === triple[0]);
          expect(prize, `${t.id} ${triple[0]}`).toBeTruthy();
          expect(r.payoutChips).toBe(Math.round(t.price * prize!.mult));
        }
        expect(r.payoutPearls).toBe(r.cells.filter(c => c.type === 'pearls').length);
      }
    }
  }, 30000);
  it('simulation 200k per ticket: RTP 90-99%, payout matches 3-of-a-kind', () => {
    for (const t of SCRATCH_TICKETS) {
      const rng = mulberry(12345 + t.price);
      let paid = 0;
      const N = 200_000;
      for (let i = 0; i < N; i++) {
        const r = generateScratch(t.id, rng);
        paid += r.payoutChips;
        if (i < 1000) {
          // chips only from exactly 3 identical prize symbols (+ optional x2)
          const counts = new Map<string, number>();
          for (const c of r.cells) {
            if (c.type === 'symbol') counts.set(String(c.value), (counts.get(String(c.value)) ?? 0) + 1);
          }
          const triples = [...counts.values()].filter(n => n >= 3);
          expect(triples.length).toBeLessThanOrEqual(1);
          if (r.payoutChips === 0) expect(triples).toHaveLength(0);
          else expect(triples).toHaveLength(1);
        }
      }
      const rtp = paid / (N * t.price);
      expect(rtp, `${t.id} sim rtp ${rtp}`).toBeGreaterThan(0.90);
      expect(rtp, `${t.id} sim rtp ${rtp}`).toBeLessThan(0.99);
    }
  }, 30000);
});

describe('wheel of fortune', () => {
  it('18 segments, probabilities sum to 100%', () => {
    expect(WHEEL_SEGMENTS).toHaveLength(18);
    const sum = WHEEL_SEGMENTS.reduce((s, x) => s + x.probability, 0);
    expect(sum).toBeCloseTo(1, 10);
  });
  it('expected value per spin', () => {
    const ev = wheelExpectedValue();
    expect(ev.chips).toBeCloseTo(328, 6);
    expect(ev.pearls).toBeCloseTo(0.18, 6);
  });
  it('spin distribution roughly follows probabilities', () => {
    const rng = mulberry(777);
    const counts = new Array(WHEEL_SEGMENTS.length).fill(0);
    const N = 200_000;
    for (let i = 0; i < N; i++) counts[spinWheel(rng)]++;
    WHEEL_SEGMENTS.forEach((s, i) => {
      expect(Math.abs(counts[i] / N - s.probability)).toBeLessThan(0.01);
    });
  });
});
