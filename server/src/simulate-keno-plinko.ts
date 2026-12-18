/** 7.0 RTP simulation: Keno 1,000,000 rounds per pick count (1..10) and
 *  Plinko 1,000,000 balls per rows x risk (9 combinations).
 *  Run: npm run simulate:keno-plinko [rounds]
 *  Pure math, no DB access — never touches production data.
 *  Uses a fast seeded PRNG (mulberry32); production games use crypto RNG,
 *  the distributions simulated here are identical. */
import { KENO_TABLE, kenoExactRtp, kenoWinChance, kenoProbabilities } from './games2.js';
import { PLINKO_TABLES, plinkoExactRtp, plinkoVolatility } from './games.js';

const N = Number(process.argv[2] ?? 1_000_000);
let seed = 0xC0FFEE;
function rand(): number {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

console.log(`=== KENO (80 field, 20 drawn) — ${N.toLocaleString()} rounds per pick count, bet 1 ===`);
console.log('picks | exact RTP | sim RTP | exact win% | sim win% | sim profit%');
const pool = new Int32Array(80);
for (let picks = 1; picks <= 10; picks++) {
  const table = KENO_TABLE[picks];
  let returned = 0, wins = 0, profits = 0;
  for (let round = 0; round < N; round++) {
    for (let i = 0; i < 80; i++) pool[i] = i + 1;
    let matches = 0;
    // player picks are numbers 1..picks; draw 20 via partial Fisher-Yates
    for (let i = 0; i < 20; i++) {
      const j = i + Math.floor(rand() * (80 - i));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
      if (pool[i] <= picks) matches++;
    }
    const mult = table[matches];
    returned += mult;
    if (mult > 0) wins++;
    if (mult > 1) profits++;
  }
  console.log(
    `${String(picks).padStart(5)} | ${(kenoExactRtp(picks) * 100).toFixed(2)}% | ${(returned / N * 100).toFixed(2)}% | ` +
    `${(kenoWinChance(picks) * 100).toFixed(1)}% | ${(wins / N * 100).toFixed(1)}% | ${(profits / N * 100).toFixed(1)}%`);
  void kenoProbabilities;
}

// 50 rounds at bet 100 sanity (owner check): balance must not steadily grow.
for (const picks of [5, 10]) {
  let balance = 0;
  for (let round = 0; round < 50; round++) {
    for (let i = 0; i < 80; i++) pool[i] = i + 1;
    let matches = 0;
    for (let i = 0; i < 20; i++) {
      const j = i + Math.floor(rand() * (80 - i));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
      if (pool[i] <= picks) matches++;
    }
    balance += 100 * KENO_TABLE[picks][matches] - 100;
  }
  console.log(`keno 50 rounds bet=100 picks=${picks}: net ${balance >= 0 ? '+' : ''}${Math.round(balance)} chips`);
}

console.log(`\n=== PLINKO — ${N.toLocaleString()} balls per rows x risk, bet 1 ===`);
console.log('rows | risk | exact RTP | sim RTP | volatility (sd)');
for (const rows of [8, 12, 16]) {
  for (const risk of ['low', 'med', 'high'] as const) {
    const table = PLINKO_TABLES[rows][risk];
    let returned = 0;
    for (let ball = 0; ball < N; ball++) {
      // path = rows fair coin flips; cell = number of right steps
      let cell = 0;
      let bits = Math.floor(rand() * 2 ** rows);
      while (bits) { cell += bits & 1; bits >>= 1; }
      returned += table[cell];
    }
    console.log(
      `${String(rows).padStart(4)} | ${risk.padEnd(4)} | ${(plinkoExactRtp(table) * 100).toFixed(2)}% | ` +
      `${(returned / N * 100).toFixed(2)}% | ${plinkoVolatility(table).toFixed(2)}`);
  }
}
