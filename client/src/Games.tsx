import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { PlayingCard, Chip, SlotSymbol, DiamondGem, MineBomb, GoldCoin, JetPlane, RouletteWheel, ROULETTE_ORDER, ROULETTE_RED } from './art';

export interface Ctx { me: any; config: any; refresh: () => Promise<void>; toast: (m: string) => void; back: () => void }

const clampBet = (n: number) => Math.max(10, Math.min(25000, Math.floor(n) || 10));
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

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

async function play(ctx: Ctx, fn: () => Promise<any>, setBusy: (b: boolean) => void, silent = false) {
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
  finally { setBusy(false); }
}

export function GameShell({ ctx, title, rtp, children }: { ctx: Ctx; title: string; rtp?: number; children: React.ReactNode }) {
  return (
    <div>
      <button className="back-btn" onClick={ctx.back}>‹ Все игры</button>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
        <h1 style={{ margin: 0 }}>{title}</h1>
        {rtp !== undefined && rtp > 0 && <span className="muted">RTP ≈ {rtp}%</span>}
      </div>
      {children}
    </div>
  );
}

// ---------------- Blackjack ----------------
export function Blackjack({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const active = state && !state.finished;
  const start = async () => {
    audio.shuffle();
    const r = await play(ctx, () => api.post('/api/games/blackjack/start', { bet }), setBusy);
    if (r) { setState(r); audio.card(); }
  };
  const act = async (action: string) => {
    audio.card(); haptic('light');
    const r = await play(ctx, () => api.post('/api/games/blackjack/action', { roundId: state.roundId, action }), setBusy);
    if (r) setState(r);
  };
  return (
    <GameShell ctx={ctx} title="Блэкджек" rtp={97}>
      <div className="card felt" style={{ marginTop: 12 }}>
        <div className="hand-label">Дилер {state ? `· ${state.dealerTotal}` : ''}</div>
        <div className="hand-row">
          {(state?.dealer ?? [{ rank: '?', suit: '?' }, { rank: '?', suit: '?' }]).map((c: any, i: number) => (
            <motion.div key={i + c.rank + c.suit} initial={{ y: -26, opacity: 0, rotateY: 90 }} animate={{ y: 0, opacity: 1, rotateY: 0 }}
              transition={{ delay: i * 0.16, duration: 0.4 }}>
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
                <motion.div key={i + c.rank + c.suit} initial={{ y: 26, opacity: 0, rotate: -4 }} animate={{ y: 0, opacity: 1, rotate: 0 }}
                  transition={{ delay: i * 0.14, duration: 0.35 }}>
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

export function Roulette({ ctx }: { ctx: Ctx }) {
  const [chip, setChip] = useState(50);
  const [bets, setBets] = useState<RB[]>([]);
  const [prevBets, setPrevBets] = useState<RB[]>([]);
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

  const spin = async () => {
    if (!bets.length) { ctx.toast('Сначала поставьте фишки на стол'); return; }
    setBusy(true); setResult(null); setView('wheel');
    try {
      const r = await api.post('/api/games/roulette', { bets });
      const spinNum = r.result.spin as number;
      setPrevBets(bets);
      const step = 360 / 37;
      const idx = ROULETTE_ORDER.indexOf(spinNum);
      const wheelFrom = rotation % 360;
      const wheelTo = wheelFrom + 360 * 3 + Math.random() * 180;
      const ballFrom = ballAngle ?? Math.random() * 360;
      let ballTo = wheelTo + idx * step;
      while (ballTo > ballFrom - 360 * 5) ballTo -= 360;
      const duration = 8000;
      const t0 = performance.now();
      setSpinning(true);
      audio.rouletteSpin();
      let lastTick = 0;
      const frame = (now: number) => {
        const t = Math.min(1, (now - t0) / duration);
        setRotation(wheelFrom + (wheelTo - wheelFrom) * (1 - Math.pow(1 - t, 3)));
        setBallAngle(ballFrom + (ballTo - ballFrom) * (1 - Math.pow(1 - t, 4.2)));
        const drop = Math.max(0, (t - 0.7) / 0.3);
        const bounce = drop > 0 && drop < 1 ? Math.abs(Math.sin(drop * Math.PI * 3)) * 0.035 * (1 - drop) : 0;
        setBallRadius(0.8 - 0.17 * Math.min(1, drop * 1.4) + bounce);
        if (now - lastTick > 90 + t * 260) { lastTick = now; audio.rouletteTick(); }
        if (t < 1) rafRef.current = requestAnimationFrame(frame);
        else {
          setSpinning(false);
          audio.ballStop(); haptic(r.net > 0 ? 'success' : 'error');
          if (r.net > 0) audio.win(r.net >= r.bet * 5); else if (r.net < 0) audio.lose();
          setResult(r);
          setHistory(r.result.history ?? [spinNum]);
          setBets([]);
          ctx.refresh();
          setBusy(false);
        }
      };
      rafRef.current = requestAnimationFrame(frame);
    } catch (e: any) { ctx.toast(e.message); setBusy(false); }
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
      <div className="cat-row">
        <button className={`cat-chip ${view === 'wheel' ? 'active' : ''}`} onClick={() => setView('wheel')}>Колесо</button>
        <button className={`cat-chip ${view === 'table' ? 'active' : ''}`} onClick={() => setView('table')}>Стол</button>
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
      <div className="chip-select">
        {[10, 25, 50, 100, 250, 500, 1000].map(v => (
          <button key={v} className={chip === v ? 'sel' : ''} onClick={() => { audio.chip(); setChip(v); }}>
            <Chip value={v} size={48} />
          </button>
        ))}
      </div>
      <div style={{ textAlign: 'center', fontWeight: 800 }}>Общая ставка: {fmt(total)} фишек</div>
      <div className="quick-row">
        <button className="quick-btn" disabled={busy || !bets.length} onClick={() => setBets(b => b.slice(0, -1))}>Отменить</button>
        <button className="quick-btn" disabled={busy || !bets.length} onClick={() => setBets([])}>Очистить</button>
        <button className="quick-btn" disabled={busy || !prevBets.length} onClick={() => setBets(prevBets)}>Повтор</button>
        <button className="quick-btn" disabled={busy || !bets.length} onClick={() => setBets(b => b.map(x => ({ ...x, amount: x.amount * 2 })))}>×2 всё</button>
      </div>
      <Banner data={result} />
      <button className="btn btn-gold" disabled={busy || spinning || total === 0} onClick={spin}>
        {spinning ? 'Крутится…' : `Крутить · ${fmt(total)}`}
      </button>
    </GameShell>
  );
}

// ---------------- Slots ----------------
const SYMBOL_ART: Record<string, string> = {
  cherry: 'cherry', wild: 'wild', bell: 'bell', bar: 'bar', diamond: 'diamond',
  seven_gold: 'seven_gold', star: 'star', gem_purple: 'gem_purple', moon: 'moon',
  crown: 'crown', horseshoe: 'horseshoe', moon_gem: 'diamond', scatter: 'scatter',
  lemon: 'lemon',
};
const SYMBOL_NAMES: Record<string, string> = {
  cherry: 'Вишня', wild: 'Wild', bell: 'Колокольчик', bar: 'BAR', diamond: 'Бриллиант',
  seven_gold: 'Золотая семёрка', star: 'Звезда', gem_purple: 'Аметист', moon: 'Луна',
  crown: 'Корона', horseshoe: 'Подкова', moon_gem: 'Лунный камень', scatter: 'Scatter',
};

function Reel({ symbols, spinning, win, delay }: { symbols: string[]; spinning: boolean; win: boolean; delay: number }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [strip, setStrip] = useState<string[]>(symbols);
  useEffect(() => {
    if (!spinning) { setStrip(symbols); return; }
    const pool = ['cherry', 'bell', 'bar', 'diamond', 'seven_gold', 'moon', 'star', 'crown', 'wild', 'scatter', 'horseshoe', 'lemon'];
    const filler = Array.from({ length: 26 }, () => pool[Math.floor(Math.random() * pool.length)]);
    const full = [...filler, symbols[0], symbols[1], symbols[2]];
    setStrip(full);
    const el = stripRef.current;
    if (el) {
      el.style.transition = 'none';
      el.style.transform = 'translateY(0)';
      el.style.filter = 'blur(2.5px)';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        el.style.transition = `transform ${2.6 + delay}s cubic-bezier(.15,.75,.25,1), filter .5s`;
        el.style.transform = `translateY(-${(full.length - 3) * 65.33}px)`;
        window.setTimeout(() => { el.style.filter = 'none'; audio.slotStop(); haptic('light'); }, (2.6 + delay) * 1000 - 120);
      }));
    }
  }, [spinning, symbols, delay]);
  return (
    <div className={`reel-col ${win ? 'win' : ''}`}>
      <div className="reel-strip" ref={stripRef}>
        {strip.map((s, i) => (
          <div className="reel-sym" key={i}><SlotSymbol symbol={SYMBOL_ART[s] ?? 'star'} size={52} /></div>
        ))}
      </div>
    </div>
  );
}

export function Slots({ ctx }: { ctx: Ctx }) {
  const machines = ctx.config.slotMachines as any[];
  const [machineId, setMachineId] = useState('golden');
  const machine = machines.find(m => m.id === machineId) ?? machines[0];
  const [bet, setBet] = useState(50);
  const [busy, setBusy] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [freeInfo, setFreeInfo] = useState('');
  const [showPay, setShowPay] = useState(false);
  const idleReels = useRef<string[][]>(Array.from({ length: 5 }, () => ['cherry', 'seven_gold', 'bell']));
  const [reels, setReels] = useState<string[][]>(idleReels.current);
  const [winReels, setWinReels] = useState<boolean[]>([false, false, false, false, false]);

  const showSpin = async (spin: any) => {
    const cols = spin.reels.map((sym: string) => {
      const pool = machine.symbols.map((s: any) => s.id);
      return [pool[Math.floor(Math.random() * pool.length)], sym, pool[Math.floor(Math.random() * pool.length)]];
    });
    setWinReels([false, false, false, false, false]);
    setReels(cols);
    setSpinning(true);
    await wait(3900);
    setSpinning(false);
    if (spin.winSymbol) {
      setWinReels(spin.reels.map((s: string) => s === spin.winSymbol));
    }
    await wait(350);
  };

  const spin = async () => {
    setBusy(true); setResult(null); setFreeInfo('');
    try {
      const r = await api.post('/api/games/slots', { bet, machineId });
      await showSpin(r.result.spin);
      if (r.result.freeSpins?.length) {
        setFreeInfo(`🎁 Бонус! ${r.result.freeSpins.length} фриспинов`);
        audio.bigWin();
        for (let i = 0; i < r.result.freeSpins.length; i++) {
          setFreeInfo(`🎁 Фриспин ${i + 1} из ${r.result.freeSpins.length}`);
          await showSpin(r.result.freeSpins[i]);
        }
        setFreeInfo('🎁 Бонус завершён');
      }
      if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); }
      else if (r.net < 0) { audio.lose(); haptic('error'); }
      setResult(r);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };

  const isGold = machineId === 'golden';
  return (
    <GameShell ctx={ctx} title="Слоты" rtp={96.8}>
      <div className="cat-row">
        {machines.map(m => (
          <button key={m.id} className={`cat-chip ${machineId === m.id ? 'active' : ''}`}
            disabled={busy} onClick={() => { setMachineId(m.id); setResult(null); setFreeInfo(''); }}>
            {m.id === 'golden' ? '👑 Gold Seven' : '🌙 Лунный свет'}
          </button>
        ))}
        <button className="cat-chip" onClick={() => setShowPay(s => !s)}>Таблица выплат</button>
      </div>
      <div className={`slot-machine ${isGold ? 'slot-gold' : 'slot-moon'}`}>
        <div className="bulbs">{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</div>
        <div className="slot-logo">{isGold ? 'GOLD SEVEN' : 'MOONLIGHT'}</div>
        <div style={{ position: 'relative' }}>
          <div className="reel-window">
            {reels.map((col, i) => (
              <Reel key={i} symbols={col} spinning={spinning} win={winReels[i]} delay={i * 0.28} />
            ))}
          </div>
          <div className={`payline ${winReels.some(Boolean) ? 'on' : ''}`} style={{ top: '50%' }} />
        </div>
        <div style={{ textAlign: 'center', marginTop: 10, fontWeight: 800, minHeight: 22 }}>
          {freeInfo || (result ? `Множитель ×${result.result.totalMultiplier}` : `3+ одинаковых символа · 3 Scatter = ${machine.freeSpins} фриспинов`)}
        </div>
        <div className="bulbs" style={{ margin: '10px 0 0' }}>{Array.from({ length: 14 }, (_, i) => <i key={i} />)}</div>
      </div>
      {showPay && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Выплаты {machine.name} (за ставку)</h3>
          {machine.symbols.map((s: any) => (
            <div key={s.id} className="lb-row">
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <SlotSymbol symbol={SYMBOL_ART[s.id] ?? 'star'} size={30} /> {SYMBOL_NAMES[s.id] ?? s.id}
              </span>
              <span>×3: {s.pays[0]} · ×4: {s.pays[1]} · ×5: {s.pays[2]}</span>
            </div>
          ))}
          <div className="lb-row">
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <SlotSymbol symbol="scatter" size={30} /> Scatter
            </span>
            <span>3+ = {machine.freeSpins} фриспинов + ×{machine.scatter.pays[0]}</span>
          </div>
          <div className="muted">Выплата за 3 и более одинаковых символов на центральной линии в любом месте. RTP ≈ 96.8%.</div>
        </div>
      )}
      <Banner data={result} />
      <BetBox bet={bet} setBet={setBet} disabled={busy} />
      <button className="btn btn-gold" disabled={busy} onClick={spin}>{busy ? 'Барабаны крутятся…' : `Крутить · ${fmt(bet)}`}</button>
    </GameShell>
  );
}

// ---------------- Mines ----------------
export function Mines({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [mines, setMines] = useState(3);
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const active = state && !state.finished;
  const start = async () => {
    const r = await play(ctx, () => api.post('/api/games/mines/start', { bet, mines }), setBusy, true);
    if (r) setState(r);
  };
  const reveal = async (cell: number) => {
    if (!active || state.revealed.includes(cell)) return;
    const r = await play(ctx, () => api.post('/api/games/mines/reveal', { roundId: state.roundId, cell }), setBusy);
    if (r) {
      setState(r);
      if (r.explodedCell !== undefined) { audio.mineBoom(); haptic('error'); }
      else { audio.safeCell(); haptic('light'); }
    }
  };
  const cashout = async () => {
    const r = await play(ctx, () => api.post('/api/games/mines/cashout', { roundId: state.roundId }), setBusy);
    if (r) { setState(r); audio.chipStack(); }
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
            const isMine = state?.finished && state.minePositions?.includes(i);
            const exploded = state?.explodedCell === i;
            return (
              <motion.button key={i} className={`mine-cell ${revealed ? 'safe' : ''} ${exploded ? 'boom' : isMine ? 'mine-shown' : ''}`}
                whileTap={{ scale: 0.92 }} disabled={busy || !active || revealed} onClick={() => reveal(i)}>
                {exploded || isMine ? <MineBomb size={34} /> : revealed ? <DiamondGem size={34} /> : <span style={{ opacity: 0.35, fontSize: 18 }}>✦</span>}
              </motion.button>
            );
          })}
        </div>
        {state?.finished && (
          <div className="fair-box">
            Provably fair · hash: {state.serverSeedHash}<br />
            server seed: {state.serverSeed} · client seed: {state.clientSeed} · nonce: {state.nonce}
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

// ---------------- Crash ----------------
export function Crash({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [auto, setAuto] = useState('');
  const [state, setState] = useState<any>(null);
  const [mult, setMult] = useState(1);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<number[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);
  const pollRef = useRef<number>();
  const stateRef = useRef<any>(null);
  stateRef.current = state;
  const flying = state && !state.finished;

  const draw = (m: number, crashed: boolean, t: number) => {
    const canvas = canvasRef.current, stage = stageRef.current;
    if (!canvas || !stage) return;
    const w = stage.clientWidth, h = 250;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
    const c = canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // night sky
    const sky = c.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0a1226'); sky.addColorStop(0.6, '#101a38'); sky.addColorStop(1, '#1a1430');
    c.fillStyle = sky; c.fillRect(0, 0, w, h);
    // stars
    for (let i = 0; i < 70; i++) {
      const sx = (i * 137.5 + t * (2 + (i % 5))) % w;
      const sy = (i * 53.7) % (h * 0.62);
      c.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + i));
      c.fillStyle = '#dfe9ff';
      c.fillRect(w - sx, sy, i % 7 === 0 ? 2.4 : 1.4, i % 7 === 0 ? 2.4 : 1.4);
    }
    c.globalAlpha = 1;
    // moon
    c.beginPath(); c.arc(w - 44, 38, 17, 0, Math.PI * 2);
    c.fillStyle = '#f4ecd9'; c.shadowColor = '#ffe9a8'; c.shadowBlur = 22; c.fill(); c.shadowBlur = 0;
    // parallax clouds
    const cloud = (cx: number, cy: number, s: number, alpha: number) => {
      c.fillStyle = `rgba(190,205,240,${alpha})`;
      for (const [dx, dy, r] of [[0, 0, 26], [24, 4, 19], [-25, 5, 18], [8, -9, 18]] as const) {
        c.beginPath(); c.arc(cx + dx * s, cy + dy * s, r * s, 0, Math.PI * 2); c.fill();
      }
    };
    for (let i = 0; i < 5; i++) {
      const speed = 6 + i * 5;
      const cx = w - ((t * speed + i * 173) % (w + 220)) + 110;
      cloud(cx, 34 + (i % 3) * 42, 0.7 + (i % 3) * 0.3, 0.10 + (i % 3) * 0.05);
    }
    // city silhouette + lights
    c.fillStyle = '#070a16';
    let bx = -((t * 14) % 46);
    for (let i = 0; bx < w; i++, bx += 46) {
      const bh = 26 + ((i * 37) % 44);
      c.fillRect(bx, h - bh, 42, bh);
      c.fillStyle = 'rgba(255,214,120,.85)';
      for (let wy = 0; wy < 4; wy++) for (let wx = 0; wx < 3; wx++) {
        if ((i * 7 + wy * 3 + wx) % 3 !== 0) c.fillRect(bx + 6 + wx * 12, h - bh + 7 + wy * 11, 4, 5);
      }
      c.fillStyle = '#070a16';
    }
    // flight curve
    const u = Math.min(1, Math.log(Math.max(1, m)) / Math.log(9));
    const px = 26 + u * (w - 150);
    const py = h - 46 - Math.pow(u, 1.55) * (h - 120) + Math.sin(t * 2.2) * 3 * u;
    c.beginPath();
    c.moveTo(18, h - 40);
    for (let s2 = 0; s2 <= 40; s2++) {
      const uu = (s2 / 40) * u;
      c.lineTo(26 + uu * (w - 150), h - 46 - Math.pow(uu, 1.55) * (h - 120));
    }
    c.strokeStyle = crashed ? '#e5484d' : '#ffd76a';
    c.lineWidth = 3; c.shadowColor = crashed ? '#e5484d' : '#ffd76a'; c.shadowBlur = 12;
    c.stroke(); c.shadowBlur = 0;
    // exhaust trail
    if (!crashed && m > 1) {
      for (let i = 1; i <= 14; i++) {
        const uu = Math.max(0, u - i * 0.012);
        const tx = 26 + uu * (w - 150) - 8;
        const ty = h - 46 - Math.pow(uu, 1.55) * (h - 120) + 8 + Math.sin(t * 6 + i) * 2;
        c.beginPath(); c.arc(tx, ty, 5 - i * 0.28, 0, Math.PI * 2);
        c.fillStyle = `rgba(220,230,255,${0.32 - i * 0.02})`; c.fill();
      }
    }
    return { px, py, u };
  };

  const [planePos, setPlanePos] = useState({ x: 26, y: 180, angle: 0 });

  useEffect(() => {
    let alive = true;
    const loop = () => {
      if (!alive) return;
      const st = stateRef.current;
      const t = performance.now() / 1000;
      if (st && !st.finished) {
        const elapsed = Date.now() - st.startedAt;
        const m = Math.floor(Math.exp(0.12 * elapsed / 1000) * 100) / 100;
        setMult(m);
        const pos = draw(m, false, t);
        if (pos) {
          const angle = -Math.atan2(Math.pow(pos.u, 0.55) * 130, 240) * (180 / Math.PI) * Math.min(1, pos.u * 2.4);
          setPlanePos({ x: pos.px, y: pos.py, angle });
        }
      } else {
        const pos = draw(st?.crashPoint ?? 1, !!st?.finished && !st?.cashedAt, t);
        if (pos && st?.finished && st?.cashedAt) {
          // plane flies away after cashout
          setPlanePos(p => ({ x: Math.min(p.x + 3.4, 900), y: Math.max(p.y - 1.1, -70), angle: -12 }));
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(rafRef.current); };
  }, []);

  const finish = (r: any) => {
    setState(r);
    setHistory(h => [r.crashPoint, ...h].slice(0, 20));
    window.clearInterval(pollRef.current);
    if (r.cashedAt) { audio.win(r.net >= r.bet * 5); haptic('success'); }
    else { audio.crashBoom(); haptic('error'); }
    ctx.refresh();
  };

  const start = async () => {
    setBusy(true); setState(null); setMult(1); setPlanePos({ x: 26, y: 180, angle: 0 });
    try {
      const autoCashout = auto ? Number(auto) : undefined;
      const r = await api.post('/api/games/crash/start', { bet, autoCashout });
      setState(r);
      if (r.history) setHistory(r.history);
      audio.planeTakeoff();
      await ctx.refresh();
      pollRef.current = window.setInterval(async () => {
        try {
          const s = await api.get(`/api/games/crash/state?roundId=${r.roundId}`);
          if (s.finished) finish({ ...r, ...s });
        } catch { /* keep polling */ }
      }, 450);
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  const cashout = async () => {
    if (!state) return;
    try {
      const r = await api.post('/api/games/crash/cashout', { roundId: state.roundId });
      finish(r);
    } catch (e: any) { ctx.toast(e.message); }
  };
  useEffect(() => () => window.clearInterval(pollRef.current), []);

  const histClass = (v: number) => v < 1.5 ? 'hist-low' : v < 3 ? 'hist-mid' : v < 10 ? 'hist-high' : 'hist-mega';
  return (
    <GameShell ctx={ctx} title="Краш · самолёт" rtp={97}>
      {history.length > 0 && (
        <div className="hist-row">
          {history.map((v, i) => <span key={i} className={`hist-chip ${histClass(v)}`}>×{v.toFixed(2)}</span>)}
        </div>
      )}
      <div className="crash-stage" ref={stageRef} style={{ height: 250 }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: 250, display: 'block' }} />
        <div style={{
          position: 'absolute', left: planePos.x, top: planePos.y, width: 104,
          transform: `translate(-16px,-58%) rotate(${planePos.angle}deg)`,
          filter: 'drop-shadow(0 10px 16px rgba(0,0,0,.6))', pointerEvents: 'none',
          transition: state?.finished && state?.cashedAt ? 'none' : undefined,
        }}>
          <JetPlane width={104} />
        </div>
        <div className={`crash-mult ${state?.finished && !state?.cashedAt ? 'crashed' : ''}`} style={{ alignItems: 'flex-start', paddingTop: 26 }}>
          {state?.finished
            ? state.cashedAt ? `×${state.cashedAt.toFixed(2)} ✓` : `💥 ×${state.crashPoint.toFixed(2)}`
            : `×${mult.toFixed(2)}`}
        </div>
      </div>
      {state?.bots && (
        <div className="bots-list">
          <div className="muted" style={{ background: 'none', padding: 0 }}>Симулированные игроки — боты, не настоящие люди:</div>
          {state.bots.map((b: any, i: number) => (
            <div key={i}>
              <span>🤖 {b.name}</span>
              <span>{fmt(b.bet)} · {state.finished || (b.cashoutAt && mult >= b.cashoutAt)
                ? b.cashoutAt ? `забрал ×${b.cashoutAt}` : 'разбился'
                : 'летит…'}</span>
            </div>
          ))}
        </div>
      )}
      <Banner data={state?.finished ? state : null} />
      {!flying ? (
        <>
          <BetBox bet={bet} setBet={setBet} disabled={busy} />
          <div className="betbox">
            <span className="muted" style={{ flex: 'none' }}>Авто-вывод ×</span>
            <input type="number" step="0.1" min="1.01" placeholder="например 2.00" value={auto}
              onChange={e => setAuto(e.target.value)} />
          </div>
          <button className="btn btn-gold" disabled={busy} onClick={start}>Взлететь · {fmt(bet)}</button>
        </>
      ) : (
        <button className="btn btn-emerald" onClick={cashout} style={{ fontSize: 18, padding: 18 }}>
          Забрать {fmt(Math.floor(state.bet * mult))} фишек · ×{mult.toFixed(2)}
        </button>
      )}
      {state?.finished && (
        <div className="fair-box" style={{ marginTop: 10 }}>
          Provably fair · hash: {state.serverSeedHash}<br />
          server seed: {state.serverSeed} · client seed: {state.clientSeed} · nonce: {state.nonce}
        </div>
      )}
    </GameShell>
  );
}

// ---------------- Dice ----------------
function Die({ value, rolling, size = 92 }: { value: number; rolling: boolean; size?: number }) {
  const pips: Record<number, [number, number][]> = {
    1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]],
    4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
    6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
  };
  return (
    <motion.div animate={rolling ? { rotate: [0, 160, 320, 540], y: [0, -34, 0, -16, 0], scale: [1, 1.08, 1, 1.04, 1] } : { rotate: 0, y: 0 }}
      transition={{ duration: 0.9, ease: 'easeOut' }}
      style={{
        width: size, height: size, borderRadius: 20, position: 'relative',
        background: 'linear-gradient(150deg,#ffffff,#d9d2bd 70%,#b8ae94)',
        boxShadow: '0 18px 36px rgba(0,0,0,.6), inset 0 2px 0 #fff, inset 0 -6px 12px rgba(0,0,0,.18)',
      }}>
      {(pips[value] ?? pips[1]).map(([x, y], i) => (
        <span key={i} style={{
          position: 'absolute', width: size * 0.17, height: size * 0.17, borderRadius: '50%',
          left: `${14 + x * 30}%`, top: `${14 + y * 30}%`,
          background: 'radial-gradient(circle at 38% 32%,#4a4a58,#101018)',
          boxShadow: 'inset 0 2px 4px rgba(0,0,0,.8)',
        }} />
      ))}
    </motion.div>
  );
}

export function Dice({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [target, setTarget] = useState(50);
  const [direction, setDirection] = useState<'under' | 'over'>('under');
  const [busy, setBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [result, setResult] = useState<any>(null);
  const prob = direction === 'under' ? target : 100 - target;
  const mult = Math.floor((0.97 / (prob / 100)) * 100) / 100;
  const roll = result?.result?.roll ?? 42.42;
  const d1 = (Math.floor(roll / 10) % 6) + 1;
  const d2 = (Math.floor(roll) % 6) + 1;
  const doRoll = async () => {
    setBusy(true); setRolling(true); setResult(null); audio.diceRoll();
    try {
      const r = await api.post('/api/games/dice', { bet, target, direction });
      await wait(950);
      setRolling(false);
      setResult(r);
      if (r.net > 0) { audio.win(false); haptic('success'); } else { audio.lose(); haptic('error'); }
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); setRolling(false); }
    finally { setBusy(false); }
  };
  return (
    <GameShell ctx={ctx} title="Кости" rtp={97}>
      <div className="card felt" style={{ marginTop: 12, textAlign: 'center' }}>
        <div style={{ display: 'flex', gap: 22, justifyContent: 'center', padding: '18px 0 8px' }}>
          <Die value={rolling ? 1 + Math.floor(Math.random() * 6) : d1} rolling={rolling} />
          <Die value={rolling ? 1 + Math.floor(Math.random() * 6) : d2} rolling={rolling} />
        </div>
        <div style={{ fontSize: 34, fontWeight: 900, color: result ? (result.net > 0 ? 'var(--emerald)' : '#ff8a8e') : 'var(--gold2)' }}>
          {rolling ? '···' : roll.toFixed(2)}
        </div>
        <div className="muted">Выпадает число 0.00–99.99</div>
      </div>
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className={`btn ${direction === 'under' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setDirection('under')}>Меньше {target}</button>
        <button className={`btn ${direction === 'over' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setDirection('over')}>Больше {target}</button>
      </div>
      <div className="setting-row">
        <label>Цель: {target}</label>
        <input type="range" min={2} max={98} value={target} style={{ flex: 1.6 }}
          onChange={e => setTarget(Number(e.target.value))} />
      </div>
      <div style={{ textAlign: 'center', fontWeight: 800 }}>
        Шанс {prob}% · множитель ×{mult.toFixed(2)} · выплата {fmt(Math.floor(bet * mult))}
      </div>
      <Banner data={result} />
      <BetBox bet={bet} setBet={setBet} disabled={busy} />
      <button className="btn btn-gold" disabled={busy} onClick={doRoll}>Бросить кости · {fmt(bet)}</button>
    </GameShell>
  );
}

// ---------------- Coin ----------------
export function Coin({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [side, setSide] = useState<'heads' | 'tails'>('heads');
  const [busy, setBusy] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const [shown, setShown] = useState<'heads' | 'tails'>('heads');
  const [result, setResult] = useState<any>(null);
  const flip = async () => {
    setBusy(true); setResult(null); setFlipping(true); audio.coinFlip();
    try {
      const r = await api.post('/api/games/coin', { bet, side });
      await wait(1400);
      setShown(r.result.result);
      setFlipping(false);
      setResult(r);
      if (r.net > 0) { audio.win(false); haptic('success'); } else { audio.lose(); haptic('error'); }
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); setFlipping(false); }
    finally { setBusy(false); }
  };
  return (
    <GameShell ctx={ctx} title="Орёл и решка" rtp={97}>
      <div className="card" style={{ marginTop: 12, textAlign: 'center', padding: '26px 14px' }}>
        <motion.div animate={flipping
          ? { rotateY: [0, 540, 1080, 1620], y: [0, -70, -90, 0], scale: [1, 1.12, 1.15, 1] }
          : { rotateY: 0, y: [0, -8, 0] }}
          transition={flipping ? { duration: 1.4, ease: 'easeOut' } : { duration: 0.45, ease: 'easeOut' }}
          style={{ display: 'inline-block', transformStyle: 'preserve-3d' }}>
          <GoldCoin side={shown} size={150} />
        </motion.div>
        <div style={{ fontWeight: 900, fontSize: 19, marginTop: 12 }}>
          {flipping ? 'Монета в воздухе…' : result ? (shown === 'heads' ? 'Орёл!' : 'Решка!') : 'Выберите сторону · выплата ×1.94'}
        </div>
      </div>
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className={`btn ${side === 'heads' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setSide('heads')}>🦅 Орёл</button>
        <button className={`btn ${side === 'tails' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setSide('tails')}>👑 Решка</button>
      </div>
      <Banner data={result} />
      <BetBox bet={bet} setBet={setBet} disabled={busy} />
      <button className="btn btn-gold" disabled={busy} onClick={flip}>Подбросить · {fmt(bet)}</button>
    </GameShell>
  );
}

// ---------------- Plinko ----------------
interface Ball {
  id: number; x: number; y: number; vx: number; vy: number; rot: number;
  path: number[]; row: number; bin: number; multiplier: number; bet: number;
  done: boolean; result: any; hue: number;
}

export function Plinko({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(50);
  const [risk, setRisk] = useState<'low' | 'med' | 'high'>('med');
  const [rows, setRows] = useState(12);
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<any>(null);
  const [landedBin, setLandedBin] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const ballsRef = useRef<Ball[]>([]);
  const pegGlowRef = useRef<Map<string, number>>(new Map());
  const rafRef = useRef(0);
  const tables = ctx.config.plinkoTables as Record<string, Record<string, number[]>>;
  const table = tables[String(rows)]?.[risk] ?? [];

  useEffect(() => {
    let alive = true;
    let last = performance.now();
    const loop = (now: number) => {
      if (!alive) return;
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const canvas = canvasRef.current, wrap = wrapRef.current;
      if (canvas && wrap) {
        const w = wrap.clientWidth;
        const spacingX = w / (rows + 2);
        const topY = 34;
        const spacingY = Math.min(30, 400 / rows);
        const boardH = topY + rows * spacingY + 46;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(w * dpr)) { canvas.width = w * dpr; canvas.height = boardH * dpr; canvas.style.height = boardH + 'px'; }
        const c = canvas.getContext('2d')!;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, boardH);
        const pegX = (r: number, i: number) => w / 2 + (i - r / 2) * spacingX;
        const pegY = (r: number) => topY + r * spacingY;
        // pegs
        for (let r = 0; r < rows; r++) {
          for (let i = 0; i <= r; i++) {
            const glow = pegGlowRef.current.get(`${r}:${i}`) ?? 0;
            const fresh = now - glow < 260;
            c.beginPath();
            c.arc(pegX(r, i), pegY(r), fresh ? 5.2 : 4, 0, Math.PI * 2);
            c.fillStyle = fresh ? '#ffd76a' : '#c9c2ae';
            c.shadowColor = fresh ? '#ffd76a' : 'transparent';
            c.shadowBlur = fresh ? 14 : 0;
            c.fill(); c.shadowBlur = 0;
          }
        }
        // bins
        const binY = topY + rows * spacingY + 8;
        for (let b = 0; b <= rows; b++) {
          const bx = w / 2 + (b - rows / 2) * spacingX;
          const mult = table[b] ?? 0;
          const landed = landedBin === b;
          c.fillStyle = landed ? 'rgba(46,230,168,.85)'
            : mult >= 10 ? 'rgba(199,125,255,.5)' : mult >= 2 ? 'rgba(212,175,55,.5)'
            : mult >= 1 ? 'rgba(46,230,168,.35)' : 'rgba(229,72,77,.32)';
          const bw = spacingX - 3;
          c.beginPath();
          c.roundRect(bx - bw / 2, binY, bw, 30, 7);
          c.fill();
          c.fillStyle = landed ? '#04241a' : '#fff';
          c.font = `900 ${rows > 12 ? 9 : 10.5}px sans-serif`;
          c.textAlign = 'center';
          c.fillText(`×${mult >= 10 ? Math.round(mult) : mult}`, bx, binY + 19);
        }
        // balls physics
        const gravity = 620;
        for (const ball of ballsRef.current) {
          if (ball.done) continue;
          ball.vy += gravity * dt;
          ball.vy = Math.min(ball.vy, 260);
          ball.x += ball.vx * dt;
          ball.y += ball.vy * dt;
          ball.rot += ball.vx * dt * 0.06;
          // waypoint guidance: at each row, steer toward the server path
          const targetRowY = pegY(ball.row);
          if (ball.y >= targetRowY - 6 && ball.row < rows) {
            const rights = ball.path.slice(0, ball.row + 1).reduce((a, b) => a + b, 0);
            const nextX = w / 2 + (rights - (ball.row + 1) / 2) * spacingX + (ball.path[ball.row] === 1 ? spacingX / 2 : -spacingX / 2) * 0.4;
            const dx = nextX - ball.x;
            ball.vx += dx * 3.2 * dt * 8;
            ball.vx *= 0.92;
          }
          // peg collisions
          for (let r = 0; r < rows; r++) {
            if (Math.abs(ball.y - pegY(r)) > 16) continue;
            for (let i = 0; i <= r; i++) {
              const px = pegX(r, i), py = pegY(r);
              const dx = ball.x - px, dy = ball.y - py;
              const dist = Math.hypot(dx, dy);
              if (dist < 11 && dist > 0.01) {
                const nx = dx / dist, ny = dy / dist;
                ball.x = px + nx * 11;
                ball.y = py + ny * 11;
                const dot = ball.vx * nx + ball.vy * ny;
                if (dot < 0) {
                  ball.vx = (ball.vx - 2 * dot * nx) * 0.52;
                  ball.vy = (ball.vy - 2 * dot * ny) * 0.52;
                  // bias bounce toward server path direction for this row
                  const dir = ball.path[r] === 1 ? 1 : -1;
                  ball.vx += dir * 26;
                  pegGlowRef.current.set(`${r}:${i}`, now);
                  audio.plinkoPeg(r / rows);
                  if (ball.row <= r) ball.row = r + 1;
                }
              }
            }
          }
          if (ball.x < 12) { ball.x = 12; ball.vx = Math.abs(ball.vx) * 0.6; }
          if (ball.x > w - 12) { ball.x = w - 12; ball.vx = -Math.abs(ball.vx) * 0.6; }
          if (ball.y >= binY - 4) {
            ball.done = true;
            ball.y = binY - 4;
            ball.x = w / 2 + (ball.bin - rows / 2) * spacingX;
            setLandedBin(ball.bin);
            window.setTimeout(() => setLandedBin(null), 1600);
            const r = ball.result;
            setLastResult(r);
            if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); }
            else { audio.lose(); haptic('error'); }
            ctx.refresh();
          }
        }
        ballsRef.current = ballsRef.current.filter(b => !b.done || now - (b as any).doneAt < 10);
        for (const ball of ballsRef.current) {
          const grad = c.createRadialGradient(ball.x - 3, ball.y - 4, 2, ball.x, ball.y, 10);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.45, `hsl(${ball.hue} 90% 65%)`);
          grad.addColorStop(1, `hsl(${ball.hue} 85% 38%)`);
          c.beginPath(); c.arc(ball.x, ball.y, 9, 0, Math.PI * 2);
          c.fillStyle = grad;
          c.shadowColor = `hsl(${ball.hue} 90% 60%)`; c.shadowBlur = 12;
          c.fill(); c.shadowBlur = 0;
          c.beginPath();
          c.arc(ball.x + Math.cos(ball.rot) * 5, ball.y + Math.sin(ball.rot) * 5, 2, 0, Math.PI * 2);
          c.fillStyle = 'rgba(255,255,255,.85)'; c.fill();
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(rafRef.current); };
  }, [rows, risk, table, landedBin]);

  const drop = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/games/plinko', { bet, risk, rows });
      const wrap = wrapRef.current;
      const w = wrap?.clientWidth ?? 340;
      ballsRef.current.push({
        id: r.roundId, x: w / 2 + (Math.random() - 0.5) * 6, y: 8,
        vx: 0, vy: 30, rot: 0, path: r.result.path, row: 0,
        bin: r.result.bin, multiplier: r.result.multiplier, bet,
        done: false, result: r, hue: 42 + Math.random() * 40,
      });
      audio.click(); haptic('light');
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };

  return (
    <GameShell ctx={ctx} title="Плинко" rtp={96.5}>
      <div className="cat-row">
        {([['low', 'Низкий риск'], ['med', 'Средний'], ['high', 'Высокий']] as const).map(([id, name]) => (
          <button key={id} className={`cat-chip ${risk === id ? 'active' : ''}`} onClick={() => setRisk(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        <span className="muted" style={{ alignSelf: 'center' }}>Рядов:</span>
        {[8, 10, 12, 14, 16].map(r => (
          <button key={r} className={`cat-chip ${rows === r ? 'active' : ''}`}
            onClick={() => { setRows(r); ballsRef.current = []; }}>{r}</button>
        ))}
      </div>
      <div className="card" style={{ marginTop: 8, padding: 8 }} ref={wrapRef}>
        <canvas ref={canvasRef} style={{ width: '100%', display: 'block' }} />
      </div>
      <div className="muted" style={{ textAlign: 'center' }}>Можно запускать несколько шариков подряд — каждая ставка отдельная.</div>
      <Banner data={lastResult} />
      <BetBox bet={bet} setBet={setBet} disabled={false} />
      <button className="btn btn-gold" disabled={busy} onClick={drop}>Бросить шарик · {fmt(bet)}</button>
    </GameShell>
  );
}
