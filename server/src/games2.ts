import { randFloat } from './rng.js';

/**
 * Lucky Chips 3.0/4.0 — pure math/logic for Hi-Lo, Keno, scratch tickets and
 * the daily wheel of fortune. No DB/HTTP here: callers settle money.
 * All randomness is crypto-backed (rng.ts) unless a test injects `rng`.
 * Probabilities never depend on balance or history.
 */
export type Rng = () => number; // float in [0,1)

// ============================ HI-LO ============================
// Rules: ace is high (rank 14). Equal ranks LOSE for both choices — this is
// stated in the game rules shown to the player. Step multiplier is
// 0.97 / p(win), so every step has EV exactly 0.97 of the amount at risk.
export type HiloChoice = 'higher' | 'lower';
export interface HiloProbabilities {
  higher: number; lower: number; tie: number;
  multHigher: number; multLower: number;
}

/**
 * Probabilities for the next card given the current rank and every rank
 * already dealt this round. `seenRanks` INCLUDES the current card.
 */
export function hiloProbabilities(currentRank: number, seenRanks: number[]): HiloProbabilities {
  if (!Number.isInteger(currentRank) || currentRank < 2 || currentRank > 14) {
    throw new Error('currentRank must be 2..14');
  }
  const seenCount = new Map<number, number>();
  for (const r of seenRanks) {
    if (!Number.isInteger(r) || r < 2 || r > 14) throw new Error('seenRanks must be 2..14');
    seenCount.set(r, (seenCount.get(r) ?? 0) + 1);
    if (seenCount.get(r)! > 4) throw new Error('a rank cannot appear more than 4 times');
  }
  if (seenRanks.length >= 52) throw new Error('deck exhausted');
  const remaining = 52 - seenRanks.length;
  let higher = 0, lower = 0;
  for (let r = 2; r <= 14; r++) {
    const left = 4 - (seenCount.get(r) ?? 0);
    if (r > currentRank) higher += left;
    else if (r < currentRank) lower += left;
  }
  const tie = 4 - (seenCount.get(currentRank) ?? 0);
  const pHigher = higher / remaining;
  const pLower = lower / remaining;
  const mult = (p: number) => (p > 0 ? Math.round((0.97 / p) * 10000) / 10000 : 0);
  return {
    higher: pHigher, lower: pLower, tie: tie / remaining,
    multHigher: mult(pHigher), multLower: mult(pLower),
  };
}

/** True if the step wins. Ties lose (see rules above). */
export function hiloStep(currentRank: number, nextRank: number, choice: HiloChoice): boolean {
  return choice === 'higher' ? nextRank > currentRank : nextRank < currentRank;
}

// ============================ KENO ============================
// 5.0 format (owner spec): field 80, player picks 1..5 numbers, server
// draws exactly 5 balls. P(>=1 match): 6.25% (1 pick) / 28.2% (5 picks);
// matching all 5 picks is 1 in C(80,5)=24,040,016 — top tiers stay rare
// while low risk pays something on ~28% of 5-pick tickets.
export const KENO_FIELD = 80;
export const KENO_DRAW = 5;
export const KENO_MAX_PICKS = 5;
export type KenoRisk = 'low' | 'med' | 'high';

/** Exact hypergeometric probabilities: index = matches (0..picks). */
export function kenoProbabilities(picks: number): number[] {
  if (!Number.isInteger(picks) || picks < 1 || picks > KENO_MAX_PICKS) throw new Error('picks must be 1..5');
  // log-free multiplicative form keeps full double precision for these sizes
  const choose = (n: number, k: number): number => {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let r = 1;
    for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
    return r;
  };
  const total = choose(KENO_FIELD, KENO_DRAW);
  return Array.from({ length: picks + 1 }, (_, k) =>
    (choose(picks, k) * choose(KENO_FIELD - picks, KENO_DRAW - k)) / total);
}

const KENO_TARGET_RTP = 0.96;
const KENO_MAX_MULT = 50000;
// Shape per risk: multiplier grows geometrically (base^matches) above a
// minimum-match threshold; the whole row is then scaled so exact RTP hits
// the target. Low pays often/small, high rarely/huge.
const KENO_SHAPE: Record<KenoRisk, { base: number; minMatches: (picks: number) => number }> = {
  low: { base: 2.2, minMatches: p => Math.max(1, Math.ceil(p * 0.2)) },
  med: { base: 3.2, minMatches: p => Math.max(1, Math.ceil(p * 0.3)) },
  high: { base: 5.0, minMatches: p => (p === 1 ? 1 : Math.max(2, Math.ceil(p * 0.4))) },
};

function buildKenoTable(risk: KenoRisk, picks: number): number[] {
  const probs = kenoProbabilities(picks);
  const { base, minMatches } = KENO_SHAPE[risk];
  const k0 = minMatches(picks);
  const weights = probs.map((_, k) => (k >= k0 ? base ** k : 0));
  const denom = probs.reduce((s, p, k) => s + p * weights[k], 0);
  let mults = weights.map(w => Math.min(KENO_MAX_MULT, Math.round(((KENO_TARGET_RTP / denom) * w) * 100) / 100));
  // Rounding/capping may drift RTP; rescale (keeping 2dp + monotonicity)
  // until exact RTP is back inside 95-97%.
  for (let iter = 0; iter < 50; iter++) {
    const rtp = probs.reduce((s, p, k) => s + p * mults[k], 0);
    if (rtp >= 0.95 && rtp <= 0.97) break;
    const factor = KENO_TARGET_RTP / rtp;
    mults = mults.map(m => (m === 0 ? 0 : Math.min(KENO_MAX_MULT, Math.max(0.01, Math.round(m * factor * 100) / 100))));
    for (let k = 1; k < mults.length; k++) if (mults[k] < mults[k - 1]) mults[k] = mults[k - 1];
  }
  return mults;
}

/** KENO_TABLES[risk][picks][matches] = gross multiplier (stake included). */
export const KENO_TABLES: Record<KenoRisk, Record<number, number[]>> = {
  low: {}, med: {}, high: {},
};
for (const risk of ['low', 'med', 'high'] as KenoRisk[]) {
  for (let picks = 1; picks <= KENO_MAX_PICKS; picks++) KENO_TABLES[risk][picks] = buildKenoTable(risk, picks);
}

export function kenoExactRtp(risk: KenoRisk, picks: number): number {
  const probs = kenoProbabilities(picks);
  const table = KENO_TABLES[risk][picks];
  return probs.reduce((s, p, k) => s + p * table[k], 0);
}

/** Gross multiplier for a result (0 = no payout). */
export function kenoPayout(risk: KenoRisk, picks: number, matches: number): number {
  return KENO_TABLES[risk][picks]?.[matches] ?? 0;
}

/** Draw KENO_DRAW unique numbers 1..80 (partial Fisher-Yates, crypto RNG). */
export function drawKeno(rng: Rng = randFloat): number[] {
  const pool = Array.from({ length: KENO_FIELD }, (_, i) => i + 1);
  for (let i = 0; i < KENO_DRAW; i++) {
    const j = i + Math.floor(rng() * (KENO_FIELD - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, KENO_DRAW);
}

// ============================ SCRATCH TICKETS ============================
// Generation model (EV is exact by construction): a prize tier is drawn
// first from the ticket's table; the 8 cells are then filled to match it.
// Chips are paid ONLY by 3 identical symbols (the tier). Filler cells may
// hold empty/symbol/xp/pearls and never pay chips, so chips RTP =
// sum(probability * multiplier) exactly. A 'mult' cell (x2) appears only
// on tiers flagged `double`, whose effective multiplier already includes it.
export interface ScratchCell {
  type: 'chips' | 'pearls' | 'xp' | 'symbol' | 'empty' | 'mult';
  value: number | string;
}
interface ScratchTier { prob: number; mult: number; symbol: string; double?: boolean }
export interface ScratchTicket {
  id: string; name: string; price: number; rulesRu: string;
  prizes: { symbol: string; mult: number; prob: number }[];
  tiers: ScratchTier[];
}

// Shared shape, EV = 0.94 of price:
// .07+.12+.16+.135+.125+.12+.125+.10 = 0.955 -> trimmed below per ticket.
function tiers(topMult: number, topProb: number, doubleTop = false): ScratchTier[] {
  // Prize symbols must never collide with the icons the client renders for
  // filler cells (💎 = pearls, ⭐ = XP): three pearls cells used to look
  // like a 💎 prize triple that paid +0 chips (live-test bug, 6.1).
  const t: ScratchTier[] = [
    { prob: 0.14, mult: 0.5, symbol: '🍀' },
    { prob: 0.13, mult: 1, symbol: '🌟' },
    { prob: 0.09, mult: 2, symbol: '🔔' },
    { prob: 0.045, mult: 3, symbol: '💠' },
    { prob: 0.025, mult: 5, symbol: '👑' },
    { prob: 0.012, mult: 10, symbol: '🏆' },
    { prob: 0.005, mult: 25, symbol: '🚀' },
    { prob: topProb, mult: topMult, symbol: '🦁', double: doubleTop },
  ];
  const rest = 1 - t.reduce((s, x) => s + x.prob, 0);
  return [{ prob: rest, mult: 0, symbol: '' }, ...t];
}
// Base tiers EV = .885; each ticket's top tier adds .075, so every
// ticket's exact chips RTP is 0.960 (6.0 audit; verified by
// scratchExactRtp tests and the simulation).

// 5.0: one continuous coating over the whole ticket — no separate cells to
// scratch. The player erases at least 70% of the coating by hand; there is
// no "scratch all" button and no auto-reveal.
const SCRATCH_RULES =
  'Билет покрыт единым слоем без отдельных квадратиков: зажмите и водите по всему полю, ' +
  'чтобы стереть не менее 70% покрытия вручную. Автооткрытия нет. ' +
  'Три одинаковых символа = приз: выплата = цена билета × множитель символа. ' +
  'Жемчужины и опыт под слоем начисляются дополнительно.';
const SCRATCH_RULES_BLACK =
  'Билет покрыт единым слоем без отдельных квадратиков: зажмите и водите по всему полю, ' +
  'чтобы стереть не менее 70% покрытия вручную. Автооткрытия нет. ' +
  'Три одинаковых символа = приз: выплата = цена билета × множитель символа. ' +
  'В топ-призе символ ×2 удваивает выплату. Жемчужины и опыт под слоем начисляются дополнительно.';

function makeTicket(id: string, name: string, price: number, topMult: number, topProb: number, doubleTop = false): ScratchTicket {
  const ts = tiers(topMult, topProb, doubleTop);
  return {
    id, name, price, rulesRu: doubleTop ? SCRATCH_RULES_BLACK : SCRATCH_RULES,
    prizes: ts.filter(t => t.mult > 0).map(t => ({
      symbol: t.symbol, mult: t.mult * (t.double ? 2 : 1), prob: t.prob,
    })),
    tiers: ts,
  };
}

export const SCRATCH_TICKETS: ScratchTicket[] = [
  makeTicket('lucky', 'Lucky Ticket', 50, 50, 0.0015),         // EV = 0.960
  makeTicket('silver', 'Silver Scratch', 100, 75, 0.001),      // EV ≈ 0.960
  makeTicket('golden', 'Golden Fortune', 250, 100, 0.00075),   // EV = 0.960
  makeTicket('diamond', 'Diamond Rush', 500, 100, 0.00075),    // EV = 0.960
  makeTicket('royal', 'Royal Treasure', 1000, 150, 0.0005),    // EV = 0.960
  makeTicket('black', 'Black Edition', 2500, 100, 0.000375, true), // top x2 cell, EV = 0.960
];

/** Exact chips RTP of a ticket (filler pearls/xp excluded). */
export function scratchExactRtp(ticketId: string): number {
  const t = SCRATCH_TICKETS.find(x => x.id === ticketId);
  if (!t) throw new Error(`unknown scratch ticket ${ticketId}`);
  return t.tiers.reduce((s, x) => s + x.prob * x.mult * (x.double ? 2 : 1), 0);
}

const FILLER_SYMBOLS = ['🍒', '🍋', '🎲', '🃏', '🎰', '🌙', '⚡', '🍇'];

function fillerCells(count: number, rng: Rng, forbiddenSymbol: string): ScratchCell[] {
  const cells: ScratchCell[] = [];
  const symbolCounts = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const r = rng();
    if (r < 0.45) {
      cells.push({ type: 'empty', value: 0 });
    } else if (r < 0.75) {
      // symbol filler, never 3 of a kind, never the winning symbol
      const pool = FILLER_SYMBOLS.filter(s => s !== forbiddenSymbol && (symbolCounts.get(s) ?? 0) < 2);
      const s = pool[Math.floor(rng() * pool.length)];
      symbolCounts.set(s, (symbolCounts.get(s) ?? 0) + 1);
      cells.push({ type: 'symbol', value: s });
    } else if (r < 0.93) {
      cells.push({ type: 'xp', value: 5 + Math.floor(rng() * 21) }); // 5..25 xp
    } else {
      cells.push({ type: 'pearls', value: 1 });
    }
  }
  return cells;
}

export interface ScratchResult {
  cells: ScratchCell[]; // exactly 8, shuffled positions
  payoutChips: number; payoutPearls: number; payoutXp: number;
}

/** Generate one ticket. Result is fixed at purchase; caller persists cells. */
export function generateScratch(ticketId: string, rng: Rng = randFloat): ScratchResult {
  const ticket = SCRATCH_TICKETS.find(x => x.id === ticketId);
  if (!ticket) throw new Error(`unknown scratch ticket ${ticketId}`);
  let roll = rng();
  let tier = ticket.tiers[ticket.tiers.length - 1];
  for (const t of ticket.tiers) {
    if (roll < t.prob) { tier = t; break; }
    roll -= t.prob;
  }
  const cells: ScratchCell[] = [];
  let payoutChips = 0;
  if (tier.mult > 0) {
    for (let i = 0; i < 3; i++) cells.push({ type: 'symbol', value: tier.symbol });
    payoutChips = Math.round(ticket.price * tier.mult);
    if (tier.double) {
      cells.push({ type: 'mult', value: 2 });
      payoutChips *= 2;
    }
    cells.push(...fillerCells(8 - cells.length, rng, tier.symbol));
  } else {
    cells.push(...fillerCells(8, rng, ''));
  }
  // shuffle positions (Fisher-Yates with the same rng)
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return {
    cells,
    payoutChips,
    payoutPearls: cells.reduce((s, c) => s + (c.type === 'pearls' ? Number(c.value) : 0), 0),
    payoutXp: cells.reduce((s, c) => s + (c.type === 'xp' ? Number(c.value) : 0), 0),
  };
}

// ============================ WHEEL OF FORTUNE ============================
// Probabilities exactly per spec (sum = 100%). Free spins only; the wheel
// result is drawn by probability, never nudged toward/away from big prizes.
export interface WheelSegment {
  id: string; labelRu: string;
  kind: 'chips' | 'pearls' | 'item' | 'emoji';
  amount?: number; rarity?: string; probability: number; // 0..1
}
export const WHEEL_SEGMENTS: WheelSegment[] = [
  { id: 'chips50', labelRu: '50 фишек', kind: 'chips', amount: 50, probability: 0.20 },
  { id: 'chips100', labelRu: '100 фишек', kind: 'chips', amount: 100, probability: 0.18 },
  { id: 'chips250', labelRu: '250 фишек', kind: 'chips', amount: 250, probability: 0.15 },
  { id: 'chips500', labelRu: '500 фишек', kind: 'chips', amount: 500, probability: 0.12 },
  { id: 'chips750', labelRu: '750 фишек', kind: 'chips', amount: 750, probability: 0.08 },
  { id: 'chips1000', labelRu: '1 000 фишек', kind: 'chips', amount: 1000, probability: 0.06 },
  { id: 'pearl1', labelRu: '1 жемчужина', kind: 'pearls', amount: 1, probability: 0.05 },
  { id: 'pearls2', labelRu: '2 жемчужины', kind: 'pearls', amount: 2, probability: 0.04 },
  { id: 'item_common', labelRu: 'Обычный предмет', kind: 'item', rarity: 'common', probability: 0.03 },
  { id: 'item_rare', labelRu: 'Редкий предмет', kind: 'item', rarity: 'rare', probability: 0.025 },
  { id: 'emoji', labelRu: 'Анимированное эмодзи', kind: 'emoji', probability: 0.02 },
  { id: 'chips2500', labelRu: '2 500 фишек', kind: 'chips', amount: 2500, probability: 0.015 },
  { id: 'pearls5', labelRu: '5 жемчужин', kind: 'pearls', amount: 5, probability: 0.01 },
  { id: 'item_epic', labelRu: 'Эпический предмет', kind: 'item', rarity: 'epic', probability: 0.008 },
  { id: 'chips5000', labelRu: '5 000 фишек', kind: 'chips', amount: 5000, probability: 0.005 },
  { id: 'item_legendary', labelRu: 'Легендарный предмет', kind: 'item', rarity: 'legendary', probability: 0.004 },
  { id: 'chips10000', labelRu: '10 000 фишек', kind: 'chips', amount: 10000, probability: 0.002 },
  { id: 'item_mythic', labelRu: 'Мифический предмет', kind: 'item', rarity: 'mythic', probability: 0.001 },
];

/** Expected chips/pearls per spin (items/emoji excluded). */
export function wheelExpectedValue(): { chips: number; pearls: number } {
  let chips = 0, pearls = 0;
  for (const s of WHEEL_SEGMENTS) {
    if (s.kind === 'chips') chips += s.probability * (s.amount ?? 0);
    if (s.kind === 'pearls') pearls += s.probability * (s.amount ?? 0);
  }
  return { chips, pearls };
}

/** Spin: returns segment index, drawn strictly by the table probabilities. */
export function spinWheel(rng: Rng = randFloat): number {
  let roll = rng();
  for (let i = 0; i < WHEEL_SEGMENTS.length; i++) {
    if (roll < WHEEL_SEGMENTS[i].probability) return i;
    roll -= WHEEL_SEGMENTS[i].probability;
  }
  return WHEEL_SEGMENTS.length - 1;
}
