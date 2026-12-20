import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt, roundSnapshot } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { PlayingCard } from './art';
import { BetBox, GameShell, useStoredBet, type Ctx } from './Games';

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

/**
 * Ставки (Hi-Lo / скретч): первая ставка — минимальная, дальше запоминается
 * последняя ВЫБРАННАЯ игроком ставка в localStorage `lc-bet-<game>`.
 * Номиналы 10/25/50/100/250/500/1000 и ручной ввод даёт BetBox (Games.tsx);
 * у скретча цена билета фиксирована каталогом, запоминается она же.
 * После проигрыша ставка НЕ повышается автоматически — остаётся прежней.
 */
const MIN_BET = 10;
function loadStoredBet(game: string, min: number): number | null {
  try {
    const n = Math.floor(Number(localStorage.getItem(`lc-bet-${game}`)));
    return Number.isFinite(n) && n >= min && n <= 25000 ? n : null;
  } catch { return null; }
}
function storeBet(game: string, value: number) {
  try {
    if (Number.isFinite(value) && value >= MIN_BET) {
      localStorage.setItem(`lc-bet-${game}`, String(Math.min(25000, Math.floor(value))));
    }
  } catch { /* storage недоступен — игра не ломается */ }
}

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

/**
 * Прозрачное округление Hi-Lo (каноническая формула — server/src/games2.ts
 * hiloPayout/hiloNextPayout, сервер в app3.ts считает так же):
 *   выплата = floor(ставка × накопленный множитель), фишки только целые.
 * До хода игроку показывается ИМЕННО эта фактическая выплата и фактическая
 * прибыль шага (выплата после − выплата сейчас), а номинальный множитель —
 * только как подпись «номинальный ×…». Пример: ставка 10, шаг ×1.03 →
 * floor(10 × 1.03) = 10, прибыли на шаге нет, и кнопка честно говорит об
 * этом вместо обещания «×1.03». Дробная часть не сгорает навсегда: она
 * остаётся в накопленном множителе сервера и может дать целую фишку на
 * следующих шагах — поэтому превью считается от ставки и накопленного
 * множителя, а НЕ как floor(текущая выплата × множитель шага) (последнее
 * занижало бы выплату на поздних шагах).
 */
const hiloStepMult = (p: number) => (p > 0 ? Math.round((0.97 / p) * 10000) / 10000 : 0);

/** Накопленный множитель восстанавливается из истории: каждый переход в
 *  активном раунде был выигрышным, значит выбор известен по направлению. */
function hiloCumMultFromHistory(history: HiloCard[]): number {
  let cum = 1;
  for (let i = 1; i < history.length; i++) {
    const seen = history.slice(0, i);
    const cur = history[i - 1].rank;
    const remaining = Math.max(1, 52 - seen.length);
    let hi = 0, lo = 0;
    for (let rank = 2; rank <= 14; rank++) {
      const left = 4 - seen.filter(c => c.rank === rank).length;
      if (rank > cur) hi += left; else if (rank < cur) lo += left;
    }
    const p = (history[i].rank > cur ? hi : lo) / remaining;
    const m = hiloStepMult(p);
    if (m > 0) cum *= m;
  }
  return cum;
}

interface HiloPreview { nextPayout: number; profit: number; exact: boolean }
function hiloPreview(
  roundBet: number | null, cumMult: number | null, payout: number, stepMult: number,
): HiloPreview | null {
  if (!(stepMult > 0)) return null;
  if (roundBet !== null && cumMult !== null) {
    const nextPayout = Math.floor(roundBet * cumMult * stepMult);
    return { nextPayout, profit: nextPayout - payout, exact: true };
  }
  if (cumMult !== null && payout > 0) {
    // Ставка неизвестна (раунд восстановлен без снимка), но выплата =
    // floor(ставка × cumMult): перебираем все ставки-кандидаты. Если все
    // дают одну выплату шага — она точная; иначе показываем минимум
    // («не менее …»), никогда не обещая больше фактического.
    const eps = 1e-9;
    const loBet = Math.max(MIN_BET, Math.ceil(payout / cumMult - eps));
    const hiBet = Math.floor((payout + 1) / cumMult - eps);
    const values = new Set<number>();
    for (let b = loBet; b <= Math.min(hiBet, loBet + 64); b++) {
      values.add(Math.floor(b * cumMult * stepMult));
    }
    if (values.size > 0) {
      const nextPayout = Math.min(...values);
      return { nextPayout, profit: nextPayout - payout, exact: values.size === 1 };
    }
  }
  const nextPayout = Math.floor(payout * stepMult);
  return { nextPayout, profit: nextPayout - payout, exact: false };
}

export function Hilo({ ctx }: { ctx: Ctx }) {
  // Первая ставка — минимальная (10); дальше — последняя выбранная игроком.
  const [bet, setBetState] = useState(() => loadStoredBet('hilo', MIN_BET) ?? MIN_BET);
  const setBet = useCallback((n: number) => {
    setBetState(n);
    if (Number.isInteger(n) && n >= MIN_BET) storeBet('hilo', n);
  }, []);
  const [busy, setBusy] = useState(false);
  const [roundId, setRoundId] = useState<number | string | null>(null);
  const [card, setCard] = useState<HiloCard | null>(null);
  const [history, setHistory] = useState<HiloCard[]>([]);
  const [streak, setStreak] = useState(0);
  const [payout, setPayout] = useState(0); // текущая сумма, которую можно забрать
  const [roundBet, setRoundBet] = useState<number | null>(null); // ставка активного раунда
  const [cumMult, setCumMult] = useState<number | null>(null); // накопленный множитель сервера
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
      const hist: HiloCard[] = src.history ?? (src.card ? [src.card] : []);
      const serverPayout = Number(entry.view?.payout ?? src.payout) || 0;
      // Накопленный множитель: из снимка, если он сходится с выплатой
      // сервера, иначе пересчитывается из истории карт.
      let cum = Number(src.cumMult) > 0 ? Number(src.cumMult) : null;
      const snapBet = Number(src.bet) >= MIN_BET ? Math.floor(Number(src.bet)) : null;
      if (cum === null || (snapBet !== null && Math.floor(snapBet * cum) !== serverPayout)) {
        cum = hiloCumMultFromHistory(hist);
      }
      setRoundId(entry.roundId); setCard(src.card); setHistory(hist);
      setStreak(src.streak ?? 0); setPayout(serverPayout);
      setCumMult(cum); setRoundBet(snapBet);
      setOdds(src.odds?.probHigher || src.odds?.probLower ? src.odds : oddsFrom(src, src.card, hist));
      if (snapBet) setBet(snapBet);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saveSnap = (patch: any) => roundSnapshot.save('hilo', {
    roundId, card, history, streak, payout, odds, bet: roundBet ?? bet, cumMult, ...patch,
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
    return {
      multHigher: Number(r?.multHigher) || hiloStepMult(probHigher),
      multLower: Number(r?.multLower) || hiloStepMult(probLower),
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
    const placedBet = Math.max(MIN_BET, Math.floor(bet) || MIN_BET);
    busyRef.current = true;
    setBusy(true);
    setBanner({ kind: '', text: '' });
    audio.shuffle();
    try {
      const r = await call(ctx, () => api.post('/api/games/hilo/start', { bet: placedBet }));
      if (!r) return;
      storeBet('hilo', placedBet);
      roundSnapshot.save('hilo', {
        roundId: r.roundId, card: r.card, history: r.card ? [r.card] : [],
        streak: Number(r.streak) || 0, payout: Number(r.payout) || placedBet,
        bet: placedBet, cumMult: 1, odds: oddsFrom(r),
      });
      setRoundId(r.roundId);
      setCard(r.card);
      setHistory(r.card ? [r.card] : []);
      setStreak(Number(r.streak) || 0);
      setPayout(Number(r.payout) || placedBet);
      setRoundBet(placedBet);
      setCumMult(1);
      applyOdds(r);
      setFlipKey(k => k + 1);
      audio.card();
      haptic('light');
      await ctx.refresh().catch(() => {});
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const guess = async (choice: 'higher' | 'lower') => {
    if (busy || busyRef.current || !active) return;
    const stepMult = odds ? (choice === 'higher' ? odds.multHigher : odds.multLower) : 0;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await call(ctx, () => api.post('/api/games/hilo/guess', { roundId, choice }));
      if (!r) return;
      if (r.card) {
        setCard(r.card);
        setFlipKey(k => k + 1);
        audio.card();
      }
      const nextHistory: HiloCard[] = Array.isArray(r.history) && r.history.length
        ? r.history : r.card ? [...history, r.card] : history;
      setHistory(nextHistory);
      setStreak(Number(r.streak) || 0);
      if (!r.win) {
        // проигрыш (включая равенство рангов): раунд закрыт сервером.
        // Ставка для следующего раунда остаётся той же — не повышаем.
        roundSnapshot.clear('hilo');
        setRoundId(null);
        setPayout(0);
        setOdds(null);
        setRoundBet(null);
        setCumMult(null);
        if (roundBet !== null) setBet(roundBet);
        setBanner({ kind: 'lose', text: `Не угадали — ставка ${fmt(roundBet ?? bet)} фишек сгорела` });
        audio.lose();
        haptic('error');
      } else if (r.finished) {
        // колода исчерпана: сервер сам выплатил floor(ставка × множитель)
        roundSnapshot.clear('hilo');
        const got = Number(r.payout) || 0;
        setRoundId(null);
        setOdds(null);
        setPayout(0);
        setRoundBet(null);
        setCumMult(null);
        if (roundBet !== null) setBet(roundBet);
        setBanner({ kind: 'win', text: `Колода закончилась · выплачено ${fmt(got)} фишек · серия ${Number(r.streak) || 0}` });
        audio.win(roundBet !== null && got >= roundBet * 5);
        haptic('success');
      } else {
        const nextCum = cumMult !== null && stepMult > 0
          ? cumMult * stepMult
          : hiloCumMultFromHistory(nextHistory);
        setCumMult(nextCum);
        setPayout(Number(r.payout) || 0);
        applyOdds(r);
        saveSnap({
          card: r.card, history: nextHistory, streak: Number(r.streak) || 0,
          payout: Number(r.payout) || 0, cumMult: nextCum, odds: oddsFrom(r),
        });
        setBanner({ kind: 'win', text: `Верно! Серия ${Number(r.streak) || 0} · можно забрать ${fmt(Number(r.payout) || 0)}` });
        audio.safe();
        haptic('success');
      }
      await ctx.refresh().catch(() => {});
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const cashout = async () => {
    if (busy || busyRef.current || !active) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await call(ctx, () => api.post('/api/games/hilo/cashout', { roundId }));
      if (!r) return;
      roundSnapshot.clear('hilo');
      const got = Number(r.payout) || payout;
      setRoundId(null);
      setOdds(null);
      setPayout(0);
      setRoundBet(null);
      setCumMult(null);
      if (roundBet !== null) setBet(roundBet); // ставка не меняется сама
      setBanner({ kind: 'win', text: `Забрали ${fmt(got)} фишек · серия ${streak}` });
      audio.win(roundBet !== null && got >= roundBet * 5);
      haptic('success');
      await ctx.refresh().catch(() => {});
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // Кнопка хода: главная цифра — фактическая выплата после округления вниз
  // и фактическая прибыль шага; номинальный множитель — только подпись.
  const guessButton = (choice: 'higher' | 'lower') => {
    const isHigher = choice === 'higher';
    const stepMult = odds ? (isHigher ? odds.multHigher : odds.multLower) : 0;
    const prob = odds ? (isHigher ? odds.probHigher : odds.probLower) : 0;
    const preview = hiloPreview(roundBet, cumMult, payout, stepMult);
    const noProfit = preview !== null && preview.exact && preview.profit <= 0;
    return (
      <button className={`btn ${isHigher ? 'btn-emerald' : 'btn-red'}`}
        disabled={busy || stepMult <= 0}
        onClick={() => guess(choice)} style={{ padding: '14px 8px', flexDirection: 'column', gap: 2 }}>
        <span style={{ fontSize: 17 }}>
          {isHigher ? '▲ Выше' : '▼ Ниже'}
          {preview ? ` · выплата ${preview.exact ? '' : 'не менее '}${fmt(preview.nextPayout)}` : ''}
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.85 }}>
          шанс {pct(prob)} · номинальный {multFmt(stepMult)}
          {preview && !noProfit
            ? ` · прибыль ${preview.exact ? '' : 'не менее '}+${fmt(preview.profit)}`
            : ''}
        </span>
        {noProfit && (
          <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.95 }}>
            прибыли на этом шаге нет: {multFmt(stepMult)} округляется вниз до целых фишек
          </span>
        )}
      </button>
    );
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
              {guessButton('higher')}
              {guessButton('lower')}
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
        выигрыш можно забрать в любой момент после первого верного ответа. Выплата всегда округляется вниз
        до целых фишек: на кнопках до хода показана фактическая выплата и фактическая прибыль шага, поэтому
        при ставке 10 и номинальном ×1.03 выплата останется 10 — прибыли на таком шаге нет, дробная часть
        сохраняется в накопленном множителе для следующих шагов.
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

  const [bet, setBet] = useStoredBet('keno', 10);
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
            <div className="ng-paytable-rows" style={{ gridTemplateColumns: '1fr' }} role="table" aria-label="Таблица выплат кено">
              <div className="ng-paytable-row" role="row"
                style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', fontWeight: 800, color: 'var(--muted)', fontSize: 12 }}>
                <span>Совпадения</span><span>Множитель</span><span style={{ textAlign: 'right' }}>Возможная выплата</span>
              </div>
              {payTable.map((m, matches) => (
                <div key={matches} role="row" className={`ng-paytable-row ${result && result.matches === matches ? 'current' : ''}`}
                  style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr' }}>
                  <span>{matches}</span>
                  <b>{m > 0 ? multFmt(m) : '—'}</b>
                  <span className="muted" style={{ textAlign: 'right' }}>{m > 0 ? `${fmt(Math.floor(bet * m))} фишек` : '—'}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={`result-banner ${result ? (result.payout > bet ? 'win' : result.payout > 0 ? '' : 'lose') : ''}`}>
          {result
            ? result.payout > 0
              ? `Совпадений: ${result.matches} · ${multFmt(result.multiplier)} · выплата ${fmt(result.payout)} фишек`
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
  payoutPearls?: number;
  payoutXp?: number;
  price?: number;
  createdAt?: number | string;
  claimed?: boolean;
  scratched?: number[];
  totalProgress?: number;
}

/** Общий прогресс билета: totalProgress, иначе среднее legacy-массива. */
function scratchProgressOf(t: ScratchActive | null | undefined): number {
  if (!t) return 0;
  if (t.totalProgress !== undefined && t.totalProgress !== null) {
    return clamp01(Number(t.totalProgress) || 0);
  }
  const legacy = Array.isArray(t.scratched) && t.scratched.length
    ? t.scratched.reduce((a, v) => a + clamp01(Number(v) || 0), 0) / t.scratched.length
    : 0;
  return clamp01(legacy);
}

/** Завершить билет по правилам: >=70% единого поля или legacy (все 8 ячеек >=55%). */
function scratchClaimable(t: ScratchActive | null | undefined): boolean {
  if (!t || t.claimed) return false;
  if (scratchProgressOf(t) >= CLAIM_AT) return true;
  return Array.isArray(t.scratched)
    && t.scratched.filter(v => clamp01(Number(v) || 0) >= 0.55).length >= 8;
}

function scratchDateLabel(createdAt: number | string | undefined): string {
  if (createdAt === undefined || createdAt === null || createdAt === '') return 'дата покупки не указана';
  const d = new Date(typeof createdAt === 'number' ? createdAt : Date.parse(String(createdAt)));
  if (Number.isNaN(d.getTime())) return 'дата покупки не указана';
  return d.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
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
      // Восстанавливаем РОВНО сохранённую долю, а не «примерно с запасом»:
      // раньше stored*340 случайных кругов при сохранённых 70-90% стирали
      // визуально почти всё поле (~99%), и билет выглядел авто-открытым.
      // Теперь стираем порциями и замеряем фактическую долю, останавливаясь
      // на сохранённом значении (финальные круги мельче — точнее попадание).
      const rand = seededRand(seed * 7919 + 17);
      let measured = 0;
      let guard = 0;
      while (measured < stored && guard < 900) {
        const remaining = stored - measured;
        const batch = remaining > 0.25 ? 14 : remaining > 0.1 ? 6 : remaining > 0.04 ? 3 : 1;
        const scale = remaining > 0.1 ? 0.8 + rand() * 0.5 : remaining > 0.04 ? 0.65 : 0.45;
        for (let i = 0; i < batch; i++) {
          eraseCircle(c, rand() * SCRATCH_W, rand() * SCRATCH_H, BRUSH_R * scale);
          guard++;
        }
        measured = erasedFraction(canvas);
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
  // Незавершённый билет с сервера НЕ открывается сам: он ждёт в окне
  // продолжения, пока игрок явно не выберет «Продолжить»/«Завершить».
  const [pending, setPending] = useState<ScratchActive | null>(null);
  const [history, setHistory] = useState<ScratchActive[]>([]);
  const [progress, setProgress] = useState(0); // общий прогресс поля 0..1
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [claimedResult, setClaimedResult] = useState<{ chips: number; pearls: number; xp: number } | null>(null);
  // Выбранный билет: первая покупка — самый дешёвый, дальше последняя
  // выбранная цена (lc-bet-scratch). После проигрыша выбор не дорожает сам.
  const [selectedId, setSelectedId] = useState<string | number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const activeIdRef = useRef<string | number | null>(null);
  const busyRef = useRef(false); // защита от двойного клика buy/claim
  const claimedIdsRef = useRef<Set<string>>(new Set()); // claim строго один раз

  const openTicket = useCallback((t: ScratchActive | null) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    activeIdRef.current = t && !t.claimed ? t.id : null;
    setActive(t);
    setClaimedResult(null);
    const p = scratchProgressOf(t);
    progressRef.current = p;
    setProgress(p);
  }, []);

  const load = useCallback(async () => {
    const r = await call(ctx, () => api.get('/api/scratch/tickets'));
    setLoading(false);
    if (!r) return;
    const catalog: ScratchTicketDef[] = Array.isArray(r.tickets) ? r.tickets : [];
    setTickets(catalog);
    if (catalog.length) {
      setSelectedId(prev => {
        if (prev !== null && catalog.some(t => String(t.id) === String(prev))) return prev;
        const storedPrice = loadStoredBet('scratch', MIN_BET);
        const remembered = storedPrice !== null
          ? catalog.find(t => t.price === storedPrice) : undefined;
        const cheapest = [...catalog].sort((a, b) => a.price - b.price)[0];
        return (remembered ?? cheapest).id;
      });
    }
    const act: ScratchActive[] = Array.isArray(r.active) ? r.active : [];
    setHistory(act.filter(t => t.claimed));
    const open = act.find(t => !t.claimed) ?? null;
    // Ключевое исправление: раньше здесь был openTicket(open) — устаревший
    // билет сам открывался уже стёртым на сохранённые ~90%. Теперь только
    // окно продолжения; поле монтируется после явного «Продолжить».
    setActive(null);
    activeIdRef.current = null;
    setPending(open);
  }, [ctx]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => () => { if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current); }, []);

  const themeFor = (ticketId: string | number) => {
    const i = tickets.findIndex(t => String(t.id) === String(ticketId));
    return SCRATCH_THEMES[Math.max(0, i) % SCRATCH_THEMES.length];
  };
  const defFor = (ticketId: string | number) => tickets.find(t => String(t.id) === String(ticketId));

  const buy = async (def: ScratchTicketDef) => {
    if (busy || busyRef.current || pending || active) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await call(ctx, () => api.post('/api/scratch/buy', { ticketId: def.id }));
      if (!r) return;
      audio.purchase();
      haptic('success');
      setSelectedId(def.id);
      storeBet('scratch', def.price);
      const raw: ScratchActive = r.ticket ?? r.active ?? r;
      const ticket: ScratchActive = {
        ...raw,
        price: raw.price ?? def.price,
        createdAt: raw.createdAt ?? Date.now(),
      };
      // Баланс обновляем сразу после покупки, до открытия свежего билета;
      // busy не сбрасываем до конца — второй клик не купит второй билет.
      await ctx.refresh().catch(() => {
        ctx.toast('Билет куплен; баланс обновится при следующем обновлении');
      });
      openTicket(ticket);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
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

  const canClaim = !!active && !active.claimed
    && (progress >= CLAIM_AT || scratchClaimable(active));

  /**
   * Claim ровно один раз: in-flight флаг + множество уже забранных id +
   * серверный claimed/409. Работает и с открытого поля, и из окна
   * продолжения («Завершить по правилам», если стёрто >=70%).
   */
  const claimTicket = async (ticket: ScratchActive, progressValue: number) => {
    const key = String(ticket.id);
    if (busy || busyRef.current || ticket.claimed || claimedIdsRef.current.has(key)) return;
    if (!scratchClaimable({ ...ticket, totalProgress: Math.max(progressValue, scratchProgressOf(ticket)) })) {
      ctx.toast(`Сначала сотрите не менее ${Math.round(CLAIM_AT * 100)}% покрытия билета`);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    try {
      // сначала фиксируем финальный прогресс, затем забираем выплату один раз
      await api.post('/api/scratch/progress', {
        id: ticket.id,
        scratched: Array(8).fill(progressValue),
        totalProgress: progressValue,
      }).catch(() => {});
      const r = await call(ctx, () => api.post('/api/scratch/claim', {
        id: ticket.id,
        scratched: Array(8).fill(progressValue),
        totalProgress: progressValue,
      }));
      if (!r) return; // не помечаем claimed: можно повторить после ошибки сети
      claimedIdsRef.current.add(key);
      const res = {
        chips: Number(r.payoutChips) || 0,
        pearls: Number(r.payoutPearls) || 0,
        xp: Number(r.payoutXp) || 0,
      };
      setClaimedResult(res);
      activeIdRef.current = null;
      setPending(null);
      const claimedTicket: ScratchActive = {
        ...ticket, claimed: true, totalProgress: progressValue,
        payoutChips: res.chips, payoutPearls: res.pearls, payoutXp: res.xp,
      };
      setActive(claimedTicket);
      progressRef.current = progressValue;
      setProgress(progressValue);
      setHistory(h => [claimedTicket, ...h.filter(t => String(t.id) !== key)]);
      if (res.chips > 0 || res.pearls > 0) { audio.win(res.chips >= 1000); haptic('success'); }
      else haptic('light');
      // Баланс — сразу после начисления, busy держим до конца обновления.
      await ctx.refresh().catch(() => {
        ctx.toast('Выигрыш начислен; баланс обновится при следующем обновлении');
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const claim = () => {
    if (active && canClaim) void claimTicket(active, progressRef.current);
  };

  const continuePending = () => {
    if (!pending || busy) return;
    const ticket = pending;
    setPending(null);
    openTicket(ticket); // поле откроется с сохранённой долей, без добавок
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
  const pendingDef = pending ? defFor(pending.ticketId) : undefined;
  const pendingTheme = pending ? themeFor(pending.ticketId) : SCRATCH_THEMES[0];
  const pendingProgress = scratchProgressOf(pending);
  const pendingClaimable = scratchClaimable(pending);
  const pendingPrice = pendingDef?.price ?? pending?.price;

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
            {canClaim || active.claimed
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
      ) : pending ? (
        <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
          У вас есть незавершённый билет — он не открывается автоматически.
          Выберите в окне продолжения: продолжить стирать или завершить по правилам.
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
              const selected = selectedId !== null && String(selectedId) === String(def.id);
              return (
                <div key={String(def.id)} className="ng-scratch-card"
                  style={{
                    background: theme.bg, borderColor: theme.accent,
                    outline: selected ? `2px solid ${theme.accent}` : undefined,
                    outlineOffset: selected ? 2 : undefined,
                  }}>
                  <div style={{ fontWeight: 900, fontSize: 17, color: theme.accent }}>{def.name}</div>
                  {selected && (
                    <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                      Выбран · ставка {fmt(def.price)} фишек
                    </div>
                  )}
                  <div style={{ fontSize: 22, letterSpacing: 3, margin: '6px 0' }}>★ ★ ★ ★</div>
                  {def.rulesRu && <p className="muted" style={{ margin: 0, lineHeight: 1.45, fontSize: 12.5 }}>{def.rulesRu}</p>}
                  <button className="btn btn-gold" disabled={busy || !!pending} onClick={() => buy(def)}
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

      {pending && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Незавершённый билет">
          <div className="modal" style={{ borderColor: pendingTheme.accent }}>
            <div style={{ fontWeight: 900, fontSize: 20, color: pendingTheme.accent }}>
              Незавершённый билет
            </div>
            <p className="muted" style={{ lineHeight: 1.5, margin: '8px 0' }}>
              Билет не открыт автоматически и покрытие не стёрто за вас.
              Продолжите стирать вручную или завершите по правилам, если стёрто достаточно.
            </p>
            <div style={{ display: 'grid', gap: 6, margin: '12px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span className="muted">Билет</span>
                <b>{pendingDef?.name ?? pendingTheme.name}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span className="muted">Ставка (цена билета)</span>
                <b>{pendingPrice !== undefined ? `${fmt(pendingPrice)} фишек` : '—'}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span className="muted">Дата покупки</span>
                <b>{scratchDateLabel(pending.createdAt)}</b>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <span className="muted">Состояние</span>
                <b>
                  не завершён · стёрто {Math.round(pendingProgress * 100)}%
                  {pendingClaimable ? ' · можно завершить' : ` · нужно ${Math.round(CLAIM_AT * 100)}%`}
                </b>
              </div>
            </div>
            <div className="ng-wheel-progress" aria-hidden>
              <div className="ng-wheel-progress-fill" style={{ width: `${Math.round(pendingProgress * 100)}%` }} />
            </div>
            <button className="btn btn-gold" disabled={busy} onClick={continuePending}
              style={{ width: '100%', padding: 14, marginTop: 14 }}>
              Продолжить
            </button>
            <button className="btn btn-ghost" disabled={busy || !pendingClaimable}
              onClick={() => void claimTicket(pending, pendingProgress)}
              style={{ width: '100%', padding: 14, marginTop: 8 }}>
              {busy ? 'Начисляем…' : 'Завершить по правилам'}
            </button>
            {!pendingClaimable && (
              <p className="muted" style={{ fontSize: 12.5, lineHeight: 1.45, marginTop: 8 }}>
                Завершить можно после стирания не менее {Math.round(CLAIM_AT * 100)}% покрытия вручную —
                сейчас {Math.round(pendingProgress * 100)}%, поэтому сначала нажмите «Продолжить».
              </p>
            )}
          </div>
        </div>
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
