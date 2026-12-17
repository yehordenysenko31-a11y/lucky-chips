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
export interface RouletteBet { type: string; value?: number; amount: number }
export function roulettePayout(bets: RouletteBet[], spin: number): number {
  let payout = 0;
  for (const b of bets) {
    let mult = 0;
    switch (b.type) {
      case 'straight': if (spin === b.value) mult = 36; break;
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

// ---------- Slots (5 reels, pays for 3+ of a kind anywhere, scatter = free spins) ----------
export interface SlotMachine {
  id: string; name: string; theme: string; freeSpins: number;
  symbols: { id: string; icon: string; weight: number; pays: [number, number, number] }[];
  scatter: { icon: string; weight: number; pays: [number, number, number] };
}
export const SLOT_MACHINES: SlotMachine[] = [
  {
    id: 'golden', name: 'Golden Lounge', theme: 'gold', freeSpins: 8,
    symbols: [
      { id: 'cherry', icon: '🍒', weight: 26, pays: [1.5, 5, 16] },
      { id: 'lemon', icon: '🍋', weight: 22, pays: [2.45, 8, 32] },
      { id: 'bell', icon: '🔔', weight: 17, pays: [3, 12.7, 64] },
      { id: 'star', icon: '⭐', weight: 12, pays: [5.9, 23.3, 159] },
      { id: 'gem', icon: '💎', weight: 8, pays: [12.7, 63.6, 477] },
      { id: 'seven', icon: '7️⃣', weight: 4, pays: [31.8, 238, 2385] },
    ],
    scatter: { icon: '🎁', weight: 10, pays: [3, 15, 75] },
  },
  {
    id: 'emerald', name: 'Emerald Night', theme: 'emerald', freeSpins: 10,
    symbols: [
      { id: 'clover', icon: '🍀', weight: 24, pays: [1.2, 4.9, 17.6] },
      { id: 'grape', icon: '🍇', weight: 22, pays: [2.4, 6.9, 29.4] },
      { id: 'moon', icon: '🌙', weight: 18, pays: [3.5, 11.8, 58.8] },
      { id: 'crown', icon: '👑', weight: 14, pays: [5.9, 23.5, 141] },
      { id: 'pearl', icon: '🦪', weight: 10, pays: [11.8, 58.8, 470] },
      { id: 'diamond', icon: '💠', weight: 6, pays: [29.4, 235, 2350] },
    ],
    scatter: { icon: '✨', weight: 8, pays: [3, 15, 75] },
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
export function crashMultiplierAt(elapsedMs: number): number {
  return Math.floor(Math.exp(CRASH_GROWTH * elapsedMs / 1000) * 100) / 100;
}

// ---------- Dice / Coin / Plinko ----------
export function diceMultiplier(target: number, direction: 'under' | 'over'): { prob: number; multiplier: number } {
  const prob = direction === 'under' ? target / 100 : (100 - target) / 100;
  return { prob, multiplier: Math.floor((0.97 / prob) * 100) / 100 };
}
export const COIN_MULTIPLIER = 1.94;
export const PLINKO_ROWS = 12;
export const PLINKO_TABLES: Record<string, number[]> = {
  low:  [4.2, 2.0, 1.45, 1.15, 1.05, 0.9, 0.8, 0.9, 1.05, 1.15, 1.45, 2.0, 4.2],
  med:  [13, 4.6, 2.1, 1.35, 1.05, 0.85, 0.6, 0.85, 1.05, 1.35, 2.1, 4.6, 13],
  high: [70, 14.5, 4.7, 1.92, 0.91, 0.51, 0.31, 0.51, 0.91, 1.92, 4.7, 14.5, 70],
};
export function plinkoExactRtp(table: number[]): number {
  let ev = 0;
  for (let k = 0; k <= PLINKO_ROWS; k++) ev += comb(PLINKO_ROWS, k) / 2 ** PLINKO_ROWS * table[k];
  return ev;
}
export function dropPlinko(): { path: number[]; bin: number } {
  const path = Array.from({ length: PLINKO_ROWS }, () => randInt(2));
  return { path, bin: path.reduce((a, b) => a + b, 0) };
}

export { randInt, randFloat };
