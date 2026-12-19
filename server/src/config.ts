/** All economy / limits tuning lives here. Virtual chips only — no real money, ever. */
export const CONFIG = {
  startChips: 5000,
  startPearls: 0,
  dailyBonus: [1000, 1500, 2000, 2500, 3000, 4000, 5000], // 7-day streak
  dailyBonusDay7Pearls: 5,
  rescueChips: 500,
  rescueCooldownHours: 6,
  nicknameChangeCost: 1000,
  vipPass: { days: 7, costChips: 15000 }, // repeatable sink: VIP tables / raised limits
  houseEdge: 0.03, // target RTP ≈ 97%
  limits: {
    minBet: 10,
    maxBet: 5000,
    vipMaxBet: 25000, // unlocked at vipLevel
    vipLevel: 5,
    highBetLevel: 3, // bets above highBet need this level
    highBet: 1000,
  },
  xp: {
    perRoundBase: 10,
    perRoundBetSqrt: 1, // + floor(sqrt(bet)) capped
    perRoundBetCap: 40,
    // XP curve to level 100: level 10 ≈ 2.3k, 25 ≈ 12k, 50 ≈ 38k, 100 ≈ 118k XP
    levelXp: (level: number) => Math.round(60 * Math.pow(Math.max(0, level - 1), 1.65)),
    pearlsPerLevel: (level: number) => level * 2,
  },
  rateLimitPerMinute: 600, // plinko multi-ball = request per ball + presence
  breakReminderMinutes: 45,
  games: {
    blackjack: { name: 'Блэкджек', rtp: 97.0, decks: 6, blackjackPays: 1.5 },
    roulette: { name: 'Рулетка', rtp: 97.3 },
    slots: { name: 'Слоты', rtp: 96.5 },
    mines: { name: 'Мины', rtp: 97.0 },
    dice: { name: 'Кости', rtp: 97.0 },
    coin: { name: 'Орёл и решка', rtp: 97.0 },
    plinko: { name: 'Плинко', rtp: 96.5 },
    poker: { name: 'Покер', rtp: 0 }, // vs bots, no fixed RTP
    hilo: { name: 'Hi-Lo', rtp: 97.0 },
    keno: { name: 'Кено', rtp: 93.0 },
    scratch: { name: 'Скретч-карты', rtp: 95.0 },
  } as Record<string, { name: string; rtp: number; decks?: number; blackjackPays?: number }>,
};

export const MAX_LEVEL = 100;
export function levelFromXp(xp: number): number {
  const lvl = Math.floor(Math.pow(Math.max(0, xp) / 60, 1 / 1.65)) + 1;
  return Math.min(MAX_LEVEL, Math.max(1, lvl));
}
export function maxBetForLevel(level: number): number {
  return level >= CONFIG.limits.vipLevel ? CONFIG.limits.vipMaxBet : CONFIG.limits.maxBet;
}

/** 3.0 game halls: access by level, bet ranges; math/RTP identical in every hall. */
export const HALLS = [
  { id: 'bronze', name: 'Bronze', level: 1, minBet: 10, maxBet: 500 },
  { id: 'silver', name: 'Silver', level: 10, minBet: 50, maxBet: 2500 },
  { id: 'gold', name: 'Gold', level: 25, minBet: 250, maxBet: 10000 },
  { id: 'black', name: 'Black Room', level: 50, minBet: 1000, maxBet: 50000 },
] as const;
export type HallId = typeof HALLS[number]['id'];

/** 7.0 Keno: field 80, server draws 20, player picks 1..10.
 *  KENO_TABLE[picks][matches] = gross multiplier (stake included).
 *  Derived from the exact hypergeometric distribution
 *  P(k) = C(picks,k)*C(80-picks,20-k)/C(80,20) with a geometric shape
 *  (x3 per extra match above a threshold), scaled so exact RTP = 93.0%
 *  for EVERY pick count (verified analytically in tests and by the
 *  1,000,000-round simulation in simulate-keno-plinko.ts). */
export const KENO = {
  field: 80,
  draw: 20,
  minPicks: 1,
  maxPicks: 10,
  targetRtp: 0.93,
  table: {
    1: [0, 3.72],
    2: [0, 1.66, 4.98],
    3: [0, 0, 5.16, 15.47],
    4: [0, 0, 2.51, 7.54, 22.62],
    5: [0, 0, 0, 7.38, 22.14, 66.42],
    6: [0, 0, 0, 3.77, 11.31, 33.92, 101.75],
    7: [0, 0, 0, 0, 10.9, 32.69, 98.06, 294.19],
    8: [0, 0, 0, 0, 5.73, 17.18, 51.54, 154.62, 463.87],
    9: [0, 0, 0, 0, 0, 16.6, 49.8, 149.4, 448.2, 1344.6],
    10: [0, 0, 0, 0, 0, 8.9, 26.69, 80.06, 240.18, 720.55, 2161.64],
  } as Record<number, number[]>,
};

/** 7.0 Plinko multiplier tables: rows 8/12/16 x risk low/med/high
 *  (10/14 kept for backward compatibility). Every table has the SAME
 *  exact RTP 96.3-96.7% under the binomial cell distribution
 *  P(cell k) = C(rows,k)/2^rows; only volatility differs:
 *  low = frequent small wins, high = rare huge edges, center ~x0.2-0.3.
 *  Verified analytically in tests + 1M-ball simulation per combination. */
export const PLINKO = {
  rows: [8, 12, 16] as const,
  legacyRows: [10, 14] as const,
  targetRtp: 0.965,
  tables: {
    8: {
      low:  [4.64, 2.04, 1.11, 0.93, 0.56, 0.93, 1.11, 2.04, 4.64],
      med:  [12.25, 3.5, 1.31, 0.61, 0.35, 0.61, 1.31, 3.5, 12.25],
      high: [23.48, 4.7, 1.41, 0.31, 0.16, 0.31, 1.41, 4.7, 23.48],
    },
    10: {
      low:  [3.98, 2.7, 1.75, 1.12, 0.78, 0.68, 0.78, 1.12, 1.75, 2.7, 3.98],
      med:  [13.78, 7.2, 3.21, 1.16, 0.41, 0.3, 0.41, 1.16, 3.21, 7.2, 13.78],
      high: [35.06, 13.78, 4.17, 0.82, 0.12, 0.08, 0.12, 0.82, 4.17, 13.78, 35.06],
    },
    12: {
      low:  [5.63, 2.81, 1.69, 1.22, 1.03, 0.94, 0.66, 0.94, 1.03, 1.22, 1.69, 2.81, 5.63],
      med:  [24.06, 9.62, 3.85, 1.92, 1.06, 0.58, 0.38, 0.58, 1.06, 1.92, 3.85, 9.62, 24.06],
      high: [74.02, 20.56, 6.58, 2.47, 0.82, 0.25, 0.16, 0.25, 0.82, 2.47, 6.58, 20.56, 74.02],
    },
    14: {
      low:  [4.37, 3.33, 2.48, 1.81, 1.31, 0.98, 0.8, 0.75, 0.8, 0.98, 1.31, 1.81, 2.48, 3.33, 4.37],
      med:  [18.87, 12.03, 7.14, 3.86, 1.87, 0.84, 0.47, 0.41, 0.47, 0.84, 1.87, 3.86, 7.14, 12.03, 18.87],
      high: [64.33, 33.74, 15.76, 6.26, 1.97, 0.48, 0.16, 0.14, 0.14, 0.48, 1.97, 6.26, 15.76, 33.74, 64.33],
    },
    16: {
      low:  [8.11, 4.05, 2.23, 1.62, 1.32, 1.11, 1.01, 0.91, 0.71, 0.91, 1.01, 1.11, 1.32, 1.62, 2.23, 4.05, 8.11],
      med:  [48.3, 19.32, 7.51, 3.76, 2.15, 1.29, 1.07, 0.64, 0.43, 0.64, 1.07, 1.29, 2.15, 3.76, 7.51, 19.32, 48.3],
      high: [228.05, 60.81, 18.24, 7.6, 3.8, 1.82, 0.46, 0.3, 0.3, 0.3, 0.46, 1.82, 3.8, 7.6, 18.24, 60.81, 228.05],
    },
  } as Record<number, Record<'low' | 'med' | 'high', number[]>>,
};
