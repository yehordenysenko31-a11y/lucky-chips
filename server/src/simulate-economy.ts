/** Economy simulation: 30 days, 3 play styles, 2000 players each.
 * Inflow: start 5000, bonus cycle 1000->5000 (5.0: claimable any time;
 * simulated conservatively as ONE claim per active day — unlimited claims
 * are an owner-design farm for virtual chips, noted in the report),
 * quest rewards, rescue.
 * Outflow: house edge on wager (RTP 97% rounds), shop collection, weekly VIP pass.
 * Bets scale mildly with balance (players raise stakes as they get richer), capped.
 * Tuning goal: engaged players neither grow infinitely (VIP+shop sinks absorb
 * the generous daily bonus) nor stay bankrupt (bonus+rescue floor). */
import { writeFileSync } from 'node:fs';
import { CONFIG, levelFromXp } from './config.js';
import { LEVEL_REWARDS } from './progression.js';

interface Style { name: string; roundsPerDay: number; betPct: number; betCap: number; activeDaysProb: number; questReward: number; shopPerWeek: number; vip: boolean }
const STYLES: Style[] = [
  { name: 'casual', roundsPerDay: 20, betPct: 0.01, betCap: 200, activeDaysProb: 0.7, questReward: 400, shopPerWeek: 5000, vip: false },
  { name: 'regular', roundsPerDay: 60, betPct: 0.015, betCap: 1000, activeDaysProb: 0.9, questReward: 900, shopPerWeek: 6000, vip: true },
  { name: 'highroller', roundsPerDay: 150, betPct: 0.02, betCap: 2500, activeDaysProb: 0.95, questReward: 900, shopPerWeek: 15000, vip: true },
];
const PLAYERS = 2000, DAYS = 30;
const summary: Record<string, any> = {};

for (const style of STYLES) {
  const finals: number[] = [];
  let rescues = 0, totalBonus = 0, totalQuests = 0, totalShop = 0, totalVip = 0, totalWagered = 0, totalLevelRewards = 0, totalLevels = 0;
  for (let p = 0; p < PLAYERS; p++) {
    let balance = CONFIG.startChips;
    let streak = 0;
    let xp = 0, claimedLevel = 1;
    for (let day = 0; day < DAYS; day++) {
      if (Math.random() > style.activeDaysProb) continue; // 5.0: cycle does not reset
      streak++;
      const bonus = CONFIG.dailyBonus[(streak - 1) % 7];
      balance += bonus; totalBonus += bonus;
      balance += style.questReward; totalQuests += style.questReward;
      for (let r = 0; r < style.roundsPerDay; r++) {
        if (balance < CONFIG.limits.minBet) { balance += CONFIG.rescueChips; rescues++; }
        const bet = Math.max(CONFIG.limits.minBet, Math.min(style.betCap, Math.round(balance * style.betPct), balance));
        balance -= bet; totalWagered += bet;
        if (Math.random() < 0.5) balance += Math.floor(bet * 1.94); // RTP 97%
        xp += CONFIG.xp.perRoundBase + Math.min(CONFIG.xp.perRoundBetCap, Math.floor(Math.sqrt(bet)));
      }
      // level-up rewards claimed on the Path (chips part; pearls/items excluded)
      const lvl = levelFromXp(xp);
      while (claimedLevel < lvl) {
        claimedLevel++;
        const r = LEVEL_REWARDS.find(x => x.level === claimedLevel);
        if (r?.chips) { balance += r.chips; totalLevelRewards += r.chips; }
      }
      if (day % 7 === 6) {
        balance += 9000; totalQuests += 9000; // weekly quests (3 of 12, avg ~3000 chips each in rewards mix)
        if (style.vip && balance > CONFIG.vipPass.costChips) { balance -= CONFIG.vipPass.costChips; totalVip += CONFIG.vipPass.costChips; }
        const spend = Math.min(style.shopPerWeek, Math.max(0, balance - 2000));
        balance -= spend; totalShop += spend;
      }
    }
    totalLevels += levelFromXp(xp);
    finals.push(balance);
  }
  finals.sort((a, b) => a - b);
  const median = finals[Math.floor(PLAYERS / 2)];
  summary[style.name] = {
    medianBalanceDay30: median,
    p10: finals[Math.floor(PLAYERS * 0.1)], p90: finals[Math.floor(PLAYERS * 0.9)],
    avgRescuesPerPlayer: Math.round(rescues / PLAYERS * 10) / 10,
    avgInflowPerPlayer: Math.round((totalBonus + totalQuests + totalLevelRewards) / PLAYERS),
    avgLevelRewardsPerPlayer: Math.round(totalLevelRewards / PLAYERS),
    avgLevelDay30: Math.round(totalLevels / PLAYERS * 10) / 10,
    avgShopSpendPerPlayer: Math.round(totalShop / PLAYERS),
    avgVipSpendPerPlayer: Math.round(totalVip / PLAYERS),
    avgWageredPerPlayer: Math.round(totalWagered / PLAYERS),
    avgHouseEdgeLossPerPlayer: Math.round(totalWagered / PLAYERS * 0.03),
  };
  console.log(`${style.name.padEnd(12)} median day30=${median.toLocaleString()}  p10=${summary[style.name].p10.toLocaleString()}  p90=${summary[style.name].p90.toLocaleString()}  rescues/player=${summary[style.name].avgRescuesPerPlayer}`);
}
if (process.env.SIM_NO_WRITE === '1') console.log('\n(SIM_NO_WRITE=1: docs/economy-results.json not written)');
else {
  writeFileSync(new URL('../../docs/economy-results.json', import.meta.url),
    JSON.stringify({ playersPerStyle: PLAYERS, days: DAYS, date: new Date().toISOString(), summary }, null, 2));
  console.log('\nSaved to docs/economy-results.json');
}
