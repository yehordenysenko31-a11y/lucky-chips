import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { SlotSymbol, GoldCoin } from './art';
import { BetBox, GameShell, type Ctx } from './Games';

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

function Reel({ symbols, spinning, win, delay }: { symbols: string[]; spinning: boolean; win: boolean; delay: number }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [strip, setStrip] = useState<string[]>(symbols);
  useEffect(() => {
    if (!spinning) {
      // ВАЖНО: после спина лента остаётся сдвинутой на -(26)*65px; если просто
      // заменить символы тремя финальными, колонка уезжает за пределы окна и
      // выглядит пустой/белой. Сбрасываем transform/transition/filter.
      const el = stripRef.current;
      if (el) { el.style.transition = 'none'; el.style.transform = 'translateY(0)'; el.style.filter = 'none'; }
      setStrip(symbols);
      return;
    }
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
        const symH = (el.firstElementChild as HTMLElement | null)?.offsetHeight || 65.33;
        el.style.transform = `translateY(-${(full.length - 3) * symH}px)`;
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
  const [bet, setBet] = useState(50);
  const [busy, setBusy] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [freeInfo, setFreeInfo] = useState('');
  const [showPay, setShowPay] = useState(false);
  const [reels, setReels] = useState<string[][]>(Array.from({ length: 5 }, () => ['cherry', 'seven_gold', 'bell']));
  const [winReels, setWinReels] = useState<boolean[]>([false, false, false, false, false]);
  const [autoChoice, setAutoChoice] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const autoStop = useRef(false);
  const autoRunning = useRef(false);
  const balanceRef = useRef<number>(ctx.me?.wallet?.chips ?? 0);
  useEffect(() => { if (!autoRunning.current) balanceRef.current = ctx.me?.wallet?.chips ?? balanceRef.current; }, [ctx.me]);
  useEffect(() => () => { autoStop.current = true; }, []); // автоспин не живёт после ухода с экрана

  const showSpin = async (spin: any) => {
    const pool = machine.symbols.map((s: any) => s.id);
    const cols = spin.reels.map((sym: string) => [
      pool[Math.floor(Math.random() * pool.length)] ?? 'cherry', sym,
      pool[Math.floor(Math.random() * pool.length)] ?? 'bell',
    ]);
    setWinReels([false, false, false, false, false]);
    setReels(cols);
    setSpinning(true);
    await wait(3900);
    setSpinning(false);
    if (spin.winSymbol) setWinReels(spin.reels.map((s: string) => s === spin.winSymbol));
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
    </GameShell>
  );
}

// ============================ PLINKO: НЕПРЕРЫВНЫЙ ЗАПУСК ============================

interface MBall {
  id: number; x: number; y: number; vx: number; vy: number; rot: number;
  path: number[]; row: number; bin: number; bet: number;
  done: boolean; doneAt: number; result: any; hue: number;
  /** 5.0: шар уже падает, а серверный результат ещё не пришёл */
  pending: boolean;
}
const PLINKO_MAX_BALLS = 25;

export function PlinkoMulti({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(50);
  const [risk, setRisk] = useState<'low' | 'med' | 'high'>('med');
  const [rows, setRows] = useState(12);
  const [count, setCount] = useState(1);
  const [active, setActive] = useState(0);
  const [lastResult, setLastResult] = useState<any>(null);
  const [session, setSession] = useState({ launched: 0, wagered: 0, returned: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const ballsRef = useRef<MBall[]>([]);
  const tempIdRef = useRef(-1); // временные id оптимистичных шариков
  const pegGlowRef = useRef<Map<string, number>>(new Map());
  const landedRef = useRef<{ bin: number; until: number } | null>(null);
  const refreshTimer = useRef(0);
  const lastPegSound = useRef(0);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const tables = (ctx.config.plinkoTables ?? {}) as Record<string, Record<string, number[]>>;
  const table = tables[String(rows)]?.[risk] ?? [];
  const tableRef = useRef(table);
  tableRef.current = table;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  // Баланс обновляем СРАЗУ по ответу сервера (и при приземлении), без
  // искусственной задержки 600 мс — иначе шапка отстаёт от результата.
  const scheduleRefresh = () => {
    window.clearTimeout(refreshTimer.current);
    void ctxRef.current.refresh();
  };

  useEffect(() => {
    let alive = true;
    let last = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      if (!alive) return;
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const canvas = canvasRef.current, wrap = wrapRef.current;
      const rows = rowsRef.current, table = tableRef.current;
      if (canvas && wrap) {
        const w = wrap.clientWidth;
        const spacingX = w / (rows + 2);
        const topY = 34;
        const spacingY = Math.min(30, 400 / rows);
        const boardH = topY + rows * spacingY + 46;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(boardH * dpr)) {
          canvas.width = w * dpr; canvas.height = boardH * dpr; canvas.style.height = boardH + 'px';
        }
        const c = canvas.getContext('2d')!;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, boardH);
        const pegX = (r: number, i: number) => w / 2 + (i - r / 2) * spacingX;
        const pegY = (r: number) => topY + r * spacingY;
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
        const binY = topY + rows * spacingY + 8;
        const landedBin = landedRef.current && now < landedRef.current.until ? landedRef.current.bin : null;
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
        const gravity = 620;
        for (const ball of ballsRef.current) {
          if (ball.done) continue;
          ball.vy = Math.min(ball.vy + gravity * dt, 260);
          ball.x += ball.vx * dt;
          ball.y += ball.vy * dt;
          ball.rot += ball.vx * dt * 0.06;
          const targetRowY = pegY(ball.row);
          if (!ball.pending && ball.path.length && ball.y >= targetRowY - 6 && ball.row < rows) {
            const rights = ball.path.slice(0, ball.row + 1).reduce((a, b) => a + b, 0);
            const nextX = w / 2 + (rights - (ball.row + 1) / 2) * spacingX
              + (ball.path[ball.row] === 1 ? spacingX / 2 : -spacingX / 2) * 0.4;
            ball.vx += (nextX - ball.x) * 3.2 * dt * 8;
            ball.vx *= 0.92;
          }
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
                  // пока результат не пришёл — временная траектория по знаку vx
                  const dir = ball.path[r] !== undefined ? (ball.path[r] === 1 ? 1 : -1) : (ball.vx >= 0 ? 1 : -1);
                  ball.vx += dir * 26;
                  pegGlowRef.current.set(`${r}:${i}`, now);
                  if (now - lastPegSound.current > 45) { // не перегружаем звук при 25 шариках
                    lastPegSound.current = now;
                    audio.plinkoPeg(r / rows);
                  }
                  if (ball.row <= r) ball.row = r + 1;
                }
              }
            }
          }
          if (ball.x < 12) { ball.x = 12; ball.vx = Math.abs(ball.vx) * 0.6; }
          if (ball.x > w - 12) { ball.x = w - 12; ball.vx = -Math.abs(ball.vx) * 0.6; }
          if (ball.pending) {
            // результат ещё не пришёл: шар не приземляется в случайную корзину,
            // а мягко зависает над корзинами до ответа сервера
            if (ball.y >= binY - 18) {
              ball.y = binY - 18 + Math.sin(now / 150 + ball.id) * 3;
              ball.vy = 0;
              ball.vx *= 0.88;
            }
          } else if (ball.y > binY - 110) {
            // результат известен: мягко доводим шар к настоящей корзине
            const binX = w / 2 + (ball.bin - rows / 2) * spacingX;
            ball.vx += (binX - ball.x) * 2.6 * dt * 6;
            ball.vx *= 0.94;
          }
          if (!ball.pending && ball.result && ball.y >= binY - 4) {
            ball.done = true;
            ball.doneAt = now;
            ball.y = binY - 4;
            ball.x = w / 2 + (ball.bin - rows / 2) * spacingX;
            landedRef.current = { bin: ball.bin, until: now + 1400 };
            const r = ball.result;
            setLastResult({ ...r, _k: ball.id });
            setSession(s => ({ ...s, returned: s.returned + (r.payout ?? ball.bet + (r.net ?? 0)) }));
            setActive(a => Math.max(0, a - 1));
            if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); }
            else { audio.lose(); haptic('error'); }
            scheduleRefresh(); // баланс обновится без прыжков страницы
          }
        }
        ballsRef.current = ballsRef.current.filter(b => !b.done || now - b.doneAt < 900);
        for (const ball of ballsRef.current) {
          const fade = ball.done ? Math.max(0, 1 - (now - ball.doneAt) / 900) : 1;
          c.globalAlpha = fade * (ball.pending ? 0.88 : 1);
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
          c.globalAlpha = 1;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); window.clearTimeout(refreshTimer.current); };
  }, []);

  const launch = () => {
    const inFlight = ballsRef.current.filter(b => !b.done).length;
    const allowed = PLINKO_MAX_BALLS - inFlight;
    if (allowed <= 0) { ctx.toast(`Уже ${PLINKO_MAX_BALLS} шариков в игре — подождите секунду`); return; }
    const n = Math.min(count, allowed);
    if (n < count) ctx.toast(`Лимит ${PLINKO_MAX_BALLS} шариков: запущено ${n} из ${count}`);
    audio.click(); haptic('light');
    // 5.0: оптимистичный запуск — все шарики появляются и падают СРАЗУ,
    // без ожидания сервера и без разноса группы. Ответ сервера подставляет
    // настоящий path/bin/result, выплата только серверная.
    const w = wrapRef.current?.clientWidth ?? 340;
    let toasted = false;
    for (let i = 0; i < n; i++) {
      const ball: MBall = {
        id: tempIdRef.current--,
        x: w / 2 + (i - (n - 1) / 2) * 14 + (Math.random() - 0.5) * 6, y: 8,
        vx: (Math.random() - 0.5) * 30, vy: 40, rot: 0, path: [], row: 0,
        bin: Math.floor(rows / 2), bet, done: false, doneAt: 0, result: null,
        hue: [42, 150, 200, 265, 330][Math.floor(Math.random() * 5)] + Math.random() * 24,
        pending: true,
      };
      ballsRef.current.push(ball);
      setActive(a => a + 1);
      api.post('/api/games/plinko', { bet, risk, rows })
        .then((r: any) => {
          ball.path = r.result.path;
          ball.bin = r.result.bin;
          ball.result = r;
          ball.pending = false;
          setSession(s => ({ ...s, launched: s.launched + 1, wagered: s.wagered + bet }));
          void ctxRef.current.refresh(); // баланс сразу по ответу сервера
        })
        .catch((e: any) => {
          // запрос упал: шар убираем без результата, выплату не выдумываем
          ballsRef.current = ballsRef.current.filter(b => b !== ball);
          setActive(a => Math.max(0, a - 1));
          if (!toasted) { toasted = true; ctx.toast(e.message || 'Не удалось запустить шарик'); haptic('error'); }
        });
    }
  };

  const locked = active > 0;
  return (
    <GameShell ctx={ctx} title="Плинко" rtp={96.5}>
      <div className="cat-row">
        {([['low', 'Низкий риск'], ['med', 'Средний'], ['high', 'Высокий']] as const).map(([id, name]) => (
          <button key={id} className={`cat-chip ${risk === id ? 'active' : ''}`} disabled={locked}
            onClick={() => setRisk(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        <span className="muted" style={{ alignSelf: 'center' }}>Рядов:</span>
        {[8, 10, 12, 14, 16].map(r => (
          <button key={r} className={`cat-chip ${rows === r ? 'active' : ''}`} disabled={locked}
            onClick={() => setRows(r)}>{r}</button>
        ))}
        {locked && <span className="muted" style={{ alignSelf: 'center' }}>шариков в игре: {active}</span>}
      </div>
      <div className="card" style={{ marginTop: 8, padding: 8 }} ref={wrapRef}>
        <canvas ref={canvasRef} style={{ width: '100%', display: 'block' }} />
      </div>
      <div className="muted" style={{ textAlign: 'center', minHeight: 18 }}>
        {session.launched > 0
          ? `Запущено ${session.launched} · поставлено ${fmt(session.wagered)} · вернулось ${fmt(session.returned)}`
          : 'Жмите «Играть» сколько угодно — шарики падают одновременно, ждать не нужно.'}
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
            {[1, 2, 3, 4, 5].map(n => (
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
  const [bet, setBet] = useState(100);
  const [betType, setBetType] = useState<DiceBetType>('exact');
  const [exact, setExact] = useState(6);
  const [parity, setParity] = useState<'even' | 'odd'>('even');
  const [range, setRange] = useState<'low' | 'high'>('high');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<number[]>([]);
  const cubeRef = useRef<HTMLDivElement>(null);
  const liftRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const anglesRef = useRef<[number, number, number]>([0, 0, 0]);
  const rafRef = useRef(0);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  const value = betType === 'exact' ? exact : betType === 'parity' ? parity : range;
  const mult = betType === 'exact' ? 5.7 : 1.94;

  const animateRoll = (roll: number) => new Promise<void>(resolve => {
    const base = DICE_TOP[roll] ?? [0, 0, 0];
    const start = anglesRef.current;
    // целевые углы ≡ базовой ориентации (mod 360) на каждой оси: траектория
    // вращения сама приводит нужную грань наверх, без подгонки в конце
    const target = base.map((b, i) => {
      const dir = Math.random() < 0.5 ? -1 : 1;
      const turns = 2 + Math.floor(Math.random() * 3); // 2–4 оборота на ось
      const want = start[i] + dir * turns * 360;
      return b + Math.round((want - b) / 360) * 360;
    }) as [number, number, number];
    const driftX = (Math.random() - 0.5) * 70;
    const DUR = 2300;
    const impacts = [0.46, 0.68, 0.84]; // доли времени: удары о сукно
    let impactIdx = 0;
    const t0 = performance.now();
    sfx('diceRoll');
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / DUR);
      // высота: подлёт, падение, два затухающих отскока
      let h = 0;
      if (t < impacts[0]) { const s = t / impacts[0]; h = 112 * 4 * s * (1 - s); }
      else if (t < impacts[1]) { const s = (t - impacts[0]) / (impacts[1] - impacts[0]); h = 52 * 4 * s * (1 - s); }
      else if (t < impacts[2]) { const s = (t - impacts[1]) / (impacts[2] - impacts[1]); h = 18 * 4 * s * (1 - s); }
      while (impactIdx < impacts.length && t >= impacts[impactIdx]) {
        sfx('diceBounce', [1, 0.55, 0.3][impactIdx]);
        if (impactIdx === 0) vibrate(18);
        impactIdx++;
      }
      // вращение: быстро в воздухе, затухает к остановке
      const p = 1 - Math.pow(1 - t, 2.4);
      let [ax, ay, az] = start.map((s, i) => s + (target[i] - s) * p);
      if (t > impacts[2]) { // лёгкое покачивание после последнего отскока, сходится в 0
        const s = (t - impacts[2]) / (1 - impacts[2]);
        const wob = Math.sin(s * Math.PI * 3) * (1 - s) * 7;
        ax += wob; az += wob * 0.6;
      }
      if (cubeRef.current) cubeRef.current.style.transform = `rotateX(${ax}deg) rotateY(${ay}deg) rotateZ(${az}deg)`;
      if (liftRef.current) liftRef.current.style.transform = `translate(${driftX * p}px, ${-h}px)`;
      if (shadowRef.current) {
        const k = Math.min(1, h / 112);
        shadowRef.current.style.transform = `translateX(${driftX * p}px) scale(${1 - k * 0.45})`;
        shadowRef.current.style.opacity = String(0.55 - k * 0.32);
        shadowRef.current.style.filter = `blur(${4 + k * 13}px)`;
      }
      if (t < 1) { rafRef.current = requestAnimationFrame(frame); return; }
      anglesRef.current = target;
      if (cubeRef.current) cubeRef.current.style.transform =
        `rotateX(${target[0]}deg) rotateY(${target[1]}deg) rotateZ(${target[2]}deg)`;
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
          {/* 2D-подложка: если 3D-куб не отрисовался (flattening в Telegram Web),
              кость с результатом всё равно видна. Во время броска скрыта. */}
          <div className="mech-die-flat" style={{ opacity: busy ? 0 : 1 }} aria-hidden={busy}>
            <div className="mech-die-pips">
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className={PIPS[result?.roll ?? 5].includes(i) ? 'mech-pip on' : 'mech-pip'} />
              ))}
            </div>
          </div>
          <div className="mech-dice-cam">
          <div className="mech-dice-lift" ref={liftRef}>
            <div className="mech-die" ref={cubeRef}>
              <DiceFace value={1} transform="rotateX(90deg) translateZ(55px)" />
              <DiceFace value={6} transform="rotateX(-90deg) translateZ(55px)" />
              <DiceFace value={2} transform="translateZ(55px)" />
              <DiceFace value={5} transform="rotateY(180deg) translateZ(55px)" />
              <DiceFace value={3} transform="rotateY(90deg) translateZ(55px)" />
              <DiceFace value={4} transform="rotateY(-90deg) translateZ(55px)" />
            </div>
          </div>
          </div>
          <div className="mech-dice-shadow" ref={shadowRef} />
        </div>
        <div className="mech-dice-result" aria-live="polite">
          {busy ? 'Кость в воздухе…' : result ? `Выпало число ${result.roll}` : 'Сделайте ставку и бросьте кость'}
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
        {busy ? 'Кость летит…' : `Бросить кость · ${fmt(bet)}`}
      </button>
    </GameShell>
  );
}

// ============================ МОНЕТА: ПОДБРОС, ОТСКОКИ, РЕБРО ============================

export function CoinFlip({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useState(100);
  const [side, setSide] = useState<'heads' | 'tails'>('heads');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'air' | 'edge' | 'done'>('idle');
  const [result, setResult] = useState<any>(null);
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
    setBusy(true); setResult(null);
    try {
      const r = await api.post('/api/games/coin', { bet, side });
      await animateFlip(r.result.result);
      setResult({ ...r, _k: Date.now() });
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
          {/* 2D-подложка монеты на случай, если 3D не отрисовался в Telegram Web */}
          <div className="mech-coin-flat" style={{ opacity: phase === 'air' || phase === 'edge' ? 0 : 1 }} aria-hidden={phase === 'air' || phase === 'edge'}>
            <GoldCoin side={landed ?? side} size={150} />
          </div>
          <div className="mech-coin-lift" ref={liftRef}>
            <div className="mech-coin" ref={coinRef}>
              <div className="mech-coin-face"><GoldCoin side="heads" size={150} /></div>
              <div className="mech-coin-face mech-coin-back"><GoldCoin side="tails" size={150} /></div>
            </div>
          </div>
          <div className="mech-coin-shadow" ref={shadowRef} />
        </div>
        <div className="mech-dice-result" aria-live="polite">
          {phase === 'air' ? 'Монета в воздухе…'
            : phase === 'edge' ? 'Крутится на ребре…'
            : landed ? (landed === 'heads' ? 'Орёл!' : 'Решка!')
            : 'Выберите сторону · выплата ×1.94'}
        </div>
      </div>
      <div className="btn-row" style={{ marginTop: 12 }}>
        <button className={`btn ${side === 'heads' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setSide('heads')}>🦅 Орёл</button>
        <button className={`btn ${side === 'tails' ? 'btn-gold' : 'btn-ghost'}`} disabled={busy} onClick={() => setSide('tails')}>👑 Решка</button>
      </div>
      <Banner data={result} />
      <BetBox bet={bet} setBet={setBet} disabled={busy} />
      <button className="btn btn-gold" disabled={busy} onClick={() => void flip()}>
        {busy ? 'Монета летит…' : `Подбросить · ${fmt(bet)}`}
      </button>
    </GameShell>
  );
}
