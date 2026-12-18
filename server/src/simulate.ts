/** RTP simulation: >=100k rounds per game. Run: npm run simulate */
import { writeFileSync } from 'node:fs';
import {
  newShoe, handValue, isBlackjack, roulettePayout, SLOT_MACHINES, spinSlotsOnce, slotsExactRtp,
  minesMultiplier, diceMultiplier, COIN_MULTIPLIER, PLINKO_TABLES, plinkoExactRtp, dropPlinko, randInt,
} from './games.js';
import { crashPointFromSeed, newServerSeed } from './rng.js';

const N = Number(process.argv[2] ?? 100000);
const results: Record<string, { rounds: number; wagered: number; returned: number; rtp: number; strategy: string }> = {};
function record(game: string, wagered: number, returned: number, strategy: string) {
  results[game] = { rounds: N, wagered, returned: Math.round(returned), rtp: Math.round(returned / wagered * 10000) / 100, strategy };
}

// Blackjack: basic hit/stand decisions without double/split, 6 decks, BJ 3:2.
// Optimal play with double/split returns ~99%, so displayed RTP ~97% is conservative.
{
  let returned = 0;
  for (let i = 0; i < N; i++) {
    const shoe = newShoe(6);
    const player = [shoe.pop()!, shoe.pop()!];
    const dealer = [shoe.pop()!, shoe.pop()!];
    if (isBlackjack(player) && !isBlackjack(dealer)) { returned += 2.5; continue; }
    if (isBlackjack(dealer)) { if (isBlackjack(player)) returned += 1; continue; }
    const dealerUp = dealer[0].rank === 'A' ? 11 : ['K','Q','J'].includes(dealer[0].rank) ? 10 : parseInt(dealer[0].rank, 10);
    while (true) {
      const { total, soft } = handValue(player);
      const hit = soft ? total < 18 : total <= 11 || (total < 17 && dealerUp >= 7);
      if (!hit || total >= 21) break;
      player.push(shoe.pop()!);
    }
    const pt = handValue(player).total;
    if (pt > 21) continue;
    while (handValue(dealer).total < 17) dealer.push(shoe.pop()!);
    const dt = handValue(dealer).total;
    if (dt > 21 || pt > dt) returned += 2;
    else if (pt === dt) returned += 1;
  }
  record('blackjack', N, returned, 'basic hit/stand decisions, no double/split (optimal play returns more)');
}
// Roulette: red
{
  let returned = 0;
  for (let i = 0; i < N; i++) returned += roulettePayout([{ type: 'red', amount: 1 }], randInt(37));
  record('roulette', N, returned, 'red');
}
// Slots both machines incl. free spins (no retrigger)
for (const m of SLOT_MACHINES) {
  let returned = 0;
  for (let i = 0; i < N; i++) {
    const spin = spinSlotsOnce(m);
    returned += spin.multiplier;
    if (spin.scatters >= 3) for (let f = 0; f < m.freeSpins; f++) returned += spinSlotsOnce(m).multiplier;
  }
  record(`slots:${m.id}`, N, returned, `exact RTP ${(slotsExactRtp(m) * 100).toFixed(2)}%`);
}
// Mines: 3 mines, reveal 5 safe cells, cash out
{
  let returned = 0;
  const mult = minesMultiplier(3, 5);
  for (let i = 0; i < N; i++) {
    const mines = new Set<number>();
    while (mines.size < 3) mines.add(randInt(25));
    let alive = true;
    for (let cell = 0; cell < 5; cell++) if (mines.has(cell)) { alive = false; break; }
    if (alive) returned += mult;
  }
  record('mines', N, returned, `3 mines, cash out after 5 cells at x${mult}`);
}
// Crash: auto-cashout x2.00, provably-fair points
{
  let returned = 0;
  const seed = newServerSeed();
  for (let i = 0; i < N; i++) if (crashPointFromSeed(seed, 'simulation', i) > 2.0) returned += 2.0;
  record('crash', N, returned, 'auto-cashout x2.00');
}
// Dice under 50 / Coin / Plinko med
{
  let returned = 0;
  const { multiplier } = diceMultiplier(50, 'under');
  for (let i = 0; i < N; i++) if (randInt(10000) / 100 < 50) returned += multiplier;
  record('dice', N, returned, 'under 50');
}
{
  let returned = 0;
  for (let i = 0; i < N; i++) if (randInt(2) === 0) returned += COIN_MULTIPLIER;
  record('coin', N, returned, 'heads');
}
for (const rows of [8, 10, 12, 14, 16]) {
  for (const risk of ['low', 'med', 'high']) {
    let returned = 0;
    for (let i = 0; i < N; i++) returned += PLINKO_TABLES[rows][risk][dropPlinko(rows).bin];
    record(`plinko:${rows}:${risk}`, N, returned, `exact RTP ${(plinkoExactRtp(PLINKO_TABLES[rows][risk]) * 100).toFixed(2)}%`);
  }
}

console.log(`RTP simulation, ${N.toLocaleString()} rounds per game\n`);
for (const [game, r] of Object.entries(results)) {
  const ok = r.rtp >= 95 && r.rtp <= 98 ? 'OK ' : 'OUT';
  console.log(`${ok} ${game.padEnd(16)} RTP ${r.rtp.toFixed(2)}%  (${r.strategy})`);
}
writeFileSync(new URL('../../docs/rtp-results.json', import.meta.url), JSON.stringify({ roundsPerGame: N, date: new Date().toISOString(), results }, null, 2));
console.log('\nSaved to docs/rtp-results.json');
