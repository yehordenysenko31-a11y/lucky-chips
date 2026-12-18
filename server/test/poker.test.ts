import { describe, it, expect } from 'vitest';
import {
  createTable, startHand, applyAction, legalActions, evaluateHand,
  compareHandValues, botDecide, publicView, type Card, type PokerTable,
} from '../src/poker.js';

const c = (rank: number, suit: Card['suit']): Card => ({ rank, suit });

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const totalChips = (t: PokerTable) => t.players.reduce((s, p) => s + p.stack, 0);

describe('evaluateHand', () => {
  it('straight flush beats four of a kind', () => {
    const sf = evaluateHand([c(9, 's'), c(10, 's'), c(11, 's'), c(12, 's'), c(13, 's'), c(2, 'd'), c(3, 'c')]);
    const quads = evaluateHand([c(14, 's'), c(14, 'h'), c(14, 'd'), c(14, 'c'), c(13, 's'), c(2, 'd'), c(3, 'c')]);
    expect(sf.category).toBe(8);
    expect(compareHandValues(sf, quads)).toBeGreaterThan(0);
  });

  it('wheel straight A-2-3-4-5 loses to 6-high straight', () => {
    const wheel = evaluateHand([c(14, 's'), c(2, 'h'), c(3, 'd'), c(4, 'c'), c(5, 's'), c(9, 'd'), c(11, 'c')]);
    const six = evaluateHand([c(6, 's'), c(2, 'h'), c(3, 'd'), c(4, 'c'), c(5, 's'), c(9, 'd'), c(11, 'c')]);
    expect(wheel.category).toBe(4);
    expect(wheel.tiebreak[0]).toBe(5);
    expect(compareHandValues(wheel, six)).toBeLessThan(0);
  });

  it('pair decided by kickers', () => {
    const aceKicker = evaluateHand([c(13, 's'), c(13, 'h'), c(14, 'd'), c(9, 'c'), c(7, 's'), c(4, 'd'), c(2, 'c')]);
    const queenKicker = evaluateHand([c(13, 'd'), c(13, 'c'), c(12, 'd'), c(9, 'h'), c(7, 'd'), c(4, 'c'), c(2, 's')]);
    expect(aceKicker.category).toBe(1);
    expect(compareHandValues(aceKicker, queenKicker)).toBeGreaterThan(0);
  });

  it('full house: trips rank matters more than pair rank', () => {
    const kingsFull = evaluateHand([c(13, 's'), c(13, 'h'), c(13, 'd'), c(2, 'c'), c(2, 's'), c(9, 'd'), c(4, 'c')]);
    const queensFullAces = evaluateHand([c(12, 's'), c(12, 'h'), c(12, 'd'), c(14, 'c'), c(14, 's'), c(9, 'd'), c(4, 'c')]);
    expect(kingsFull.category).toBe(6);
    expect(compareHandValues(kingsFull, queensFullAces)).toBeGreaterThan(0);
  });

  it('two trips make full house with higher trips', () => {
    const v = evaluateHand([c(13, 's'), c(13, 'h'), c(13, 'd'), c(12, 'c'), c(12, 's'), c(12, 'd'), c(4, 'c')]);
    expect(v.category).toBe(6);
    expect(v.tiebreak).toEqual([13, 12]);
  });
});

describe('table setup and blinds', () => {
  it('creates human + bots, posts blinds, UTG acts first', () => {
    const t = createTable({ botCount: 5, smallBlind: 10, playerStack: 2000, rng: mulberry32(1) });
    expect(t.players).toHaveLength(6);
    expect(t.players[0].isBot).toBe(false);
    expect(t.players.slice(1).every((p) => p.isBot && p.name.includes('(бот)'))).toBe(true);
    startHand(t, mulberry32(2));
    expect(t.dealerIndex).toBe(0);
    expect(t.players[1].betThisRound).toBe(10);
    expect(t.players[2].betThisRound).toBe(20);
    expect(t.currentBet).toBe(20);
    expect(t.currentPlayer).toBe(3);
    expect(t.players.every((p) => p.holeCards.length === 2)).toBe(true);
    expect(totalChips(t) + t.pot).toBe(6 * 2000);
  });

  it('clamps botCount to 3..6', () => {
    expect(createTable({ botCount: 1 }).players).toHaveLength(4);
    expect(createTable({ botCount: 99 }).players).toHaveLength(7);
  });
});

describe('min-raise rules', () => {
  it('raise must be at least previous raise size; BB keeps option', () => {
    const t = createTable({ botCount: 3, smallBlind: 10, rng: mulberry32(3) });
    startHand(t, mulberry32(4)); // dealer 0, SB 1, BB 2, UTG 3
    expect(t.currentPlayer).toBe(3);
    expect(() => applyAction(t, 3, { type: 'raise', amount: 30 })).toThrow();
    applyAction(t, 3, { type: 'raise', amount: 60 }); // raise by 40 over BB
    expect(t.currentPlayer).toBe(0);
    expect(legalActions(t, 0)?.minRaiseTo).toBe(100);
    expect(() => applyAction(t, 0, { type: 'raise', amount: 80 })).toThrow();
    applyAction(t, 0, { type: 'call' });
    applyAction(t, 1, { type: 'fold' });
    // BB still gets to act even though everyone matched
    expect(t.currentPlayer).toBe(2);
    applyAction(t, 2, { type: 'call' });
    expect(t.street).toBe('flop');
    expect(t.board).toHaveLength(3);
    expect(t.currentPlayer).toBe(2); // first active left of dealer (SB folded)
  });
});

describe('full hand vs bots', () => {
  it('plays to completion, chips conserved, stacks persist', () => {
    const rng = mulberry32(42);
    const t = createTable({ botCount: 5, smallBlind: 10, playerStack: 2000, rng });
    const initial = totalChips(t);
    for (let hand = 0; hand < 5; hand++) {
      startHand(t, rng);
      let guard = 0;
      while (t.street !== 'finished' && guard++ < 1000) {
        const idx = t.currentPlayer;
        expect(idx).not.toBeNull();
        if (idx === 0) {
          const legal = legalActions(t, 0)!;
          applyAction(t, 0, legal.check ? { type: 'check' } : { type: 'call' });
        } else {
          applyAction(t, idx!, botDecide(t, idx!, rng));
        }
      }
      expect(t.street).toBe('finished');
      expect(t.lastResult).not.toBeNull();
      expect(totalChips(t)).toBe(initial);
    }
  });

  it('everyone folds except one: winner takes pot without showdown', () => {
    const t = createTable({ botCount: 3, smallBlind: 10, rng: mulberry32(7) });
    startHand(t, mulberry32(8));
    let guard = 0;
    while (t.street !== 'finished' && guard++ < 100) {
      applyAction(t, t.currentPlayer!, { type: 'fold' });
    }
    expect(t.street).toBe('finished');
    expect(t.lastResult?.showdown).toBe(false);
    expect(totalChips(t)).toBe(4 * 2000);
    // BB (idx 2) wins blinds 10+20, net +10
    expect(t.players[2].stack).toBe(2010);
  });
});

/** Build a river showdown scenario by hand. */
function riverScenario(): PokerTable {
  const t = createTable({ botCount: 3, smallBlind: 10, playerStack: 2000, rng: mulberry32(9) });
  startHand(t, mulberry32(10));
  t.board = [c(14, 's'), c(13, 'd'), c(12, 'c'), c(11, 'h'), c(2, 's')];
  t.deck = [];
  t.street = 'river';
  for (const p of t.players) {
    p.folded = false; p.allIn = false; p.acted = true;
    p.betThisRound = 0; p.totalBet = 0; p.raiseLocked = false;
  }
  return t;
}

describe('side pots and split pots', () => {
  it('three-way all-in: short stack wins main pot, next best wins side pot', () => {
    const t = riverScenario();
    // A (human) all-in 50 with broadway straight, B all-in 100 trips K, C calls 100 trips Q, D folded
    t.players[0].holeCards = [c(10, 's'), c(3, 'd')];
    t.players[1].holeCards = [c(13, 'h'), c(13, 'c')];
    t.players[2].holeCards = [c(12, 'h'), c(12, 'd')];
    t.players[3].folded = true;
    const set = (i: number, total: number, stack: number, allIn: boolean) => {
      t.players[i].totalBet = total; t.players[i].betThisRound = total;
      t.players[i].stack = stack; t.players[i].allIn = allIn;
    };
    set(0, 50, 0, true);
    set(1, 100, 0, true);
    set(2, 0, 2000, false);
    t.players[2].acted = false;
    t.currentBet = 100;
    t.minRaise = 20;
    t.pot = 150;
    t.currentPlayer = 2;
    applyAction(t, 2, { type: 'call' });
    expect(t.street).toBe('finished');
    expect(t.lastResult?.showdown).toBe(true);
    expect(t.lastResult?.pots).toHaveLength(2);
    expect(t.players[0].stack).toBe(150); // main pot 50*3
    expect(t.players[1].stack).toBe(100); // side pot 50*2
    expect(t.players[2].stack).toBe(1900);
  });

  it('split pot when board plays, odd chip to earliest left of dealer', () => {
    const t = riverScenario();
    t.board = [c(14, 's'), c(13, 'd'), c(12, 'c'), c(11, 'h'), c(10, 's')]; // broadway on board
    t.players[0].holeCards = [c(2, 'd'), c(3, 'd')];
    t.players[1].holeCards = [c(4, 'd'), c(5, 'd')];
    t.players[2].folded = true;
    t.players[3].folded = true;
    t.players[0].stack = 1000; t.players[0].totalBet = 75; t.players[0].acted = false;
    t.players[1].stack = 1000; t.players[1].totalBet = 75; t.players[1].acted = true;
    t.players[2].stack = 1000; t.players[2].totalBet = 25; // dead money makes pot odd
    t.players[3].stack = 1000; t.players[3].totalBet = 0;
    t.currentBet = 0;
    t.pot = 175;
    t.currentPlayer = 0;
    applyAction(t, 0, { type: 'check' });
    expect(t.street).toBe('finished');
    // pot 175 split: 88 + 87, odd chip to player 1 (earliest left of dealer 0)
    expect(t.players[0].stack).toBe(1087);
    expect(t.players[1].stack).toBe(1088);
  });

  it('uncalled bet is returned via side-pot layer', () => {
    const t = riverScenario();
    t.players[0].holeCards = [c(10, 's'), c(3, 'd')]; // straight
    t.players[1].holeCards = [c(13, 'h'), c(13, 'c')]; // trips
    t.players[2].folded = true;
    t.players[3].folded = true;
    t.players[0].stack = 0; t.players[0].totalBet = 50; t.players[0].allIn = true;
    t.players[1].stack = 900; t.players[1].totalBet = 100; t.players[1].betThisRound = 100;
    t.players[1].acted = false;
    t.currentBet = 100;
    t.pot = 150;
    t.currentPlayer = 1;
    applyAction(t, 1, { type: 'check' });
    expect(t.street).toBe('finished');
    expect(t.players[0].stack).toBe(100); // wins 50+50 matched part
    expect(t.players[1].stack).toBe(950); // 50 uncalled returned
  });
});

describe('publicView', () => {
  it('hides bot cards and deck before showdown, reveals at showdown', () => {
    const t = createTable({ botCount: 3, smallBlind: 10, rng: mulberry32(11) });
    startHand(t, mulberry32(12));
    const view = publicView(t);
    expect((view as unknown as Record<string, unknown>).deck).toBeUndefined();
    expect(view.players[0].holeCards).toHaveLength(2);
    expect(view.players[1].holeCards).toBeNull();
    t.showdownReached = true;
    t.players[1].folded = true;
    const view2 = publicView(t);
    expect(view2.players[1].holeCards).toBeNull(); // folded bot mucks
    expect(view2.players[2].holeCards).toHaveLength(2);
  });
});

describe('bot rebuy and bust', () => {
  it('busted bot rebuys, busted human finishes table', () => {
    const t = createTable({ botCount: 3, smallBlind: 10, playerStack: 1000, rng: mulberry32(13) });
    t.players[1].stack = 0;
    startHand(t, mulberry32(14));
    expect(t.players[1].stack).toBeGreaterThan(0);
    expect(t.log.some((l) => l.includes('докупился'))).toBe(true);

    const t2 = createTable({ botCount: 3, smallBlind: 10, playerStack: 0, rng: mulberry32(15) });
    startHand(t2, mulberry32(16));
    expect(t2.street).toBe('finished');
  });
});
