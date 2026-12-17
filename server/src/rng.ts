import { randomBytes, randomInt, createHash, createHmac } from 'node:crypto';

/** Cryptographically secure integer in [0, maxExclusive). */
export function randInt(maxExclusive: number): number {
  return randomInt(maxExclusive);
}
/** Float in [0,1) from crypto bytes. */
export function randFloat(): number {
  return randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
}
export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---- Provably fair (crash & mines) ----
export function newServerSeed(): string {
  return randomBytes(32).toString('hex');
}
export function hashSeed(serverSeed: string): string {
  return createHash('sha256').update(serverSeed).digest('hex');
}
function hmacHex(serverSeed: string, clientSeed: string, nonce: number, game: string): string {
  return createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}:${game}`).digest('hex');
}
/** Crash point from fair hash. House edge 3%: P(crash >= x) ≈ 0.97/x for x>1. */
export function crashPointFromSeed(serverSeed: string, clientSeed: string, nonce: number): number {
  const hex = hmacHex(serverSeed, clientSeed, nonce, 'crash');
  const h = parseInt(hex.slice(0, 13), 16); // 52 bits
  const e = 2 ** 52;
  if (h % 33 === 0) return 1.0; // instant bust ≈3%
  const point = Math.floor((100 * e - h) / (e - h)) / 100;
  return Math.max(1.0, Math.min(point, 10000));
}
/** Mine positions (0..24) from fair hash via Fisher–Yates driven by HMAC stream. */
export function minePositionsFromSeed(serverSeed: string, clientSeed: string, nonce: number, mines: number): number[] {
  const cells = Array.from({ length: 25 }, (_, i) => i);
  let counter = 0;
  let pool: number[] = [];
  const nextInt = (max: number) => {
    if (pool.length === 0) {
      const hex = createHmac('sha256', serverSeed)
        .update(`${clientSeed}:${nonce}:mines:${counter++}`).digest('hex');
      pool = [];
      for (let i = 0; i + 8 <= hex.length; i += 8) pool.push(parseInt(hex.slice(i, i + 8), 16));
    }
    return pool.shift()! % max;
  };
  for (let i = cells.length - 1; i > 0; i--) {
    const j = nextInt(i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells.slice(0, mines).sort((a, b) => a - b);
}
