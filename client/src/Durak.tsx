import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { PlayingCard } from './art';
import Character from './Character';
import { GameShell, type Ctx } from './Games';

/**
 * 9.0 Durak screen. Self-contained: setup, open tables, ranked queue,
 * table with fan hand (tap + drag), opponents around the table, rules.
 * Server contract is read defensively (parallel server work): card may be
 * "AS"/"10H" string or {rank,suit} object; state fields have fallbacks.
 */

type CardT = { rank: string; suit: string; raw: any; key: string };
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const SUIT_ORDER: Record<string, number> = { spades: 0, hearts: 1, clubs: 2, diamonds: 3 };
const SUIT_GLYPH: Record<string, string> = { spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' };

function normCard(c: any): CardT | null {
  if (!c) return null;
  if (typeof c === 'string') {
    const m = c.trim().toUpperCase().match(/^(10|[2-9JQKA])\s*([SHDC♠♥♣♦])$/);
    if (m) {
      const suit = ({ S: 'spades', H: 'hearts', C: 'clubs', D: 'diamonds', '♠': 'spades', '♥': 'hearts', '♣': 'clubs', '♦': 'diamonds' } as any)[m[2]];
      return { rank: m[1], suit, raw: c, key: m[1] + suit };
    }
    return { rank: c, suit: 'spades', raw: c, key: c };
  }
  const rankNum = Number(c.rank ?? c.r ?? c.value);
  const rank = Number.isFinite(rankNum) && rankNum > 10 ? ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' } as any)[rankNum] : String(c.rank ?? c.r ?? c.value ?? '?').toUpperCase();
  const suitRaw = typeof c.suit === 'number' ? ['spades', 'hearts', 'diamonds', 'clubs'][c.suit] ?? 'spades' : String(c.suit ?? c.s ?? 'spades').toLowerCase();
  const suit = ({ s: 'spades', h: 'hearts', c: 'clubs', d: 'diamonds', '♠': 'spades', '♥': 'hearts', '♣': 'clubs', '♦': 'diamonds' } as any)[suitRaw] ?? suitRaw;
  return { rank, suit, raw: c, key: rank + suit };
}
const normCards = (arr: any): CardT[] => (Array.isArray(arr) ? arr.map(normCard).filter(Boolean) as CardT[] : []);

function normState(r: any) {
  const g = r?.game ?? r?.state ?? r ?? {};
  const players = (g.players ?? r?.seats ?? g.seats ?? []).map((p: any, i: number) => ({
    index: p.index ?? p.seat ?? i,
    id: p.id ?? p.userId ?? p.gameId ?? i,
    nickname: p.nickname ?? p.name ?? (p.isBot || p.bot ? 'Бот' : `Игрок ${i + 1}`),
    flag: p.flag ?? '',
    rating: p.rating ?? p.elo ?? null,
    cardsCount: p.cardsCount ?? p.handCount ?? p.cardCount ?? (Array.isArray(g.handCounts) ? g.handCounts[i] : null) ?? (Array.isArray(p.hand) ? p.hand.length : null),
    isBot: !!(p.isBot ?? p.bot),
    isMe: !!(p.isMe ?? p.me),
    appearance: p.appearance ?? null,
    equipped: p.equipped ?? null,
    status: p.status ?? ((p.out || (Array.isArray(g.out) && g.out[i])) ? 'вышел' : p.finished ? 'закончил' : ''),
    out: !!(p.out ?? p.finished ?? p.left ?? (Array.isArray(g.out) && g.out[i])),
  }));
  const myIndex = r?.yourSeat ?? g.myIndex ?? g.meIndex ?? players.findIndex((p: any) => p.isMe);
  const pairsRaw = g.table ?? g.pairs ?? g.battle ?? [];
  const pairs = (Array.isArray(pairsRaw) ? pairsRaw : []).map((pr: any) => ({
    attack: normCard(pr.attack ?? pr.a ?? pr[0]),
    defense: normCard(pr.defense ?? pr.defence ?? pr.d ?? pr[1]),
  })).filter((p: any) => p.attack);
  return {
    raw: g,
    gameId: g.gameId ?? g.id ?? r?.gameId ?? r?.id,
    code: g.code ?? g.roomCode ?? r?.code ?? null,
    // API view: status/result/net live at the root, game state in r.state.
    // Reading them from g (= r.state) lost 'finished' and trapped the
    // player on an empty hand with a dead surrender button.
    status: r?.status ?? g.status ?? (g.phase === 'finished' ? 'finished' : 'playing'),
    finished: !!(r?.finished ?? (r?.status === 'finished' || g.phase === 'finished' || g.finished)),
    phase: g.phase ?? null,
    actor: g.actor ?? null,
    result: r?.result ?? null,
    draw: !!(g.draw ?? r?.result?.draw),
    players, myIndex,
    hand: normCards(g.yourHand ?? g.hand ?? g.myHand ?? g.cards),
    pairs,
    trumpSuit: (typeof g.trumpSuit === 'number' ? ['spades','hearts','diamonds','clubs'][g.trumpSuit] : g.trumpSuit) ?? normCard(g.trumpCard ?? g.trump)?.suit ?? null,
    trumpCard: normCard(g.trumpCard ?? g.trump),
    deckCount: g.deckCount ?? g.deck ?? g.remaining ?? null,
    discardCount: g.discardCount ?? g.discard ?? null,
    attacker: g.attacker ?? g.attackerIndex ?? null,
    defender: g.defender ?? g.defenderIndex ?? null,
    turn: g.turn ?? g.actor ?? g.currentPlayer ?? g.activePlayer ?? null,
    legalActions: ((g.legalActions ?? g.actions ?? []) as any[]).map((a: any) => typeof a === 'string' ? a : a.type) as string[],
    legalCards: normCards(g.legalCards ?? g.playableCards ?? ((g.legalActions ?? []) as any[]).map((a: any) => a?.card).filter(Boolean)),
    winner: g.winner ?? null,
    loser: g.loser ?? r?.result?.loserSeat ?? g.durak ?? null,
    net: r?.net ?? g.net ?? null,
    bet: r?.bet ?? g.bet ?? null,
    mode: r?.config?.mode ?? g.mode ?? null,
    message: g.message ?? null,
    ratingDelta: r?.ratingDelta ?? g.ratingDelta ?? null,
    ratingAfter: r?.ratingAfter ?? g.ratingAfter ?? null,
  };
}

const GOLD = '#d4af37';
const segBtn = (active: boolean): React.CSSProperties => ({
  flex: 1, padding: '9px 4px', borderRadius: 12, fontWeight: 800, fontSize: 13.5,
  border: `1px solid ${active ? GOLD : 'var(--border)'}`,
  background: active ? 'rgba(212,175,55,.18)' : 'rgba(255,255,255,.05)',
  color: active ? '#ffd76a' : 'var(--text)',
});
const label: React.CSSProperties = { fontSize: 12.5, fontWeight: 800, letterSpacing: .6, textTransform: 'uppercase', color: 'var(--muted)', margin: '14px 0 7px' };

const DURAK_SETUP_KEY = 'lc-durak-setup';
type DurakSetup = { players: number; deck: number; mode: 'podkidnoy' | 'perevodnoy'; bots: number; difficulty: string; bet: number; isPrivate: boolean; ranked: boolean; training: boolean };
const DURAK_QUICK: DurakSetup = { players: 2, deck: 36, mode: 'podkidnoy', bots: 1, difficulty: 'normal', bet: 0, isPrivate: false, ranked: false, training: false };
function loadDurakSetup(): DurakSetup | null {
  try {
    const v = JSON.parse(localStorage.getItem(DURAK_SETUP_KEY) ?? 'null');
    if (v && v.players >= 2 && v.players <= 6 && [24,36,52].includes(v.deck)) return { ...DURAK_QUICK, ...v };
  } catch { /* ignore */ }
  return null;
}
const DURAK_DIFF_RU: Record<string,string> = { novice: 'новичок', normal: 'обычный', pro: 'профи', expert: 'эксперт' };

export function DurakGame({ ctx }: { ctx: Ctx }) {
  const [savedSetup, setSavedSetup] = useState<DurakSetup | null>(loadDurakSetup);
  const [entryMode, setEntryMode] = useState<'quick' | 'last' | 'custom'>(() => loadDurakSetup() ? 'last' : 'quick');
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const [screen, setScreen] = useState<'setup' | 'table'>('setup');
  const [players, setPlayers] = useState(() => savedSetup?.players ?? 2);
  const [deck, setDeck] = useState(() => savedSetup?.deck ?? 36);
  const [mode, setMode] = useState<'podkidnoy' | 'perevodnoy'>(() => savedSetup?.mode ?? 'podkidnoy');
  const [bots, setBots] = useState(() => savedSetup?.bots ?? 1);
  const [difficulty, setDifficulty] = useState(() => savedSetup?.difficulty ?? 'normal');
  const [bet, setBetState] = useState<number>(() => {
    try { const sv = savedSetup?.bet; if (sv !== undefined && [0,50,100,250,500].includes(sv)) return sv;
      const v = Number(localStorage.getItem('lc-bet-durak')); return [0,50,100,250,500].includes(v) ? v : 0; } catch { return 0; }
  });
  const setBet = (v: number) => { setBetState(v); try { localStorage.setItem('lc-bet-durak', String(v)); } catch { /* noop */ } };
  const [isPrivate, setPrivate] = useState(() => savedSetup?.isPrivate ?? false);
  const [ranked, setRanked] = useState(() => savedSetup?.ranked ?? false);
  const [training, setTraining] = useState(() => savedSetup?.training ?? false);
  const [open, setOpen] = useState<any[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<'suit' | 'rank' | 'none'>('suit');
  const [hints, setHints] = useState(true);
  const [showRules, setShowRules] = useState(false);
  const [queue, setQueue] = useState<any>(null);
  const [drag, setDrag] = useState<{ key: string; dx: number; dy: number } | null>(null);
  const dragRef = useRef<{ key: string; x: number; y: number; moved: boolean } | null>(null);
  const gameIdRef = useRef<any>(null);

  const loadOpen = useCallback(() => {
    api.get('/api/durak/open').then(r => setOpen(r.games ?? r.tables ?? r.open ?? [])).catch(() => {});
  }, []);
  useEffect(() => { if (screen === 'setup') loadOpen(); }, [screen, loadOpen]);

  const applyState = useCallback((r: any) => {
    const s = normState(r);
    if (s.gameId) {
      gameIdRef.current = s.gameId;
      if (s.finished) localStorage.removeItem('lc-durak-game');
      else localStorage.setItem('lc-durak-game', String(s.gameId));
    }
    setState(s);
    if (s.gameId) setScreen('table');
    return s;
  }, []);

  const call = useCallback(async (fn: () => Promise<any>) => {
    if (busy) return null;
    setBusy(true);
    try { const r = await fn(); if (r) applyState(r); return r; }
    catch (e: any) { ctx.toast(e.message); haptic('error'); return null; }
    finally { setBusy(false); }
  }, [busy, applyState, ctx]);

  // Always poll while at the table (also on our turn): recovers after a
  // reconnect / reload and never leaves a stale empty-hand screen.
  useEffect(() => {
    if (screen !== 'table' || !gameIdRef.current || state?.finished) return;
    const t = window.setInterval(() => {
      api.get(`/api/durak/state?gameId=${encodeURIComponent(gameIdRef.current)}`)
        .then(r => applyState(r)).catch(() => {});
    }, 1500);
    return () => window.clearInterval(t);
  }, [screen, state?.finished, applyState]);

  // Restore an unfinished game after reload / reconnect.
  useEffect(() => {
    const saved = localStorage.getItem('lc-durak-game');
    if (!saved) return;
    api.get(`/api/durak/state?gameId=${encodeURIComponent(saved)}`)
      .then(r => { if (r?.status === 'playing' || r?.status === 'waiting') applyState(r); else localStorage.removeItem('lc-durak-game'); })
      .catch(() => localStorage.removeItem('lc-durak-game'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ranked queue polling. 10.9 contract audit: `game` in the queue
  // response is the game NAME ('durak'), always truthy — treating it as
  // "matched" meant the queue state/polling never started. A match is
  // status 'matched' + gameId; the table itself loads via durak/state.
  // Poll queue/status (not the /ranked/status alias) so waiting also
  // ticks matchmaking range widening on the server.
  useEffect(() => {
    if (!queue || queue.status === 'matched' || queue.status === 'cancelled') return;
    const t = window.setInterval(() => {
      api.get('/api/ranked/queue/status').then(async r => {
        if (r.status === 'matched' && r.gameId) {
          const st = await api.get(`/api/durak/state?gameId=${encodeURIComponent(r.gameId)}`);
          applyState(st); setQueue(null);
        } else setQueue(r);
      }).catch(() => {});
    }, 2000);
    return () => window.clearInterval(t);
  }, [queue, applyState]);

  const applySetup = (v: DurakSetup) => {
    setPlayers(v.players); setDeck(v.deck); setMode(v.mode); setBots(v.bots);
    setDifficulty(v.difficulty); setBet(v.bet); setPrivate(v.isPrivate);
    setRanked(v.ranked); setTraining(v.training);
  };
  const setupSummary = (v: DurakSetup) =>
    `${v.mode === 'perevodnoy' ? 'Переводной' : 'Подкидной'} · игроков ${v.players} (ботов ${v.training ? v.players - 1 : v.bots}, ${DURAK_DIFF_RU[v.difficulty] ?? v.difficulty}) · колода ${v.deck} · ${v.training ? 'тренировка, без ставки' : v.bet ? `ставка ${fmt(v.bet)}` : 'без ставки'}${v.ranked ? ' · рейтинговая' : ''}${v.isPrivate ? ' · приватная' : ''}`;

  const create = () => {
    audio.click();
    const setup: DurakSetup = { players, deck, mode, bots, difficulty, bet, isPrivate, ranked, training };
    try { localStorage.setItem(DURAK_SETUP_KEY, JSON.stringify(setup)); } catch { /* ignore */ }
    setSavedSetup(setup);
    if (ranked) {
      call(async () => {
        const r = await api.post('/api/ranked/queue', { game: 'durak', mode, deck });
        if (r.status === 'matched' && r.gameId)
          return api.get(`/api/durak/state?gameId=${encodeURIComponent(r.gameId)}`);
        setQueue(r.status ? r : { status: 'searching', startedAt: Date.now() });
        return null;
      });
      return;
    }
    call(() => api.post('/api/durak/create', {
      players, deck, mode, bots: training ? players - 1 : bots, difficulty,
      bet: training ? 0 : bet, private: isPrivate, ranked: false, training,
    }));
  };

  const join = (g: any) => call(() => api.post('/api/durak/join', { gameId: g.gameId ?? g.id, code: g.code }));
  const start = () => call(() => api.post('/api/durak/start', { gameId: gameIdRef.current }));
  const rematch = () => call(() => api.post('/api/durak/rematch', { gameId: gameIdRef.current }));

  const act = (type: string, card?: CardT, targetIndex?: number) => {
    audio.card();
    call(() => api.post('/api/durak/action', {
      gameId: gameIdRef.current, type,
      card: card ? card.raw : undefined, targetIndex,
    })).then(() => setSelected(null));
  };

  const hand = useMemo(() => {
    const h = [...(state?.hand ?? [])];
    if (sort === 'suit') h.sort((a, b) => (SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]) || (RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank)));
    if (sort === 'rank') h.sort((a, b) => (RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank)) || (SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]));
    return h;
  }, [state?.hand, sort]);

  const legalKeys = useMemo(() => new Set((state?.legalCards ?? []).map((c: CardT) => c.key)), [state?.legalCards]);
  const legal = (a: string) => !!state?.legalActions?.includes(a);
  const iAmDefender = state && state.defender === state.myIndex;
  const iAmAttacker = state && state.attacker === state.myIndex;
  const undefended = (state?.pairs ?? []).findIndex((p: any) => !p.defense);

  const playCard = (card: CardT) => {
    if (!state || busy || state.finished) return;
    const legalForCard = (state.raw?.legalActions ?? []).filter((a: any) =>
      a?.card && normCard(a.card)?.key === card.key).map((a: any) => a.type);
    if (legalForCard.includes('defend')) act('defend', card, undefended >= 0 ? undefended : undefined);
    else if (legalForCard.includes('transfer')) act('transfer', card);
    else if (legalForCard.includes('throw') || state.phase === 'throw' || state.phase === 'take-throw') act('throw', card);
    else act('attack', card);
  };

  const onCardTap = (card: CardT) => {
    if (selected === card.key) playCard(card);
    else { setSelected(card.key); audio.click(); haptic('light'); }
  };

  const opponents = (state?.players ?? []).filter((p: any) => p.index !== state?.myIndex);
  const deckOk = deck >= players * 6;

  if (screen === 'setup') {
    return (
      <GameShell ctx={ctx} title="Дурак">
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', gap: 8 }} role="tablist" aria-label="Способ входа">
            <button style={segBtn(entryMode === 'quick')} onClick={() => { setEntryMode('quick'); applySetup(DURAK_QUICK); }}>Быстрая игра</button>
            <button style={segBtn(entryMode === 'last')} disabled={!savedSetup}
              onClick={() => { if (savedSetup) { setEntryMode('last'); applySetup(savedSetup); } }}>Последние настройки</button>
            <button style={segBtn(entryMode === 'custom')} onClick={() => setEntryMode('custom')}>Настроить стол</button>
          </div>
          {entryMode !== 'custom' ? (
            <div className="muted" style={{ margin: '10px 0 2px', lineHeight: 1.5 }}>
              {entryMode === 'quick' ? 'Быстрая игра: ' : 'Ваши последние настройки: '}
              {setupSummary({ players, deck, mode, bots, difficulty, bet, isPrivate, ranked, training })}.
            </div>
          ) : (<>
          <div style={label}>Режим</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={segBtn(mode === 'podkidnoy')} onClick={() => setMode('podkidnoy')}>Подкидной</button>
            <button style={segBtn(mode === 'perevodnoy')} onClick={() => setMode('perevodnoy')}>Переводной</button>
          </div>
          <div style={label}>Участники</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[2, 3, 4, 5, 6].map(n => <button key={n} style={segBtn(players === n)} onClick={() => { setPlayers(n); setBots(Math.min(bots, n - 1)); }}>{n}</button>)}
          </div>
          <div style={label}>Колода</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[24, 36, 52].map(n => <button key={n} style={segBtn(deck === n)} onClick={() => setDeck(n)}>{n} карт</button>)}
          </div>
          {!deckOk && <div style={{ color: '#ff8a8e', fontSize: 13, marginTop: 6 }}>Колоды {deck} не хватит на {players} игроков по 6 карт — выберите колоду больше.</div>}
          <div style={label}>Боты за столом</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {Array.from({ length: players }, (_, n) => <button key={n} style={segBtn(bots === n)} onClick={() => setBots(n)}>{n}</button>)}
          </div>
          <div style={label}>Сложность ботов</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[['novice', 'Новичок'], ['normal', 'Обычный'], ['pro', 'Профи'], ['expert', 'Эксперт']].map(([v, t]) =>
              <button key={v} style={segBtn(difficulty === v)} onClick={() => setDifficulty(v)}>{t}</button>)}
          </div>
          <div style={label}>Ставка фишками</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {[0, 50, 100, 250, 500].map(v => <button key={v} style={segBtn(bet === v)} onClick={() => setBet(v)}>{v === 0 ? 'Без ставки' : fmt(v)}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button style={segBtn(isPrivate)} onClick={() => setPrivate(!isPrivate)}>Приватная</button>
            <button style={segBtn(ranked)} onClick={() => { setRanked(!ranked); setTraining(false); }}>Рейтинговая</button>
            <button style={segBtn(training)} onClick={() => { setTraining(!training); setRanked(false); }}>Тренировка</button>
          </div>
          </>)}
          {queue ? (
            <div style={{ textAlign: 'center', marginTop: 18 }}>
              <div style={{ fontWeight: 800 }}>Ищем соперника…</div>
              <div className="muted" style={{ fontSize: 13 }}>Рейтинговая игра · {mode === 'podkidnoy' ? 'подкидной' : 'переводной'}</div>
              <button className="btn btn-ghost" style={{ marginTop: 10, width: '100%' }}
                onClick={() => { api.post('/api/ranked/cancel', { game: 'durak' }).catch(() => {}); setQueue(null); }}>Отменить поиск</button>
            </div>
          ) : (
            <button className="btn btn-gold" style={{ width: '100%', marginTop: 18, padding: 15, fontSize: 16 }}
              disabled={busy || !deckOk} onClick={create}>
              {ranked ? 'Найти рейтинговую игру' : training ? 'Тренировка против ботов' : 'Создать стол'}
            </button>
          )}
          <button className="btn btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => setShowRules(!showRules)}>Правила игры</button>
          {showRules && <Rules mode={mode} />}
        </div>

        <div className="card" style={{ padding: 16, marginTop: 14 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>Открытые столы</div>
          {open.length === 0 && <div className="muted" style={{ marginTop: 8 }}>Пока нет открытых столов — создайте свой или сыграйте с ботами.</div>}
          {open.map((g: any, i: number) => (
            <div key={g.gameId ?? g.id ?? i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800 }}>{g.hostName ?? (typeof g.host === 'string' ? g.host : 'Стол')} · {(g.config?.mode ?? g.mode) === 'perevodnoy' ? 'переводной' : 'подкидной'}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>
                  Игроков {g.seatsTaken ?? g.playersCount ?? g.joined ?? '?'}/{g.seatsTotal ?? g.config?.players ?? g.players ?? g.maxPlayers ?? '?'} · колода {g.config?.deck ?? g.deck ?? 36} · ставка {fmt(g.bet ?? 0)}
                </div>
              </div>
              <button className="btn btn-emerald" disabled={busy} onClick={() => join(g)}>Сесть</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <input value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} placeholder="Код приватного стола"
              style={{ flex: 1, minWidth: 0, padding: 11, borderRadius: 12, textAlign: 'center', fontWeight: 800, letterSpacing: 2 }} />
            <button className="btn btn-ghost" disabled={busy || !joinCode.trim()}
              onClick={() => call(() => api.post('/api/durak/join', { code: joinCode.trim() }))}>По коду</button>
          </div>
        </div>
      </GameShell>
    );
  }

  const overlap = hand.length <= 6 ? 0 : Math.min(44, 8 + hand.length * 2.2);
  return (
    <GameShell ctx={ctx} title="Дурак">
      <div style={{
        position: 'relative', borderRadius: 22, padding: '12px 10px 14px', overflow: 'hidden',
        background: 'radial-gradient(ellipse at 50% 38%, #14532d 0%, #0b3d24 55%, #06281a 100%)',
        border: '1px solid rgba(212,175,55,.35)', boxShadow: 'inset 0 0 60px rgba(0,0,0,.55)',
      }}>
        {/* Opponents */}
        <div style={{ display: 'flex', justifyContent: 'space-around', gap: 6, flexWrap: 'wrap' }}>
          {opponents.map((p: any) => (
            <div key={p.index} style={{
              textAlign: 'center', minWidth: 58, padding: '4px 3px', borderRadius: 12,
              background: state.turn === p.index ? 'rgba(212,175,55,.22)' : 'rgba(0,0,0,.28)',
              border: state.turn === p.index ? `1px solid ${GOLD}` : '1px solid transparent',
              opacity: p.out ? .45 : 1,
            }}>
              {p.appearance
                ? <Character appearance={p.appearance} equipped={p.equipped} size={34} variant="bust" bare />
                : <div style={{ width: 34, height: 34, margin: '0 auto', borderRadius: '50%', background: 'linear-gradient(160deg,#3a3f52,#1c1f2c)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: '#ffd76a' }}>{String(p.nickname).slice(0, 1)}</div>}
              <div style={{ fontSize: 12, fontWeight: 800, maxWidth: 84, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {p.flag} {p.nickname}{p.isBot ? ' · BOT' : ''}
              </div>
              <div style={{ fontSize: 11.5, color: '#cfe8d8' }}>
                {p.cardsCount !== null ? `карт: ${p.cardsCount}` : ''}{p.rating ? ` · ${p.rating}` : ''}
              </div>
              <div style={{ fontSize: 11, color: '#ffd76a', minHeight: 14 }}>
                {state.attacker === p.index ? 'атакует' : state.defender === p.index ? 'защищается' : p.status}
              </div>
            </div>
          ))}
        </div>

        {/* Deck / trump / discard */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '10px 4px 2px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ position: 'relative' }}>
              {state.trumpCard && <div style={{ transform: 'rotate(90deg) translateY(6px)', opacity: .95 }}><PlayingCard rank={state.trumpCard.rank} suit={state.trumpCard.suit} width={40} /></div>}
              <div style={{ position: 'absolute', left: 14, top: -4 }}><PlayingCard faceDown width={40} /></div>
              <div style={{ width: 66, height: 58 }} />
            </div>
            <div style={{ fontSize: 12.5, color: '#e8f5ec', fontWeight: 700 }}>
              Колода: {state.deckCount ?? '—'}<br />
              Козырь: {state.trumpSuit ? SUIT_GLYPH[state.trumpSuit] : '—'}
            </div>
          </div>
          <div style={{ textAlign: 'right', fontSize: 12.5, color: '#cfe8d8', fontWeight: 700 }}>
            Отбой: {state.discardCount ?? 0}<br />
            {state.code ? `Код стола: ${state.code}` : ''}
          </div>
        </div>

        {/* Battle pairs */}
        <div style={{ minHeight: 104, display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', alignContent: 'center', padding: '8px 2px' }}>
          {state.pairs.length === 0 && (
            <div style={{ color: 'rgba(232,245,236,.75)', fontWeight: 700, fontSize: 14 }}>
              {state.status === 'waiting' || state.status === 'open' ? 'Ждём игроков за столом…' :
                iAmAttacker ? 'Ваш ход — выберите карту для атаки' :
                iAmDefender ? 'Вы защищаетесь' : 'Ход соперника…'}
            </div>
          )}
          {state.pairs.map((pr: any, i: number) => (
            <div key={i} style={{ position: 'relative', width: 62, height: 96 }}>
              <PlayingCard rank={pr.attack.rank} suit={pr.attack.suit} width={56} highlighted={i === undefended && iAmDefender} />
              {pr.defense && (
                <div style={{ position: 'absolute', left: 14, top: 14, transform: 'rotate(7deg)' }}>
                  <PlayingCard rank={pr.defense.rank} suit={pr.defense.suit} width={56} />
                </div>
              )}
            </div>
          ))}
        </div>

        {state.message && <div style={{ textAlign: 'center', color: '#ffd76a', fontWeight: 800, fontSize: 13.5 }}>{state.message}</div>}

        {/* Actions */}
        {!state.finished && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 8 }}>
            {(state.status === 'waiting' || state.status === 'open') &&
              <button className="btn btn-gold" disabled={busy} onClick={start}>Начать партию</button>}
            {legal('take') && iAmDefender && undefended >= 0 &&
              <button className="btn btn-red" disabled={busy} onClick={() => act('take')}>Забрать</button>}
            {legal('pass') && state.pairs.length > 0 &&
              <button className="btn btn-emerald" disabled={busy} onClick={() => act('pass')}>
                {state.phase === 'throw' ? 'Бито' : 'Пас'}
              </button>}
            <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirmSurrender(true)}>Сдаться</button>
          </div>
        )}

        {state.finished && (
          <div style={{ textAlign: 'center', marginTop: 10 }}>
            <div style={{ fontSize: 19, fontWeight: 900, color: '#ffd76a' }}>
              {state.draw ? 'Ничья' :
                state.loser !== null && state.loser === state.myIndex ? 'Вы остались в дураках' :
                state.loser !== null ? 'Победа!' : 'Партия завершена'}
            </div>
            {state.net !== null && <div style={{ fontWeight: 800, color: state.net >= 0 ? '#3ef0b2' : '#ff8a8e' }}>{state.net >= 0 ? '+' : ''}{fmt(state.net)} фишек</div>}
            {state.ratingDelta !== null && <div className="muted">Рейтинг {state.ratingDelta >= 0 ? '+' : ''}{state.ratingDelta}{state.ratingAfter !== null ? ` · теперь ${fmt(state.ratingAfter)}` : ''}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 10 }}>
              <button className="btn btn-gold" disabled={busy} onClick={rematch}>Реванш</button>
              <button className="btn btn-ghost" onClick={() => { setScreen('setup'); setState(null); ctx.refresh(); }}>Новый стол</button>
            </div>
          </div>
        )}

        {confirmSurrender && (
          <div className="modal-backdrop" onClick={() => setConfirmSurrender(false)}>
            <div className="modal" onClick={e => e.stopPropagation()}>
              <h2>Покинуть партию?</h2>
              <p className="muted">При выходе текущая партия будет засчитана как поражение{state.bet ? `, ставка ${fmt(state.bet)} фишек не вернётся` : ''}.</p>
              <div className="btn-row">
                <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirmSurrender(false)}>Продолжить игру</button>
                <button className="btn btn-red" disabled={busy}
                  onClick={() => { setConfirmSurrender(false); act('surrender'); }}>Покинуть</button>
              </div>
            </div>
          </div>
        )}

        {/* Hand fan */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: '#e8f5ec' }}>
            Ваши карты · {hand.length}{iAmDefender ? ' · защищайтесь' : iAmAttacker ? ' · ваш ход' : ''}
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button style={{ ...segBtn(sort === 'suit'), flex: 'none', padding: '5px 10px', fontSize: 12 }} onClick={() => setSort('suit')}>По масти</button>
            <button style={{ ...segBtn(sort === 'rank'), flex: 'none', padding: '5px 10px', fontSize: 12 }} onClick={() => setSort('rank')}>По рангу</button>
            <button style={{ ...segBtn(hints), flex: 'none', padding: '5px 10px', fontSize: 12 }} onClick={() => setHints(!hints)}>Подсказки</button>
          </div>
        </div>
        <div style={{ overflowX: 'auto', padding: '18px 4px 4px', WebkitOverflowScrolling: 'touch' }}>
          <div style={{ display: 'flex', justifyContent: hand.length <= 7 ? 'center' : 'flex-start', minWidth: 'min-content', margin: '0 auto' }}>
            {hand.map((card, i) => {
              const playable = !hints || legalKeys.size === 0 || legalKeys.has(card.key);
              const isSel = selected === card.key;
              const mid = (hand.length - 1) / 2;
              return (
                <div key={card.key + i}
                  style={{
                    marginLeft: i ? -overlap : 0, zIndex: isSel ? 30 : i, touchAction: 'none', cursor: 'pointer',
                    transform: drag && drag.key === card.key
                      ? `translate(${drag.dx}px, ${drag.dy}px) rotate(0deg)`
                      : `rotate(${(i - mid) * 2.4}deg) translateY(${isSel ? -18 : Math.abs(i - mid) * 2}px)`,
                    transition: drag?.key === card.key ? 'none' : 'transform .18s',
                    filter: playable ? 'none' : 'saturate(.35) brightness(.75)',
                  }}
                  onPointerDown={e => { dragRef.current = { key: card.key, x: e.clientX, y: e.clientY, moved: false }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
                  onPointerMove={e => {
                    const d = dragRef.current; if (!d || d.key !== card.key) return;
                    const dx = e.clientX - d.x, dy = e.clientY - d.y;
                    if (Math.abs(dx) + Math.abs(dy) > 8) d.moved = true;
                    if (d.moved) setDrag({ key: card.key, dx, dy });
                  }}
                  onPointerUp={e => {
                    const d = dragRef.current; dragRef.current = null; setDrag(null);
                    if (!d) return;
                    if (d.moved && e.clientY - d.y < -46) playCard(card);
                    else if (!d.moved) onCardTap(card);
                  }}
                  onPointerCancel={() => { dragRef.current = null; setDrag(null); }}
                >
                  <PlayingCard rank={card.rank} suit={card.suit} width={68} highlighted={isSel || (hints && legalKeys.has(card.key))} />
                </div>
              );
            })}
            {hand.length === 0 && <div style={{ color: '#cfe8d8', fontWeight: 700, padding: 18 }}>Карт на руке нет</div>}
          </div>
        </div>
        <div style={{ textAlign: 'center', fontSize: 11, color: 'rgba(232,245,236,.65)' }}>
          Тап — выбрать · второй тап / свайп вверх — сыграть
        </div>
      </div>
      <button className="btn btn-ghost" style={{ width: '100%', marginTop: 12 }} onClick={() => setShowRules(!showRules)}>Правила игры</button>
      {showRules && <Rules mode={state.mode ?? mode} />}
    </GameShell>
  );
}

function Rules({ mode }: { mode: string }) {
  return (
    <div className="card" style={{ padding: 16, marginTop: 12, lineHeight: 1.55, fontSize: 14 }}>
      <div style={{ fontWeight: 900, marginBottom: 6 }}>Дурак — {mode === 'perevodnoy' ? 'переводной' : 'подкидной'}</div>
      <p>Каждому раздаётся по 6 карт. Нижняя карта колоды задаёт козырную масть. Первым ходит владелец младшего козыря.</p>
      <p>Атакующий кладёт карту, защищающийся бьёт её старшей картой той же масти или козырем. Козыря бьёт только старший козырь.</p>
      <p>Другие игроки могут подкидывать карты тех достоинств, что уже лежат на столе. Атакующих карт не больше, чем карт на руке защищающегося, и не больше шести.</p>
      {mode === 'perevodnoy' && <p>В переводном режиме защищающийся может перевести ход на следующего игрока картой того же достоинства, что и атакующая, пока ни одна карта не отбита.</p>}
      <p>Если все карты отбиты — «Бито», карты уходят в отбой и не возвращаются в игру. Если защищающийся не может или не хочет отбиваться, он забирает все карты со стола.</p>
      <p>После отбоя игроки добирают карты до шести, начиная с атакующего. Кто первым избавился от карт — вышел; последний оставшийся с картами — дурак. Если последние карты отбиты одновременно — ничья.</p>
    </div>
  );
}
