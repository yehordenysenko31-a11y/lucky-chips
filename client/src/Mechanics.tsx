import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { SlotSymbol, GoldCoin } from './art';
import { BetBox, GameShell, useStoredBet, type Ctx } from './Games';

/** Переработанные механики 3.0/4.0: слот с рычагом и автоспином, непрерывный
 *  плинко, 3D-кость, монета с отскоками и ребром. Интеграция — в App/Games. */

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const sfx = (name: string, ...args: any[]) => { try { (audio as any)[name]?.(...args); } catch { /* звук опционален */ } };
const vibrate = (ms: number) => { try { navigator.vibrate?.(ms); } catch { /* noop */ } };

function Banner({ data }: { data: any }) {
  if (!data || data.net === undefined) return <div className="result-banner" />;
  const win = data.net > 0, push = data.net === 0;
  return (
    <AnimatePresence mode="wait">
      <motion.div key={(data.roundId ?? '') + ':' + data.net + ':' + (data._k ?? '')}
        className={`result-banner ${win ? 'win' : push ? '' : 'lose'}`}
        initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3 }}>
        {win ? `🎉 Выигрыш +${fmt(data.net)} фишек` : push ? 'Возврат ставки' : `Проигрыш ${fmt(data.net)} фишек`}
        {data.leveledUp && <div style={{ color: '#ffd76a', fontSize: 15 }}>⭐ Новый уровень {data.level}! Награды — во вкладке «Путь»</div>}
      </motion.div>
    </AnimatePresence>
  );
}

// ============================ GOLD SEVEN + РЫЧАГ ============================

const SYMBOL_ART: Record<string, string> = {
  cherry: 'cherry', wild: 'wild', bell: 'bell', bar: 'bar', diamond: 'diamond',
  seven_gold: 'seven_gold', star: 'star', gem_purple: 'gem_purple', moon: 'moon',
  crown: 'crown', horseshoe: 'horseshoe', moon_gem: 'diamond', scatter: 'scatter', lemon: 'lemon',
};
const SYMBOL_NAMES: Record<string, string> = {
  cherry: 'Вишня', wild: 'Wild', bell: 'Колокольчик', bar: 'BAR', diamond: 'Бриллиант',
  seven_gold: 'Золотая семёрка', star: 'Звезда', gem_purple: 'Аметист', moon: 'Луна',
  crown: 'Корона', horseshoe: 'Подкова', moon_gem: 'Лунный камень', scatter: 'Scatter',
};

/**
 * Символ с сервера может прийти строкой id или объектом
 * ({id|label|icon|name, ...}) — в историю/на барабаны всегда кладём id и
 * человеческое имя, иначе в UI всплывает [object Object].
 */
const symbolId = (sym: any): string =>
  typeof sym === 'string' ? sym
  : String(sym?.id ?? sym?.icon ?? sym?.label ?? sym?.name ?? 'star');
const symbolName = (sym: any): string => {
  const id = symbolId(sym);
  if (SYMBOL_NAMES[id]) return SYMBOL_NAMES[id];
  if (sym && typeof sym === 'object') return String(sym.label ?? sym.name ?? id);
  return id;
};

interface SpinHistoryEntry {
  id: string; symbols: string[]; winSymbol: string | null; winCount: number;
  scatters: number; freeSpins: number; bet: number; payout: number; net: number;
}

function Reel({ symbols, spinning, win, delay }: { symbols: string[]; spinning: boolean; win: boolean; delay: number }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [strip, setStrip] = useState<string[]>(symbols);
  const animRef = useRef<Animation | null>(null);
  useEffect(() => {
    if (!spinning) return; // лента НЕ перестраивается при остановке: финальные
    // символы уже в конце ленты, позиция вычислена до старта анимации
    const pool = ['cherry', 'bell', 'bar', 'diamond', 'seven_gold', 'moon', 'star', 'crown', 'wild', 'scatter', 'horseshoe', 'lemon'];
    const filler = Array.from({ length: 26 }, () => pool[Math.floor(Math.random() * pool.length)]);
    const full = [...filler, symbols[0], symbols[1], symbols[2]];
    setStrip(full);
    const el = stripRef.current;
    if (!el) return;
    animRef.current?.cancel();
    el.style.transform = 'translateY(0)';
    el.style.filter = 'none';
    const raf = requestAnimationFrame(() => {
      const symH = (el.firstElementChild as HTMLElement | null)?.offsetHeight || 65.33;
      const dist = (full.length - 3) * symH;
      const dur = (2.6 + delay) * 1000;
      el.style.willChange = 'transform';
      // Лёгкий blur только на максимальной скорости (0.8px, символы читаемы),
      // к остановке filter полностью none; мягкий отскок +8px и точный финал.
      const anim = el.animate([
        { transform: 'translateY(0)', filter: 'blur(0.8px)', offset: 0 },
        { transform: `translateY(${-(dist - 14)}px)`, filter: 'blur(0.4px)', offset: 0.78 },
        { transform: `translateY(${-(dist + 8)}px)`, filter: 'none', offset: 0.93 },
        { transform: `translateY(${-dist}px)`, filter: 'none', offset: 1 },
      ], { duration: dur, easing: 'cubic-bezier(.18,.72,.28,1)', fill: 'forwards' });
      animRef.current = anim;
      anim.onfinish = () => {
        anim.cancel(); // снимаем fill: остаётся точный transform без дробного scale
        el.style.transform = `translateY(${-dist}px)`;
        el.style.filter = 'none';
        el.style.willChange = 'auto';
        audio.slotStop(); haptic('light');
      };
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinning]);
  return (
    <div className={`reel-col ${win ? 'win' : ''} ${spinning ? 'spinning' : ''}`}>
      <div className="reel-strip" ref={stripRef}>
        {strip.map((s, i) => (
          <div className="reel-sym" key={i}><SlotSymbol symbol={SYMBOL_ART[s] ?? 'star'} size={52} /></div>
        ))}
      </div>
    </div>
  );
}

/** Механический рычаг: рукоятка идёт за пальцем по дуге вокруг шарнира,
 *  сопротивление растёт к концу хода, срабатывание на ~80%, пружинный возврат.
 *  Отпустил раньше — возврат без спина. Одно вытягивание = один вызов onPull. */
function SlotLever({ disabled, onPull }: { disabled: boolean; onPull: () => void }) {
  const rodRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; startY: number; triggered: boolean; creaks: number } | null>(null);
  const MAX_ANGLE = 104; // градусов от вертикали
  const TRAVEL = 170;    // px пальца на полный ход

  const setAngle = (deg: number, spring = false) => {
    const el = rodRef.current;
    if (!el) return;
    el.style.transition = spring ? 'transform .55s cubic-bezier(.2,1.6,.35,1)' : 'none';
    el.style.transform = `rotate(${deg}deg)`;
  };
  const release = (springBack = true) => {
    drag.current = null;
    if (springBack) setAngle(0, true);
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || drag.current) return;
    e.preventDefault();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, startY: e.clientY, triggered: false, creaks: 0 };
    setAngle(0);
    sfx('leverPull');
    haptic('light');
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const raw = Math.max(0, Math.min(1, (e.clientY - d.startY) / TRAVEL));
    // сопротивление: ход замедляется к концу
    const eff = 1 - Math.pow(1 - raw, 1.45);
    setAngle(eff * MAX_ANGLE);
    const creakAt = Math.floor(eff * 4);
    if (creakAt > d.creaks && eff < 0.8) { d.creaks = creakAt; sfx('leverPull', eff); }
    if (eff >= 0.8 && !d.triggered) {
      d.triggered = true;
      sfx('leverClick');
      vibrate(35);
      haptic('medium');
      onPull();
      // механизм сработал — рычаг сам возвращается пружиной, палец можно отпускать
      window.setTimeout(() => { if (drag.current === d) release(); }, 160);
    }
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    release();
  };

  return (
    <div className={`mech-lever ${disabled ? 'mech-lever-off' : ''}`}
      onPointerDown={onDown} onPointerMove={onMove}
      onPointerUp={onUp} onPointerCancel={onUp}
      role="button" aria-label="Потянуть рычаг" aria-disabled={disabled}>
      <div className="mech-lever-base">
        <i className="mech-bolt mech-bolt-tl" /><i className="mech-bolt mech-bolt-tr" />
        <i className="mech-bolt mech-bolt-bl" /><i className="mech-bolt mech-bolt-br" />
      </div>
      <div className="mech-lever-rod" ref={rodRef}>
        <div className="mech-lever-knob" />
        <div className="mech-lever-shaft" />
      </div>
      <div className="mech-lever-hub" />
      <div className="mech-lever-hint">тяни ↓</div>
    </div>
  );
}

export function SlotsGold({ ctx }: { ctx: Ctx }) {
  const machines = (ctx.config.slotMachines ?? []) as any[];
  const machine = machines.find(m => m.id === 'golden') ?? machines[0] ?? { symbols: [], freeSpins: 8, scatter: { pays: [0] }, name: 'Gold Seven' };
  const [bet, setBet] = useStoredBet('slots', 10); // первая ставка — минимум 10, дальше последняя (lc-bet-slots)
  const [busy, setBusy] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [freeInfo, setFreeInfo] = useState('');
  const [showPay, setShowPay] = useState(false);
  // Стартовая комбинация нейтральная и разнообразная: на центральной линии
  // все символы разные (нет 3+ одинаковых и нет ряда семёрок = имитации джекпота)
  const [reels, setReels] = useState<string[][]>([
    ['cherry', 'bell', 'lemon'],
    ['bar', 'cherry', 'diamond'],
    ['moon', 'star', 'bell'],
    ['crown', 'lemon', 'horseshoe'],
    ['diamond', 'bar', 'cherry'],
  ]);
  const [spinHistory, setSpinHistory] = useState<SpinHistoryEntry[]>([]);
  const [winReels, setWinReels] = useState<boolean[]>([false, false, false, false, false]);
  const [autoChoice, setAutoChoice] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const autoStop = useRef(false);
  const autoRunning = useRef(false);
  const balanceRef = useRef<number>(ctx.me?.wallet?.chips ?? 0);
  useEffect(() => { if (!autoRunning.current) balanceRef.current = ctx.me?.wallet?.chips ?? balanceRef.current; }, [ctx.me]);
  useEffect(() => () => { autoStop.current = true; }, []); // автоспин не живёт после ухода с экрана

  const showSpin = async (spin: any) => {
    const pool = machine.symbols.map((s: any) => symbolId(s));
    const landed: string[] = (spin.reels ?? []).map(symbolId);
    const cols = landed.map((sym: string) => [
      pool[Math.floor(Math.random() * pool.length)] ?? 'cherry', sym,
      pool[Math.floor(Math.random() * pool.length)] ?? 'bell',
    ]);
    setWinReels([false, false, false, false, false]);
    setReels(cols);
    setSpinning(true);
    await wait(3900);
    setSpinning(false);
    const winId = spin.winSymbol ? symbolId(spin.winSymbol) : null;
    if (winId) setWinReels(landed.map((x: string) => x === winId));
    await wait(350);
  };

  /** Один платный спин (+ фриспины). false = ошибка/не хватило фишек. */
  const spinGuard = useRef(false);
  const spinOnce = async (): Promise<boolean> => {
    if (spinGuard.current) return false;
    spinGuard.current = true;
    setBusy(true); setResult(null); setFreeInfo('');
    try {
      const r = await api.post('/api/games/slots', { bet, machineId: 'golden' });
      balanceRef.current += (r.payout ?? bet + (r.net ?? 0)) - bet;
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
      const spin = r.result?.spin ?? {};
      setSpinHistory(h => [{
        id: String(r.roundId ?? Date.now()),
        symbols: (spin.reels ?? []).map(symbolId),
        winSymbol: spin.winSymbol ? symbolId(spin.winSymbol) : null,
        winCount: Number(spin.winCount) || 0,
        scatters: Number(spin.scatters) || 0,
        freeSpins: r.result?.freeSpins?.length ?? 0,
        bet: Number(r.bet ?? bet) || bet,
        payout: Number(r.payout ?? bet + (r.net ?? 0)) || 0,
        net: Number(r.net) || 0,
      }, ...h].slice(0, 10));
      setResult(r);
      await ctx.refresh();
      return true;
    } catch (e: any) { ctx.toast(e.message); haptic('error'); return false; }
    finally { spinGuard.current = false; setBusy(false); }
  };

  const runAuto = async (n: number) => {
    if (autoRunning.current || busy) return;
    autoRunning.current = true;
    autoStop.current = false;
    setAutoChoice(false);
    setAutoLeft(n);
    for (let i = n; i > 0; i--) {
      if (autoStop.current) break;
      if (balanceRef.current < bet) { ctx.toast('Недостаточно фишек — автоспин остановлен'); break; }
      setAutoLeft(i);
      const ok = await spinOnce();
      if (!ok) break;
      if (i > 1 && !autoStop.current) await wait(450);
    }
    setAutoLeft(0);
    autoRunning.current = false;
  };
  const stopAuto = () => { autoStop.current = true; setAutoLeft(0); audio.click(); };

  const auto = autoLeft > 0;
  return (
    <GameShell ctx={ctx} title="Gold Seven" rtp={96.8}>
      <div className="cat-row">
        <button className="cat-chip" onClick={() => setShowPay(s => !s)}>Таблица выплат</button>
        <span className="muted" style={{ alignSelf: 'center' }}>Потяните рычаг справа или нажмите «Крутить»</span>
      </div>
      <div className="mech-slot-wrap">
        <div className="slot-machine slot-gold mech-slot-machine">
          <div className="bulbs">{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
          <div className="slot-logo">GOLD SEVEN</div>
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
          <div className="bulbs" style={{ margin: '10px 0 0' }}>{Array.from({ length: 12 }, (_, i) => <i key={i} />)}</div>
        </div>
        <SlotLever disabled={busy || auto} onPull={() => { void spinOnce(); }} />
      </div>
      {showPay && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Выплаты Gold Seven (за ставку)</h3>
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
      <BetBox bet={bet} setBet={setBet} disabled={busy || auto} />
      <div className="btn-row">
        <button className="btn btn-gold" style={{ flex: 2.2 }} disabled={busy || auto} onClick={() => void spinOnce()}>
          {busy ? 'Барабаны крутятся…' : `Крутить · ${fmt(bet)}`}
        </button>
        {auto ? (
          <button className="btn btn-red" style={{ flex: 1.4 }} onClick={stopAuto}>
            ■ Стоп · осталось {autoLeft}
          </button>
        ) : (
          <button className="btn btn-ghost" style={{ flex: 1.4 }} disabled={busy}
            onClick={() => { audio.click(); setAutoChoice(s => !s); }}>
            AUTO
          </button>
        )}
      </div>
      {autoChoice && !auto && (
        <div className="mech-auto-row">
          {[5, 10, 25, 50].map(n => (
            <button key={n} className="mech-auto-btn" disabled={busy} onClick={() => void runAuto(n)}>
              <b>{n} спинов</b>
              <span>всего {fmt(bet * n)} фишек</span>
            </button>
          ))}
        </div>
      )}
      {auto && <div className="muted" style={{ textAlign: 'center', marginTop: 8 }}>
        Автоспин: осталось {autoLeft} · ставка {fmt(bet)} · остановится при недостатке фишек
      </div>}
      {spinHistory.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>История спинов</h3>
          {spinHistory.map(h => (
            <div key={h.id} className="lb-row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 4 }} title={h.symbols.map(symbolName).join(' · ')}>
                {h.symbols.map((sym, i) => (
                  <span key={i} style={{ display: 'flex', opacity: h.winSymbol && sym === h.winSymbol ? 1 : 0.55 }}>
                    <SlotSymbol symbol={SYMBOL_ART[sym] ?? 'star'} size={26} />
                  </span>
                ))}
              </span>
              <span className="muted" style={{ fontSize: 12.5 }}>
                {h.symbols.map(symbolName).join(' · ')}
                {h.winSymbol && h.winCount >= 3 ? ` · линия: ${symbolName(h.winSymbol)} ×${h.winCount}` : ''}
                {h.scatters >= 3 ? ` · Scatter ×${h.scatters}` : ''}
                {h.freeSpins ? ` · фриспинов: ${h.freeSpins}` : ''}
                {` · ставка ${fmt(h.bet)} · выплата ${fmt(h.payout)}`}
              </span>
              <span style={{ fontWeight: 800, color: h.net > 0 ? 'var(--emerald)' : h.net < 0 ? '#ff8a8e' : undefined }}>
                {h.net > 0 ? '+' : ''}{fmt(h.net)}
              </span>
            </div>
          ))}
        </div>
      )}
    </GameShell>
  );
}

// ============================ PLINKO: ТРАЕКТОРИЯ ПО СЕРВЕРНОМУ PATH ============================

interface MBall {
  id: number; bet: number; rows: number; hue: number;
  /** серверный путь: 0=влево, 1=вправо по каждому ряду; null пока ждём ответ */
  path: number[] | null; bin: number; result: any;
  startAt: number; landedAt: number; done: boolean; pegHit: number;
}
const PLINKO_MAX_BALLS = 60;
const PLINKO_ROW_MS = 240; // время прохождения одного ряда

const binomProb = (rows: number, k: number) => {
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (rows - i)) / (i + 1);
  return c / 2 ** rows;
};

export function PlinkoMulti({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useStoredBet('plinko', 10);
  const [risk, setRisk] = useState<'low' | 'med' | 'high'>('med');
  const [rows, setRows] = useState(12);
  const [count, setCount] = useState(1);
  const [active, setActive] = useState(0);
  const [lastResult, setLastResult] = useState<any>(null);
  const [session, setSession] = useState({ launched: 0, wagered: 0, returned: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const ballsRef = useRef<MBall[]>([]);
  const tempIdRef = useRef(-1);
  const pegGlowRef = useRef<Map<string, number>>(new Map());
  const landedRef = useRef<Map<number, number>>(new Map()); // bin -> until
  const lastPegSound = useRef(0);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const tables = (ctx.config.plinkoTables ?? {}) as Record<string, Record<string, number[]>>;
  const table = tables[String(rows)]?.[risk] ?? [];
  const tableRef = useRef(table);
  tableRef.current = table;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const rtp = table.length === rows + 1
    ? table.reduce((sum, m, k) => sum + binomProb(rows, k) * m, 0) * 100 : null;
  const edgeChance = binomProb(rows, 0) * 100;

  useEffect(() => {
    let alive = true;
    let raf = 0;
    const loop = (now: number) => {
      if (!alive) return;
      const canvas = canvasRef.current, wrap = wrapRef.current;
      const rows = rowsRef.current, table = tableRef.current;
      if (canvas && wrap) {
        const w = wrap.clientWidth;
        const spacingX = w / (rows + 2);
        const topY = 40;
        const spacingY = Math.min(30, 400 / rows);
        const binY = topY + rows * spacingY + 14;
        const boardH = binY + 44;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(boardH * dpr)) {
          canvas.width = Math.round(w * dpr); canvas.height = Math.round(boardH * dpr);
          canvas.style.height = boardH + 'px';
        }
        const c = canvas.getContext('2d')!;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, boardH);
        const pegX = (r: number, i: number) => w / 2 + (i - r / 2) * spacingX;
        const pegY = (r: number) => topY + r * spacingY;
        for (let r = 0; r < rows; r++) {
          for (let i = 0; i <= r; i++) {
            const glow = pegGlowRef.current.get(`${r}:${i}`) ?? 0;
            const fresh = now - glow < 240;
            c.beginPath();
            c.arc(pegX(r, i), pegY(r), fresh ? 5.2 : 4, 0, Math.PI * 2);
            c.fillStyle = fresh ? '#ffd76a' : '#c9c2ae';
            c.shadowColor = fresh ? '#ffd76a' : 'transparent';
            c.shadowBlur = fresh ? 14 : 0;
            c.fill(); c.shadowBlur = 0;
          }
        }
        for (let b = 0; b <= rows; b++) {
          const bx = w / 2 + (b - rows / 2) * spacingX;
          const mult = table[b] ?? 0;
          const landed = (landedRef.current.get(b) ?? 0) > now;
          c.fillStyle = landed ? 'rgba(46,230,168,.9)'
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
        // позиция шарика: строго по серверному path.
        // Точка k (0..rows): после k шагов rights=sum(path[0..k-1]),
        // x = center + (rights - k/2)*spacingX, y = pegY(k) (k=rows -> binY).
        const ballPos = (ball: MBall) => {
          if (!ball.path) {
            // ответ сервера ещё не пришёл: шарик ждёт над первым штырём
            return { x: w / 2, y: topY - 22 + Math.sin(now / 180 + ball.id) * 3, step: -1 };
          }
          const path = ball.path;
          const total = path.length;
          const elapsed = now - ball.startAt;
          const ft = Math.min(total, elapsed / PLINKO_ROW_MS);
          const k = Math.min(total - 1, Math.floor(ft));
          const frac = ft - k;
          const rightsAt = (n: number) => path.slice(0, n).reduce((a, b) => a + b, 0);
          const x0 = w / 2 + (rightsAt(k) - k / 2) * spacingX;
          const x1 = w / 2 + (rightsAt(k + 1) - (k + 1) / 2) * spacingX;
          const y0 = k === 0 ? topY - spacingY : pegY(k - 1) + spacingY * 0; // старт над первым рядом
          const yStart = k === 0 ? topY - spacingY : pegY(k);
          const yEnd = k + 1 >= total ? binY - 6 : pegY(k + 1);
          void y0;
          // дуга отскока от штыря: быстрый старт, замедление у следующего штыря
          const e = frac * frac * (3 - 2 * frac);
          const x = x0 + (x1 - x0) * e;
          const y = yStart + (yEnd - yStart) * frac - Math.sin(frac * Math.PI) * spacingY * 0.22;
          return { x, y, step: k, rights: rightsAt(k) };
        };
        for (const ball of ballsRef.current) {
          if (ball.done || !ball.path) continue;
          const elapsed = now - ball.startAt;
          const step = Math.floor(elapsed / PLINKO_ROW_MS);
          if (step > ball.pegHit && step <= ball.path.length) {
            ball.pegHit = step;
            if (step >= 1 && step <= ball.path.length) {
              const rights = ball.path.slice(0, step - 1).reduce((a, b) => a + b, 0);
              pegGlowRef.current.set(`${step - 1}:${rights}`, now);
              if (now - lastPegSound.current > 45) {
                lastPegSound.current = now;
                audio.plinkoPeg(step / ball.path.length);
              }
            }
          }
          if (elapsed >= ball.path.length * PLINKO_ROW_MS && ball.result) {
            ball.done = true;
            ball.landedAt = now;
            landedRef.current.set(ball.bin, now + 1400);
            const r = ball.result;
            setLastResult({ ...r, _k: ball.id });
            setSession(s => ({ ...s, returned: s.returned + (r.payout ?? ball.bet + (r.net ?? 0)) }));
            setActive(a => Math.max(0, a - 1));
            if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); }
            else { audio.lose(); haptic('error'); }
            void ctxRef.current.refresh();
          }
        }
        ballsRef.current = ballsRef.current.filter(b => !b.done || now - b.landedAt < 450);
        for (const ball of ballsRef.current) {
          const pos = ball.done
            ? { x: w / 2 + (ball.bin - rows / 2) * spacingX, y: binY - 6 }
            : ballPos(ball);
          const fade = ball.done ? Math.max(0, 1 - (now - ball.landedAt) / 450) : 1;
          c.globalAlpha = fade;
          const grad = c.createRadialGradient(pos.x - 3, pos.y - 4, 2, pos.x, pos.y, 10);
          grad.addColorStop(0, '#ffffff');
          grad.addColorStop(0.45, `hsl(${ball.hue} 90% 65%)`);
          grad.addColorStop(1, `hsl(${ball.hue} 85% 38%)`);
          c.beginPath(); c.arc(pos.x, pos.y, 9, 0, Math.PI * 2);
          c.fillStyle = grad;
          c.shadowColor = `hsl(${ball.hue} 90% 60%)`; c.shadowBlur = 12;
          c.fill(); c.shadowBlur = 0;
          c.globalAlpha = 1;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, []);

  const launch = () => {
    const inFlight = ballsRef.current.filter(b => !b.done).length;
    const allowed = PLINKO_MAX_BALLS - inFlight;
    if (allowed <= 0) { ctx.toast(`Уже ${PLINKO_MAX_BALLS} шариков в игре — подождите секунду`); return; }
    const n = Math.min(count, allowed);
    if (n < count) ctx.toast(`Лимит ${PLINKO_MAX_BALLS} шариков: запущено ${n} из ${count}`);
    audio.click(); haptic('light');
    let toasted = false;
    for (let i = 0; i < n; i++) {
      const ball: MBall = {
        id: tempIdRef.current--, bet, rows, path: null, bin: Math.floor(rows / 2),
        result: null, startAt: 0, landedAt: 0, done: false, pegHit: 0,
        hue: [42, 150, 200, 265, 330][Math.floor(Math.random() * 5)] + Math.random() * 24,
      };
      ballsRef.current.push(ball);
      setActive(a => a + 1);
      api.post('/api/games/plinko', { bet, risk, rows })
        .then((r: any) => {
          const src = r.result ?? r;
          const path: number[] = (src.path ?? src.steps ?? []).map((v: any) => (Number(v) === 1 ? 1 : 0));
          ball.path = path.length ? path : Array.from({ length: rows }, () => 0);
          ball.bin = Number(src.bin ?? src.cell ?? src.index ?? ball.path.reduce((a, b) => a + b, 0));
          ball.result = r;
          ball.startAt = performance.now() + i * 90; // лёгкий разнос группы
          setSession(s => ({ ...s, launched: s.launched + 1, wagered: s.wagered + bet }));
          void ctxRef.current.refresh();
        })
        .catch((e: any) => {
          ballsRef.current = ballsRef.current.filter(b => b !== ball);
          setActive(a => Math.max(0, a - 1));
          if (!toasted) { toasted = true; ctx.toast(e.message || 'Не удалось запустить шарик'); haptic('error'); }
        });
    }
  };

  const locked = active > 0;
  return (
    <GameShell ctx={ctx} title="Плинко" rtp={rtp ? Math.round(rtp * 10) / 10 : 96.5}>
      <div className="cat-row">
        {([['low', 'Низкий риск'], ['med', 'Средний'], ['high', 'Высокий']] as const).map(([id, name]) => (
          <button key={id} className={`cat-chip ${risk === id ? 'active' : ''}`} disabled={locked}
            onClick={() => setRisk(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        <span className="muted" style={{ alignSelf: 'center' }}>Рядов:</span>
        {[8, 12, 16].map(r => (
          <button key={r} className={`cat-chip ${rows === r ? 'active' : ''}`} disabled={locked}
            onClick={() => setRows(r)}>{r}</button>
        ))}
        {locked && <span className="muted" style={{ alignSelf: 'center' }}>шариков в игре: {active}</span>}
      </div>
      <div className="card" style={{ marginTop: 8, padding: 8 }} ref={wrapRef}>
        <canvas ref={canvasRef} style={{ width: '100%', display: 'block' }} />
      </div>
      <div className="muted" style={{ textAlign: 'center', minHeight: 18 }}>
        {rtp !== null && <>RTP {rtp.toFixed(1)}% · шанс крайней ячейки {edgeChance < 0.01 ? edgeChance.toFixed(3) : edgeChance.toFixed(2)}% · волатильность: {risk === 'low' ? 'низкая' : risk === 'med' ? 'средняя' : 'высокая'} · </>}
        {session.launched > 0
          ? `запущено ${session.launched} · поставлено ${fmt(session.wagered)} · вернулось ${fmt(session.returned)}`
          : 'шарик идёт строго по пути сервера в свою ячейку'}
      </div>
      <Banner data={lastResult} />
      <div className="mech-plinko-bar">
        <div className="mech-plinko-row">
          <button className="btn btn-ghost mech-plinko-half" onClick={() => setBet(Math.max(10, Math.floor(bet / 2)))}>½</button>
          <input className="mech-plinko-bet" type="number" value={bet} min={10} inputMode="numeric" aria-label="Ставка за шарик"
            onChange={e => setBet(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
            onBlur={() => setBet(Math.max(10, Math.min(25000, bet || 10)))} />
          <button className="btn btn-ghost mech-plinko-half" onClick={() => setBet(Math.min(25000, bet * 2))}>×2</button>
          <div className="mech-count-seg" role="group" aria-label="Шариков за нажатие">
            {[1, 5, 10, 25].map(n => (
              <button key={n} className={count === n ? 'sel' : ''} onClick={() => { audio.click(); setCount(n); }}>×{n}</button>
            ))}
          </div>
        </div>
        <button className="btn btn-gold mech-plinko-play" onClick={launch}>
          Играть · {count} × {fmt(bet)} = {fmt(bet * count)} фишек
        </button>
      </div>
    </GameShell>
  );
}

// ============================ КОСТЬ 3D ============================

type DiceBetType = 'exact' | 'parity' | 'range';
// Ориентация куба (rotateX, rotateY, rotateZ), при которой грань value сверху.
// Грани: 1 верх, 6 низ, 2 перед, 5 зад, 3 право, 4 лево (противоположные = 7).
const DICE_TOP: Record<number, [number, number, number]> = {
  1: [0, 0, 0], 6: [180, 0, 0], 2: [90, 0, 0], 5: [-90, 0, 0], 3: [0, 0, -90], 4: [0, 0, 90],
};
const PIPS: Record<number, number[]> = {
  1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8],
};
function DiceFace({ value, transform }: { value: number; transform: string }) {
  return (
    <div className="mech-die-face" style={{ transform }}>
      <div className="mech-die-pips">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} className={PIPS[value].includes(i) ? 'mech-pip on' : 'mech-pip'} />
        ))}
      </div>
    </div>
  );
}

export function Dice3D({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useStoredBet('dice', 10);
  const [betType, setBetType] = useState<DiceBetType>('exact');
  const [exact, setExact] = useState(6);
  const [parity, setParity] = useState<'even' | 'odd'>('even');
  const [range, setRange] = useState<'low' | 'high'>('high');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<number[]>([]);
  const cubeRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const liftRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const shadowRef = useRef<HTMLDivElement>(null);
  const anglesRef = useRef<[number, number, number][]>([[0, 0, 0], [0, 0, 0]]);
  const rafRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const value = betType === 'exact' ? exact : betType === 'parity' ? parity : range;
  const mult = betType === 'exact' ? 5.7 : 1.94;

  // Сервер отдаёт одно число 1–6 (правила ставок прежние): оба кубика
  // одинаковой 3D-модели останавливаются этой гранью вверх.
  const animateRoll = (roll: number) => new Promise<void>(resolve => {
    const base = DICE_TOP[roll] ?? [0, 0, 0];
    const starts = anglesRef.current;
    const targets = starts.map(start => base.map((b, i) => {
      const dir = Math.random() < 0.5 ? -1 : 1;
      const turns = 2 + Math.floor(Math.random() * 3);
      const want = start[i] + dir * turns * 360;
      return b + Math.round((want - b) / 360) * 360;
    }) as [number, number, number]);
    const drifts = [(Math.random() - 0.5) * 36, (Math.random() - 0.5) * 36];
    const DUR = 2300;
    const impacts = [0.46, 0.68, 0.84];
    let impactIdx = 0;
    const t0 = performance.now();
    sfx('diceRoll');
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / DUR);
      let h = 0;
      if (t < impacts[0]) { const q = t / impacts[0]; h = 112 * 4 * q * (1 - q); }
      else if (t < impacts[1]) { const q = (t - impacts[0]) / (impacts[1] - impacts[0]); h = 52 * 4 * q * (1 - q); }
      else if (t < impacts[2]) { const q = (t - impacts[1]) / (impacts[2] - impacts[1]); h = 18 * 4 * q * (1 - q); }
      while (impactIdx < impacts.length && t >= impacts[impactIdx]) {
        sfx('diceBounce', [1, 0.55, 0.3][impactIdx]);
        if (impactIdx === 0) vibrate(18);
        impactIdx++;
      }
      const p = 1 - Math.pow(1 - t, 2.4);
      for (let d = 0; d < 2; d++) {
        let [ax, ay, az] = starts[d].map((v, i) => v + (targets[d][i] - v) * p);
        if (t > impacts[2]) {
          const q = (t - impacts[2]) / (1 - impacts[2]);
          const wob = Math.sin(q * Math.PI * 3) * (1 - q) * 7;
          ax += wob; az += wob * 0.6;
        }
        const cube = cubeRefs[d].current, lift = liftRefs[d].current;
        if (cube) cube.style.transform = `rotateX(${ax}deg) rotateY(${ay}deg) rotateZ(${az}deg)`;
        if (lift) lift.style.transform = `translate(${drifts[d] * p}px, ${-h * (d ? 0.92 : 1)}px)`;
      }
      if (shadowRef.current) {
        const k = Math.min(1, h / 112);
        shadowRef.current.style.transform = `scale(${1 - k * 0.45})`;
        shadowRef.current.style.opacity = String(0.55 - k * 0.32);
        shadowRef.current.style.filter = `blur(${4 + k * 13}px)`;
      }
      if (t < 1) { rafRef.current = requestAnimationFrame(frame); return; }
      anglesRef.current = targets;
      for (let d = 0; d < 2; d++) {
        const cube = cubeRefs[d].current;
        if (cube) cube.style.transform =
          `rotateX(${targets[d][0]}deg) rotateY(${targets[d][1]}deg) rotateZ(${targets[d][2]}deg)`;
      }
      sfx('diceLand');
      resolve();
    };
    rafRef.current = requestAnimationFrame(frame);
  });

  const rollGuard = useRef(false);
  const doRoll = async () => {
    if (busy || rollGuard.current) return;
    rollGuard.current = true;
    setBusy(true); setResult(null);
    try {
      const r = await api.post('/api/games/dice', { bet, betType, value });
      const roll = r.roll ?? r.result?.roll;
      const payout = r.payout ?? r.result?.payout ?? 0;
      const net = r.net ?? payout - bet;
      await animateRoll(roll);
      setResult({ ...r, roll, payout, net, bet: r.bet ?? bet, _k: Date.now() });
      setHistory(h => [roll, ...h].slice(0, 12));
      if (net > 0) { audio.win(net >= bet * 4); haptic('success'); }
      else { audio.lose(); haptic('error'); }
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); haptic('error'); }
    finally { rollGuard.current = false; setBusy(false); }
  };

  return (
    <GameShell ctx={ctx} title="Кости" rtp={95}>
      <div className="card felt mech-dice-stage">
        <div className="mech-dice-scene">
          <div className="mech-dice-cam">
            {[0, 1].map(d => (
              <div key={d} className={`mech-dice-lift mech-dice-lift-${d}`} ref={liftRefs[d]}>
                <div className="mech-die" ref={cubeRefs[d]}>
                  <DiceFace value={1} transform="rotateX(90deg) translateZ(55px)" />
                  <DiceFace value={6} transform="rotateX(-90deg) translateZ(55px)" />
                  <DiceFace value={2} transform="translateZ(55px)" />
                  <DiceFace value={5} transform="rotateY(180deg) translateZ(55px)" />
                  <DiceFace value={3} transform="rotateY(90deg) translateZ(55px)" />
                  <DiceFace value={4} transform="rotateY(-90deg) translateZ(55px)" />
                </div>
              </div>
            ))}
          </div>
          <div className="mech-dice-shadow" ref={shadowRef} />
        </div>
        <div className="mech-dice-result" aria-live="polite">
          {busy ? 'Кубики в воздухе…' : result ? `Выпало число ${result.roll}` : 'Сделайте ставку и бросьте кубики'}
        </div>
        {history.length > 0 && (
          <div className="mech-history">
            {history.map((v, i) => <span key={i} className="hist-chip hist-mid">{v}</span>)}
          </div>
        )}
      </div>
      <div className="cat-row" style={{ marginTop: 12 }}>
        {([['exact', 'Точное число ×5.7'], ['parity', 'Чёт / нечёт ×1.94'], ['range', '1–3 / 4–6 ×1.94']] as const).map(([id, name]) => (
          <button key={id} className={`cat-chip ${betType === id ? 'active' : ''}`} disabled={busy}
            onClick={() => { audio.click(); setBetType(id); }}>{name}</button>
        ))}
      </div>
      {betType === 'exact' && (
        <div className="mech-choice-row">
          {[1, 2, 3, 4, 5, 6].map(n => (
            <button key={n} className={`mech-choice ${exact === n ? 'sel' : ''}`} disabled={busy}
              onClick={() => { audio.click(); setExact(n); }}>{n}</button>
          ))}
        </div>
      )}
      {betType === 'parity' && (
        <div className="btn-row">
          <button className={`btn ${parity === 'even' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setParity('even')}>Чётное · 2, 4, 6</button>
          <button className={`btn ${parity === 'odd' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setParity('odd')}>Нечётное · 1, 3, 5</button>
        </div>
      )}
      {betType === 'range' && (
        <div className="btn-row">
          <button className={`btn ${range === 'low' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setRange('low')}>Меньше · 1–3</button>
          <button className={`btn ${range === 'high' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setRange('high')}>Больше · 4–6</button>
        </div>
      )}
      <div style={{ textAlign: 'center', fontWeight: 800, marginTop: 10 }}>
        Выплата ×{mult} · при выигрыше {fmt(Math.floor(bet * mult))} фишек
      </div>
      <Banner data={result} />
      <BetBox bet={bet} setBet={setBet} disabled={busy} />
      <button className="btn btn-gold" disabled={busy} onClick={() => void doRoll()}>
        {busy ? 'Кубики летят…' : `Бросить кубики · ${fmt(bet)}`}
      </button>
    </GameShell>
  );
}

// ============================ МОНЕТА: ПОДБРОС, ОТСКОКИ, РЕБРО ============================

export function CoinFlip({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useStoredBet('coin', 10);
  const [side, setSide] = useState<'heads' | 'tails'>('heads');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'air' | 'edge' | 'done'>('idle');
  const [result, setResult] = useState<any>(null);
  const [showFinal, setShowFinal] = useState(false);
  const coinRef = useRef<HTMLDivElement>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const angleRef = useRef(0); // кратно 180: 0 = орёл, 180 = решка
  const rafRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const animateFlip = (landed: 'heads' | 'tails') => new Promise<void>(resolve => {
    const A0 = angleRef.current;
    const edge = A0 + 360 * 5 + 90;                    // после полёта и отскоков монета встаёт на ребро
    // с ребра монета падает на ±90°: выбираем сторону, дающую серверный результат
    const want = landed === 'heads' ? 0 : 180;
    const final = [edge - 90, edge + 90].find(f => ((f % 360) + 360) % 360 === want) ?? edge + 90;
    const DUR = 2650;
    // границы фаз (доли времени): удар1, удар2, ребро, падение плашмя
    const marks = [0.43, 0.58, 0.70, 1.0];
    let markIdx = 0;
    const t0 = performance.now();
    if ((audio as any).coinToss) sfx('coinToss'); else audio.coinFlip();
    setPhase('air');
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / DUR);
      while (markIdx < marks.length && t >= marks[markIdx]) {
        if (markIdx === 0) { sfx('coinBounce', 1); vibrate(15); }
        else if (markIdx === 1) sfx('coinBounce', 0.55);
        else if (markIdx === 2) { sfx('coinBounce', 0.3); sfx('coinEdge'); setPhase('edge'); }
        markIdx++;
      }
      let h = 0, angle = A0, tilt = 0;
      if (t < marks[0]) {           // полёт: 4 оборота
        const s = t / marks[0];
        h = 112 * 4 * s * (1 - s);
        angle = A0 + 360 * 4 * (s * (2 - s) * 0.5 + s * 0.5); // почти равномерное вращение
      } else if (t < marks[1]) {    // первый отскок: ещё оборот
        const s = (t - marks[0]) / (marks[1] - marks[0]);
        h = 40 * 4 * s * (1 - s);
        angle = A0 + 360 * 4 + 360 * s;
      } else if (t < marks[2]) {    // второй отскок: пол-оборота до ребра
        const s = (t - marks[1]) / (marks[2] - marks[1]);
        h = 15 * 4 * s * (1 - s);
        angle = A0 + 360 * 5 + 90 * s;
      } else if (t < 0.92) {        // вращение на ребре: затухающее покачивание
        const s = (t - marks[2]) / (0.92 - marks[2]);
        angle = edge + Math.sin(s * Math.PI * 5) * (1 - s) * 34;
        tilt = Math.sin(s * Math.PI * 5 + 1.2) * (1 - s) * 9;
      } else {                      // падение плашмя на нужную сторону
        const s = (t - 0.92) / 0.08;
        const from = edge + Math.sin(Math.PI * 5) * 0; // покачивание сошлось к edge
        angle = from + (final - from) * (s * s);
        h = 6 * Math.sin(s * Math.PI);
      }
      if (coinRef.current) coinRef.current.style.transform = `rotateY(${angle}deg) rotateZ(${tilt}deg)`;
      if (liftRef.current) liftRef.current.style.transform = `translateY(${-h}px)`;
      if (shadowRef.current) {
        const k = Math.min(1, h / 112);
        shadowRef.current.style.transform = `scale(${1 - k * 0.5})`;
        shadowRef.current.style.opacity = String(0.5 - k * 0.3);
        shadowRef.current.style.filter = `blur(${4 + k * 12}px)`;
      }
      if (t < 1) { rafRef.current = requestAnimationFrame(frame); return; }
      angleRef.current = final;
      if (coinRef.current) coinRef.current.style.transform = `rotateY(${final}deg)`;
      if (liftRef.current) liftRef.current.style.transform = 'translateY(0)';
      sfx('coinLand');
      setPhase('done');
      resolve();
    };
    rafRef.current = requestAnimationFrame(frame);
  });

  const flipGuard = useRef(false);
  const flip = async () => {
    if (busy || flipGuard.current) return;
    flipGuard.current = true;
    setBusy(true); setResult(null); setShowFinal(false);
    try {
      const r = await api.post('/api/games/coin', { bet, side });
      await animateFlip(r.result.result);
      setResult({ ...r, _k: Date.now() });
      setShowFinal(true);
      window.setTimeout(() => setShowFinal(false), 1900);
      if (r.net > 0) { audio.win(false); haptic('success'); }
      else { audio.lose(); haptic('error'); }
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); haptic('error'); setPhase('idle'); }
    finally { flipGuard.current = false; setBusy(false); }
  };

  const landed = result?.result?.result as 'heads' | 'tails' | undefined;
  return (
    <GameShell ctx={ctx} title="Орёл и решка" rtp={97}>
      <div className="card mech-coin-stage">
        <div className="mech-coin-scene">
          <div className="mech-coin-lift" ref={liftRef}>
            <div className="mech-coin" ref={coinRef}>
              <div className="mech-coin-face"><GoldCoin side="heads" size={150} /></div>
              <div className="mech-coin-face mech-coin-back"><GoldCoin side="tails" size={150} /></div>
            </div>
          </div>
          <div className="mech-coin-shadow" ref={shadowRef} />
          <AnimatePresence>
            {showFinal && landed && (
              <motion.div
                className={`mech-coin-final ${result.net > 0 ? 'win' : 'lose'}`}
                initial={{ scale: 0.55, opacity: 0, y: 24 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.85, opacity: 0, y: -14 }}
                transition={{ type: 'spring', stiffness: 260, damping: 19 }}
              >
                <GoldCoin side={landed} size={168} />
                <div className="mech-coin-final-label">
                  {landed === 'heads' ? 'Орёл' : 'Решка'} · {result.net > 0 ? `+${fmt(result.net)} фишек` : `${fmt(result.net)} фишек`}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <div className="mech-dice-result" aria-live="polite">
          {phase === 'air' ? 'Монета в воздухе…'
            : phase === 'edge' ? 'Крутится на ребре…'
            : landed ? (landed === 'heads' ? 'Орёл!' : 'Решка!')
            : 'Выберите сторону · выплата ×1.94'}
        </div>
      </div>
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className={`btn mech-coin-choice ${side === 'heads' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setSide('heads')}>
          <GoldCoin side="heads" size={54} /><span>Орёл</span>
        </button>
        <button className={`btn mech-coin-choice ${side === 'tails' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setSide('tails')}>
          <GoldCoin side="tails" size={54} /><span>Решка</span>
        </button>
      </div>
      <Banner data={result} />
      <BetBox bet={bet} setBet={setBet} disabled={busy} />
      <button className="btn btn-gold" disabled={busy} onClick={() => void flip()}>
        {busy ? 'Монета летит…' : `Подбросить · ${fmt(bet)}`}
      </button>
    </GameShell>
  );
}
