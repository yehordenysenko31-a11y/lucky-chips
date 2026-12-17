import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';

export interface Ctx { me: any; config: any; refresh: () => Promise<void>; toast: (m: string) => void; back: () => void }

export function useBet(initial = 100) { return useState(initial); }

export function BetBox({ bet, setBet, disabled }: { bet: number; setBet: (n: number) => void; disabled?: boolean }) {
  return (
    <div>
      <div className="betbox">
        <button className="btn btn-ghost" style={{ width: 64, padding: 10 }} disabled={disabled} onClick={() => setBet(Math.max(10, Math.floor(bet / 2)))}>½</button>
        <input type="number" value={bet} disabled={disabled} min={10} onChange={e => setBet(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
        <button className="btn btn-ghost" style={{ width: 64, padding: 10 }} disabled={disabled} onClick={() => setBet(bet * 2)}>×2</button>
      </div>
      <div className="chips-row">
        {[[10, '#2e7dd1'], [50, '#1f9d63'], [100, '#c62f35'], [500, '#7c3aed'], [1000, '#b8860b']].map(([v, c]) => (
          <button key={v} className="chip-btn" style={{ background: c as string }} disabled={disabled}
            onClick={() => { audio.chip(); haptic(); setBet(Number(v)); }}>{v}</button>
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
      <motion.div key={data.roundId + ':' + data.net} className={`result-banner ${win ? 'win' : push ? '' : 'lose'}`}
        initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3 }}>
        {win ? `🎉 Выигрыш +${fmt(data.net)} фишек` : push ? 'Возврат ставки' : `Проигрыш ${fmt(data.net)} фишек`}
        {data.leveledUp && <div style={{ color: '#ffd700', fontSize: 15 }}>⭐ Новый уровень {data.level}! +{data.levelUpPearls} 💎</div>}
      </motion.div>
    </AnimatePresence>
  );
}

async function play(ctx: Ctx, fn: () => Promise<any>, setBusy: (b: boolean) => void) {
  setBusy(true);
  try {
    const r = await fn();
    if (r.net !== undefined) {
      if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); }
      else if (r.net < 0) { audio.lose(); haptic('error'); }
    }
    await ctx.refresh();
    return r;
  } catch (e: any) { ctx.toast(e.message); haptic('error'); return null; }
  finally { setBusy(false); }
}

function GameShell({ ctx, title, rtp, children }: { ctx: Ctx; title: string; rtp: number; children: React.ReactNode }) {
  return (
    <div>
      <button className="back-btn" onClick={ctx.back}>‹ Все игры</button>
      <h1>{title}</h1>
      <div className="muted">RTP ≈ {rtp}% · виртуальные фишки · против казино</div>
      {children}
    </div>
  );
}

// ---------------- Blackjack ----------------
export function Blackjack({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useBet(100);
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const start = async () => { audio.card(); const r = await play(ctx, () => api.post('/api/games/blackjack/start', { bet }), setBusy); if (r) setState(r); };
  const act = async (action: string) => {
    audio.card(); haptic();
    const r = await play(ctx, () => api.post('/api/games/blackjack/action', { roundId: state.roundId, action }), setBusy);
    if (r) setState(r);
  };
  const CardView = ({ c, i }: any) => (
    <motion.div className={`playing-card ${['♥', '♦'].includes(c.suit) ? 'red' : ''} ${c.rank === '?' ? 'hidden-card' : ''}`}
      initial={{ rotateY: 90, y: -14, opacity: 0 }} animate={{ rotateY: 0, y: 0, opacity: 1 }} transition={{ duration: 0.35, delay: i * 0.07 }}>
      <span>{c.rank}{c.suit}</span><span style={{ alignSelf: 'flex-end', transform: 'rotate(180deg)' }}>{c.rank}{c.suit}</span>
    </motion.div>
  );
  return (
    <GameShell ctx={ctx} title="🃏 Блэкджек" rtp={97}>
      <div className="card" style={{ marginTop: 12, background: 'linear-gradient(180deg,rgba(14,77,46,.5),rgba(255,255,255,.03))' }}>
        <div className="hand-label">Дилер {state ? `· ${state.dealerTotal}` : ''}</div>
        <div className="hand-row">{state ? state.dealer.map((c: any, i: number) => <CardView key={i} c={c} i={i} />) : <span className="muted">Сделайте ставку</span>}</div>
        {state?.hands.map((h: any, hi: number) => (
          <div key={hi} style={{ opacity: state.finished || hi === state.activeHand ? 1 : 0.55 }}>
            <div className="hand-label">Ваша рука{state.hands.length > 1 ? ` ${hi + 1}` : ''} · {h.total}{h.soft ? ' (мягкая)' : ''} · ставка {fmt(h.bet)}
              {state.handResults?.[hi] && ` · ${{ blackjack: 'БЛЭКДЖЕК 3:2!', win: 'выигрыш', lose: 'проигрыш', push: 'ничья', bust: 'перебор' }[state.handResults[hi].outcome as string]}`}</div>
            <div className="hand-row">{h.cards.map((c: any, i: number) => <CardView key={i} c={c} i={i} />)}</div>
          </div>
        ))}
        <Banner data={state?.finished ? state : null} />
        {!state || state.finished ? (
          <><BetBox bet={bet} setBet={setBet} disabled={busy} />
            <button className="btn btn-gold" disabled={busy} onClick={start}>Раздать</button></>
        ) : (
          <div className="btn-row" style={{ flexWrap: 'wrap' }}>
            <button className="btn btn-emerald" disabled={busy} onClick={() => act('hit')}>Ещё</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => act('stand')}>Хватит</button>
            <button className="btn btn-ghost" disabled={busy || !state.canDouble} onClick={() => act('double')}>Удвоить</button>
            <button className="btn btn-ghost" disabled={busy || !state.canSplit} onClick={() => act('split')}>Сплит</button>
          </div>
        )}
        <div className="muted" style={{ marginTop: 10 }}>6 колод · блэкджек платит 3:2 · дилер стоит на 17 · удвоение и сплит доступны</div>
      </div>
    </GameShell>
  );
}

// ---------------- Roulette ----------------
const WHEEL = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const REDS = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const colorOf = (n: number) => n === 0 ? '#1f9d63' : REDS.has(n) ? '#c62f35' : '#23232e';
export function Roulette({ ctx }: { ctx: Ctx }) {
  const [chip, setChip] = useState(50);
  const [bets, setBets] = useState<Record<string, number>>({});
  const [rotation, setRotation] = useState(0);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const total = Object.values(bets).reduce((a, b) => a + b, 0);
  const add = (key: string) => { audio.chip(); haptic(); setBets(b => ({ ...b, [key]: (b[key] ?? 0) + chip })); };
  const spin = async () => {
    const list = Object.entries(bets).map(([key, amount]) => {
      const [type, value] = key.split(':');
      return { type, amount, ...(value !== undefined ? { value: Number(value) } : {}) };
    });
    setBusy(true);
    try {
      const r = await api.post('/api/games/roulette', { bets: list });
      const idx = WHEEL.indexOf(r.result.spin);
      const seg = 360 / 37;
      setRotation(prev => prev + 360 * 5 + ((360 - idx * seg - prev) % 360 + 360) % 360);
      let ticks = 0;
      const tickTimer = setInterval(() => { audio.rouletteTick(); if (++ticks > 22) clearInterval(tickTimer); }, 140);
      setTimeout(async () => {
        audio.ballStop(); setResult(r); setBusy(false);
        if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); } else if (r.net < 0) { audio.lose(); haptic('error'); }
        await ctx.refresh();
      }, 3300);
    } catch (e: any) { ctx.toast(e.message); setBusy(false); }
  };
  const gradient = `conic-gradient(${WHEEL.map((n, i) => `${colorOf(n)} ${i * 360 / 37}deg ${(i + 1) * 360 / 37}deg`).join(',')})`;
  const tag = (key: string) => bets[key] ? <span className="bet-tag">{fmt(bets[key])}</span> : null;
  return (
    <GameShell ctx={ctx} title="🎡 Рулетка" rtp={97.3}>
      <div className="roulette-wheel" style={{ background: gradient, transform: `rotate(${rotation}deg)` }}>
        <div className="roulette-center" style={{ transform: `rotate(${-rotation}deg)`, transition: 'transform 3.2s cubic-bezier(.12,.8,.16,1)' }}>
          {result && !busy ? result.result.spin : '🎡'}
        </div>
      </div>
      {result && (
        <div className="history-dots">{result.result.history.map((n: number, i: number) =>
          <span key={i} style={{ background: colorOf(n) }}>{n}</span>)}</div>
      )}
      <Banner data={busy ? null : result} />
      <div className="chips-row">
        {[[10, '#2e7dd1'], [50, '#1f9d63'], [100, '#c62f35'], [500, '#7c3aed']].map(([v, c]) => (
          <button key={v} className="chip-btn" style={{ background: c as string, outline: chip === v ? '3px solid #ffd700' : 'none' }}
            onClick={() => setChip(Number(v))}>{v}</button>
        ))}
      </div>
      <div className="outside-grid">
        {[['red', '🔴 Красное ×2'], ['black', '⚫ Чёрное ×2'], ['even', 'Чёт ×2'], ['odd', 'Нечет ×2'], ['low', '1–18 ×2'], ['high', '19–36 ×2'],
          ['dozen:1', '1-я дюжина ×3'], ['dozen:2', '2-я дюжина ×3'], ['dozen:3', '3-я дюжина ×3']].map(([k, label]) => (
          <button key={k} className="outside-btn" disabled={busy} onClick={() => add(k)}>{label}{tag(k)}</button>
        ))}
      </div>
      <div className="num-grid">
        {Array.from({ length: 37 }, (_, n) => (
          <button key={n} className="num-cell" style={{ background: colorOf(n) }} disabled={busy} onClick={() => add(`straight:${n}`)}>
            {n}{tag(`straight:${n}`)}
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn btn-ghost" disabled={busy || total === 0} onClick={() => setBets({})}>Сбросить</button>
        <button className="btn btn-gold" disabled={busy || total < 10} onClick={spin}>Крутить · {fmt(total)}</button>
      </div>
      <div className="muted" style={{ marginTop: 8 }}>Европейская рулетка, одно зеро. Точное число платит ×36.</div>
    </GameShell>
  );
}

// ---------------- Slots ----------------
export function Slots({ ctx }: { ctx: Ctx }) {
  const machines = ctx.config.slotMachines;
  const [machineId, setMachineId] = useState(machines[0].id);
  const machine = machines.find((m: any) => m.id === machineId);
  const [bet, setBet] = useBet(50);
  const [reels, setReels] = useState<string[]>(['🍒', '🔔', '⭐', '💎', '🍋']);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [fsInfo, setFsInfo] = useState('');
  const iconOf = (id: string) => id === 'scatter' ? machine.scatter.icon : machine.symbols.find((s: any) => s.id === id)?.icon ?? '❓';
  const spin = async () => {
    setBusy(true); setResult(null); setFsInfo('');
    const icons = [...machine.symbols.map((s: any) => s.icon), machine.scatter.icon];
    const iv = setInterval(() => setReels(Array.from({ length: 5 }, () => icons[Math.floor(Math.random() * icons.length)])), 90);
    try {
      const r = await api.post('/api/games/slots', { bet, machineId });
      await new Promise(res => setTimeout(res, 900));
      clearInterval(iv);
      setReels(r.result.spin.reels.map(iconOf));
      audio.chip();
      if (r.result.freeSpins.length) {
        setFsInfo(`🎁 Бонус: ${r.result.freeSpins.length} фриспинов!`);
        for (let i = 0; i < r.result.freeSpins.length; i++) {
          await new Promise(res => setTimeout(res, 650));
          setReels(r.result.freeSpins[i].reels.map(iconOf));
          setFsInfo(`🎁 Фриспин ${i + 1}/${r.result.freeSpins.length}${r.result.freeSpins[i].multiplier ? ` · ×${r.result.freeSpins[i].multiplier}` : ''}`);
          audio.safe();
        }
      }
      setResult(r);
      if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); } else if (r.net < 0) { audio.lose(); haptic('error'); }
      await ctx.refresh();
    } catch (e: any) { clearInterval(iv); ctx.toast(e.message); }
    setBusy(false);
  };
  return (
    <GameShell ctx={ctx} title="🎰 Слоты" rtp={96.8}>
      <div className="cat-row">
        {machines.map((m: any) => (
          <button key={m.id} className={`cat-chip ${machineId === m.id ? 'active' : ''}`} disabled={busy}
            onClick={() => { setMachineId(m.id); setResult(null); }}>{m.theme === 'gold' ? '👑' : '🌙'} {m.name}</button>
        ))}
      </div>
      <div className="card" style={{ background: machine.theme === 'gold' ? 'linear-gradient(180deg,rgba(212,175,55,.14),rgba(255,255,255,.02))' : 'linear-gradient(180deg,rgba(46,230,168,.13),rgba(255,255,255,.02))' }}>
        <div className="reels">
          {reels.map((r, i) => <div key={i} className={`reel ${result?.result.spin.winSymbol && iconOf(result.result.spin.winSymbol) === r ? 'win' : ''}`}>{r}</div>)}
        </div>
        {fsInfo && <div className="result-banner" style={{ color: '#ffd700' }}>{fsInfo}</div>}
        <Banner data={result} />
        <BetBox bet={bet} setBet={setBet} disabled={busy} />
        <button className="btn btn-gold" disabled={busy} onClick={spin}>{busy ? 'Крутится…' : 'Крутить'}</button>
        <h3>Выплаты (3 / 4 / 5 одинаковых)</h3>
        <div className="muted" style={{ lineHeight: 1.9 }}>
          {machine.symbols.map((s: any) => <div key={s.id}>{s.icon} ×{s.pays[0]} / ×{s.pays[1]} / ×{s.pays[2]}</div>)}
          <div>{machine.scatter.icon} 3+ скаттера — {machine.freeSpins} фриспинов + ×{machine.scatter.pays[0]}</div>
        </div>
      </div>
    </GameShell>
  );
}

// ---------------- Mines ----------------
export function Mines({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useBet(100);
  const [mines, setMines] = useState(3);
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const start = async () => { const r = await play(ctx, () => api.post('/api/games/mines/start', { bet, mines }), setBusy); if (r) setState(r); };
  const reveal = async (cell: number) => {
    const r = await play(ctx, () => api.post('/api/games/mines/reveal', { roundId: state.roundId, cell }), setBusy);
    if (r) { setState(r); if (r.explodedCell !== undefined) audio.mine(); else if (!r.finished) audio.safe(); }
  };
  const cashout = async () => { const r = await play(ctx, () => api.post('/api/games/mines/cashout', { roundId: state.roundId }), setBusy); if (r) setState(r); };
  const active = state && !state.finished;
  return (
    <GameShell ctx={ctx} title="💣 Мины" rtp={97}>
      <div className="card" style={{ marginTop: 12 }}>
        {state && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
            <span>Множитель ×{state.multiplier}</span>
            <span style={{ color: '#2ee6a8' }}>{active && state.nextMultiplier ? `след. ×${state.nextMultiplier}` : ''}</span>
            <span>{fmt(Math.floor(state.bet * state.multiplier))} 🪙</span>
          </div>
        )}
        <div className="mines-grid">
          {Array.from({ length: 25 }, (_, i) => {
            const revealed = state?.revealed.includes(i);
            const isMine = state?.finished && state.minePositions?.includes(i);
            const boom = state?.explodedCell === i;
            return (
              <button key={i} className={`mine-cell ${revealed ? 'safe' : ''} ${boom ? 'boom' : isMine ? 'mine-shown' : ''}`}
                disabled={!active || busy || revealed} onClick={() => reveal(i)}>
                {boom || isMine ? '💣' : revealed ? '💎' : ''}
              </button>
            );
          })}
        </div>
        <Banner data={state?.finished ? state : null} />
        {!active ? (
          <>
            <div className="setting-row"><label>Мин на поле: <b>{mines}</b></label></div>
            <input type="range" min={1} max={24} value={mines} onChange={e => setMines(Number(e.target.value))} />
            <BetBox bet={bet} setBet={setBet} disabled={busy} />
            <button className="btn btn-gold" disabled={busy} onClick={start}>Играть</button>
          </>
        ) : (
          <button className="btn btn-emerald" disabled={busy || state.revealed.length === 0} onClick={cashout}>
            Забрать {fmt(Math.floor(state.bet * state.multiplier))} фишек
          </button>
        )}
        {state && <div className="fair-box" style={{ marginTop: 12 }}>
          Provably fair · hash: {state.serverSeedHash?.slice(0, 24)}… · client seed: {state.clientSeed} · nonce: {state.nonce}
          {state.finished && <><br />server seed: {state.serverSeed}</>}
        </div>}
      </div>
    </GameShell>
  );
}

// ---------------- Crash ----------------
export function Crash({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useBet(100);
  const [auto, setAuto] = useState('');
  const [state, setState] = useState<any>(null);
  const [mult, setMult] = useState(1);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const active = state && !state.finished;

  useEffect(() => {
    if (!active) return;
    let raf: number; let lastPoll = 0;
    const loop = async () => {
      const elapsed = Date.now() - state.startedAt;
      const m = Math.floor(Math.exp(0.12 * elapsed / 1000) * 100) / 100;
      setMult(m);
      draw(m);
      if (Date.now() - lastPoll > 450) {
        lastPoll = Date.now();
        try {
          const s = await api.get(`/api/games/crash/state?roundId=${state.roundId}`);
          if (s.finished) {
            const full = { ...state, ...s, finished: true, net: (s.payout ?? 0) - state.bet };
            setState(full);
            if (s.cashedAt) { audio.win(false); haptic('success'); } else { audio.crashBoom(); haptic('error'); }
            await ctx.refresh();
            return;
          }
        } catch { /* keep flying */ }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, state?.roundId]);

  const draw = (m: number) => {
    const cv = canvasRef.current; if (!cv) return;
    const g = cv.getContext('2d'); if (!g) return;
    const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.07)';
    for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(0, H * i / 5); g.lineTo(W, H * i / 5); g.stroke(); }
    const t = Math.min(1, Math.log(Math.max(1, m)) / Math.log(6));
    g.beginPath();
    for (let x = 0; x <= W * (0.08 + t * 0.82); x += 4) {
      const p = x / W;
      const y = H - 18 - Math.pow(p, 2.2) * (H - 60) * Math.min(1, t * 1.6);
      x === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.strokeStyle = '#ffd700'; g.lineWidth = 3; g.shadowColor = 'rgba(255,215,0,.7)'; g.shadowBlur = 12; g.stroke();
    const px = W * (0.08 + t * 0.82), py = H - 18 - Math.pow(px / W, 2.2) * (H - 60) * Math.min(1, t * 1.6);
    g.shadowBlur = 0; g.font = '30px serif'; g.fillText('✈️', px - 8, py - 6);
  };

  const start = async () => {
    const r = await play(ctx, () => api.post('/api/games/crash/start', { bet, autoCashout: auto ? Number(auto) : undefined }), setBusy);
    if (r) { setState(r); setMult(1); audio.plane(); }
  };
  const cashout = async () => {
    const r = await play(ctx, () => api.post('/api/games/crash/cashout', { roundId: state.roundId }), setBusy);
    if (r) { setState({ ...state, ...r }); if (!r.cashedAt) audio.crashBoom(); }
  };
  return (
    <GameShell ctx={ctx} title="✈️ Краш" rtp={97}>
      <div className="crash-stage">
        <canvas ref={canvasRef} width={440} height={230} style={{ width: '100%', height: '100%' }} />
        <div className={`crash-mult ${state?.finished && !state.cashedAt ? 'crashed' : ''}`}>
          {state?.finished ? (state.cashedAt ? `×${state.cashedAt}` : `💥 ×${state.crashPoint}`) : active ? `×${mult.toFixed(2)}` : '✈️'}
        </div>
      </div>
      <Banner data={state?.finished ? state : null} />
      {!active ? (
        <>
          <BetBox bet={bet} setBet={setBet} disabled={busy} />
          <div className="betbox">
            <span className="muted" style={{ flex: 'none' }}>Авто-вывод ×</span>
            <input type="number" step="0.1" min="1.01" placeholder="необязательно" value={auto} onChange={e => setAuto(e.target.value)} />
          </div>
          <button className="btn btn-gold" disabled={busy} onClick={start}>Взлёт</button>
        </>
      ) : (
        <button className="btn btn-emerald" disabled={busy} onClick={cashout}>
          Забрать {fmt(Math.floor(state.bet * mult))} фишек (×{mult.toFixed(2)})
        </button>
      )}
      {state?.bots && (
        <div className="bots-list">
          <div className="muted" style={{ background: 'none', padding: 0 }}>Другие участники — симулированные боты, не настоящие игроки:</div>
          {state.bots.map((b: any, i: number) => (
            <div key={i}><span>🤖 {b.name}</span><span>{fmt(b.bet)} 🪙</span>
              <span style={{ color: b.cashoutAt ? '#2ee6a8' : '#ff8a8e' }}>
                {state.finished || (active && mult >= (b.cashoutAt ?? Infinity)) ? (b.cashoutAt ? `забрал ×${b.cashoutAt}` : 'сгорел') : 'летит…'}
              </span></div>
          ))}
        </div>
      )}
      {state && <div className="fair-box" style={{ marginTop: 12 }}>
        Provably fair · hash: {state.serverSeedHash?.slice(0, 24)}… · nonce: {state.nonce}
        {state.finished && state.serverSeed && <><br />server seed: {state.serverSeed}</>}
      </div>}
    </GameShell>
  );
}

// ---------------- Dice / Coin / Plinko ----------------
export function Dice({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useBet(100);
  const [target, setTarget] = useState(50);
  const [direction, setDirection] = useState<'under' | 'over'>('under');
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const prob = direction === 'under' ? target : 100 - target;
  const mult = Math.floor((97 / prob) * 100) / 100;
  const roll = async () => {
    audio.chip();
    const r = await play(ctx, () => api.post('/api/games/dice', { bet, target, direction }), setBusy);
    if (r) setResult(r);
  };
  return (
    <GameShell ctx={ctx} title="🎲 Кости" rtp={97}>
      <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
        <motion.div className="dice-face" key={result?.roundId ?? 'x'} initial={{ rotate: -14, scale: 0.8 }} animate={{ rotate: 0, scale: 1 }}>
          {result ? '🎲' : '🎲'}
        </motion.div>
        {result && <div style={{ fontSize: 30, fontWeight: 900, color: result.result.win ? '#2ee6a8' : '#ff8a8e' }}>{result.result.roll.toFixed(2)}</div>}
        <Banner data={result} />
        <div className="btn-row" style={{ margin: '10px 0' }}>
          <button className={`btn ${direction === 'under' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setDirection('under')}>Меньше {target}</button>
          <button className={`btn ${direction === 'over' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setDirection('over')}>Больше {target}</button>
        </div>
        <input type="range" min={2} max={98} value={target} onChange={e => setTarget(Number(e.target.value))} />
        <div style={{ display: 'flex', justifyContent: 'space-between', margin: '10px 0', fontWeight: 700 }}>
          <span>Шанс {prob}%</span><span>Множитель ×{mult}</span><span>Выплата {fmt(Math.floor(bet * mult))}</span>
        </div>
        <BetBox bet={bet} setBet={setBet} disabled={busy} />
        <button className="btn btn-gold" disabled={busy} onClick={roll}>Бросить</button>
      </div>
    </GameShell>
  );
}

export function Coin({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useBet(100);
  const [side, setSide] = useState<'heads' | 'tails'>('heads');
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const flip = async () => {
    setFlipping(true); audio.coinFlip();
    const r = await play(ctx, () => api.post('/api/games/coin', { bet, side }), setBusy);
    setTimeout(() => { setFlipping(false); if (r) setResult(r); }, 650);
  };
  return (
    <GameShell ctx={ctx} title="🪙 Орёл и решка" rtp={97}>
      <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
        <motion.div className="coin" animate={flipping ? { rotateY: [0, 720], y: [0, -46, 0] } : { rotateY: 0, y: 0 }} transition={{ duration: 0.65 }}>
          {result && !flipping ? (result.result.result === 'heads' ? '🦅' : '👑') : '🪙'}
        </motion.div>
        <div className="muted">{result && !flipping ? (result.result.result === 'heads' ? 'Орёл' : 'Решка') : 'Выплата ×1.94'}</div>
        <Banner data={flipping ? null : result} />
        <div className="btn-row" style={{ margin: '10px 0' }}>
          <button className={`btn ${side === 'heads' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setSide('heads')}>🦅 Орёл</button>
          <button className={`btn ${side === 'tails' ? 'btn-gold' : 'btn-ghost'}`} onClick={() => setSide('tails')}>👑 Решка</button>
        </div>
        <BetBox bet={bet} setBet={setBet} disabled={busy} />
        <button className="btn btn-gold" disabled={busy || flipping} onClick={flip}>Подбросить</button>
      </div>
    </GameShell>
  );
}

export function Plinko({ ctx }: { ctx: Ctx }) {
  const [bet, setBet] = useBet(100);
  const [risk, setRisk] = useState('med');
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [ballStep, setBallStep] = useState(-1);
  const [pendingPath, setPendingPath] = useState<number[] | null>(null);
  const table: number[] = ctx.config.plinkoTables[risk];
  const drop = async () => {
    setBusy(true); setResult(null);
    try {
      const r = await api.post('/api/games/plinko', { bet, risk });
      setPendingPath(r.result.path);
      for (let i = 0; i <= 12; i++) { setBallStep(i); audio.plinkoPeg(); await new Promise(res => setTimeout(res, 150)); }
      setResult(r);
      if (r.net > 0) { audio.win(r.net >= r.bet * 5); haptic('success'); } else if (r.net < 0) { audio.lose(); haptic('error'); }
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    setBusy(false);
  };
  const W = 420, rowH = 26;
  const ballPos = (path: number[], step: number) => {
    const taken = path.slice(0, step);
    const rights = taken.reduce((a, b) => a + b, 0);
    return { x: W / 2 + (rights - step / 2) * 30, y: 24 + step * rowH };
  };
  const path = pendingPath ?? result?.result.path ?? null;
  return (
    <GameShell ctx={ctx} title="🔵 Плинко" rtp={96.5}>
      <div className="card" style={{ marginTop: 12 }}>
        <svg viewBox={`0 0 ${W} ${24 + 13 * rowH + 34}`} style={{ width: '100%' }}>
          {Array.from({ length: 12 }, (_, row) =>
            Array.from({ length: row + 1 }, (_, i) => (
              <circle key={`${row}-${i}`} cx={W / 2 + (i - row / 2) * 30} cy={24 + (row + 1) * rowH} r="4" fill="#d4af37" opacity="0.8" />
            )))}
          {path && ballStep >= 0 && (() => { const p = ballPos(path, Math.min(ballStep, 12)); return <circle cx={p.x} cy={p.y} r="10" fill="#ffd700" stroke="#fff" strokeWidth="2" />; })()}
          {table.map((m, i) => (
            <g key={i}>
              <rect x={W / 2 + (i - 6) * 30 - 14} y={24 + 13 * rowH} width="28" height="26" rx="6"
                fill={result && result.result.bin === i ? '#2ee6a8' : m >= 2 ? 'rgba(212,175,55,.5)' : m >= 1 ? 'rgba(46,230,168,.3)' : 'rgba(229,72,77,.3)'} />
              <text x={W / 2 + (i - 6) * 30} y={24 + 13 * rowH + 17} textAnchor="middle" fontSize="10" fontWeight="800" fill="#fff">{m}×</text>
            </g>
          ))}
        </svg>
        <Banner data={result} />
        <div className="cat-row" style={{ justifyContent: 'center' }}>
          {[['low', 'Низкий риск'], ['med', 'Средний'], ['high', 'Высокий']].map(([k, label]) => (
            <button key={k} className={`cat-chip ${risk === k ? 'active' : ''}`} disabled={busy} onClick={() => setRisk(k)}>{label}</button>
          ))}
        </div>
        <BetBox bet={bet} setBet={setBet} disabled={busy} />
        <button className="btn btn-gold" disabled={busy} onClick={drop}>Сбросить шарик</button>
      </div>
    </GameShell>
  );
}
