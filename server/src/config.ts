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
    levelXp: (level: number) => 100 * (level - 1) * (level - 1),
    pearlsPerLevel: (level: number) => level * 2,
  },
  rateLimitPerMinute: 120,
  breakReminderMinutes: 45,
  games: {
    blackjack: { name: 'Блэкджек', rtp: 97.0, decks: 6, blackjackPays: 1.5 },
    roulette: { name: 'Рулетка', rtp: 97.3 },
    slots: { name: 'Слоты', rtp: 96.5 },
    mines: { name: 'Мины', rtp: 97.0 },
    crash: { name: 'Краш', rtp: 97.0 },
    dice: { name: 'Кости', rtp: 97.0 },
    coin: { name: 'Орёл и решка', rtp: 97.0 },
    plinko: { name: 'Плинко', rtp: 96.5 },
  } as Record<string, { name: string; rtp: number; decks?: number; blackjackPays?: number }>,
};

export function levelFromXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1;
}
export function maxBetForLevel(level: number): number {
  return level >= CONFIG.limits.vipLevel ? CONFIG.limits.vipMaxBet : CONFIG.limits.maxBet;
}
