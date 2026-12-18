/** RTP simulation: >=100k rounds per game. Run: npm run simulate */
import { writeFileSync } from 'node:fs';
import {
  newShoe, handValue, isBlackjack, roulettePayout, SLOT_MACHINES, spinSlotsOnce, slotsExactRtp,
  minesMultiplier, COIN_MULTIPLIER, PLINKO_TABLES, plinkoExactRtp, dropPlinko, randInt,
} from './games.js';
import { hiloProbabilities, drawKeno, kenoPayout, generateScratch, SCRATCH_TICKETS, spinWheel, WHEEL_SEGMENTS, wheelExpectedValue } from './games2.js';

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
// Hi-Lo: always pick the likelier side, cash out after 3 correct guesses
{
  let returned = 0;
  for (let i = 0; i < N; i++) {
    const deck = Array.from({ length: 52 }, (_, k) => 2 + (k % 13));
    for (let k = deck.length - 1; k > 0; k--) { const j = randInt(k + 1); [deck[k], deck[j]] = [deck[j], deck[k]]; }
    let current = deck.pop()!; const seen = [current]; let mult = 1; let alive = true;
    for (let step = 0; step < 3; step++) {
      const p = hiloProbabilities(current, seen);
      const higher = p.higher >= p.lower;
      const next = deck.pop()!;
      if ((higher && next > current) || (!higher && next < current)) {
        mult *= higher ? p.multHigher : p.multLower; current = next; seen.push(next);
      } else { alive = false; break; }
    }
    if (alive) returned += mult;
  }
  record('hilo', N, returned, 'likelier side, cash out after 3 (each step EV=0.97, so 3 steps = 0.97^3 ≈ 91.3%; cash out after 1 step = 97%)');
}
// Keno 7.0: 5 and 10 picks, 20 drawn of 80 (full 1M sim: simulate:keno-plinko)
for (const picks of [[3, 11, 27, 42, 68], [3, 11, 19, 27, 35, 42, 51, 60, 68, 77]]) {
  let returned = 0;
  for (let i = 0; i < N; i++) {
    const drawn = drawKeno();
    const matches = picks.filter(n => drawn.includes(n)).length;
    returned += kenoPayout(picks.length, matches);
  }
  record(`keno:${picks.length}picks`, N, returned, `${picks.length} picks, 20 drawn of 80, exact RTP 93%`);
}
// Scratch: exact RTP per ticket
for (const t of SCRATCH_TICKETS) {
  let returned = 0;
  const n = Math.min(N, 100000);
  for (let i = 0; i < n; i++) returned += generateScratch(t.id).payoutChips / t.price;
  results[`scratch:${t.id}`] = { rounds: n, wagered: n, returned: Math.round(returned), rtp: Math.round(returned / n * 10000) / 100, strategy: `ticket ${t.price} chips` };
}
// Dice: exact number x5.7 / Coin / Plinko med
{
  let returned = 0;
  for (let i = 0; i < N; i++) if (randInt(6) + 1 === 5) returned += 5.7;
  record('dice', N, returned, 'exact number, pays x5.7');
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

// Wheel: free spins, no wager — report expected chips per spin instead of RTP
{
  let chips = 0, pearls = 0;
  for (let i = 0; i < N; i++) {
    const seg = WHEEL_SEGMENTS[spinWheel()];
    if (seg.kind === 'chips') chips += seg.amount ?? 0;
    if (seg.kind === 'pearls') pearls += seg.amount ?? 0;
  }
  const ev = wheelExpectedValue();
  results['wheel'] = { rounds: N, wagered: 0, returned: Math.round(chips), rtp: 0,
    strategy: `free spin, avg ${(chips / N).toFixed(1)} chips + ${(pearls / N).toFixed(3)} pearls/spin (exact EV ${ev.chips.toFixed(1)} chips + ${ev.pearls.toFixed(3)} pearls, items excluded)` };
}
// Poker vs bots has no fixed RTP (player-vs-bots, rake-free): not simulated.

console.log(`RTP simulation, ${N.toLocaleString()} rounds per game\n`);
for (const [game, r] of Object.entries(results)) {
  const ok = r.wagered === 0 ? 'EV ' : r.rtp >= 95 && r.rtp <= 98 ? 'OK ' : 'OUT';
  console.log(`${ok} ${game.padEnd(16)} RTP ${r.rtp.toFixed(2)}%  (${r.strategy})`);
}
if (process.env.SIM_NO_WRITE === '1') console.log('\n(SIM_NO_WRITE=1: docs/rtp-results.json not written)');
else {
  writeFileSync(new URL('../../docs/rtp-results.json', import.meta.url), JSON.stringify({ roundsPerGame: N, date: new Date().toISOString(), results }, null, 2));
  console.log('\nSaved to docs/rtp-results.json');
}
