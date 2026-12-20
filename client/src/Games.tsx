import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt, roundSnapshot } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { PlayingCard, Chip, DiamondGem, MineBomb, RouletteWheel, ROULETTE_ORDER, ROULETTE_RED } from './art';
import Character from './Character';

export interface Ctx { me: any; config: any; refresh: () => Promise<void>; toast: (m: string) => void; back: () => void }

const clampBet = (n: number) => Math.max(10, Math.min(25000, Math.floor(n) || 10));
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Ставка игры с памятью: первая ставка — минимальная (10), дальше
 * восстанавливается последняя выбранная игроком (localStorage lc-bet-<game>).
 * Сама по себе ставка никогда не повышается (в т.ч. после проигрыша) —
 * меняется только действиями игрока в BetBox/FreeChipPicker.
 */
export function useStoredBet(game: string, min = 10, max = 25000): [number, (n: number) => void] {
  const key = `lc-bet-${game}`;
  const [bet, setBetState] = useState<number>(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem('lc-bet-prefs') ?? '{}');
      if (prefs.alwaysMin) return min;
      if (prefs.rememberLast !== false) {
        const saved = Math.floor(Number(localStorage.getItem(key)));
        if (Number.isFinite(saved) && saved >= min) return Math.min(max, saved);
      }
      const dflt = Math.floor(Number(prefs.defaultBet));
      if (Number.isFinite(dflt) && dflt >= min) return Math.min(max, dflt);
    } catch { /* storage недоступен — стартуем с минимума */ }
    return min;
  });
  const setBet = (n: number) => {
    setBetState(n);
    // промежуточные значения ручного ввода (0/пусто) не запоминаем
    if (Number.isFinite(n) && n >= min) {
      try { localStorage.setItem(key, String(Math.min(max, Math.floor(n)))); } catch { /* noop */ }
    }
  };
  return [bet, setBet];
}

export function BetBox({ bet, setBet, disabled, maxBet = 5000 }: { bet: number; setBet: (n: number) => void; disabled?: boolean; maxBet?: number }) {
  const lastRef = useRef(bet);
  return (
    <div>
      <div className="betbox">
        <button className="btn btn-ghost" style={{ width: 52, padding: 10 }} disabled={disabled}
          onClick={() => { audio.click(); setBet(clampBet(bet / 2)); }}>½</button>
        <input type="number" value={bet} disabled={disabled} min={10} inputMode="numeric"
          onChange={e => setBet(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          onBlur={() => setBet(clampBet(bet))} />
        <button className="btn btn-ghost" style={{ width: 52, padding: 10 }} disabled={disabled}
          onClick={() => { audio.click(); setBet(clampBet(bet * 2)); }}>×2</button>
      </div>
      <div className="quick-row">
        <button className="quick-btn" disabled={disabled} onClick={() => setBet(10)}>MIN</button>
        <button className="quick-btn" disabled={disabled} onClick={() => setBet(maxBet)}>MAX</button>
        <button className="quick-btn" disabled={disabled} onClick={() => { lastRef.current = bet; setBet(clampBet(bet + 100)); }}>+100</button>
        <button className="quick-btn" disabled={disabled} onClick={() => setBet(lastRef.current)}>Повтор</button>
      </div>
      <div className="chip-select">
        {[10, 25, 50, 100, 250, 500, 1000].map(v => (
          <button key={v} disabled={disabled} aria-label={`Ставка ${v}`} className={bet === v ? 'sel' : ''}
            onClick={() => { audio.chip(); haptic('light'); lastRef.current = bet; setBet(v); }}>
            <Chip value={v} size={46} />
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * 5.0: свободная фишка рулетки. Любая сумма от 1 — без максимума стола,
 * зала или уровня; единственное ограничение при отправке — баланс.
 * Пресеты остаются для скорости.
 */
export function FreeChipPicker({ chip, setChip, balance, disabled }: {
  chip: number; setChip: (n: number) => void; balance?: number; disabled?: boolean;
}) {
  const presets = [10, 25, 50, 100, 250, 500, 1000];
  return (
    <div>
      <div className="chip-select">
        {presets.map(v => (
          <button key={v} disabled={disabled} aria-label={`Фишка ${v}`} className={chip === v ? 'sel' : ''}
            onClick={() => { audio.chip(); haptic('light'); setChip(v); }}>
            <Chip value={v} size={48} />
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', marginTop: 8 }}>
        <button className="btn btn-ghost" style={{ width: 52, padding: 10 }} disabled={disabled}
          onClick={() => { audio.click(); setChip(Math.max(1, Math.floor(chip / 2))); }}>½</button>
        <input type="number" inputMode="numeric" min={1} disabled={disabled}
          aria-label="Своя сумма фишки" placeholder="Своя сумма"
          value={chip > 0 ? chip : ''}
          style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 17, fontWeight: 800 }}
          onChange={e => setChip(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          onBlur={() => setChip(Math.max(1, chip || 1))} />
        <button className="btn btn-ghost" style={{ width: 52, padding: 10 }} disabled={disabled}
          onClick={() => { audio.click(); setChip(Math.max(1, chip) * 2); }}>×2</button>
        {balance !== undefined && (
          <button className="btn btn-ghost" style={{ width: 74, padding: 10 }} disabled={disabled || balance < 1}
            onClick={() => { audio.chip(); setChip(Math.max(1, Math.floor(balance))); }}>ВСЁ</button>
        )}
      </div>
      <div className="muted" style={{ textAlign: 'center', marginTop: 6, fontSize: 12.5 }}>
        Ограничений стола нет: фишка от 1 фишки, максимум — только ваш баланс
        {balance !== undefined ? ` (${fmt(balance)} фишек)` : ''}.
      </div>
    </div>
  );
}

function Banner({ data }: { data: any }) {
  if (!data || data.net === undefined) return <div className="result-banner" />;
  const win = data.net > 0, push = data.net === 0;
  return (
    <AnimatePresence mode="wait">
      <motion.div key={(data.roundId ?? '') + ':' + data.net} className={`result-banner ${win ? 'win' : push ? '' : 'lose'}`}
        initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3 }}>
        {win ? `🎉 Выигрыш +${fmt(data.net)} фишек` : push ? 'Возврат ставки' : `Проигрыш ${fmt(data.net)} фишек`}
        {data.leveledUp && <div style={{ color: '#ffd76a', fontSize: 15 }}>⭐ Новый уровень {data.level}! Награды — во вкладке «Путь»</div>}
      </motion.div>
    </AnimatePresence>
  );
}

/** Re-entry guard keyed by the component's setBusy: a same-tick double
 *  click (before React re-renders disabled) must not send two bets. */
const playInFlight = new WeakSet<Function>();
async function play(ctx: Ctx, fn: () => Promise<any>, setBusy: (b: boolean) => void, silent = false) {
  if (playInFlight.has(setBusy)) return null;
  playInFlight.add(setBusy);
  setBusy(true);
  try {
    const r = await fn();
    if (!silent && r.net !== undefined) {
      if (r.net > 0) { audio.win(r.net >= (r.bet ?? 0) * 5); haptic('success'); }
      else if (r.net < 0) { audio.lose(); haptic('error'); }
    }
    await ctx.refresh();
    return r;
  } catch (e: any) { ctx.toast(e.message); haptic('error'); return null; }
  finally { playInFlight.delete(setBusy); setBusy(false); }
}

/** 6.0: restore an unfinished round after reload. The snapshot holds the
 *  last server response; /api/games/active confirms the round is still
 *  open server-side, otherwise the stale snapshot is dropped. */
async function restoreRound(game: string, apply: (snap: any) => void) {
  const snap = roundSnapshot.load<any>(game);
  try {
    const r = await api.get('/api/games/active');
    const entry = (r.active ?? []).find((a: any) => a.game === game);
    if (!entry) { roundSnapshot.clear(game); return; }
    // Prefer the local snapshot (richest), else the server public view —
    // the latter also restores on another device.
    if (snap?.roundId === entry.roundId && !snap.finished) apply(snap);
    else if (entry.view) apply(entry.view);
  } catch { if (snap?.roundId && !snap.finished) apply(snap); }
}

export function GameShell({ title, rtp, children }: { ctx: Ctx; title: string; rtp?: number; children: React.ReactNode }) {
  // 10.5.1: выход и название — единая шапка игры в App. GameShell больше
  // не рисует собственную кнопку возврата/заголовок (дубли перекрывали игры),
  // остаётся только строка RTP, если она задана.
  return (
    <div aria-label={title}>
      {rtp !== undefined && rtp > 0 && (
        <div className="muted" style={{ fontSize: 12.5, margin: '2px 0 6px' }}>RTP ≈ {rtp}%</div>
      )}
      {children}
    </div>
  );
}


/** Table scene (3.0): croupier + bot guests + your character at the table. */
export function TableScene({ ctx, mood }: { ctx: Ctx; mood?: 'neutral' | 'happy' | 'sad' | 'wow' | 'cool' }) {
  const [bots, setBots] = useState<any[]>([]);
  useEffect(() => { api.get('/api/bots?n=4').then(r => setBots(r.bots)).catch(() => {}); }, []);
  const croupier = { gender: 'f', skin: 2, faceShape: 0, hairStyle: 9, hairColor: '#1a120b', eyeColor: '#2e5e4e', eyeShape: 1, brows: 1, nose: 1, lips: 2, beard: 0, mustache: false, body: 1, tattoo: 0 } as any;
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 6,
      padding: '8px 4px 0', borderRadius: '18px 18px 0 0',
      background: 'radial-gradient(ellipse at 50% 0%, rgba(212,175,55,.16), transparent 65%)',
    }}>
      {bots.slice(0, 2).map((b: any) => (
        <div key={b.id} style={{ textAlign: 'center', opacity: 0.92 }}>
          <Character appearance={b.appearance} size={52} variant="bust" bare />
          <div style={{ fontSize: 10, fontWeight: 800 }}>{b.name} <span style={{ color: '#f0b429' }}>BOT</span></div>
        </div>
      ))}
      <div style={{ textAlign: 'center' }}>
        <Character appearance={croupier} size={72} variant="bust" bare mood="happy" />
        <div style={{ fontSize: 10.5, fontWeight: 900, color: '#ffe9b0' }}>Крупье</div>
      </div>
      {bots.slice(2, 4).map((b: any) => (
        <div key={b.id} style={{ textAlign: 'center', opacity: 0.92 }}>
          <Character appearance={b.appearance} size={52} variant="bust" bare />
          <div style={{ fontSize: 10, fontWeight: 800 }}>{b.name} <span style={{ color: '#f0b429' }}>BOT</span></div>
        </div>
      ))}
      <div style={{ textAlign: 'center' }}>
        <Character appearance={ctx.me.user.appearance} equipped={ctx.me.equipped} size={62} variant="bust" bare mood={mood ?? 'neutral'} />
        <div style={{ fontSize: 10.5, fontWeight: 900, color: '#2ee6a8' }}>Вы</div>
      </div>
    </div>
  );
}

// ---------------- Blackjack ----------------
export function Blackjack({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useStoredBet('blackjack', 10);
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [showFair, setShowFair] = useState(false);
  const active = state && !state.finished;
  useEffect(() => { void restoreRound('blackjack', s => { setState(s); if (s.bet) setBet(s.bet); }); }, []);
  const applyState = (r: any) => {
    setState(r);
    if (r.finished) roundSnapshot.clear('blackjack');
    else roundSnapshot.save('blackjack', r);
  };
  const start = async () => {
    audio.shuffle();
    const r = await play(ctx, () => api.post('/api/games/blackjack/start', { bet }), setBusy);
    if (r) { applyState(r); audio.card(); }
  };
  const act = async (action: string) => {
    audio.card(); haptic('light');
    const r = await play(ctx, () => api.post('/api/games/blackjack/action', { roundId: state.roundId, action }), setBusy);
    if (r) applyState(r);
  };
  return (
    <GameShell ctx={ctx} title="Блэкджек" rtp={97}>
      <TableScene ctx={ctx} mood={state?.finished ? (state.net > 0 ? 'happy' : state.net < 0 ? 'sad' : 'neutral') : 'neutral'} />
      <div className="card felt" style={{ marginTop: 4 }}>
        <div className="hand-label">Дилер {state ? `· ${state.dealerTotal}` : ''}</div>
        <div className="hand-row">
          {(state?.dealer ?? [{ rank: '?', suit: '?' }, { rank: '?', suit: '?' }]).map((c: any, i: number) => (
            <motion.div key={i + c.rank + c.suit} className="sharp-card" initial={{ y: -26, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
              transition={{ delay: i * 0.16, duration: 0.35, ease: 'easeOut' }}>
              <PlayingCard rank={c.rank} suit={c.suit} faceDown={c.rank === '?'} width={62} />
            </motion.div>
          ))}
        </div>
        <div style={{ textAlign: 'center', margin: '6px 0' }}>
          {state && <Chip value={state.hands.reduce((a: number, h: any) => a + h.bet, 0)} size={52} />}
        </div>
        {(state?.hands ?? [{ cards: [], total: 0 }]).map((h: any, hi: number) => (
          <div key={hi} style={{
            borderRadius: 16, padding: '4px 0 8px',
            outline: active && state.activeHand === hi ? '2px solid rgba(255,215,106,.8)' : '2px solid transparent',
            background: active && state.activeHand === hi ? 'rgba(255,215,106,.07)' : 'transparent',
          }}>
            <div className="hand-label">
              {state && state.hands.length > 1 ? `Рука ${hi + 1} · ` : 'Вы · '}
              {h.total}{h.soft ? ' (мягкие)' : ''}{h.blackjack ? ' · БЛЭКДЖЕК!' : ''}
              {state?.handResults?.[hi] ? ` · ${({ win: 'выигрыш', lose: 'проигрыш', push: 'ничья', bust: 'перебор', blackjack: 'блэкджек 3:2' } as any)[state.handResults[hi].outcome]}` : ''}
            </div>
            <div className="hand-row">
              {h.cards.map((c: any, i: number) => (
                <motion.div key={i + c.rank + c.suit} className="sharp-card" initial={{ y: 26, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: i * 0.14, duration: 0.32, ease: 'easeOut' }}>
                  <PlayingCard rank={c.rank} suit={c.suit} width={62}
                    highlighted={!!state?.handResults && state.handResults[hi]?.payout > h.bet} />
                </motion.div>
              ))}
              {h.cards.length === 0 && <span className="muted">Сделайте ставку — 6 колод, блэкджек 3:2, дилер стоит на 17</span>}
            </div>
          </div>
        ))}
      </div>
      <Banner data={state?.finished ? state : null} />
      {!active ? (
        <>
          <BetBox bet={bet} setBet={setBet} disabled={busy} />
          <button className="btn btn-gold" disabled={busy} onClick={start}>Раздать</button>
        </>
      ) : (
        <div>
          <div className="btn-row">
            <button className="btn btn-emerald" disabled={busy} onClick={() => act('hit')}>Ещё</button>
            <button className="btn btn-gold" disabled={busy} onClick={() => act('stand')}>Хватит</button>
          </div>
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button className="btn btn-ghost" disabled={busy || !state.canDouble} onClick={() => act('double')}>Удвоить ×2</button>
            <button className="btn btn-ghost" disabled={busy || !state.canSplit} onClick={() => act('split')}>Сплит</button>
          </div>
        </div>
      )}
    </GameShell>
  );
}

// ---------------- Roulette ----------------
interface RB { type: string; value?: number; numbers?: number[]; amount: number }
const betKey = (b: RB) => b.type + ':' + (b.numbers?.join('-') ?? b.value ?? '');
const INSIDE_MODES = [
  { id: 'straight', name: 'Число 35:1' }, { id: 'split', name: 'Сплит 17:1' },
  { id: 'street', name: 'Стрит 11:1' }, { id: 'corner', name: 'Корнер 8:1' }, { id: 'sixline', name: 'Сикслайн 5:1' },
] as const;

function insideNumbers(mode: string, n: number): number[] | null {
  const row = Math.ceil(n / 3), col = ((n - 1) % 3) + 1;
  switch (mode) {
    case 'straight': return [n];
    case 'split':
      if (n === 0) return [0, 2];
      if (col < 3) return [n, n + 1];
      if (row < 12) return [n, n + 3];
      return [n - 1, n];
    case 'street':
      if (n === 0) return [0, 1, 2];
      return [row * 3 - 2, row * 3 - 1, row * 3];
    case 'corner':
      if (n === 0) return [0, 1, 2, 3];
      if (col === 3 || row === 12) return null;
      return [n, n + 1, n + 3, n + 4];
    case 'sixline': {
      if (n === 0 || row === 12) return null;
      const base = row * 3 - 2;
      return [base, base + 1, base + 2, base + 3, base + 4, base + 5];
    }
    default: return null;
  }
}

type RouletteSpeed = 'classic' | 'fast' | 'turbo';
const ROULETTE_SPEEDS: { id: RouletteSpeed; name: string; ms: number; wheelTurns: number; ballTurns: number }[] = [
  { id: 'classic', name: 'Классическая · ~6 с', ms: 6000, wheelTurns: 3, ballTurns: 5 },
  { id: 'fast', name: 'Быстрая · ~3 с', ms: 3000, wheelTurns: 2, ballTurns: 3.5 },
  { id: 'turbo', name: 'Ускоренная · ~1.5 с', ms: 1500, wheelTurns: 1.2, ballTurns: 2 },
];

export function Roulette({ ctx }: { ctx: Ctx }) {
  // фишка: первая — 10, дальше последняя выбранная (lc-bet-roulette), без лимита стола
  const [chip, setChip] = useStoredBet('roulette', 10, Number.MAX_SAFE_INTEGER);
  const [bets, setBets] = useState<RB[]>([]);
  const [prevBets, setPrevBets] = useState<RB[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('lc-roulette-prev-bets') ?? '[]');
      return Array.isArray(raw) ? raw.filter(b => b && typeof b.type === 'string' && Number(b.amount) > 0) : [];
    } catch { return []; }
  });
  const [speed, setSpeed] = useState<RouletteSpeed>(() => {
    try {
      const v = localStorage.getItem('lc-roulette-speed');
      if (v === 'fast' || v === 'turbo' || v === 'classic') return v;
    } catch { /* noop */ }
    return 'classic';
  });
  const chooseSpeed = (v: RouletteSpeed) => {
    setSpeed(v);
    try { localStorage.setItem('lc-roulette-speed', v); } catch { /* noop */ }
  };
  const [mode, setMode] = useState<string>('straight');
  const [view, setView] = useState<'wheel' | 'table'>('table');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [rotation, setRotation] = useState(0);
  const [ballAngle, setBallAngle] = useState<number | undefined>(undefined);
  const [ballRadius, setBallRadius] = useState(0.8);
  const [spinning, setSpinning] = useState(false);
  const rafRef = useRef(0);
  const total = bets.reduce((a, b) => a + b.amount, 0);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const addBet = (b: Omit<RB, 'amount'>) => {
    if (busy || spinning) return;
    if (chip < 1) { ctx.toast('Введите сумму фишки от 1'); return; }
    audio.chip(); haptic('light');
    setResult(null);
    setBets(prev => {
      const key = betKey({ ...b, amount: 0 });
      const found = prev.find(x => betKey(x) === key);
      if (found) return prev.map(x => betKey(x) === key ? { ...x, amount: x.amount + chip } : x);
      return [...prev, { ...b, amount: chip }];
    });
  };
  const tapNumber = (n: number) => {
    const numbers = insideNumbers(mode, n);
    if (!numbers) { ctx.toast('Для этой ставки выберите другую ячейку'); return; }
    addBet({ type: mode, numbers });
  };
  const amountOn = (pred: (b: RB) => boolean) => bets.filter(pred).reduce((a, b) => a + b.amount, 0);

  const spinGuard = useRef(false);
  const spin = async () => {
    if (spinGuard.current || busy || spinning) return;
    if (!bets.length) { ctx.toast('Сначала поставьте фишки на стол'); return; }
    if (total > (ctx.me.wallet.chips ?? 0)) {
      ctx.toast(`Ставка ${fmt(total)} больше баланса ${fmt(ctx.me.wallet.chips ?? 0)} — уменьшите фишки`);
      return;
    }
    spinGuard.current = true;
    setBusy(true); setResult(null); setView('wheel');
    try {
      // результат известен от сервера ДО анимации: скорость меняет только
      // длительность/обороты, финальная ячейка шарика та же при любой скорости
      const r = await api.post('/api/games/roulette', { bets });
      const spinNum = r.result.spin as number;
      setPrevBets(bets);
      try { localStorage.setItem('lc-roulette-prev-bets', JSON.stringify(bets)); } catch { /* noop */ }
      const pace = ROULETTE_SPEEDS.find(x => x.id === speed) ?? ROULETTE_SPEEDS[0];
      const step = 360 / 37;
      const idx = ROULETTE_ORDER.indexOf(spinNum);
      const wheelFrom = rotation % 360;
      const wheelTo = wheelFrom + 360 * pace.wheelTurns + Math.random() * 180;
      const ballFrom = ballAngle ?? Math.random() * 360;
      let ballTo = wheelTo + idx * step;
      while (ballTo > ballFrom - 360 * pace.ballTurns) ballTo -= 360;
      const duration = pace.ms;
      const t0 = performance.now();
      setSpinning(true);
      // не rouletteSpin(): там фиксированные ~2.6 с звука. Гул колеса —
      // на всю длительность анимации, тики шарика — в кадрах ниже по t.
      (audio as any).rouletteWheelStart?.();
      let lastTick = 0;
      const frame = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        setRotation(wheelFrom + (wheelTo - wheelFrom) * (1 - Math.pow(1 - t, 3)));
        setBallAngle(ballFrom + (ballTo - ballFrom) * (1 - Math.pow(1 - t, 4.2)));
        const drop = Math.max(0, (t - 0.7) / 0.3);
        const bounce = drop > 0 && drop < 1 ? Math.abs(Math.sin(drop * Math.PI * 3)) * 0.035 * (1 - drop) : 0;
        setBallRadius(0.8 - 0.17 * Math.min(1, drop * 1.4) + bounce);
        if (now - lastTick > (90 + t * 260) * (duration / 8000)) { lastTick = now; audio.rouletteTick(); }
        if (t < 1) rafRef.current = requestAnimationFrame(frame);
        else {
          setSpinning(false);
          (audio as any).rouletteWheelStop?.();
          audio.ballStop(); haptic(r.net > 0 ? 'success' : 'error');
          if (r.net > 0) audio.win(r.net >= r.bet * 5); else if (r.net < 0) audio.lose();
          setResult(r);
          setHistory(r.result.history ?? [spinNum]);
          setBets([]);
          ctx.refresh();
          spinGuard.current = false;
          setBusy(false);
        }
      };
      rafRef.current = requestAnimationFrame(frame);
      // rAF pauses in a hidden tab: never leave the table stuck busy.
      window.setTimeout(() => {
        if (spinGuard.current) { cancelAnimationFrame(rafRef.current); frame(performance.now() + duration); }
      }, duration + 600);
    } catch (e: any) { ctx.toast(e.message); spinGuard.current = false; setBusy(false); }
  };

  const winNum = result?.result?.spin as number | undefined;
  const cellClass = (n: number) => n === 0 ? 'green' : ROULETTE_RED.has(n) ? 'red' : 'black';
  const outside: { label: string; bet: Omit<RB, 'amount'>; win: (n: number) => boolean }[] = [
    { label: '1–18', bet: { type: 'low' }, win: n => n >= 1 && n <= 18 },
    { label: 'ЧЁТ', bet: { type: 'even' }, win: n => n !== 0 && n % 2 === 0 },
    { label: 'КРАСНОЕ', bet: { type: 'red' }, win: n => ROULETTE_RED.has(n) },
    { label: 'ЧЁРНОЕ', bet: { type: 'black' }, win: n => n !== 0 && !ROULETTE_RED.has(n) },
    { label: 'НЕЧЁТ', bet: { type: 'odd' }, win: n => n % 2 === 1 },
    { label: '19–36', bet: { type: 'high' }, win: n => n >= 19 },
  ];

  return (
    <GameShell ctx={ctx} title="Рулетка" rtp={97.3}>
      <TableScene ctx={ctx} mood={result ? (result.net > 0 ? 'happy' : 'sad') : 'neutral'} />
      <div className="cat-row">
        <button className={`cat-chip ${view === 'wheel' ? 'active' : ''}`} onClick={() => setView('wheel')}>Колесо</button>
        <button className={`cat-chip ${view === 'table' ? 'active' : ''}`} onClick={() => setView('table')}>Стол</button>
      </div>
      <div className="cat-row" role="group" aria-label="Скорость рулетки">
        <span className="muted" style={{ alignSelf: 'center' }}>Скорость:</span>
        {ROULETTE_SPEEDS.map(sp => (
          <button key={sp.id} className={`cat-chip ${speed === sp.id ? 'active' : ''}`} disabled={busy || spinning}
            onClick={() => { audio.click(); chooseSpeed(sp.id); }}>{sp.name}</button>
        ))}
      </div>
      {history.length > 0 && (
        <div className="history-dots" style={{ justifyContent: 'flex-start' }}>
          {history.slice(0, 30).map((n, i) => (
            <span key={i} style={{ background: n === 0 ? '#159a68' : ROULETTE_RED.has(n) ? '#c62f35' : '#26262f', opacity: Math.max(0.35, 1 - i * 0.02) }}>{n}</span>
          ))}
        </div>
      )}
      {view === 'wheel' && (
        <div style={{ textAlign: 'center', margin: '6px 0' }}>
          <RouletteWheel size={Math.min(340, window.innerWidth - 44)} rotation={rotation}
            ballAngle={ballAngle} ballRadius01={ballRadius} highlightNumber={spinning ? null : winNum ?? null} />
          <div className="result-banner" style={{ minHeight: 30 }}>
            {spinning ? 'Шарик крутится…' : winNum !== undefined
              ? `Выпало ${winNum} ${winNum === 0 ? 'зелёное' : ROULETTE_RED.has(winNum) ? 'красное' : 'чёрное'}`
              : 'Сделайте ставки на столе'}
          </div>
        </div>
      )}
      {view === 'table' && (
        <div className="felt rt-table">
          <div className="cat-row" style={{ paddingTop: 0 }}>
            {INSIDE_MODES.map(m => (
              <button key={m.id} className={`cat-chip ${mode === m.id ? 'active' : ''}`} onClick={() => setMode(m.id)}>{m.name}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gap: 3, minWidth: 300 }}>
            <button className={`rt-cell green ${winNum === 0 ? 'win' : ''}`} style={{ aspectRatio: 'auto', padding: '9px 0' }} onClick={() => tapNumber(0)}>
              0
              {amountOn(b => b.numbers?.includes(0) ?? false) > 0 && (
                <span className="rt-stack"><Chip value={amountOn(b => b.numbers?.includes(0) ?? false)} size={34} /></span>)}
            </button>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 3 }}>
              {Array.from({ length: 36 }, (_, i) => i + 1).map(n => {
                const amt = amountOn(b => !!b.numbers && b.numbers[0] === n);
                return (
                  <button key={n} className={`rt-cell ${cellClass(n)} ${winNum === n ? 'win' : ''}`} onClick={() => tapNumber(n)}>
                    {n}
                    {amt > 0 && <span className="rt-stack"><Chip value={amt} size={34} /></span>}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 3 }}>
              {[1, 2, 3].map(d => {
                const amt = amountOn(b => b.type === 'dozen' && b.value === d);
                return (
                  <button key={d} className={`rt-out ${winNum !== undefined && winNum >= 1 && Math.ceil(winNum / 12) === d ? 'win' : ''}`}
                    onClick={() => addBet({ type: 'dozen', value: d })}>
                    {d}-я дюжина 2:1{amt > 0 && <span className="rt-stack"><Chip value={amt} size={32} /></span>}
                  </button>
                );
              })}
            </div>
            <div className="rt-outside" style={{ minWidth: 0 }}>
              {outside.map(o => {
                const amt = amountOn(b => b.type === o.bet.type);
                return (
                  <button key={o.label} className={`rt-out ${winNum !== undefined && o.win(winNum) ? 'win' : ''}`}
                    onClick={() => addBet(o.bet)}>
                    {o.label}{amt > 0 && <span className="rt-stack"><Chip value={amt} size={32} /></span>}
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 3 }}>
              {[1, 2, 3].map(c => {
                const amt = amountOn(b => b.type === 'column' && b.value === c);
                return (
                  <button key={c} className={`rt-out ${winNum !== undefined && winNum >= 1 && ((winNum - 1) % 3) + 1 === c ? 'win' : ''}`}
                    onClick={() => addBet({ type: 'column', value: c })}>
                    Колонка {c} 2:1{amt > 0 && <span className="rt-stack"><Chip value={amt} size={32} /></span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <FreeChipPicker chip={chip} setChip={setChip} balance={ctx.me.wallet.chips} disabled={busy || spinning} />
      <div style={{ textAlign: 'center', fontWeight: 800, marginTop: 8 }}>
        Общая ставка: {fmt(total)} фишек
        {total > (ctx.me.wallet.chips ?? 0) && <span style={{ color: '#ff8a8e' }}> · больше баланса</span>}
      </div>
      <div className="quick-row">
        <button className="quick-btn" disabled={busy || !bets.length} onClick={() => setBets(b => b.slice(0, -1))}>Отменить</button>
        <button className="quick-btn" disabled={busy || !bets.length} onClick={() => setBets([])}>Очистить</button>
        <button className="quick-btn" disabled={busy || spinning || !prevBets.length}
          onClick={() => { audio.chip(); haptic('light'); setResult(null); setBets(prevBets.map(b => ({ ...b }))); setView('table'); }}>
          Повтор ставки{prevBets.length ? ` · ${fmt(prevBets.reduce((a, b) => a + b.amount, 0))}` : ''}
        </button>
        <button className="quick-btn" disabled={busy || !bets.length} onClick={() => setBets(b => b.map(x => ({ ...x, amount: x.amount * 2 })))}>×2 всё</button>
      </div>
      <Banner data={result} />
      <button className="btn btn-gold" disabled={busy || spinning || total === 0} onClick={spin}>
        {spinning ? 'Крутится…' : `Крутить · ${fmt(total)}`}
      </button>
    </GameShell>
  );
}

// ---------------- Mines ----------------
export function Mines({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useStoredBet('mines', 10);
  const [mines, setMines] = useState(3);
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [showFair, setShowFair] = useState(false);
  const active = state && !state.finished;
  useEffect(() => { void restoreRound('mines', s => { setState(s); if (s.bet) setBet(s.bet); if (s.mines) setMines(s.mines); }); }, []);
  const applyState = (r: any) => {
    setState(r);
    if (r.finished) roundSnapshot.clear('mines');
    else roundSnapshot.save('mines', r);
  };
  const start = async () => {
    const r = await play(ctx, () => api.post('/api/games/mines/start', { bet, mines }), setBusy, true);
    if (r) applyState(r);
  };
  const reveal = async (cell: number) => {
    if (!active || state.revealed.includes(cell)) return;
    const r = await play(ctx, () => api.post('/api/games/mines/reveal', { roundId: state.roundId, cell }), setBusy);
    if (r) {
      applyState(r);
      if (r.explodedCell !== undefined) { audio.mineBoom(); haptic('error'); }
      else { audio.safeCell(); haptic('light'); }
    }
  };
  const cashout = async () => {
    const r = await play(ctx, () => api.post('/api/games/mines/cashout', { roundId: state.roundId }), setBusy);
    if (r) { applyState(r); audio.chipStack(); }
  };
  const safeLeft = state ? 25 - state.mines - state.revealed.length : 0;
  return (
    <GameShell ctx={ctx} title="Мины" rtp={97}>
      <div className="card" style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, flexWrap: 'wrap', gap: 8 }}>
          <span>Сейчас: ×{state?.multiplier ?? '1.00'}</span>
          <span style={{ color: 'var(--emerald)' }}>Следующая: {state?.nextMultiplier ? `×${state.nextMultiplier}` : '—'}</span>
          <span className="muted">Безопасных осталось: {state ? safeLeft : 25 - mines}</span>
        </div>
        <div className="mines-grid">
          {Array.from({ length: 25 }, (_, i) => {
            const revealed = state?.revealed.includes(i);
            const finished = !!state?.finished;
            const isMine = finished && state.minePositions?.includes(i);
            const exploded = state?.explodedCell === i;
            // 5.0: после проигрыша и после cashout показываем ВСЁ поле —
            // все мины бомбами, все безопасные клетки кристаллами
            // (открытые ярко, неоткрытые приглушённо).
            const hiddenGem = finished && !isMine && !revealed;
            const cls = [
              'mine-cell',
              revealed && !isMine ? 'safe' : '',
              exploded ? 'boom' : isMine ? 'mine-shown' : '',
              hiddenGem ? 'gem-shown' : '',
            ].join(' ');
            return (
              <motion.button key={i} className={cls}
                initial={finished ? { scale: 0.7, opacity: 0.4 } : false}
                animate={{ scale: exploded ? 1.12 : 1, opacity: 1 }}
                transition={{ delay: finished ? i * 0.018 : 0, duration: 0.25 }}
                whileTap={{ scale: 0.92 }} disabled={busy || !active || revealed} onClick={() => reveal(i)}
                aria-label={exploded ? 'Взорвавшаяся мина' : isMine ? 'Мина' : hiddenGem ? 'Скрытый кристалл' : revealed ? 'Кристалл' : `Клетка ${i + 1}`}>
                {exploded || isMine
                  ? <span style={{ opacity: exploded ? 1 : 0.85, filter: exploded ? 'drop-shadow(0 0 10px rgba(229,72,77,.95))' : undefined, display: 'flex' }}>
                      <MineBomb size={exploded ? 40 : 34} />
                    </span>
                  : revealed
                    ? <DiamondGem size={34} />
                    : hiddenGem
                      ? <span style={{ opacity: 0.42, filter: 'saturate(.55)', display: 'flex' }}><DiamondGem size={30} /></span>
                      : <span style={{ opacity: 0.35, fontSize: 18 }}>✦</span>}
              </motion.button>
            );
          })}
        </div>
        {state?.finished && (
          <div className="muted" style={{ textAlign: 'center', fontSize: 12.5 }}>
            💣 — все мины{state.explodedCell !== undefined ? ' (взорвавшаяся выделена)' : ''} ·
            💎 яркие — открытые вами, приглушённые — оставшиеся кристаллы
          </div>
        )}
        {state?.serverSeedHash && (
          <div style={{ marginTop: 8 }}>
            <button className="btn btn-ghost" style={{ width: '100%', padding: '8px 12px', fontSize: 13 }}
              aria-expanded={showFair} onClick={() => setShowFair(v => !v)}>
              {showFair ? 'Скрыть проверку честности' : 'Проверить честность'}
            </button>
            {showFair && (
              <div className="fair-box" style={{ marginTop: 8, wordBreak: 'break-all' }}>
                Хеш серверного сида (зафиксирован до раунда): {state.serverSeedHash}
                {state.finished && (<>
                  <br />server seed: {state.serverSeed} · client seed: {state.clientSeed} · nonce: {state.nonce}
                </>)}
                {!state.finished && <div className="muted">Сам сид откроется после завершения раунда — сверьте, что его хеш совпадает.</div>}
              </div>
            )}
          </div>
        )}
      </div>
      <Banner data={state?.finished ? state : null} />
      {!active ? (
        <>
          <div className="setting-row">
            <label>Мин на поле: {mines}</label>
            <input type="range" min={1} max={24} value={mines} style={{ flex: 1.4 }}
              onChange={e => setMines(Number(e.target.value))} />
          </div>
          <BetBox bet={bet} setBet={setBet} disabled={busy} />
          <button className="btn btn-gold" disabled={busy} onClick={start}>Начать игру</button>
        </>
      ) : (
        <button className="btn btn-emerald" disabled={busy || state.revealed.length === 0} onClick={cashout}>
          Забрать {fmt(Math.floor(state.bet * state.multiplier))} фишек (×{state.multiplier})
        </button>
      )}
    </GameShell>
  );
}

