import { randInt, randFloat, shuffle } from './rng.js';

// ---------- Blackjack ----------
export interface Card { rank: string; suit: string }
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const SUITS = ['♠','♥','♦','♣'];
export function newShoe(decks = 6): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < decks; d++) for (const s of SUITS) for (const r of RANKS) cards.push({ rank: r, suit: s });
  return shuffle(cards);
}
export function cardValue(rank: string): number {
  if (rank === 'A') return 11;
  if (['K','Q','J'].includes(rank)) return 10;
  return parseInt(rank, 10);
}
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = cards.reduce((a, c) => a + cardValue(c.rank), 0);
  let aces = cards.filter(c => c.rank === 'A').length;
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return { total, soft: aces > 0 && total <= 21 };
}
export const isBlackjack = (cards: Card[]) => cards.length === 2 && handValue(cards).total === 21;

// ---------- Roulette (European, single zero) ----------
export const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
export interface RouletteBet { type: string; value?: number; numbers?: number[]; amount: number }
export const ROULETTE_ORDER = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
/** Gross payout multiplier (stake included) per bet type. */
export const ROULETTE_MULTIPLIERS: Record<string, number> = {
  straight: 36, split: 18, street: 12, corner: 9, sixline: 6,
  dozen: 3, column: 3, red: 2, black: 2, even: 2, odd: 2, low: 2, high: 2,
};
/** Validate an inside bet's numbers against table geometry. Returns sorted numbers or null. */
export function rouletteBetNumbers(bet: RouletteBet): number[] | null {
  const nums = [...new Set(bet.numbers ?? (bet.value !== undefined ? [bet.value] : []))].sort((a, b) => a - b);
  if (nums.some(n => !Number.isInteger(n) || n < 0 || n > 36)) return null;
  const row = (n: number) => Math.ceil(n / 3); // 1..12 for 1..36
  const col = (n: number) => ((n - 1) % 3) + 1;
  switch (bet.type) {
    case 'straight': return nums.length === 1 ? nums : null;
    case 'split': {
      if (nums.length !== 2) return null;
      const [a, b] = nums;
      if (a === 0) return [1, 2, 3].includes(b) ? nums : null;
      const adjacent = (row(a) === row(b) && Math.abs(col(a) - col(b)) === 1) ||
        (col(a) === col(b) && Math.abs(row(a) - row(b)) === 1);
      return adjacent ? nums : null;
    }
    case 'street': {
      if (nums.length !== 3) return null;
      if (nums[0] === 0) return nums[1] === 1 && nums[2] === 2 || nums[1] === 2 && nums[2] === 3 ? nums : null;
      return row(nums[0]) === row(nums[2]) && nums[2] - nums[0] === 2 ? nums : null;
    }
    case 'corner': {
      if (nums.length !== 4) return null;
      if (nums[0] === 0) return nums.join() === '0,1,2,3' ? nums : null;
      const [a, b, c, d] = nums;
      return b === a + 1 && c === a + 3 && d === a + 4 && col(a) !== 3 ? nums : null;
    }
    case 'sixline': {
      if (nums.length !== 6 || nums[0] === 0) return null;
      return nums[5] - nums[0] === 5 && col(nums[0]) === 1 ? nums : null;
    }
    default: return null;
  }
}
export function roulettePayout(bets: RouletteBet[], spin: number): number {
  let payout = 0;
  for (const b of bets) {
    let mult = 0;
    switch (b.type) {
      case 'straight': case 'split': case 'street': case 'corner': case 'sixline': {
        const nums = rouletteBetNumbers(b);
        if (nums && nums.includes(spin)) mult = ROULETTE_MULTIPLIERS[b.type];
        break;
      }
      case 'red': if (RED.has(spin)) mult = 2; break;
      case 'black': if (spin !== 0 && !RED.has(spin)) mult = 2; break;
      case 'even': if (spin !== 0 && spin % 2 === 0) mult = 2; break;
      case 'odd': if (spin % 2 === 1) mult = 2; break;
      case 'low': if (spin >= 1 && spin <= 18) mult = 2; break;
      case 'high': if (spin >= 19) mult = 2; break;
      case 'dozen': if (spin >= 1 && Math.ceil(spin / 12) === b.value) mult = 3; break;
      case 'column': if (spin >= 1 && ((spin - 1) % 3) + 1 === b.value) mult = 3; break;
    }
    payout += b.amount * mult;
  }
  return payout;
}

/** Strict roulette bet validation shared by solo and online rooms (5.0).
 *  Returns an error message, or null when every bet field is valid. */
export function rouletteBetsError(bets: unknown): string | null {
  if (!Array.isArray(bets) || bets.length === 0 || bets.length > 60) return 'Нужны ставки';
  const types = ['straight','split','street','corner','sixline','red','black','even','odd','low','high','dozen','column'];
  let total = 0;
  for (const b of bets as RouletteBet[]) {
    if (!b || typeof b !== 'object' || !types.includes(b.type)) return 'Некорректная ставка';
    if (!Number.isSafeInteger(b.amount) || b.amount < 1) return 'Ставка должна быть целым числом от 1 фишки';
    if (['straight','split','street','corner','sixline'].includes(b.type) && !rouletteBetNumbers(b))
      return 'Некорректная комбинация чисел для ставки';
    if ((b.type === 'dozen' || b.type === 'column') && ![1, 2, 3].includes(b.value ?? 0)) return 'Значение 1–3';
    total += b.amount;
    if (!Number.isSafeInteger(total)) return 'Слишком большая суммарная ставка';
  }
  return null;
}
export const rouletteBetsTotal = (bets: RouletteBet[]) => bets.reduce((a, b) => a + b.amount, 0);

// ---------- Slots (5 reels, pays for 3+ of a kind anywhere, scatter = free spins) ----------
export interface SlotMachine {
  id: string; name: string; theme: string; freeSpins: number;
  symbols: { id: string; icon: string; weight: number; pays: [number, number, number] }[];
  scatter: { icon: string; weight: number; pays: [number, number, number] };
}
export const SLOT_MACHINES: SlotMachine[] = [
  {
    id: 'golden', name: 'Gold Seven', theme: 'gold', freeSpins: 8,
    symbols: [
      { id: 'cherry', icon: '🍒', weight: 26, pays: [1.5, 5, 16] },
      { id: 'wild', icon: 'WILD', weight: 22, pays: [2.45, 8, 32] },
      { id: 'bell', icon: '🔔', weight: 17, pays: [3, 12.7, 64] },
      { id: 'bar', icon: 'BAR', weight: 12, pays: [5.9, 23.3, 159] },
      { id: 'diamond', icon: '💎', weight: 8, pays: [12.7, 63.6, 477] },
      { id: 'seven_gold', icon: '7', weight: 4, pays: [31.8, 238, 2385] },
    ],
    scatter: { icon: 'SCATTER', weight: 10, pays: [3, 15, 75] },
  },
];

export interface SlotSpin { reels: string[]; multiplier: number; scatters: number; winSymbol: string | null; winCount: number }
export function spinSlotsOnce(m: SlotMachine): SlotSpin {
  const all = [...m.symbols.map(s => ({ id: s.id, weight: s.weight })), { id: 'scatter', weight: m.scatter.weight }];
  const total = all.reduce((a, s) => a + s.weight, 0);
  const reels: string[] = [];
  for (let i = 0; i < 5; i++) {
    let r = randInt(total);
    for (const s of all) { if (r < s.weight) { reels.push(s.id); break; } r -= s.weight; }
  }
  return evaluateSlots(m, reels);
}
export function evaluateSlots(m: SlotMachine, reels: string[]): SlotSpin {
  const counts = new Map<string, number>();
  for (const r of reels) counts.set(r, (counts.get(r) ?? 0) + 1);
  let multiplier = 0, winSymbol: string | null = null, winCount = 0;
  for (const s of m.symbols) {
    const c = counts.get(s.id) ?? 0;
    if (c >= 3) { multiplier += s.pays[c - 3]; winSymbol = s.id; winCount = c; }
  }
  const scatters = counts.get('scatter') ?? 0;
  if (scatters >= 3) multiplier += m.scatter.pays[scatters - 3];
  return { reels, multiplier, scatters, winSymbol, winCount };
}
/** Exact RTP by enumeration of symbol-count probabilities. */
export function slotsExactRtp(m: SlotMachine): number {
  const total = m.symbols.reduce((a, s) => a + s.weight, 0) + m.scatter.weight;
  const C = (n: number, k: number) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
  let ev = 0;
  for (const s of m.symbols) {
    const p = s.weight / total;
    for (let k = 3; k <= 5; k++) ev += C(5, k) * p ** k * (1 - p) ** (5 - k) * s.pays[k - 3];
  }
  const ps = m.scatter.weight / total;
  let trigger = 0;
  for (let k = 3; k <= 5; k++) {
    const prob = C(5, k) * ps ** k * (1 - ps) ** (5 - k);
    ev += prob * m.scatter.pays[k - 3];
    trigger += prob;
  }
  // free spins pay like a base spin but cannot retrigger
  return ev + trigger * m.freeSpins * ev;
}

// ---------- Mines ----------
export function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1);
  return r;
}
/** Fair multiplier × 0.97 (3% house edge), floored to 2 decimals. */
export function minesMultiplier(mines: number, revealedSafe: number): number {
  if (revealedSafe === 0) return 1;
  const fair = comb(25, revealedSafe) / comb(25 - mines, revealedSafe);
  return Math.floor(fair * 0.97 * 100) / 100;
}

// ---------- Crash ----------
export const CRASH_GROWTH = 0.12; // multiplier = e^(0.12 * seconds)

// ---------- Dice / Coin / Plinko ----------
export function diceMultiplier(target: number, direction: 'under' | 'over'): { prob: number; multiplier: number } {
  const prob = direction === 'under' ? target / 100 : (100 - target) / 100;
  return { prob, multiplier: Math.floor((0.97 / prob) * 100) / 100 };
}
export const COIN_MULTIPLIER = 1.94;
export const PLINKO_ROW_OPTIONS = [8, 10, 12, 14, 16] as const;
export const PLINKO_ROWS = 12;
/** Multiplier tables per row count and risk. Exact RTP of every table is
 *  96.3–96.7% (verified by plinkoExactRtp in tests/simulations). */
export const PLINKO_TABLES: Record<number, Record<string, number[]>> = {
  8: {
    low:  [3.68, 2.25, 1.29, 0.78, 0.63, 0.78, 1.29, 2.25, 3.68],
    med:  [10.87, 4.73, 1.57, 0.4, 0.24, 0.4, 1.57, 4.73, 10.87],
    high: [23.08, 6.93, 1.3, 0.12, 0.05, 0.12, 1.3, 6.93, 23.08],
  },
  10: {
    low:  [3.98, 2.7, 1.75, 1.12, 0.78, 0.68, 0.78, 1.12, 1.75, 2.7, 3.98],
    med:  [13.78, 7.2, 3.21, 1.16, 0.41, 0.3, 0.41, 1.16, 3.21, 7.2, 13.78],
    high: [35.06, 13.78, 4.17, 0.82, 0.12, 0.08, 0.12, 0.82, 4.17, 13.78, 35.06],
  },
  12: {
    low:  [4.2, 3.05, 2.15, 1.48, 1.03, 0.79, 0.72, 0.79, 1.03, 1.48, 2.15, 3.05, 4.2],
    med:  [16.45, 9.67, 5.13, 2.37, 0.96, 0.43, 0.36, 0.43, 0.96, 2.37, 5.13, 9.67, 16.45],
    high: [48.95, 22.82, 9.0, 2.77, 0.59, 0.14, 0.11, 0.14, 0.59, 2.77, 9.0, 22.82, 48.95],
  },
  14: {
    low:  [4.37, 3.33, 2.48, 1.81, 1.31, 0.98, 0.8, 0.75, 0.8, 0.98, 1.31, 1.81, 2.48, 3.33, 4.37],
    med:  [18.87, 12.03, 7.14, 3.86, 1.87, 0.84, 0.47, 0.41, 0.47, 0.84, 1.87, 3.86, 7.14, 12.03, 18.87],
    high: [64.33, 33.74, 15.76, 6.26, 1.97, 0.48, 0.16, 0.14, 0.14, 0.48, 1.97, 6.26, 15.76, 33.74, 64.33],
  },
  16: {
    low:  [4.51, 3.56, 2.76, 2.1, 1.59, 1.21, 0.95, 0.81, 0.77, 0.81, 0.95, 1.21, 1.59, 2.1, 2.76, 3.56, 4.51],
    med:  [21.03, 14.24, 9.14, 5.48, 3.03, 1.54, 0.78, 0.5, 0.46, 0.5, 0.78, 1.54, 3.03, 5.48, 9.14, 14.24, 21.03],
    high: [80.78, 46.18, 24.26, 11.38, 4.57, 1.49, 0.42, 0.19, 0.18, 0.19, 0.42, 1.49, 4.57, 11.38, 24.26, 46.18, 80.78],
  },
};
export function plinkoExactRtp(table: number[], rows = table.length - 1): number {
  let ev = 0;
  for (let k = 0; k <= rows; k++) ev += comb(rows, k) / 2 ** rows * table[k];
  return ev;
}
export function dropPlinko(rows = PLINKO_ROWS): { path: number[]; bin: number } {
  const path = Array.from({ length: rows }, () => randInt(2));
  return { path, bin: path.reduce((a, b) => a + b, 0) };
}

export { randInt, randFloat };
