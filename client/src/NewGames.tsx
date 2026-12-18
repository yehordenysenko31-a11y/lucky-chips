import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt, roundSnapshot } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { PlayingCard } from './art';
import { BetBox, GameShell, type Ctx } from './Games';

/**
 * NewGames (3.0/4.0): Hi-Lo, Keno, скретч-карты, колесо фортуны.
 * Вся математика и результаты — на сервере, клиент только анимирует.
 * Контракты API заданы серверной стороной; здесь они не выдумываются заново.
 */

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Ранг 2..14 -> подпись карты. Туз старший. */
const rankLabel = (rank: number) =>
  rank === 14 ? 'A' : rank === 13 ? 'K' : rank === 12 ? 'Q' : rank === 11 ? 'J' : String(rank);

/** Масть может прийти словом ('spades') или символом ('♠') — PlayingCard понимает оба. */
const suitLabel = (suit: unknown) => (typeof suit === 'string' && suit ? suit : 'spades');

const pct = (p: unknown) => {
  const n = Number(p);
  if (!Number.isFinite(n)) return '—';
  // сервер может отдавать долю 0..1 или проценты 0..100
  const v = n <= 1 ? n * 100 : n;
  return `${v.toFixed(v >= 10 ? 0 : 1)}%`;
};

const multFmt = (m: unknown) => {
  const n = Number(m);
  return Number.isFinite(n) && n > 0 ? `×${n.toFixed(2)}` : '—';
};

async function call(ctx: Ctx, fn: () => Promise<any>): Promise<any | null> {
  try {
    return await fn();
  } catch (e: any) {
    ctx.toast(e?.message || 'Ошибка соединения');
    haptic('error');
    return null;
  }
}

// ---------------- Hi-Lo («Выше или ниже») ----------------

interface HiloCard { rank: number; suit: string }

export function Hilo({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [busy, setBusy] = useState(false);
  const [roundId, setRoundId] = useState<number | string | null>(null);
  const [card, setCard] = useState<HiloCard | null>(null);
  const [history, setHistory] = useState<HiloCard[]>([]);
  const [streak, setStreak] = useState(0);
  const [payout, setPayout] = useState(0); // текущая сумма, которую можно забрать
  const [odds, setOdds] = useState<{ multHigher: number; multLower: number; probHigher: number; probLower: number } | null>(null);
  const [banner, setBanner] = useState<{ kind: 'win' | 'lose' | ''; text: string }>({ kind: '', text: '' });
  const [flipKey, setFlipKey] = useState(0);

  const active = roundId !== null;
  const busyRef = useRef(false);
  // 6.0: restore unfinished Hi-Lo round after reload (validated server-side)
  useEffect(() => {
    const snap = roundSnapshot.load<any>('hilo');
    api.get('/api/games/active').then(r => {
      const entry = (r.active ?? []).find((a: any) => a.game === 'hilo');
      if (!entry) { roundSnapshot.clear('hilo'); return; }
      const src = snap?.roundId === entry.roundId ? snap : entry.view;
      if (!src) return;
      setRoundId(entry.roundId); setCard(src.card); setHistory(src.history ?? []);
      setStreak(src.streak ?? 0); setPayout(src.payout ?? 0); setOdds(src.odds?.probHigher || src.odds?.probLower ? src.odds : oddsFrom(src, src.card, src.history));
      if (src.bet) setBet(src.bet);
    }).catch(() => {});
  }, []);
  const saveSnap = (patch: any) => roundSnapshot.save('hilo', {
    roundId, card, history, streak, payout, odds, bet, ...patch,
  });

  // Сервер отдаёт вероятности как higher/lower (не probHigher/probLower!) —
  // из-за этого шанс показывался 0.0%. Читаем оба варианта, а если шансов
  // нет вовсе — считаем из истории карт по серверным правилам (колода 52,
  // равенство проигрывает, множитель = 0.97 / p).
  const oddsFrom = (r: any, fallbackCard?: HiloCard | null, fallbackHistory?: HiloCard[]) => {
    const cur = r?.card ?? fallbackCard ?? card;
    const hist: HiloCard[] = Array.isArray(r?.history) && r.history.length ? r.history
      : fallbackHistory?.length ? fallbackHistory : cur ? [cur] : [];
    let probHigher = Number(r?.probHigher ?? r?.higher);
    let probLower = Number(r?.probLower ?? r?.lower);
    if ((!Number.isFinite(probHigher) || !Number.isFinite(probLower)) && cur) {
      const seen = new Map<number, number>();
      hist.forEach(c => seen.set(c.rank, (seen.get(c.rank) ?? 0) + 1));
      const remaining = Math.max(1, 52 - hist.length);
      let hi = 0, lo = 0;
      for (let rank = 2; rank <= 14; rank++) {
        const left = 4 - (seen.get(rank) ?? 0);
        if (rank > cur.rank) hi += left; else if (rank < cur.rank) lo += left;
      }
      probHigher = hi / remaining; probLower = lo / remaining;
    }
    const mult = (p: number) => (p > 0 ? Math.round((0.97 / p) * 10000) / 10000 : 0);
    return {
      multHigher: Number(r?.multHigher) || mult(probHigher),
      multLower: Number(r?.multLower) || mult(probLower),
      probHigher: Number.isFinite(probHigher) ? probHigher : 0,
      probLower: Number.isFinite(probLower) ? probLower : 0,
    };
  };
  const applyOdds = (r: any) => {
    if (r && (r.multHigher !== undefined || r.multLower !== undefined || r.higher !== undefined || r.lower !== undefined)) {
      setOdds(oddsFrom(r));
    }
  };

  const start = async () => {
    if (busy || busyRef.current || active) return;
    busyRef.current = true;
    setBusy(true);
    setBanner({ kind: '', text: '' });
    audio.shuffle();
    const r = await call(ctx, () => api.post('/api/games/hilo/start', { bet }));
    busyRef.current = false;
    setBusy(false);
    if (!r) return;
    roundSnapshot.save('hilo', { roundId: r.roundId, card: r.card, history: r.card ? [r.card] : [], streak: Number(r.streak) || 0, payout: Number(r.payout) || bet, bet, odds: oddsFrom(r) });
    setRoundId(r.roundId);
    setCard(r.card);
    setHistory(r.card ? [r.card] : []);
    setStreak(Number(r.streak) || 0);
    setPayout(Number(r.payout) || bet);
    applyOdds(r);
    setFlipKey(k => k + 1);
    audio.card();
    haptic('light');
    await ctx.refresh();
  };

  const guess = async (choice: 'higher' | 'lower') => {
    if (busy || busyRef.current || !active) return;
    busyRef.current = true;
    setBusy(true);
    const r = await call(ctx, () => api.post('/api/games/hilo/guess', { roundId, choice }));
    busyRef.current = false;
    setBusy(false);
    if (!r) return;
    if (r.card) {
      setCard(r.card);
      setFlipKey(k => k + 1);
      audio.card();
    }
    if (Array.isArray(r.history) && r.history.length) setHistory(r.history);
    else if (r.card) setHistory(h => [...h, r.card]);
    setStreak(Number(r.streak) || 0);
    if (r.finished || !r.win) {
      // проигрыш (включая равенство рангов): раунд закрыт сервером
      roundSnapshot.clear('hilo');
      setRoundId(null);
      setPayout(0);
      setOdds(null);
      setBanner({ kind: 'lose', text: `Не угадали — ставка ${fmt(bet)} фишек сгорела` });
      audio.lose();
      haptic('error');
    } else {
      setPayout(Number(r.payout) || 0);
      applyOdds(r);
      saveSnap({ card: r.card, history: Array.isArray(r.history) && r.history.length ? r.history : [...history, r.card], streak: Number(r.streak) || 0, payout: Number(r.payout) || 0, odds: oddsFrom(r) });
      setBanner({ kind: 'win', text: `Верно! Серия ${Number(r.streak) || 0} · можно забрать ${fmt(Number(r.payout) || 0)}` });
      audio.safe();
      haptic('success');
    }
    await ctx.refresh();
  };

  const cashout = async () => {
    if (busy || busyRef.current || !active) return;
    busyRef.current = true;
    setBusy(true);
    const r = await call(ctx, () => api.post('/api/games/hilo/cashout', { roundId }));
    busyRef.current = false;
    setBusy(false);
    if (!r) return;
    roundSnapshot.clear('hilo');
    const got = Number(r.payout) || payout;
    setRoundId(null);
    setOdds(null);
    setPayout(0);
    setBanner({ kind: 'win', text: `Забрали ${fmt(got)} фишек · серия ${streak}` });
    audio.win(got >= bet * 5);
    haptic('success');
    await ctx.refresh();
  };

  return (
    <GameShell ctx={ctx} title="Hi-Lo · выше или ниже">
      <div className="card felt" style={{ marginTop: 12 }}>
        <div className="hand-label">
          {active ? `Серия ${streak} · к выплате ${fmt(payout)} фишек` : 'Угадайте следующую карту'}
        </div>
        <div className="ng-hilo-stage">
          <AnimatePresence mode="wait">
            <motion.div
              key={flipKey}
              className="sharp-card"
              initial={{ rotateY: 88, opacity: 0 }}
              animate={{ rotateY: 0, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              style={{ transformPerspective: 700 }}
            >
              {card
                ? <PlayingCard rank={rankLabel(card.rank)} suit={suitLabel(card.suit)} width={104} highlighted={active} />
                : <PlayingCard faceDown width={104} />}
            </motion.div>
          </AnimatePresence>
        </div>

        {history.length > 1 && (
          <>
            <div className="hand-label">История раунда</div>
            <div className="ng-hilo-history">
              {history.map((c, i) => (
                <div key={i} style={{ opacity: i === history.length - 1 ? 1 : 0.55 }}>
                  <PlayingCard rank={rankLabel(c.rank)} suit={suitLabel(c.suit)} width={34} />
                </div>
              ))}
            </div>
          </>
        )}

        <div className={`result-banner ${banner.kind}`}>{banner.text}</div>

        {active && odds ? (
          <>
            <div className="btn-row">
              <button className="btn btn-emerald" disabled={busy || odds.multHigher <= 0}
                onClick={() => guess('higher')} style={{ padding: '14px 8px', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 17 }}>▲ Выше {multFmt(odds.multHigher)}</span>
                <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.85 }}>
                  шанс {pct(odds.probHigher)} · выплата {fmt(Math.floor(payout * odds.multHigher))}
                </span>
              </button>
              <button className="btn btn-red" disabled={busy || odds.multLower <= 0}
                onClick={() => guess('lower')} style={{ padding: '14px 8px', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 17 }}>▼ Ниже {multFmt(odds.multLower)}</span>
                <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.85 }}>
                  шанс {pct(odds.probLower)} · выплата {fmt(Math.floor(payout * odds.multLower))}
                </span>
              </button>
            </div>
            <button className="btn btn-gold" disabled={busy} onClick={cashout}
              style={{ width: '100%', marginTop: 10, padding: 14 }}>
              Забрать {fmt(payout)} фишек
            </button>
          </>
        ) : (
          <>
            <BetBox bet={bet} setBet={setBet} disabled={busy} />
            <button className="btn btn-gold" disabled={busy} onClick={start}
              style={{ width: '100%', padding: 15, fontSize: 16 }}>
              {busy ? 'Раздаём…' : `Играть · ${fmt(bet)} фишек`}
            </button>
          </>
        )}
      </div>
      <p className="muted" style={{ marginTop: 10, lineHeight: 1.5 }}>
        Правила: туз — старшая карта. Следующая карта должна быть строго выше или строго ниже текущей;
        карта того же ранга считается проигрышем. Множитель каждого выбора рассчитывается из его вероятности,
        выигрыш можно забрать в любой момент после первого верного ответа.
      </p>
    </GameShell>
  );
}

// ---------------- Keno ----------------

type KenoRisk = 'low' | 'med' | 'high';
const KENO_RISKS: { id: KenoRisk; name: string }[] = [
  { id: 'low', name: 'Низкий' },
  { id: 'med', name: 'Средний' },
  { id: 'high', name: 'Высокий' },
];

export function Keno({ ctx }: { ctx: Ctx }) {
  const kenoCfg = (ctx.config?.keno ?? {}) as {
    draw?: number; maxPicks?: number; field?: number;
    tables?: Record<string, Record<string, number[]>>;
    rtp?: Record<string, Record<string, number>> | number;
    winChance?: Record<string, Record<string, number>>;
  };
  const drawCount = Number(kenoCfg.draw) || 20; // 7.0: выпадает 20 шаров
  const maxPicks = Math.min(10, Number(kenoCfg.maxPicks) || 10);
  const field = Number(kenoCfg.field) || 80;
  const tables = kenoCfg.tables ?? {};

  const [bet, setBet] = useState(50);
  const [picks, setPicks] = useState<number[]>([]);
  const [risk, setRisk] = useState<KenoRisk>('med');
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState<number[]>([]); // уже показанные выпавшие шары, по порядку
  const [lastTicket, setLastTicket] = useState<number[]>([]);
  const [result, setResult] = useState<{ matches: number; multiplier: number; payout: number } | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => () => { timersRef.current.forEach(t => window.clearTimeout(t)); }, []);

  const pickSet = useMemo(() => new Set(picks), [picks]);
  const revealedSet = useMemo(() => new Set(revealed), [revealed]);
  const payTable: number[] = tables[risk]?.[String(picks.length)] ?? tables[risk]?.[picks.length as any] ?? [];
  const kenoStats = (() => {
    if (!picks.length || !payTable.length) return null;
    const srvRtp = typeof kenoCfg.rtp === 'number' ? kenoCfg.rtp
      : kenoCfg.rtp?.[risk]?.[String(picks.length)];
    const srvWin = kenoCfg.winChance?.[risk]?.[String(picks.length)];
    if (srvRtp !== undefined && srvWin !== undefined) return { rtp: Number(srvRtp), win: Number(srvWin) };
    const choose = (n: number, k: number) => {
      if (k < 0 || k > n) return 0;
      k = Math.min(k, n - k);
      let r = 1;
      for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
      return r;
    };
    const total = choose(field, drawCount);
    let rtp = 0, win = 0;
    payTable.forEach((m, matches) => {
      const prob = (choose(picks.length, matches) * choose(field - picks.length, drawCount - matches)) / total;
      rtp += prob * m;
      if (m > 0) win += prob;
    });
    return { rtp, win };
  })();

  const toggle = (n: number) => {
    if (busy) return;
    audio.click();
    haptic('light');
    setResult(null);
    setRevealed([]);
    setPicks(prev => {
      if (prev.includes(n)) return prev.filter(x => x !== n);
      if (prev.length >= maxPicks) { ctx.toast(`Можно выбрать не больше ${maxPicks} чисел`); return prev; }
      return [...prev, n].sort((a, b) => a - b);
    });
  };

  const randomPicks = () => {
    if (busy) return;
    const count = Math.min(maxPicks, picks.length || 10); // «Случайно» = столько, сколько выбрано (или 10)
    const pool = Array.from({ length: field }, (_, i) => i + 1);
    const chosen: number[] = [];
    while (chosen.length < count) {
      const i = Math.floor(Math.random() * pool.length);
      chosen.push(pool.splice(i, 1)[0]);
    }
    audio.chip();
    setResult(null);
    setRevealed([]);
    setPicks(chosen.sort((a, b) => a - b));
  };

  const playRef = useRef(false);
  const play = async () => {
    if (busy || playRef.current) return;
    if (picks.length === 0) { ctx.toast(`Выберите от 1 до ${maxPicks} чисел`); return; }
    playRef.current = true;
    setBusy(true);
    setResult(null);
    setRevealed([]);
    setLastTicket([...picks]);
    const r = await call(ctx, () => api.post('/api/games/keno', { bet, picks, risk }));
    if (!r) { playRef.current = false; setBusy(false); return; }
    // Сервер кладёт тираж в r.result (instantRound), а не в корень ответа —
    // из-за этого шары «пропадали». Читаем оба места и сохраняем до
    // следующего раунда / изменения выбора.
    const src = r.result ?? r;
    const drawn: number[] = (Array.isArray(src.drawn) ? src.drawn : Array.isArray(r.drawn) ? r.drawn : []).map(Number);
    // лототрон: шары выпадают последовательно, результат уже определён сервером
    drawn.forEach((n, i) => {
      const t = window.setTimeout(() => {
        setRevealed(prev => [...prev, n]);
        if (pickSet.has(n)) { audio.safe(); haptic('success'); }
        else audio.plinkoPeg(0.5 + i / Math.max(1, drawn.length));
      }, 300 + i * (drawn.length > 8 ? 190 : 420));
      timersRef.current.push(t);
    });
    const totalMs = 300 + drawn.length * (drawn.length > 8 ? 190 : 420) + 250;
    await wait(totalMs);
    const matches = Number(src.matches ?? r.matches) || 0;
    const multiplier = Number(src.multiplier ?? r.multiplier) || 0;
    setRevealed(drawn); // финальный тираж остаётся на экране и на сетке
    const payout = Number(r.payout) || 0;
    setResult({ matches, multiplier, payout });
    if (payout > bet) { audio.win(payout >= bet * 5); haptic('success'); }
    else if (payout > 0) haptic('light');
    else { audio.lose(); haptic('error'); }
    playRef.current = false;
    setBusy(false);
    await ctx.refresh();
  };

  return (
    <GameShell ctx={ctx} title="Кено">
      <div className="card felt" style={{ marginTop: 12 }}>
        <div className="hand-label">
          {busy
            ? `Лототрон крутится… выпало ${revealed.length} из ${drawCount}`
            : `Выберите 1–${maxPicks} чисел · выпадает ${drawCount} шаров из ${field}`}
        </div>

        {/* лототрон */}
        <div className="ng-keno-drum" aria-live="polite">
          {revealed.length === 0 && !busy && <span className="muted">Здесь появятся выпавшие шары</span>}
          <AnimatePresence>
            {revealed.map(n => (
              <motion.span
                key={n}
                className={`ng-keno-ball ${pickSet.has(n) ? 'hit' : ''}`}
                initial={{ y: -34, scale: 0.4, opacity: 0, rotate: -40 }}
                animate={{ y: 0, scale: 1, opacity: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 320, damping: 17 }}
              >
                {n}
              </motion.span>
            ))}
          </AnimatePresence>
          {busy && <span className="ng-keno-ball ng-keno-ball-ghost">?</span>}
        </div>

        {/* сетка 8 x 10 */}
        <div className="ng-keno-grid">
          {Array.from({ length: 80 }, (_, i) => i + 1).map(n => {
            const picked = pickSet.has(n);
            const drawnBall = revealedSet.has(n);
            const cls = [
              'ng-keno-cell',
              picked ? 'picked' : '',
              drawnBall && picked ? 'hit' : '',
              drawnBall && !picked ? 'drawn' : '',
            ].join(' ');
            return (
              <button key={n} className={cls} disabled={busy} onClick={() => toggle(n)} aria-pressed={picked}>
                {n}
              </button>
            );
          })}
        </div>

        <div className="quick-row" style={{ marginTop: 10 }}>
          <button className="quick-btn" disabled={busy} onClick={randomPicks}>Случайно</button>
          <button className="quick-btn" disabled={busy || picks.length === 0}
            onClick={() => { setPicks([]); setRevealed([]); setResult(null); }}>Очистить</button>
          <button className="quick-btn" disabled={busy || lastTicket.length === 0}
            onClick={() => { setPicks([...lastTicket]); setRevealed([]); setResult(null); }}>Повтор билета</button>
          <span className="quick-btn" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            Выбрано: {picks.length}/{maxPicks}
          </span>
        </div>

        <div className="cat-row" role="tablist" aria-label="Риск">
          {KENO_RISKS.map(r => (
            <button key={r.id} className={`cat-chip ${risk === r.id ? 'active' : ''}`} disabled={busy}
              onClick={() => { audio.click(); setRisk(r.id); }}>
              Риск: {r.name}
            </button>
          ))}
        </div>

        {picks.length > 0 && payTable.length > 0 && (
          <div className="ng-paytable">
            <div className="hand-label" style={{ marginTop: 2 }}>
              Выплаты за {picks.length} чисел · риск {KENO_RISKS.find(r => r.id === risk)?.name.toLowerCase()}
            </div>
            {kenoStats && (
              <div className="muted" style={{ textAlign: 'center', marginBottom: 6 }}>
                Честный RTP {(kenoStats.rtp <= 1 ? kenoStats.rtp * 100 : kenoStats.rtp).toFixed(1)}% ·
                шанс выигрыша {(kenoStats.win <= 1 ? kenoStats.win * 100 : kenoStats.win).toFixed(1)}%
              </div>
            )}
            <div className="ng-paytable-rows">
              {payTable.map((m, matches) => (
                <div key={matches} className={`ng-paytable-row ${result && result.matches === matches ? 'current' : ''}`}>
                  <span>{matches} совпад.</span>
                  <b>{m > 0 ? `×${m}` : '—'}</b>
                  <span className="muted">{m > 0 ? `${fmt(Math.floor(bet * m))} фишек` : ''}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={`result-banner ${result ? (result.payout > bet ? 'win' : result.payout > 0 ? '' : 'lose') : ''}`}>
          {result
            ? result.payout > 0
              ? `Совпадений: ${result.matches} · ×${result.multiplier} · выплата ${fmt(result.payout)} фишек`
              : `Совпадений: ${result.matches} · без выплаты`
            : ''}
        </div>

      </div>
      {/* 5.0: липкая панель действий — кнопка «Играть» всегда видна
          и на ПК, и на мобильном, не уезжает под навигацию */}
      <div className="ng-keno-bar">
        <div className="mech-plinko-row">
          <button className="btn btn-ghost mech-plinko-half" disabled={busy}
            onClick={() => setBet(Math.max(10, Math.floor(bet / 2)))}>½</button>
          <input className="mech-plinko-bet" type="number" value={bet} min={10} inputMode="numeric"
            aria-label="Ставка" disabled={busy}
            onChange={e => setBet(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            onBlur={() => setBet(Math.max(10, Math.min(25000, bet || 10)))} />
          <button className="btn btn-ghost mech-plinko-half" disabled={busy}
            onClick={() => setBet(Math.min(25000, bet * 2))}>×2</button>
          <span className="quick-btn" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 12px' }}>
            {picks.length}/{maxPicks} чисел
          </span>
        </div>
        <button className="btn btn-gold" disabled={busy || picks.length === 0} onClick={play}
          style={{ width: '100%', padding: 15, fontSize: 16 }}>
          {busy ? 'Шары выпадают…' : picks.length === 0 ? `Выберите 1–${maxPicks} чисел` : `Играть · ${fmt(bet)} фишек`}
        </button>
      </div>
      <p className="muted" style={{ marginTop: 10, lineHeight: 1.5 }}>
        Выбирайте от 1 до {maxPicks} чисел из {field} — сервер разыгрывает {drawCount} уникальных шаров.
        Кнопка «Случайно» ставит столько чисел, сколько выбрано (или 10). Выплата зависит от числа выбранных чисел,
        совпадений и уровня риска — таблица выше показывает множители до начала игры.
      </p>
    </GameShell>
  );
}

// ---------------- Скретч-карты ----------------

interface ScratchCellData { type?: string; value?: number; label?: string }
interface ScratchTicketDef { id: string | number; name: string; price: number; rulesRu?: string }
interface ScratchActive {
  id: string | number;
  ticketId: string | number;
  cells: ScratchCellData[];
  payoutChips?: number;
  claimed?: boolean;
  scratched?: number[];
  totalProgress?: number;
}

/** Дизайны шести билетов — по порядку каталога (от дешёвого к дорогому). */
const SCRATCH_THEMES = [
  { bg: 'linear-gradient(150deg,#14532d,#052e16)', accent: '#2ee6a8', name: 'Lucky Ticket' },
  { bg: 'linear-gradient(150deg,#475569,#0f172a)', accent: '#e2e8f0', name: 'Silver Scratch' },
  { bg: 'linear-gradient(150deg,#92400e,#451a03)', accent: '#ffd76a', name: 'Golden Fortune' },
  { bg: 'linear-gradient(150deg,#155e75,#082f49)', accent: '#67e8f9', name: 'Diamond Rush' },
  { bg: 'linear-gradient(150deg,#581c87,#2e1065)', accent: '#d8b4fe', name: 'Royal Treasure' },
  { bg: 'linear-gradient(150deg,#18181b,#000000)', accent: '#f5d67b', name: 'Black Edition' },
];

const CELL_ICONS: Record<string, string> = {
  chips: '🪙', chip: '🪙', pearls: '💎', pearl: '💎', xp: '⭐', exp: '⭐',
  mult: '✖️', multiplier: '✖️', empty: '✕', none: '✕', symbol: '🍀', bonus: '🎁',
};

// 5.0: ОДНО общее поле билета без отдельных квадратиков и рамок ячеек.
// 8 результатов лежат под единым серебристым покрытием.
const SCRATCH_W = 640;
const SCRATCH_H = 420;
const BRUSH_R = 36; // кисть во внутреннем разрешении canvas
const CLAIM_AT = 0.7; // забрать можно после стирания 70% поля

/** Детерминированный ГПСЧ, чтобы восстановленное покрытие выглядело одинаково. */
function seededRand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function paintCoating(c: CanvasRenderingContext2D) {
  const g = c.createLinearGradient(0, 0, SCRATCH_W, SCRATCH_H);
  g.addColorStop(0, '#d7dbe2');
  g.addColorStop(0.35, '#aeb6c2');
  g.addColorStop(0.55, '#e8ecf2');
  g.addColorStop(0.8, '#98a2b3');
  g.addColorStop(1, '#c3cad6');
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = g;
  c.fillRect(0, 0, SCRATCH_W, SCRATCH_H);
  // диагональные полосы
  c.save();
  c.translate(SCRATCH_W / 2, SCRATCH_H / 2);
  c.rotate(-0.5);
  for (let x = -SCRATCH_W; x < SCRATCH_W; x += 26) {
    c.fillStyle = 'rgba(255,255,255,.16)';
    c.fillRect(x, -SCRATCH_H, 10, SCRATCH_H * 2);
    c.fillStyle = 'rgba(70,80,100,.14)';
    c.fillRect(x + 13, -SCRATCH_H, 5, SCRATCH_H * 2);
  }
  c.restore();
  // зерно серебристой пыли
  const rand = seededRand(1234567);
  for (let i = 0; i < 5200; i++) {
    const x = rand() * SCRATCH_W, y = rand() * SCRATCH_H;
    c.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,.35)' : 'rgba(60,70,90,.28)';
    c.fillRect(x, y, 1.6, 1.6);
  }
  c.strokeStyle = 'rgba(90,100,120,.55)';
  c.lineWidth = 3;
  c.strokeRect(4, 4, SCRATCH_W - 8, SCRATCH_H - 8);
  c.fillStyle = 'rgba(55,65,85,.75)';
  c.font = '900 54px sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('★  LUCKY  ★', SCRATCH_W / 2, SCRATCH_H / 2 - 30);
  c.font = '800 30px sans-serif';
  c.fillText('сотрите покрытие', SCRATCH_W / 2, SCRATCH_H / 2 + 34);
}

function eraseCircle(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.globalCompositeOperation = 'destination-out';
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** Доля стёртого покрытия 0..1 (выборка каждого 4-го пикселя). */
function erasedFraction(canvas: HTMLCanvasElement): number {
  const c = canvas.getContext('2d');
  if (!c) return 0;
  const data = c.getImageData(0, 0, SCRATCH_W, SCRATCH_H).data;
  let erased = 0, total = 0;
  for (let i = 3; i < data.length; i += 16) {
    total++;
    if (data[i] < 40) erased++;
  }
  return total ? erased / total : 0;
}

function ScratchField({ cells, seed, initialProgress, onProgress }: {
  cells: ScratchCellData[];
  seed: number;
  initialProgress: number;
  onProgress: (fraction: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scratchingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const baseRef = useRef({ stored: clamp01(initialProgress), measuredAtRestore: 0 });
  const lastMeasureRef = useRef(0);
  const lastSoundRef = useRef(0);
  const [dust, setDust] = useState<{ id: number; x: number; y: number; dx: number; dy: number }[]>([]);
  const dustIdRef = useRef(0);

  // единое покрытие + приблизительное восстановление уже стёртой части
  // (остатки покрытия сами НЕ исчезают)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const c = canvas.getContext('2d');
    if (!c) return;
    paintCoating(c);
    const stored = clamp01(initialProgress);
    if (stored > 0) {
      const rand = seededRand(seed * 7919 + 17);
      const strokes = Math.round(stored * 340);
      for (let i = 0; i < strokes; i++) {
        eraseCircle(c, rand() * SCRATCH_W, rand() * SCRATCH_H, BRUSH_R * (0.8 + rand() * 0.5));
      }
    }
    baseRef.current = { stored, measuredAtRestore: erasedFraction(canvas) };
    // только при монтировании поля конкретного билета
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const measure = useCallback((force = false) => {
    const now = Date.now();
    if (!force && now - lastMeasureRef.current < 140) return;
    lastMeasureRef.current = now;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const f = erasedFraction(canvas);
    const current = clamp01(baseRef.current.stored + (f - baseRef.current.measuredAtRestore));
    onProgress(current);
  }, [onProgress]);

  const pointFromEvent = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SCRATCH_W,
      y: ((e.clientY - rect.top) / rect.height) * SCRATCH_H,
      cssX: e.clientX - rect.left,
      cssY: e.clientY - rect.top,
    };
  };

  const scratchAt = (e: React.PointerEvent) => {
    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const p = pointFromEvent(e);
    const last = lastPointRef.current;
    if (last) {
      // интерполяция линии: покрытие стирается непрерывно под курсором
      const dist = Math.hypot(p.x - last.x, p.y - last.y);
      const steps = Math.max(1, Math.floor(dist / 8));
      for (let i = 1; i <= steps; i++) {
        eraseCircle(c, last.x + ((p.x - last.x) * i) / steps, last.y + ((p.y - last.y) * i) / steps, BRUSH_R);
      }
    } else {
      eraseCircle(c, p.x, p.y, BRUSH_R);
    }
    lastPointRef.current = { x: p.x, y: p.y };
    if (Math.random() < 0.5) {
      const id = ++dustIdRef.current;
      const particle = { id, x: p.cssX, y: p.cssY, dx: (Math.random() - 0.5) * 34, dy: 12 + Math.random() * 26 };
      setDust(d => [...d.slice(-14), particle]);
      window.setTimeout(() => setDust(d => d.filter(x => x.id !== id)), 650);
    }
    const now = Date.now();
    if (now - lastSoundRef.current > 160) {
      lastSoundRef.current = now;
      (audio as any).scratch?.();
    }
    measure();
  };

  return (
    <div className="ng-scratch-field">
      {/* 8 результатов на одном билете: без сетки, рамок и бордеров */}
      <div className="ng-scratch-results" aria-hidden>
        {cells.slice(0, 8).map((cell, i) => {
          const type = String(cell.type ?? '').toLowerCase();
          const isEmpty = ['empty', 'none'].includes(type);
          // выигрышная тройка одинаковых символов и ячейка-множитель — золото
          const triple = type === 'symbol' && cells.filter(c =>
            String(c.type ?? '').toLowerCase() === 'symbol' && String(c.value) === String(cell.value)).length >= 3;
          const isWin = triple || type === 'mult' || type === 'multiplier';
          const icon = isEmpty ? '✕'
            : type === 'symbol' && typeof cell.value === 'string' ? cell.value
            : CELL_ICONS[type] ?? '★';
          return (
            <div key={i} className={`ng-scratch-result ${isEmpty ? 'empty' : ''} ${isWin ? 'win' : ''}`}>
              <div className="ng-scratch-icon">{icon}</div>
              <div className="ng-scratch-label">
                {isEmpty ? 'Пусто'
                  : cell.label ?? (type === 'xp' ? `+${cell.value} XP`
                  : type === 'pearls' ? `+${cell.value} 💎`
                  : type === 'mult' || type === 'multiplier' ? `×${cell.value}`
                  : type === 'symbol' ? (triple ? 'Приз ×3' : 'Символ')
                  : cell.value !== undefined && Number.isFinite(Number(cell.value)) ? fmt(Number(cell.value))
                  : 'Приз')}
              </div>
            </div>
          );
        })}
      </div>
      <canvas
        ref={canvasRef}
        width={SCRATCH_W}
        height={SCRATCH_H}
        className="ng-scratch-canvas"
        style={{ touchAction: 'none' }}
        onPointerDown={e => {
          scratchingRef.current = true;
          lastPointRef.current = null;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          scratchAt(e);
        }}
        onPointerMove={e => { if (scratchingRef.current) scratchAt(e); }}
        onPointerUp={() => { scratchingRef.current = false; lastPointRef.current = null; measure(true); }}
        onPointerCancel={() => { scratchingRef.current = false; lastPointRef.current = null; measure(true); }}
      />
      {dust.map(d => (
        <span key={d.id} className="ng-dust" style={{ left: d.x, top: d.y, ['--dx' as any]: `${d.dx}px`, ['--dy' as any]: `${d.dy}px` }} />
      ))}
    </div>
  );
}

export function Scratch({ ctx }: { ctx: Ctx }) {
  const [tickets, setTickets] = useState<ScratchTicketDef[]>([]);
  const [active, setActive] = useState<ScratchActive | null>(null);
  const [history, setHistory] = useState<ScratchActive[]>([]);
  const [progress, setProgress] = useState(0); // общий прогресс поля 0..1
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [claimedResult, setClaimedResult] = useState<{ chips: number; pearls: number; xp: number } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const activeIdRef = useRef<string | number | null>(null);

  const openTicket = useCallback((t: ScratchActive | null) => {
    activeIdRef.current = t && !t.claimed ? t.id : null;
    setActive(t);
    setClaimedResult(null);
    // общий прогресс: totalProgress, иначе среднее legacy-массива scratched
    const legacy = Array.isArray(t?.scratched) && t.scratched.length
      ? t.scratched.reduce((a, v) => a + clamp01(Number(v) || 0), 0) / t.scratched.length
      : 0;
    const p = clamp01(Number(t?.totalProgress ?? legacy) || 0);
    progressRef.current = p;
    setProgress(p);
  }, []);

  const load = useCallback(async () => {
    const r = await call(ctx, () => api.get('/api/scratch/tickets'));
    setLoading(false);
    if (!r) return;
    setTickets(Array.isArray(r.tickets) ? r.tickets : []);
    const act: ScratchActive[] = Array.isArray(r.active) ? r.active : [];
    setHistory(act.filter(t => t.claimed));
    const open = act.find(t => !t.claimed) ?? null;
    openTicket(open);
  }, [ctx, openTicket]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current); }, []);

  const themeFor = (ticketId: string | number) => {
    const i = tickets.findIndex(t => String(t.id) === String(ticketId));
    return SCRATCH_THEMES[Math.max(0, i) % SCRATCH_THEMES.length];
  };
  const defFor = (ticketId: string | number) => tickets.find(t => String(t.id) === String(ticketId));

  const scratchRef = useRef(false);
  const buy = async (def: ScratchTicketDef) => {
    if (busy || scratchRef.current) return;
    scratchRef.current = true;
    setBusy(true);
    const r = await call(ctx, () => api.post('/api/scratch/buy', { ticketId: def.id }));
    scratchRef.current = false;
    setBusy(false);
    if (!r) return;
    audio.purchase();
    haptic('success');
    const ticket: ScratchActive = r.ticket ?? r.active ?? r;
    openTicket(ticket);
    await ctx.refresh();
  };

  const handleProgress = useCallback((fraction: number) => {
    const next = Math.max(progressRef.current, clamp01(fraction));
    if (next === progressRef.current) return;
    progressRef.current = next;
    setProgress(next);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const id = activeIdRef.current;
      if (id !== null) {
        api.post('/api/scratch/progress', {
          id,
          scratched: Array(8).fill(progressRef.current), // legacy-совместимость
          totalProgress: progressRef.current,
        }).catch(() => { /* сохраним при следующем движении */ });
      }
    }, 800);
  }, []);

  const canClaim = !!active && progress >= CLAIM_AT;

  const claim = async () => {
    if (!active || busy || scratchRef.current || !canClaim) return;
    scratchRef.current = true;
    setBusy(true);
    // сначала фиксируем финальный прогресс, затем забираем выплату ровно один раз
    await api.post('/api/scratch/progress', {
      id: active.id,
      scratched: Array(8).fill(progressRef.current),
      totalProgress: progressRef.current,
    }).catch(() => {});
    const r = await call(ctx, () => api.post('/api/scratch/claim', {
      id: active.id,
      scratched: Array(8).fill(progressRef.current),
      totalProgress: progressRef.current,
    }));
    scratchRef.current = false;
    setBusy(false);
    if (!r) return;
    const res = {
      chips: Number(r.payoutChips) || 0,
      pearls: Number(r.payoutPearls) || 0,
      xp: Number(r.payoutXp) || 0,
    };
    setClaimedResult(res);
    activeIdRef.current = null;
    setActive(a => (a ? { ...a, claimed: true } : a));
    if (res.chips > 0 || res.pearls > 0) { audio.win(res.chips >= 1000); haptic('success'); }
    else haptic('light');
    await ctx.refresh();
  };

  if (loading) {
    return (
      <GameShell ctx={ctx} title="Скретч-карты">
        <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>Загружаем билеты…</div>
      </GameShell>
    );
  }

  const activeDef = active ? defFor(active.ticketId) : undefined;
  const activeTheme = active ? themeFor(active.ticketId) : SCRATCH_THEMES[0];

  return (
    <GameShell ctx={ctx} title="Скретч-карты">
      {active ? (
        <div className="ng-scratch-ticket" style={{ background: activeTheme.bg, borderColor: activeTheme.accent }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <div style={{ fontWeight: 900, fontSize: 19, color: activeTheme.accent }}>
              {activeDef?.name ?? activeTheme.name}
            </div>
            <div className="muted">{activeDef ? `${fmt(activeDef.price)} фишек` : ''}</div>
          </div>
          {activeDef?.rulesRu && <p className="muted" style={{ margin: '6px 0 0', lineHeight: 1.45 }}>{activeDef.rulesRu}</p>}
          <div className="hand-label" style={{ color: activeTheme.accent }}>
            Зажмите и водите по всему билету — покрытие стирается под пальцем · стёрто {Math.round(progress * 100)}%
          </div>
          <ScratchField
            key={String(active.id)}
            cells={active.cells ?? []}
            seed={Number(active.id) || 1}
            initialProgress={progress}
            onProgress={handleProgress}
          />
          <div className="ng-wheel-progress" aria-hidden>
            <div className="ng-wheel-progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <div className="muted" style={{ marginTop: 4, fontSize: 12.5 }}>
            {progress >= CLAIM_AT
              ? 'Покрытие стёрто достаточно — можно забирать выигрыш (остатки можно дотереть).'
              : `Забрать выигрыш можно после стирания ${Math.round(CLAIM_AT * 100)}% поля.`}
          </div>

          {canClaim && !active.claimed && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <div className="result-banner win">
                Поле открыто{active.payoutChips !== undefined ? ` · выплата ${fmt(Number(active.payoutChips) || 0)} фишек` : ''}
              </div>
              <button className="btn btn-gold" disabled={busy} onClick={claim}
                style={{ width: '100%', padding: 15, fontSize: 16 }}>
                {busy ? 'Начисляем…' : 'Забрать выигрыш'}
              </button>
            </motion.div>
          )}

          {active.claimed && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} style={{ textAlign: 'center' }}>
              <div className="result-banner win">
                {claimedResult
                  ? `Получено: ${fmt(claimedResult.chips)} фишек${claimedResult.pearls ? ` · ${claimedResult.pearls} 💎` : ''}${claimedResult.xp ? ` · +${claimedResult.xp} XP` : ''}`
                  : 'Выигрыш уже начислен'}
              </div>
              <button className="btn btn-gold" disabled={busy} onClick={() => { openTicket(null); void load(); }}
                style={{ width: '100%', padding: 14 }}>
                Купить ещё билет
              </button>
            </motion.div>
          )}
        </div>
      ) : (
        <>
          <p className="muted" style={{ marginTop: 10, lineHeight: 1.5 }}>
            Билеты покупаются только за виртуальные фишки. Результат фиксируется сервером в момент покупки.
            На билете одно общее поле: зажмите и водите по всему покрытию — автооткрытия и кнопки «стереть всё» нет.
          </p>
          <div className="ng-scratch-catalog">
            {tickets.map((def, i) => {
              const theme = SCRATCH_THEMES[i % SCRATCH_THEMES.length];
              return (
                <div key={String(def.id)} className="ng-scratch-card" style={{ background: theme.bg, borderColor: theme.accent }}>
                  <div style={{ fontWeight: 900, fontSize: 17, color: theme.accent }}>{def.name}</div>
                  <div style={{ fontSize: 22, letterSpacing: 3, margin: '6px 0' }}>★ ★ ★ ★</div>
                  {def.rulesRu && <p className="muted" style={{ margin: 0, lineHeight: 1.45, fontSize: 12.5 }}>{def.rulesRu}</p>}
                  <button className="btn btn-gold" disabled={busy} onClick={() => buy(def)}
                    style={{ width: '100%', marginTop: 10, padding: 12 }}>
                    Купить · {fmt(def.price)} фишек
                  </button>
                </div>
              );
            })}
          </div>
          {tickets.length === 0 && <div className="card" style={{ textAlign: 'center' }}>Билеты временно недоступны</div>}
        </>
      )}

      {history.length > 0 && (
        <>
          <h2>История билетов</h2>
          {history.slice(0, 10).map(t => (
            <div key={String(t.id)} className="card" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span>{defFor(t.ticketId)?.name ?? 'Билет'}</span>
              <b style={{ color: 'var(--gold2)' }}>+{fmt(Number(t.payoutChips) || 0)} фишек</b>
            </div>
          ))}
        </>
      )}
    </GameShell>
  );
}

// ---------------- Колесо фортуны ----------------

interface WheelSegment {
  id?: string | number;
  labelRu: string;
  kind?: string;
  amount?: number;
  rarity?: string;
  probability?: number;
}

const RARITY_RU: Record<string, string> = {
  common: 'Обычный', uncommon: 'Необычный', rare: 'Редкий',
  epic: 'Эпический', legendary: 'Легендарный', mythic: 'Мифический',
};
const RARITY_COLOR: Record<string, string> = {
  common: '#4b5563', uncommon: '#1f9d63', rare: '#2563eb',
  epic: '#7c3aed', legendary: '#b8860b', mythic: '#b91c1c',
};

const fmtCountdown = (s: number) => {
  const sec = Math.max(0, Math.floor(s));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = sec % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(ss).padStart(2, '0')}`;
};

export function FortuneWheel({ ctx }: { ctx: Ctx }) {
  const [segments, setSegments] = useState<WheelSegment[]>([]);
  const [spinsAvailable, setSpinsAvailable] = useState(0);
  const [activeSeconds, setActiveSeconds] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [history, setHistory] = useState<{ labelRu: string; at?: number | string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [spinning, setSpinning] = useState(false);
  const [lastReward, setLastReward] = useState<string>('');
  const [rotation, setRotation] = useState(0);

  const wheelRef = useRef<SVGGElement>(null);
  const pointerRef = useRef<SVGGElement>(null);
  const rafRef = useRef<number | null>(null);
  const rotationRef = useRef(0);
  const pointerAngleRef = useRef(0);
  const spinningRef = useRef(false);

  // 5.0: таймер колеса. Локальный отсчёт двигается ТОЛЬКО когда окно
  // видимо и в фокусе; синхронизация с сервером не откатывает таймер вверх
  // (сворачивание/разворачивание не сбрасывает и не добавляет время).
  const secondsLeftRef = useRef<number | null>(null);
  const activeSecondsRef = useRef(0);
  const spinsRef = useRef(0);
  const forceSyncRef = useRef(true); // первая загрузка и после спина — доверяем серверу полностью
  const lastCheckRef = useRef(0);
  const loadingRef = useRef(false);

  const applyServer = useCallback((r: any) => {
    if (Array.isArray(r.segments)) setSegments(r.segments);
    if (Array.isArray(r.history)) setHistory(r.history);
    const serverSpins = Number(r.spinsAvailable) || 0;
    const serverActive = Number(r.activeSecondsToday) || 0;
    const serverLeft = r.nextSpinInSeconds === null || r.nextSpinInSeconds === undefined
      ? null : Math.max(0, Number(r.nextSpinInSeconds) || 0);
    setSpinsAvailable(serverSpins);
    spinsRef.current = serverSpins;
    const newDay = serverActive < activeSecondsRef.current - 60; // сброс в 00:00
    if (forceSyncRef.current || newDay || secondsLeftRef.current === null) {
      activeSecondsRef.current = serverActive;
      secondsLeftRef.current = serverLeft;
    } else {
      // накопленное активное время никогда не уменьшается
      activeSecondsRef.current = Math.max(activeSecondsRef.current, serverActive);
      if (serverLeft === null) {
        secondsLeftRef.current = null;
      } else if (secondsLeftRef.current !== null && secondsLeftRef.current <= 0 && serverSpins <= 0) {
        secondsLeftRef.current = 0; // уже на нуле: ждём вращение, вверх не откатываем
      } else if (secondsLeftRef.current !== null) {
        secondsLeftRef.current = Math.min(secondsLeftRef.current, serverLeft);
      } else {
        secondsLeftRef.current = serverLeft;
      }
    }
    forceSyncRef.current = false;
    setActiveSeconds(activeSecondsRef.current);
    setSecondsLeft(secondsLeftRef.current);
  }, []);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const r = await call(ctx, () => api.get('/api/wheel'));
      setLoading(false);
      if (r) applyServer(r);
    } finally {
      loadingRef.current = false;
    }
  }, [ctx, applyServer]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const isActiveNow = () => document.visibilityState === 'visible' && document.hasFocus();
    // локальный секундный счётчик — только в активном окне
    const tick = window.setInterval(() => {
      if (!isActiveNow()) return; // свёрнуто/без фокуса: время не идёт и не сбрасывается
      activeSecondsRef.current += 1;
      setActiveSeconds(activeSecondsRef.current);
      if (secondsLeftRef.current !== null && secondsLeftRef.current > 0) {
        secondsLeftRef.current -= 1;
        setSecondsLeft(secondsLeftRef.current);
      }
      // дошли до нуля, а вращения ещё нет — проверяем сервер, показываем 0
      if (secondsLeftRef.current === 0 && spinsRef.current <= 0
        && Date.now() - lastCheckRef.current >= 2000) {
        lastCheckRef.current = Date.now();
        void load();
      }
    }, 1000);
    // периодическая синхронизация ~5 с (без визуального отката вверх)
    const sync = window.setInterval(() => { if (isActiveNow()) void load(); }, 5000);
    const onReturn = () => { if (isActiveNow()) void load(); };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(sync);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [load]);

  const segCount = segments.length || 18;
  const segAngle = 360 / segCount;

  const animateTo = useCallback((segmentIndex: number) => new Promise<void>(resolve => {
    const seg = 360 / (segments.length || 18);
    const start = rotationRef.current;
    // центр нужного сектора должен остановиться ровно под указателем (сверху)
    const targetMod = ((-(segmentIndex * seg)) % 360 + 360) % 360;
    const startMod = ((start % 360) + 360) % 360;
    let delta = targetMod - startMod;
    if (delta < 0) delta += 360;
    const turns = 5 + Math.floor(Math.random() * 3); // 5–7 полных оборотов
    const total = turns * 360 + delta;
    const duration = 6500 + Math.random() * 1500; // 6.5–8 с
    const t0 = performance.now();
    let prevDivider = Math.floor((start + seg / 2) / seg);
    let lastHaptic = 0;
    let prevAngle = start;
    let prevTime = t0;

    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - t, 5); // easeOutQuint
      const angle = start + total * eased;
      rotationRef.current = angle;
      wheelRef.current?.setAttribute('transform', `rotate(${angle} 180 180)`);

      // фактическая угловая скорость -> щелчки и отклонение указателя
      const dt = Math.max(1, now - prevTime) / 1000;
      const velocity = Math.abs(angle - prevAngle) / dt; // град/с
      prevAngle = angle;
      prevTime = now;

      const divider = Math.floor((angle + seg / 2) / seg);
      if (divider !== prevDivider) {
        prevDivider = divider;
        (audio as any).wheelClick?.(Math.min(1, velocity / 900));
        pointerAngleRef.current = Math.min(26, 4 + velocity / 45);
        if (now - lastHaptic > 110) { lastHaptic = now; haptic('light'); }
      }
      // пружинный возврат указателя
      pointerAngleRef.current *= 0.82;
      if (Math.abs(pointerAngleRef.current) < 0.05) pointerAngleRef.current = 0;
      pointerRef.current?.setAttribute('transform', `rotate(${-pointerAngleRef.current} 180 34)`);

      if (t < 1) {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        pointerRef.current?.setAttribute('transform', 'rotate(0 180 34)');
        setRotation(angle);
        resolve();
      }
    };
    rafRef.current = requestAnimationFrame(frame);
  }), [segments.length]);

  const spin = async () => {
    if (spinningRef.current || spinsAvailable <= 0) return;
    spinningRef.current = true;
    setSpinning(true);
    setLastReward('');
    const r = await call(ctx, () => api.post('/api/wheel/spin', {}));
    if (!r) {
      spinningRef.current = false;
      setSpinning(false);
      void load();
      return;
    }
    const idx = Math.max(0, Math.min(segCount - 1, Number(r.segmentIndex) || 0));
    await animateTo(idx);
    const rewardText = typeof r.reward === 'string'
      ? r.reward
      : r.reward?.labelRu ?? r.labelRu ?? segments[idx]?.labelRu ?? 'Награда';
    setLastReward(`🎉 ${rewardText}`);
    audio.win(true);
    haptic('success');
    spinningRef.current = false;
    setSpinning(false);
    forceSyncRef.current = true; // после спина таймер следующего вращения задаёт сервер
    await ctx.refresh();
    await load();
  };

  const wedgePath = (i: number) => {
    const cx = 180, cy = 180, r = 148;
    const a0 = ((i * segAngle - segAngle / 2) * Math.PI) / 180;
    const a1 = (((i + 1) * segAngle - segAngle / 2) * Math.PI) / 180;
    const x0 = cx + r * Math.sin(a0), y0 = cy - r * Math.cos(a0);
    const x1 = cx + r * Math.sin(a1), y1 = cy - r * Math.cos(a1);
    return `M ${cx} ${cy} L ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} Z`;
  };

  const progressPct = secondsLeft !== null && secondsLeft > 0
    ? clamp01(activeSeconds / Math.max(1, activeSeconds + secondsLeft)) * 100
    : 100;

  return (
    <GameShell ctx={ctx} title="Колесо фортуны">
      <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
        <div className="hand-label">
          {loading
            ? 'Загружаем колесо…'
            : spinsAvailable > 0
              ? `Доступно бесплатных вращений: ${spinsAvailable}`
              : secondsLeft !== null && secondsLeft > 0
                ? `До следующего вращения — ${fmtCountdown(secondsLeft)}`
                : secondsLeft === 0
                  ? 'Проверяем начисление вращения…'
                  : 'Вращения на сегодня получены'}
        </div>

        <div className="ng-wheel-progress" aria-hidden>
          <div className="ng-wheel-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <div className="muted" style={{ marginTop: 4 }}>
          Активная игра сегодня: {fmtCountdown(activeSeconds)} · вращения за 10 и 60 минут, сброс в 00:00 ·
          время считается только когда игра открыта и окно активно
        </div>

        <svg viewBox="0 0 360 360" className="ng-wheel" role="img" aria-label="Колесо фортуны">
          <defs>
            <radialGradient id="ng-wheel-hub" cx="0.38" cy="0.34" r="0.9">
              <stop offset="0" stopColor="#ffe9a8" />
              <stop offset="0.55" stopColor="#d4af37" />
              <stop offset="1" stopColor="#8a6d1f" />
            </radialGradient>
            <radialGradient id="ng-wheel-shade" cx="0.5" cy="0.42" r="0.75">
              <stop offset="0.72" stopColor="rgba(0,0,0,0)" />
              <stop offset="1" stopColor="rgba(0,0,0,.45)" />
            </radialGradient>
          </defs>
          <circle cx="180" cy="180" r="166" fill="#241a08" stroke="#d4af37" strokeWidth="5" />
          <circle cx="180" cy="180" r="156" fill="none" stroke="rgba(255,215,106,.5)" strokeWidth="2" />
          {/* лампочки по ободу */}
          {Array.from({ length: 24 }, (_, i) => {
            const a = (i * 15 * Math.PI) / 180;
            return (
              <circle key={i} cx={180 + 161 * Math.sin(a)} cy={180 - 161 * Math.cos(a)} r="3.4"
                fill={i % 2 ? '#ffd76a' : '#fff3c4'} opacity={spinning ? 1 : 0.75} />
            );
          })}
          <g ref={wheelRef} transform={`rotate(${rotation} 180 180)`}>
            {segments.map((s, i) => {
              const base = RARITY_COLOR[String(s.rarity ?? 'common').toLowerCase()] ?? '#4b5563';
              const center = i * segAngle;
              return (
                <g key={String(s.id ?? i)}>
                  <path d={wedgePath(i)} fill={base} opacity={i % 2 ? 0.82 : 1}
                    stroke="rgba(255,215,106,.65)" strokeWidth="1.4" />
                  <text
                    transform={`rotate(${center} 180 180) translate(180 58)`}
                    textAnchor="middle"
                    fill="#fff"
                    fontSize={10}
                    fontWeight="800"
                    style={{ textShadow: '0 1px 3px #000' }}
                  >
                    {s.kind === 'chips' ? fmt(Number(s.amount ?? 0))
                      : s.kind === 'pearls' ? `💎 ${s.amount}`
                      : s.kind === 'emoji' ? '😀'
                      : ({ common: 'Обычн.', rare: 'Редкий', epic: 'Эпич.', legendary: 'Легенд.', mythic: 'Мифич.' } as any)[String(s.rarity)] ?? 'Предмет'}
                  </text>
                  {/* разделитель сектора — по нему щёлкает указатель */}
                  <circle
                    cx={180 + 148 * Math.sin(((i * segAngle - segAngle / 2) * Math.PI) / 180)}
                    cy={180 - 148 * Math.cos(((i * segAngle - segAngle / 2) * Math.PI) / 180)}
                    r="3.2" fill="#f5d67b" stroke="#6b5310" strokeWidth="1"
                  />
                </g>
              );
            })}
            <circle cx="180" cy="180" r="148" fill="url(#ng-wheel-shade)" pointerEvents="none" />
          </g>
          <circle cx="180" cy="180" r="42" fill="url(#ng-wheel-hub)" stroke="#6b5310" strokeWidth="2.5" />
          <text x="180" y="174" textAnchor="middle" fontSize="13" fontWeight="900" fill="#241a04">LUCKY</text>
          <text x="180" y="192" textAnchor="middle" fontSize="13" fontWeight="900" fill="#241a04">CHIPS</text>
          {/* указатель */}
          <g ref={pointerRef}>
            <path d="M 180 58 L 164 22 Q 180 12 196 22 Z" fill="#e5484d" stroke="#ffd76a" strokeWidth="2.5" />
            <circle cx="180" cy="26" r="5" fill="#ffd76a" stroke="#6b5310" strokeWidth="1.5" />
          </g>
        </svg>

        <div className={`result-banner ${lastReward ? 'win' : ''}`}>{lastReward}</div>

        <button className="btn btn-gold" disabled={spinning || loading || spinsAvailable <= 0} onClick={spin}
          style={{ width: '100%', padding: 15, fontSize: 16 }}>
          {spinning
            ? 'Колесо крутится…'
            : spinsAvailable > 0
              ? `Крутить бесплатно · осталось ${spinsAvailable}`
              : secondsLeft !== null && secondsLeft > 0
                ? `Следующее вращение через ${fmtCountdown(secondsLeft)}`
                : secondsLeft === 0
                  ? 'Проверяем начисление…'
                  : 'Вращений пока нет'}
        </button>
        <p className="muted" style={{ marginTop: 8, lineHeight: 1.45 }}>
          Вращения нельзя купить — они выдаются только за активную игру и не пропадают при сбросе счётчика.
        </p>
      </div>

      {segments.length > 0 && (
        <>
          <h2>Награды и вероятности</h2>
          <div className="card">
            {segments.map((s, i) => (
              <div key={String(s.id ?? i)} className="ng-wheel-row">
                <span className="ng-rarity-dot"
                  style={{ background: RARITY_COLOR[String(s.rarity ?? 'common').toLowerCase()] ?? '#4b5563' }} />
                <span style={{ flex: 1 }}>{s.labelRu}</span>
                <span className="muted">{RARITY_RU[String(s.rarity ?? '').toLowerCase()] ?? ''}</span>
                <b style={{ minWidth: 52, textAlign: 'right' }}>{pct(s.probability)}</b>
              </div>
            ))}
          </div>
        </>
      )}

      {history.length > 0 && (
        <>
          <h2>История наград</h2>
          <div className="card">
            {history.slice(0, 12).map((h, i) => (
              <div key={i} className="ng-wheel-row">
                <span style={{ flex: 1 }}>{h.labelRu}</span>
                {h.at !== undefined && (
                  <span className="muted">
                    {new Date(h.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </GameShell>
  );
}
