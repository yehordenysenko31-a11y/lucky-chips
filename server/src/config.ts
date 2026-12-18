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
  rateLimitPerMinute: 120,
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
    keno: { name: 'Кено', rtp: 96.0 },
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
