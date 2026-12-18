import { randFloat } from './rng.js';

/**
 * Texas Hold'em engine vs bots. Pure logic: no DB, no HTTP.
 * The human is always players[0]; stacks live inside the table and persist
 * between hands. The engine never touches any external balance.
 */

export type Suit = 's' | 'h' | 'd' | 'c';
export interface Card { rank: number; suit: Suit } // rank 2..14 (11=J,12=Q,13=K,14=A)

export type Personality = 'cautious' | 'aggressive' | 'pro' | 'novice' | 'bluffer' | 'unpredictable';
export type Difficulty = 'easy' | 'normal' | 'hard';
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'finished';

export interface PlayerState {
  id: string;
  name: string;
  isBot: boolean;
  personality: Personality | null;
  stack: number;
  holeCards: Card[];
  folded: boolean;
  allIn: boolean;
  betThisRound: number;
  totalBet: number; // total contributed this hand
  lastAction: string | null;
  /** internal: has acted since last full raise on this street */
  acted: boolean;
  /** internal: acted before an incomplete all-in raise, may not re-raise */
  raiseLocked: boolean;
  /** chips won in the last finished hand */
  wonLastHand: number;
}

export interface PotResult {
  amount: number;
  eligible: number[];
  winners: number[];
}

export interface HandResult {
  showdown: boolean;
  pots: PotResult[];
  payouts: Record<number, number>;
  handNames: Record<number, string>;
}

export interface PokerTable {
  players: PlayerState[];
  deck: Card[];
  board: Card[];
  pot: number;
  dealerIndex: number;
  currentPlayer: number | null;
  street: Street;
  currentBet: number;
  minRaise: number; // minimum raise increment over currentBet
  smallBlind: number;
  bigBlind: number;
  handNumber: number;
  difficulty: Difficulty;
  startingStack: number;
  showdownReached: boolean;
  lastResult: HandResult | null;
  log: string[];
}

export interface CreateTableOpts {
  botCount: number; // 3..6
  difficulty?: Difficulty;
  smallBlind?: number;
  bigBlind?: number;
  playerStack?: number;
  botStacks?: number;
  playerName?: string;
  rng?: () => number;
}

export type PokerAction =
  | { type: 'fold' | 'check' | 'call' | 'allin' }
  | { type: 'raise' | 'bet'; amount: number }; // amount = raise TO (total betThisRound)

export interface LegalActions {
  fold: boolean;
  check: boolean;
  call: number; // chips to add to call, 0 if nothing to call
  minRaiseTo: number | null;
  maxRaiseTo: number; // betThisRound + stack
  allIn: number; // chips to add to go all-in
}

export interface HandValue {
  category: number; // 0 high card .. 8 straight flush
  name: string;
  tiebreak: number[];
}

const BOT_NAMES = ['Витя «Туз»', 'Мадам Фортуна', 'Коля Блеф', 'Профессор', 'Лёха', 'Баронесса', 'Тихий Дон', 'Фартовый'];
const PERSONALITIES: Personality[] = ['cautious', 'aggressive', 'pro', 'novice', 'bluffer', 'unpredictable'];
export const PERSONALITY_NAMES: Record<Personality, string> = {
  cautious: 'Осторожный', aggressive: 'Агрессивный', pro: 'Профессионал',
  novice: 'Новичок', bluffer: 'Любитель блефа', unpredictable: 'Непредсказуемый',
};

const RANK_LABEL: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const SUIT_LABEL: Record<Suit, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
export function cardToString(c: Card): string {
  return `${RANK_LABEL[c.rank] ?? c.rank}${SUIT_LABEL[c.suit]}`;
}

function buildDeck(): Card[] {
  const suits: Suit[] = ['s', 'h', 'd', 'c'];
  const deck: Card[] = [];
  for (const suit of suits) for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
  return deck;
}

function shuffleWith<T>(deck: T[], rng: () => number): T[] {
  const a = [...deck];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function createTable(opts: CreateTableOpts): PokerTable {
  const botCount = Math.max(3, Math.min(6, Math.floor(opts.botCount)));
  const rng = opts.rng ?? randFloat;
  const smallBlind = opts.smallBlind ?? 10;
  const bigBlind = opts.bigBlind ?? smallBlind * 2;
  const playerStack = opts.playerStack ?? 2000;
  const botStacks = opts.botStacks ?? playerStack;

  const names = shuffleWith(BOT_NAMES, rng);
  const personalities = [...PERSONALITIES];
  for (let i = personalities.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [personalities[i], personalities[j]] = [personalities[j], personalities[i]];
  }

  const mk = (id: string, name: string, isBot: boolean, personality: Personality | null, stack: number): PlayerState => ({
    id, name, isBot, personality, stack,
    holeCards: [], folded: false, allIn: false,
    betThisRound: 0, totalBet: 0, lastAction: null,
    acted: false, raiseLocked: false, wonLastHand: 0,
  });

  const players: PlayerState[] = [mk('player', opts.playerName ?? 'Вы', false, null, playerStack)];
  for (let i = 0; i < botCount; i++) {
    players.push(mk(`bot-${i + 1}`, `${names[i]} (бот)`, true, personalities[i % personalities.length], botStacks));
  }

  return {
    players, deck: [], board: [], pot: 0,
    dealerIndex: players.length - 1, // first startHand moves dealer to the human
    currentPlayer: null, street: 'finished',
    currentBet: 0, minRaise: bigBlind,
    smallBlind, bigBlind, handNumber: 0,
    difficulty: opts.difficulty ?? 'normal',
    startingStack: botStacks,
    showdownReached: false, lastResult: null, log: [],
  };
}

function log(table: PokerTable, msg: string) {
  table.log.push(msg);
  if (table.log.length > 200) table.log.splice(0, table.log.length - 200);
}

function syncPot(table: PokerTable) {
  table.pot = table.players.reduce((s, p) => s + p.totalBet, 0);
}

function postChips(table: PokerTable, idx: number, amount: number): number {
  const p = table.players[idx];
  const paid = Math.min(p.stack, amount);
  p.stack -= paid;
  p.betThisRound += paid;
  p.totalBet += paid;
  if (p.stack === 0) p.allIn = true;
  syncPot(table);
  return paid;
}

const active = (table: PokerTable) => table.players.filter((p) => !p.folded);
const canAct = (table: PokerTable) => table.players.filter((p) => !p.folded && !p.allIn);

function nextIndex(table: PokerTable, from: number, pred: (p: PlayerState) => boolean): number | null {
  const n = table.players.length;
  for (let i = 1; i <= n; i++) {
    const idx = (from + i) % n;
    if (pred(table.players[idx])) return idx;
  }
  return null;
}

export function startHand(table: PokerTable, rng: () => number = randFloat): PokerTable {
  const human = table.players[0];
  if (human.stack <= 0) {
    table.street = 'finished';
    table.currentPlayer = null;
    log(table, 'У вас закончились фишки. Игра за столом завершена.');
    return table;
  }
  for (const p of table.players) {
    if (p.isBot && p.stack <= 0) {
      p.stack = table.startingStack;
      log(table, `${p.name} докупился до ${table.startingStack} фишек.`);
    }
    p.holeCards = []; p.folded = false; p.allIn = false;
    p.betThisRound = 0; p.totalBet = 0; p.lastAction = null;
    p.acted = false; p.raiseLocked = false; p.wonLastHand = 0;
  }
  table.board = [];
  table.pot = 0;
  table.showdownReached = false;
  table.lastResult = null;
  table.handNumber += 1;
  table.dealerIndex = (table.dealerIndex + 1) % table.players.length;
  table.deck = shuffleWith(buildDeck(), rng);
  table.street = 'preflop';
  table.minRaise = table.bigBlind;

  const n = table.players.length;
  for (let round = 0; round < 2; round++) {
    for (let i = 1; i <= n; i++) {
      table.players[(table.dealerIndex + i) % n].holeCards.push(table.deck.pop()!);
    }
  }
  const sbIdx = (table.dealerIndex + 1) % n;
  const bbIdx = (table.dealerIndex + 2) % n;
  postChips(table, sbIdx, table.smallBlind);
  table.players[sbIdx].lastAction = `Малый блайнд ${table.players[sbIdx].betThisRound}`;
  postChips(table, bbIdx, table.bigBlind);
  table.players[bbIdx].lastAction = `Большой блайнд ${table.players[bbIdx].betThisRound}`;
  table.currentBet = Math.max(...table.players.map((p) => p.betThisRound));
  log(table, `Раздача #${table.handNumber}. Дилер: ${table.players[table.dealerIndex].name}. Блайнды ${table.smallBlind}/${table.bigBlind}.`);

  table.currentPlayer = nextIndex(table, bbIdx, (p) => !p.folded && !p.allIn);
  advanceIfRoundOver(table);
  return table;
}

export function legalActions(table: PokerTable, playerIdx: number): LegalActions | null {
  const p = table.players[playerIdx];
  if (!p || p.folded || p.allIn) return null;
  if (table.street === 'finished' || table.street === 'showdown') return null;
  if (table.currentPlayer !== playerIdx) return null;
  const toCall = Math.max(0, table.currentBet - p.betThisRound);
  const maxRaiseTo = p.betThisRound + p.stack;
  const canRaise = !p.raiseLocked && maxRaiseTo > table.currentBet;
  return {
    fold: true,
    check: toCall === 0,
    call: Math.min(toCall, p.stack),
    minRaiseTo: canRaise ? Math.min(table.currentBet + table.minRaise, maxRaiseTo) : null,
    maxRaiseTo,
    allIn: p.stack,
  };
}

export function applyAction(table: PokerTable, playerIdx: number, action: PokerAction): PokerTable {
  const legal = legalActions(table, playerIdx);
  if (!legal) throw new Error('Сейчас не ваш ход');
  const p = table.players[playerIdx];
  const toCall = Math.max(0, table.currentBet - p.betThisRound);

  switch (action.type) {
    case 'fold': {
      p.folded = true;
      p.lastAction = 'Фолд';
      log(table, `${p.name}: фолд`);
      break;
    }
    case 'check': {
      if (toCall > 0) throw new Error('Нельзя чекнуть: нужно уравнять ставку');
      p.lastAction = 'Чек';
      log(table, `${p.name}: чек`);
      break;
    }
    case 'call': {
      if (toCall === 0) throw new Error('Нечего уравнивать');
      const paid = postChips(table, playerIdx, toCall);
      p.lastAction = p.allIn ? `Колл, олл-ин ${p.betThisRound}` : `Колл ${p.betThisRound}`;
      log(table, `${p.name}: колл ${paid}${p.allIn ? ' (олл-ин)' : ''}`);
      break;
    }
    case 'raise':
    case 'bet':
    case 'allin': {
      const raiseTo = action.type === 'allin' ? p.betThisRound + p.stack : Math.floor((action as { amount: number }).amount);
      if (!Number.isFinite(raiseTo) || raiseTo <= p.betThisRound) throw new Error('Некорректная ставка');
      if (raiseTo > p.betThisRound + p.stack) throw new Error('Ставка больше стека');
      if (raiseTo <= table.currentBet) {
        // all-in for less than the current bet = call
        if (action.type !== 'allin') throw new Error('Повышение должно быть больше текущей ставки');
        const paid = postChips(table, playerIdx, p.stack);
        p.lastAction = `Олл-ин ${p.betThisRound}`;
        log(table, `${p.name}: олл-ин ${paid}`);
        break;
      }
      if (p.raiseLocked) throw new Error('Торговля не переоткрыта: можно только колл или фолд');
      const increment = raiseTo - table.currentBet;
      const isAllIn = raiseTo === p.betThisRound + p.stack;
      if (increment < table.minRaise && !isAllIn) {
        throw new Error(`Минимальное повышение: до ${table.currentBet + table.minRaise}`);
      }
      const wasBet = table.currentBet > 0;
      postChips(table, playerIdx, raiseTo - p.betThisRound);
      if (increment >= table.minRaise) {
        // full raise reopens betting
        table.minRaise = increment;
        for (const other of table.players) {
          if (other !== p && !other.folded && !other.allIn) { other.acted = false; other.raiseLocked = false; }
        }
      } else {
        // incomplete all-in raise: players who already acted may only call/fold
        for (const other of table.players) {
          if (other !== p && other.acted && !other.folded && !other.allIn) other.raiseLocked = true;
        }
      }
      table.currentBet = raiseTo;
      p.lastAction = p.allIn ? `Олл-ин ${raiseTo}` : wasBet ? `Рейз до ${raiseTo}` : `Ставка ${raiseTo}`;
      log(table, `${p.name}: ${p.lastAction.toLowerCase()}`);
      break;
    }
    default:
      throw new Error('Неизвестное действие');
  }

  p.acted = true;
  advanceIfRoundOver(table);
  return table;
}

function bettingRoundComplete(table: PokerTable): boolean {
  return canAct(table).every((p) => p.acted && p.betThisRound === table.currentBet);
}

function advanceIfRoundOver(table: PokerTable) {
  // Hand won by folds
  if (active(table).length === 1) {
    const winnerIdx = table.players.findIndex((p) => !p.folded);
    awardPots(table, false);
    log(table, `${table.players[winnerIdx].name} забирает банк ${table.lastResult?.payouts[winnerIdx] ?? 0} без вскрытия.`);
    return;
  }
  if (!bettingRoundComplete(table)) {
    const cur = table.currentPlayer !== null ? table.players[table.currentPlayer] : null;
    if (cur && !cur.folded && !cur.allIn && !(cur.acted && cur.betThisRound === table.currentBet)) return;
    const from = table.currentPlayer ?? table.dealerIndex;
    table.currentPlayer = nextIndex(table, from, (p) => !p.folded && !p.allIn && !(p.acted && p.betThisRound === table.currentBet));
    if (table.currentPlayer !== null) return;
  }
  // Betting round closed: move to next street or runout/showdown.
  for (const p of table.players) { p.betThisRound = 0; p.acted = false; p.raiseLocked = false; }
  table.currentBet = 0;
  table.minRaise = table.bigBlind;

  const dealTo = (count: number) => { while (table.board.length < count) table.board.push(table.deck.pop()!); };
  if (table.street === 'preflop') { table.street = 'flop'; dealTo(3); log(table, `Флоп: ${table.board.map(cardToString).join(' ')}`); }
  else if (table.street === 'flop') { table.street = 'turn'; dealTo(4); log(table, `Тёрн: ${cardToString(table.board[3])}`); }
  else if (table.street === 'turn') { table.street = 'river'; dealTo(5); log(table, `Ривер: ${cardToString(table.board[4])}`); }
  else if (table.street === 'river') { showdown(table); return; }

  if (canAct(table).length <= 1) {
    // Everyone else is all-in: run out the board.
    dealTo(5);
    showdown(table);
    return;
  }
  table.currentPlayer = nextIndex(table, table.dealerIndex, (p) => !p.folded && !p.allIn);
}

function showdown(table: PokerTable) {
  table.street = 'showdown';
  table.showdownReached = true;
  awardPots(table, true);
}

function awardPots(table: PokerTable, isShowdown: boolean) {
  const n = table.players.length;
  const payouts: Record<number, number> = {};
  const handNames: Record<number, string> = {};
  const pots: PotResult[] = [];

  if (!isShowdown) {
    const winnerIdx = table.players.findIndex((p) => !p.folded);
    const amount = table.players.reduce((s, p) => s + p.totalBet, 0);
    pots.push({ amount, eligible: [winnerIdx], winners: [winnerIdx] });
    payouts[winnerIdx] = amount;
  } else {
    // Side pots by contribution layers (folded players' chips are dead money).
    const levels = [...new Set(table.players.map((p) => p.totalBet).filter((v) => v > 0))].sort((a, b) => a - b);
    let prev = 0;
    for (const level of levels) {
      const contributors = table.players.filter((p) => p.totalBet >= level).length;
      const amount = (level - prev) * contributors;
      const eligible = table.players
        .map((p, i) => ({ p, i }))
        .filter(({ p }) => !p.folded && p.totalBet >= level)
        .map(({ i }) => i);
      prev = level;
      if (amount === 0) continue;
      if (eligible.length === 0) {
        // Dead layer (all contributors folded): goes to the previous pot.
        if (pots.length) pots[pots.length - 1].amount += amount;
        continue;
      }
      const last = pots[pots.length - 1];
      if (last && last.eligible.join(',') === eligible.join(',')) last.amount += amount;
      else pots.push({ amount, eligible, winners: [] });
    }
    for (const pot of pots) {
      let best: HandValue | null = null;
      for (const idx of pot.eligible) {
        const value = evaluateHand([...table.players[idx].holeCards, ...table.board]);
        handNames[idx] = value.name;
        if (!best || compareHandValues(value, best) > 0) { best = value; pot.winners = [idx]; }
        else if (compareHandValues(value, best) === 0) pot.winners.push(idx);
      }
      const share = Math.floor(pot.amount / pot.winners.length);
      let remainder = pot.amount - share * pot.winners.length;
      // Odd chips go to winners earliest left of the dealer.
      const ordered = [...pot.winners].sort((a, b) => ((a - table.dealerIndex - 1 + n) % n) - ((b - table.dealerIndex - 1 + n) % n));
      for (const idx of ordered) {
        payouts[idx] = (payouts[idx] ?? 0) + share + (remainder > 0 ? 1 : 0);
        if (remainder > 0) remainder--;
      }
      const names = pot.winners.map((i) => table.players[i].name).join(', ');
      log(table, `Банк ${pot.amount}: ${names} (${handNames[pot.winners[0]] ?? ''})`);
    }
  }

  for (const [idx, amount] of Object.entries(payouts)) {
    const p = table.players[Number(idx)];
    p.stack += amount;
    p.wonLastHand = amount;
  }
  table.lastResult = { showdown: isShowdown, pots, payouts, handNames };
  table.pot = 0;
  table.currentPlayer = null;
  table.street = 'finished';
}

// ---------------------------------------------------------------- hand evaluation

const CATEGORY_NAMES = [
  'Старшая карта', 'Пара', 'Две пары', 'Тройка', 'Стрит',
  'Флеш', 'Фулл-хаус', 'Каре', 'Стрит-флеш',
];

export function evaluateHand(cards: Card[]): HandValue {
  if (cards.length < 5) throw new Error('Нужно минимум 5 карт');
  const ranksDesc = cards.map((c) => c.rank).sort((a, b) => b - a);

  // Flush
  const bySuit = new Map<Suit, number[]>();
  for (const c of cards) {
    const arr = bySuit.get(c.suit) ?? [];
    arr.push(c.rank);
    bySuit.set(c.suit, arr);
  }
  let flushRanks: number[] | null = null;
  for (const arr of bySuit.values()) {
    if (arr.length >= 5) flushRanks = arr.sort((a, b) => b - a);
  }

  const straightHigh = (ranks: number[]): number | null => {
    const set = new Set(ranks);
    if (set.has(14)) set.add(1); // wheel A-2-3-4-5
    for (let high = 14; high >= 5; high--) {
      if ([0, 1, 2, 3, 4].every((d) => set.has(high - d))) return high;
    }
    return null;
  };

  if (flushRanks) {
    const sf = straightHigh(flushRanks);
    if (sf) return { category: 8, name: CATEGORY_NAMES[8], tiebreak: [sf] };
  }

  const counts = new Map<number, number>();
  for (const r of ranksDesc) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()]
    .map(([rank, count]) => ({ rank, count }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);
  const kickers = (exclude: number[], take: number) =>
    ranksDesc.filter((r) => !exclude.includes(r)).slice(0, take);

  if (groups[0].count === 4) {
    return { category: 7, name: CATEGORY_NAMES[7], tiebreak: [groups[0].rank, ...kickers([groups[0].rank], 1)] };
  }
  if (groups[0].count === 3 && groups[1] && groups[1].count >= 2) {
    return { category: 6, name: CATEGORY_NAMES[6], tiebreak: [groups[0].rank, groups[1].rank] };
  }
  if (flushRanks) {
    return { category: 5, name: CATEGORY_NAMES[5], tiebreak: flushRanks.slice(0, 5) };
  }
  const st = straightHigh(ranksDesc);
  if (st) return { category: 4, name: CATEGORY_NAMES[4], tiebreak: [st] };
  if (groups[0].count === 3) {
    return { category: 3, name: CATEGORY_NAMES[3], tiebreak: [groups[0].rank, ...kickers([groups[0].rank], 2)] };
  }
  if (groups[0].count === 2 && groups[1] && groups[1].count === 2) {
    const pairs = [groups[0].rank, groups[1].rank].sort((a, b) => b - a);
    return { category: 2, name: CATEGORY_NAMES[2], tiebreak: [...pairs, ...kickers(pairs, 1)] };
  }
  if (groups[0].count === 2) {
    return { category: 1, name: CATEGORY_NAMES[1], tiebreak: [groups[0].rank, ...kickers([groups[0].rank], 3)] };
  }
  return { category: 0, name: CATEGORY_NAMES[0], tiebreak: ranksDesc.slice(0, 5) };
}

export function compareHandValues(a: HandValue, b: HandValue): number {
  if (a.category !== b.category) return a.category - b.category;
  const len = Math.max(a.tiebreak.length, b.tiebreak.length);
  for (let i = 0; i < len; i++) {
    const d = (a.tiebreak[i] ?? 0) - (b.tiebreak[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// ---------------------------------------------------------------- bot AI

interface PersonalityParams { aggression: number; looseness: number; bluff: number; raiseFreq: number }
const PERSONALITY_PARAMS: Record<Personality, PersonalityParams> = {
  cautious: { aggression: 0.25, looseness: -0.08, bluff: 0.02, raiseFreq: 0.35 },
  aggressive: { aggression: 0.85, looseness: 0.08, bluff: 0.12, raiseFreq: 0.75 },
  pro: { aggression: 0.6, looseness: 0.0, bluff: 0.07, raiseFreq: 0.65 },
  novice: { aggression: 0.35, looseness: 0.16, bluff: 0.03, raiseFreq: 0.3 },
  bluffer: { aggression: 0.8, looseness: 0.05, bluff: 0.28, raiseFreq: 0.7 },
  unpredictable: { aggression: 0.55, looseness: 0.1, bluff: 0.15, raiseFreq: 0.55 },
};

/** Preflop strength 0..1, Chen-formula inspired. Only uses own hole cards. */
function preflopStrength(hole: Card[]): number {
  const [a, b] = [...hole].sort((x, y) => y.rank - x.rank);
  const highScore = a.rank === 14 ? 10 : a.rank === 13 ? 8 : a.rank === 12 ? 7 : a.rank === 11 ? 6 : a.rank / 2;
  let score: number;
  if (a.rank === b.rank) {
    score = Math.max(5, highScore * 2);
  } else {
    score = highScore;
    if (a.suit === b.suit) score += 2;
    const gap = a.rank - b.rank - 1;
    score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && a.rank < 12) score += 1; // straight potential
  }
  return Math.max(0.03, Math.min(1, score / 20));
}

/** Postflop strength 0..1 from made hand + draws. Own cards + board only. */
function postflopStrength(hole: Card[], board: Card[]): number {
  const all = [...hole, ...board];
  const value = evaluateHand(all);
  const base = [0.18, 0.42, 0.62, 0.74, 0.84, 0.88, 0.94, 0.98, 0.995][value.category];
  // A pair using only the board is much weaker than a pair with a hole card.
  let strength = base;
  if (value.category <= 2) {
    const boardRanks = new Set(board.map((c) => c.rank));
    const holePair = hole[0].rank === hole[1].rank;
    const usesHole = hole.some((c) => boardRanks.has(c.rank)) || holePair;
    if (!usesHole) strength -= 0.16;
    // Top pair / overpair bonus
    const topBoard = Math.max(...board.map((c) => c.rank));
    if (holePair && hole[0].rank > topBoard) strength += 0.14;
    else if (hole.some((c) => c.rank === topBoard)) strength += 0.08;
  }
  // Draws (only before the river)
  if (board.length < 5) {
    const suitCount = new Map<Suit, number>();
    for (const c of all) suitCount.set(c.suit, (suitCount.get(c.suit) ?? 0) + 1);
    if ([...suitCount.values()].some((v) => v === 4)) strength += 0.14; // flush draw
    const ranks = new Set(all.map((c) => c.rank));
    if (ranks.has(14)) ranks.add(1);
    let straightDraw = false;
    for (let high = 14; high >= 5 && !straightDraw; high--) {
      const have = [0, 1, 2, 3, 4].filter((d) => ranks.has(high - d)).length;
      if (have === 4) straightDraw = true;
    }
    if (straightDraw && value.category < 4) strength += 0.1;
    const overcards = hole.filter((c) => c.rank > Math.max(...board.map((x) => x.rank))).length;
    if (value.category === 0) strength += overcards * 0.04;
  }
  return Math.max(0.02, Math.min(0.995, strength));
}

export function botDecide(table: PokerTable, playerIdx: number, rng: () => number = randFloat): PokerAction {
  const p = table.players[playerIdx];
  const legal = legalActions(table, playerIdx);
  if (!legal) return { type: 'fold' };
  const params = PERSONALITY_PARAMS[p.personality ?? 'pro'];
  const opponents = active(table).length - 1;

  let strength = table.board.length === 0
    ? preflopStrength(p.holeCards)
    : postflopStrength(p.holeCards, table.board);
  // More opponents -> need a stronger hand. Position: later is better.
  strength = Math.pow(strength, 1 + 0.12 * Math.max(0, opponents - 1));
  const n = table.players.length;
  const posFromDealer = (playerIdx - table.dealerIndex + n) % n;
  const latePosition = posFromDealer >= n - 2 || posFromDealer === 0;
  if (latePosition) strength += 0.03;

  const noiseScale = table.difficulty === 'easy' ? 0.16 : table.difficulty === 'hard' ? 0.04 : 0.09;
  strength += (rng() - 0.5) * 2 * noiseScale + params.looseness;
  if (p.personality === 'unpredictable') strength += (rng() - 0.5) * 0.25;
  strength = Math.max(0, Math.min(1, strength));

  const pot = table.pot;
  const toCall = legal.call;
  const bluffing = rng() < params.bluff * (table.difficulty === 'easy' ? 0.6 : 1);

  const raiseAction = (targetPotFraction: number): PokerAction => {
    if (legal.minRaiseTo === null) return toCall > 0 ? { type: 'call' } : { type: 'check' };
    const desired = Math.round((table.currentBet + Math.max(table.bigBlind, pot * targetPotFraction)) / 10) * 10;
    const raiseTo = Math.max(legal.minRaiseTo, Math.min(desired, legal.maxRaiseTo));
    if (raiseTo >= legal.maxRaiseTo) return { type: 'allin' };
    return { type: 'raise', amount: raiseTo };
  };

  if (toCall === 0) {
    const betThreshold = 0.55 - params.aggression * 0.18;
    if (strength > betThreshold && rng() < 0.35 + params.raiseFreq * 0.6) {
      return raiseAction(0.4 + params.aggression * 0.5);
    }
    if (bluffing && rng() < 0.5) return raiseAction(0.5);
    return { type: 'check' };
  }

  const potOdds = toCall / (pot + toCall);
  const callThreshold = potOdds + 0.04 - params.looseness;
  // Short stack: shove or fold with decent equity.
  if (p.stack <= toCall * 2.5 && strength > 0.45 && legal.minRaiseTo !== null) return { type: 'allin' };
  if (strength > 0.82 && rng() < params.raiseFreq) return raiseAction(0.7 + params.aggression * 0.6);
  if (strength > 0.68 && rng() < params.raiseFreq * 0.7) return raiseAction(0.55);
  if (bluffing && toCall <= pot * 0.6 && rng() < 0.45) return raiseAction(0.65);
  if (strength >= callThreshold) return { type: 'call' };
  // Novices and loose players sometimes call anyway.
  if (rng() < Math.max(0, params.looseness) * 1.2 && toCall <= table.bigBlind * 3) return { type: 'call' };
  return { type: 'fold' };
}

// ---------------------------------------------------------------- public view

export interface PublicPlayer extends Omit<PlayerState, 'holeCards' | 'acted' | 'raiseLocked'> {
  holeCards: Card[] | null; // null = hidden
  isDealer: boolean;
  isCurrent: boolean;
}

export interface PublicPokerView extends Omit<PokerTable, 'deck' | 'players'> {
  players: PublicPlayer[];
  legalActions: LegalActions | null;
}

/** State safe to send to the client: no deck, bots' cards hidden until showdown. */
export function publicView(table: PokerTable): PublicPokerView {
  const { deck: _deck, players, ...rest } = table;
  return {
    ...structuredClone(rest),
    players: players.map((p, i) => {
      const { holeCards, acted: _a, raiseLocked: _r, ...pub } = p;
      const reveal = !p.isBot || (table.showdownReached && !p.folded);
      return {
        ...structuredClone(pub),
        holeCards: reveal ? structuredClone(holeCards) : null,
        isDealer: i === table.dealerIndex,
        isCurrent: i === table.currentPlayer,
      };
    }),
    legalActions: table.currentPlayer === 0 ? legalActions(table, 0) : null,
  };
}

/** Per-viewer view for online tables: only the viewer's own cards are visible
 *  (plus revealed showdown hands). Never leaks other players' hole cards. */
export function viewerView(table: PokerTable, viewerIdx: number): PublicPokerView {
  const { deck: _deck, players, ...rest } = table;
  return {
    ...structuredClone(rest),
    players: players.map((p, i) => {
      const { holeCards, acted: _a, raiseLocked: _r, ...pub } = p;
      const reveal = i === viewerIdx || (table.showdownReached && !p.folded);
      return {
        ...structuredClone(pub),
        holeCards: reveal ? structuredClone(holeCards) : null,
        isDealer: i === table.dealerIndex,
        isCurrent: i === table.currentPlayer,
      };
    }),
    legalActions: table.currentPlayer === viewerIdx ? legalActions(table, viewerIdx) : null,
  };
}
