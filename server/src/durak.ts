// Lucky Chips 9.0 — Durak (подкидной / переводной), pure logic + bots.
// No DB, no I/O. Bots receive ONLY public state + their own hand, so they
// architecturally cannot see other hands or the deck order.
import { randomInt } from 'node:crypto';

export type Suit = 0 | 1 | 2 | 3; // ♠ ♥ ♦ ♣
export interface Card { suit: Suit; rank: number } // rank 2..14 (11 J,12 Q,13 K,14 A)
export const cardId = (c: Card) => `${c.suit}:${c.rank}`;
export const parseCard = (s: string): Card => { const [suit, rank] = s.split(':').map(Number); return { suit: suit as Suit, rank }; };

export type DurakMode = 'podkidnoy' | 'perevodnoy';
export type Difficulty = 'novice' | 'normal' | 'pro' | 'expert';
export interface DurakConfig { players: number; deck: 24 | 36 | 52; mode: DurakMode }

export const DECK_RANKS: Record<number, number[]> = {
  24: [9, 10, 11, 12, 13, 14],
  36: [6, 7, 8, 9, 10, 11, 12, 13, 14],
  52: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
};
/** Validation: deck must cover 6 cards per player plus the trump card left
 *  in the talon. 24 -> max 3 players, 36 -> max 5, 52 -> max 6 (game cap). */
export function validateConfig(cfg: DurakConfig): string | null {
  if (![24, 36, 52].includes(cfg.deck)) return 'Колода должна быть 24, 36 или 52 карты';
  if (!Number.isInteger(cfg.players) || cfg.players < 2 || cfg.players > 6) return 'Участников должно быть от 2 до 6';
  if (cfg.deck < cfg.players * 6 + 1) return `Колоды из ${cfg.deck} карт не хватит на ${cfg.players} игроков (нужно минимум ${cfg.players * 6 + 1})`;
  if (!['podkidnoy', 'perevodnoy'].includes(cfg.mode)) return 'Режим: podkidnoy или perevodnoy';
  return null;
}
export const maxPlayersForDeck = (deck: number) => Math.min(6, Math.floor((deck - 1) / 6));

export type Phase = 'attack' | 'defense' | 'throw' | 'take-throw' | 'finished';
export interface TablePair { attack: Card; defense: Card | null }
export interface PlayerState { hand: Card[]; out: boolean; place: number | null }
export interface DurakState {
  cfg: DurakConfig;
  players: PlayerState[];
  deck: Card[];            // talon, trump card is deck[0] (bottom, drawn last)
  trumpSuit: Suit;
  trumpCard: Card;
  discard: Card[];         // отбой, never returns to the deck
  table: TablePair[];
  attacker: number;
  defender: number;
  phase: Phase;
  passed: number[];        // seats that passed in throw phase
  defenderHandAtStart: number;
  bout: number;
  loser: number | null;    // seat, null on draw / unfinished
  draw: boolean;
  surrendered: number | null;
  log: string[];
}
export type ActionType = 'attack' | 'defend' | 'throw' | 'transfer' | 'take' | 'pass' | 'surrender';
export interface DurakAction { type: ActionType; card?: Card; targetIndex?: number }

export type Rng = () => number; // [0,1)
export const cryptoRng: Rng = () => randomInt(0, 1_000_000) / 1_000_000;
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function buildDeck(deckSize: 24 | 36 | 52): Card[] {
  const out: Card[] = [];
  for (const suit of [0, 1, 2, 3] as Suit[]) for (const rank of DECK_RANKS[deckSize]) out.push({ suit, rank });
  return out;
}

export function newGame(cfg: DurakConfig, rng: Rng = cryptoRng): DurakState {
  const err = validateConfig(cfg); if (err) throw new Error(err);
  const deck = buildDeck(cfg.deck);
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  const players: PlayerState[] = Array.from({ length: cfg.players }, () => ({ hand: [], out: false, place: null }));
  for (let round = 0; round < 6; round++) for (let p = 0; p < cfg.players; p++) players[p].hand.push(deck.pop()!);
  const trumpCard = deck[0]; // bottom card, drawn last
  const trumpSuit = trumpCard.suit;
  // First attacker: holder of the lowest trump; if nobody has one, seat 0.
  let attacker = 0, best = 99;
  players.forEach((pl, i) => pl.hand.forEach(c => { if (c.suit === trumpSuit && c.rank < best) { best = c.rank; attacker = i; } }));
  const state: DurakState = {
    cfg, players, deck, trumpSuit, trumpCard, discard: [], table: [],
    attacker, defender: nextActive({ players } as DurakState, attacker),
    phase: 'attack', passed: [], defenderHandAtStart: 6, bout: 1,
    loser: null, draw: false, surrendered: null, log: [],
  };
  state.defenderHandAtStart = players[state.defender].hand.length;
  return state;
}

function nextActive(s: DurakState, from: number): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (!s.players[i].out) return i; }
  return from;
}
export const activeSeats = (s: DurakState) => s.players.map((p, i) => i).filter(i => !s.players[i].out);
export const beats = (def: Card, atk: Card, trump: Suit) =>
  (def.suit === atk.suit && def.rank > atk.rank) || (def.suit === trump && atk.suit !== trump);
export const tableRanks = (s: DurakState) => {
  const set = new Set<number>();
  for (const p of s.table) { set.add(p.attack.rank); if (p.defense) set.add(p.defense.rank); }
  return set;
};
export const attackLimit = (s: DurakState) => Math.min(6, s.defenderHandAtStart);
export const undefended = (s: DurakState) => s.table.filter(p => !p.defense);

/** Whose move it is right now (seat), or null when finished. */
export function currentActor(s: DurakState): number | null {
  if (s.phase === 'finished') return null;
  if (s.phase === 'attack') return s.attacker;
  if (s.phase === 'defense') return s.defender;
  // throw / take-throw: non-defenders in order from attacker, skipping passed/out
  const n = s.players.length;
  for (let k = 0; k < n; k++) {
    const i = (s.attacker + k) % n;
    if (i === s.defender || s.players[i].out || s.passed.includes(i)) continue;
    return i;
  }
  return null;
}

export function legalActions(s: DurakState, seat: number): DurakAction[] {
  if (s.phase === 'finished' || s.players[seat].out) return [];
  const hand = s.players[seat].hand;
  const out: DurakAction[] = [];
  if (s.phase === 'attack' && seat === s.attacker) {
    for (const c of hand) out.push({ type: 'attack', card: c });
  } else if (s.phase === 'defense' && seat === s.defender) {
    s.table.forEach((pair, idx) => {
      if (pair.defense) return;
      for (const c of hand) if (beats(c, pair.attack, s.trumpSuit)) out.push({ type: 'defend', card: c, targetIndex: idx });
    });
    if (s.cfg.mode === 'perevodnoy' && s.table.length > 0 && s.table.every(p => !p.defense)
      && new Set(s.table.map(p => p.attack.rank)).size === 1) {
      const rank = s.table[0].attack.rank;
      const next = nextActive(s, seat);
      if (next !== seat && s.players[next].hand.length >= s.table.length + 1)
        for (const c of hand) if (c.rank === rank) out.push({ type: 'transfer', card: c });
    }
    out.push({ type: 'take' });
  } else if ((s.phase === 'throw' || s.phase === 'take-throw') && seat === currentActor(s)) {
    if (s.table.length < attackLimit(s)) {
      const ranks = tableRanks(s);
      for (const c of hand) if (ranks.has(c.rank)) out.push({ type: 'throw', card: c });
    }
    out.push({ type: 'pass' });
  }
  // Surrender is allowed for any active player at any stage of the bout,
  // not only for the player whose turn it is.
  out.push({ type: 'surrender' });
  return out;
}

function removeFromHand(s: DurakState, seat: number, card: Card) {
  const hand = s.players[seat].hand;
  const i = hand.findIndex(c => c.suit === card.suit && c.rank === card.rank);
  if (i < 0) throw new Error('Карты нет в руке');
  hand.splice(i, 1);
}

function drawUp(s: DurakState, defenderTook: boolean) {
  // Order: attacker, other throwers clockwise, defender last (skipped if took).
  const order: number[] = [];
  const n = s.players.length;
  for (let k = 0; k < n; k++) { const i = (s.attacker + k) % n; if (i !== s.defender && !s.players[i].out) order.push(i); }
  if (!defenderTook && !s.players[s.defender].out) order.push(s.defender);
  for (const seat of order) {
    while (s.players[seat].hand.length < 6 && s.deck.length > 0) s.players[seat].hand.push(s.deck.pop()!);
  }
}

function checkEnd(s: DurakState): boolean {
  if (s.deck.length > 0) return false;
  let place = s.players.filter(p => p.out).length;
  for (const p of s.players) if (!p.out && p.hand.length === 0) { p.out = true; p.place = ++place; }
  const remaining = activeSeats(s);
  if (remaining.length === 0) { s.phase = 'finished'; s.draw = true; s.loser = null; return true; }
  if (remaining.length === 1) { s.phase = 'finished'; s.loser = remaining[0]; s.draw = false; return true; }
  return false;
}

function resolveBito(s: DurakState) {
  for (const p of s.table) { s.discard.push(p.attack); if (p.defense) s.discard.push(p.defense); }
  s.table = []; s.passed = [];
  drawUp(s, false);
  if (checkEnd(s)) return;
  s.attacker = s.players[s.defender].out ? nextActive(s, s.defender) : s.defender;
  s.defender = nextActive(s, s.attacker);
  s.defenderHandAtStart = s.players[s.defender].hand.length;
  s.phase = 'attack'; s.bout++;
}
function resolveTake(s: DurakState) {
  const def = s.defender;
  for (const p of s.table) { s.players[def].hand.push(p.attack); if (p.defense) s.players[def].hand.push(p.defense); }
  s.table = []; s.passed = [];
  drawUp(s, true);
  if (checkEnd(s)) return;
  s.attacker = nextActive(s, def); // defender skips a turn
  s.defender = nextActive(s, s.attacker);
  s.defenderHandAtStart = s.players[s.defender].hand.length;
  s.phase = 'attack'; s.bout++;
}

/** Apply an action; throws Error with a user-facing message when illegal. */
export function applyAction(s: DurakState, seat: number, action: DurakAction): DurakState {
  if (s.phase === 'finished') throw new Error('Партия завершена');
  const legal = legalActions(s, seat);
  const match = legal.some(a => a.type === action.type
    && (!a.card || (action.card && a.card.suit === action.card.suit && a.card.rank === action.card.rank))
    && (a.targetIndex === undefined || action.targetIndex === undefined || a.targetIndex === action.targetIndex));
  if (!match) throw new Error('Недопустимый ход');
  switch (action.type) {
    case 'attack': {
      removeFromHand(s, seat, action.card!);
      s.table.push({ attack: action.card!, defense: null });
      s.phase = 'defense';
      break;
    }
    case 'defend': {
      const idx = action.targetIndex ?? s.table.findIndex(p => !p.defense && beats(action.card!, p.attack, s.trumpSuit));
      if (idx < 0 || s.table[idx].defense || !beats(action.card!, s.table[idx].attack, s.trumpSuit)) throw new Error('Эта карта не бьёт');
      removeFromHand(s, seat, action.card!);
      s.table[idx].defense = action.card!;
      if (undefended(s).length === 0) { s.phase = 'throw'; s.passed = []; maybeAutoBito(s); }
      break;
    }
    case 'transfer': {
      removeFromHand(s, seat, action.card!);
      s.table.push({ attack: action.card!, defense: null });
      const oldDefender = s.defender;
      s.defender = nextActive(s, oldDefender);
      s.attacker = oldDefender;
      s.defenderHandAtStart = s.players[s.defender].hand.length;
      s.phase = 'defense';
      break;
    }
    case 'take': {
      s.phase = 'take-throw'; s.passed = [];
      maybeAutoTake(s);
      break;
    }
    case 'throw': {
      removeFromHand(s, seat, action.card!);
      s.table.push({ attack: action.card!, defense: null });
      s.passed = [];
      if (s.phase === 'throw') { s.phase = 'defense'; }
      else maybeAutoTake(s);
      break;
    }
    case 'pass': {
      s.passed.push(seat);
      if (s.phase === 'throw') maybeAutoBito(s); else maybeAutoTake(s);
      break;
    }
    case 'surrender': {
      s.surrendered = seat;
      s.players[seat].out = true;
      s.discard.push(...s.players[seat].hand); s.players[seat].hand = [];
      for (const p of s.table) { s.discard.push(p.attack); if (p.defense) s.discard.push(p.defense); }
      s.table = [];
      const remaining = activeSeats(s);
      if (remaining.length <= 1) { s.phase = 'finished'; s.loser = seat; s.draw = false; }
      else {
        drawUp(s, false);
        if (!checkEnd(s)) {
          // Next attacker after the surrendered seat; never an out player
          // (checkEnd may have just marked empty-handed players out).
          s.attacker = nextActive(s, seat);
          s.defender = nextActive(s, s.attacker);
          s.defenderHandAtStart = s.players[s.defender].hand.length;
          s.phase = 'attack'; s.bout++;
        }
      }
      break;
    }
  }
  ensurePlayable(s);
  return s;
}

/** Safety net: a non-finished game must always have a legal move for the
 *  current actor. Repairs states that would otherwise deadlock (out player
 *  as attacker/defender, empty-handed attacker while the deck is not empty,
 *  nobody left to throw). Normal play never triggers this. */
export function ensurePlayable(s: DurakState): DurakState {
  for (let guard = 0; guard < 16 && s.phase !== 'finished'; guard++) {
    // Players only leave the game between bouts: an empty hand mid-bout
    // (e.g. defender just played their last card) is not an exit yet.
    if (s.phase === 'attack' && s.table.length === 0 && checkEnd(s)) break;
    const actor = currentActor(s);
    if (actor === null) {
      if (s.phase === 'throw') { resolveBito(s); continue; }
      if (s.phase === 'take-throw') { resolveTake(s); continue; }
      s.attacker = nextActive(s, s.attacker);
      s.defender = nextActive(s, s.attacker);
      s.defenderHandAtStart = s.players[s.defender].hand.length;
      continue;
    }
    if (s.phase === 'attack' && (s.players[s.attacker].out || s.players[s.defender].out || s.attacker === s.defender)) {
      s.attacker = s.players[s.attacker].out ? nextActive(s, s.attacker) : s.attacker;
      if (s.players[s.defender].out || s.defender === s.attacker) s.defender = nextActive(s, s.attacker);
      s.defenderHandAtStart = s.players[s.defender].hand.length;
      continue;
    }
    if (s.phase === 'attack' && s.players[s.attacker].hand.length === 0) {
      if (s.deck.length > 0) { drawUp(s, false); continue; }
      s.players[s.attacker].out = true;
      if (checkEnd(s)) break;
      s.attacker = nextActive(s, s.attacker);
      s.defender = nextActive(s, s.attacker);
      s.defenderHandAtStart = s.players[s.defender].hand.length;
      continue;
    }
    const legal = legalActions(s, actor).filter(a => a.type !== 'surrender');
    if (legal.length > 0) break;
    // No legal move: resolve the bout in the only rules-consistent way.
    if (s.phase === 'defense') { s.phase = 'take-throw'; s.passed = []; maybeAutoTake(s); continue; }
    if (s.phase === 'throw') { resolveBito(s); continue; }
    if (s.phase === 'take-throw') { resolveTake(s); continue; }
    break;
  }
  return s;
}
function throwersDone(s: DurakState): boolean {
  return currentActor(s) === null || s.table.length >= attackLimit(s);
}
function maybeAutoBito(s: DurakState) {
  if (s.phase !== 'throw') return;
  // If nobody can possibly throw (all passed / limit), bout is beaten.
  if (throwersDone(s)) resolveBito(s);
}
function maybeAutoTake(s: DurakState) {
  if (s.phase !== 'take-throw') return;
  if (throwersDone(s)) resolveTake(s);
}

/** Invariant: every deck card exists exactly once across all zones. */
export function checkInvariants(s: DurakState): string | null {
  const seen = new Map<string, number>();
  const add = (c: Card) => seen.set(cardId(c), (seen.get(cardId(c)) ?? 0) + 1);
  s.players.forEach(p => p.hand.forEach(add));
  s.deck.forEach(add); s.discard.forEach(add);
  s.table.forEach(p => { add(p.attack); if (p.defense) add(p.defense); });
  if (seen.size !== s.cfg.deck) return `card count ${seen.size} != ${s.cfg.deck}`;
  for (const [id, n] of seen) if (n !== 1) return `duplicate ${id} x${n}`;
  return null;
}

// ---------------------------------------------------------------- bots
/** Public information a bot may use: table, discard (seen cards), counts. */
export interface PublicView {
  cfg: DurakConfig; trumpSuit: Suit; trumpCard: Card; deckCount: number;
  table: TablePair[]; discard: Card[]; handCounts: number[]; out: boolean[];
  attacker: number; defender: number; phase: Phase; passed: number[];
  defenderHandAtStart: number;
}
export function publicView(s: DurakState): PublicView {
  return {
    cfg: s.cfg, trumpSuit: s.trumpSuit, trumpCard: s.trumpCard, deckCount: s.deck.length,
    table: s.table.map(p => ({ attack: p.attack, defense: p.defense })),
    discard: [...s.discard], handCounts: s.players.map(p => p.hand.length),
    out: s.players.map(p => p.out), attacker: s.attacker, defender: s.defender,
    phase: s.phase, passed: [...s.passed], defenderHandAtStart: s.defenderHandAtStart,
  };
}
const cardValue = (c: Card, trump: Suit) => c.rank + (c.suit === trump ? 20 : 0);

export function botAction(view: PublicView, hand: Card[], seat: number, difficulty: Difficulty, rng: Rng = cryptoRng): DurakAction {
  // Rebuild a minimal state shell so legalActions works on public data only.
  const shell: DurakState = {
    cfg: view.cfg, trumpSuit: view.trumpSuit, trumpCard: view.trumpCard,
    players: view.handCounts.map((n, i) => ({ hand: i === seat ? [...hand] : Array.from({ length: n }, () => ({ suit: 0 as Suit, rank: 2 })), out: view.out[i], place: null })),
    deck: Array.from({ length: view.deckCount }, () => view.trumpCard),
    discard: view.discard, table: view.table.map(p => ({ ...p })),
    attacker: view.attacker, defender: view.defender, phase: view.phase,
    passed: [...view.passed], defenderHandAtStart: view.defenderHandAtStart,
    bout: 1, loser: null, draw: false, surrendered: null, log: [],
  };
  const legal = legalActions(shell, seat).filter(a => a.type !== 'surrender');
  if (!legal.length) return { type: 'pass' };
  const mistakeP = difficulty === 'novice' ? 0.35 : difficulty === 'normal' ? 0.12 : difficulty === 'pro' ? 0.04 : 0;
  if (rng() < mistakeP) return legal[Math.floor(rng() * legal.length)];

  const seen = new Set([...view.discard, ...view.table.flatMap(p => p.defense ? [p.attack, p.defense] : [p.attack])].map(cardId));
  const endgame = view.deckCount === 0;
  const sorted = [...hand].sort((a, b) => cardValue(a, view.trumpSuit) - cardValue(b, view.trumpSuit));

  if (view.phase === 'attack') {
    // Expert/pro: lead low non-trump; endgame: lead what defender likely can't beat.
    const nonTrump = sorted.filter(c => c.suit !== view.trumpSuit);
    const pick = endgame && difficulty !== 'novice'
      ? (nonTrump.filter(c => c.rank >= 12).sort((a, b) => b.rank - a.rank)[0] ?? nonTrump[0] ?? sorted[0])
      : (nonTrump[0] ?? sorted[0]);
    return { type: 'attack', card: pick };
  }
  if (view.phase === 'defense') {
    const transfers = legal.filter(a => a.type === 'transfer');
    if (transfers.length && (difficulty === 'pro' || difficulty === 'expert' || rng() < 0.5)) {
      // Transfer with a non-trump card when possible — saves defense resources.
      const t = transfers.find(a => a.card!.suit !== view.trumpSuit) ?? transfers[0];
      if (difficulty === 'expert' || t.card!.suit !== view.trumpSuit) return t;
    }
    const defends = legal.filter(a => a.type === 'defend');
    if (!defends.length) return { type: 'take' };
    // Cost of defending everything: greedy cheapest cover per undefended card.
    const undef = view.table.map((p, i) => ({ p, i })).filter(x => !x.p.defense);
    const used = new Set<string>(); let cost = 0; const plan: DurakAction[] = [];
    for (const { p, i } of undef) {
      const options = hand.filter(c => beats(c, p.attack, view.trumpSuit) && !used.has(cardId(c)))
        .sort((a, b) => cardValue(a, view.trumpSuit) - cardValue(b, view.trumpSuit));
      if (!options.length) { cost = Infinity; break; }
      used.add(cardId(options[0])); cost += cardValue(options[0], view.trumpSuit);
      plan.push({ type: 'defend', card: options[0], targetIndex: i });
    }
    if (!isFinite(cost)) return { type: 'take' };
    // Take instead of burning many trumps early; expert counts seen trumps.
    const trumpsUsed = plan.filter(a => a.card!.suit === view.trumpSuit).length;
    const seenTrumps = [...seen].filter(id => Number(id.split(':')[0]) === view.trumpSuit).length;
    const takeThreshold = difficulty === 'expert' ? (seenTrumps > 4 ? 3 : 2) : 2;
    if (!endgame && view.deckCount > 6 && trumpsUsed >= takeThreshold && view.table.length <= 2) return { type: 'take' };
    if (endgame && hand.length <= plan.length && hand.length - plan.length === 0) return plan[0]; // go out
    return plan[0];
  }
  // throw / take-throw
  const throws = legal.filter(a => a.type === 'throw');
  if (!throws.length) return { type: 'pass' };
  const cheap = throws.sort((a, b) => cardValue(a.card!, view.trumpSuit) - cardValue(b.card!, view.trumpSuit));
  // Don't throw trumps at a defender who is taking (gift) unless endgame.
  if (view.phase === 'take-throw' && !endgame) {
    const nonTrump = cheap.filter(a => a.card!.suit !== view.trumpSuit && a.card!.rank <= 11);
    return nonTrump[0] ?? { type: 'pass' };
  }
  if (difficulty === 'novice') return cheap[0];
  const pick = cheap.find(a => a.card!.suit !== view.trumpSuit) ?? (endgame ? cheap[0] : null);
  return pick ?? { type: 'pass' };
}

/** Play a full bot-vs-bot game. Returns final state; throws on invariant break. */
export function simulateBotGame(cfg: DurakConfig, difficulties: Difficulty[], rng: Rng): DurakState {
  const s = newGame(cfg, rng);
  let guard = 0;
  while (s.phase !== 'finished') {
    if (++guard > 20000) throw new Error('game did not finish');
    const actor = currentActor(s);
    if (actor === null) throw new Error('no actor but not finished');
    const action = botAction(publicView(s), s.players[actor].hand, actor, difficulties[actor % difficulties.length], rng);
    applyAction(s, actor, action);
    const inv = checkInvariants(s);
    if (inv) throw new Error('invariant: ' + inv);
  }
  return s;
}
