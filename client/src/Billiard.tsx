import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { GameShell, type Ctx } from './Games';

/**
 * 9.0 Billiard screen. Canvas top-down table (portrait = vertical table),
 * aim line + ghost ball, power pull/slider, spin picker, called pocket,
 * ball-in-hand drag. Server is source of truth: shot response trajectory
 * samples are replayed with rAF interpolation; sounds from events.
 * Defensive reading of state/shot payloads (parallel server work).
 */

const W = 1000, H = 500, R = 11.5;
const POCKETS = [
  { x: 0, y: 0 }, { x: W / 2, y: -6 }, { x: W, y: 0 },
  { x: 0, y: H }, { x: W / 2, y: H + 6 }, { x: W, y: H },
];
const COLORS: Record<number, string> = {
  1: '#f2c230', 2: '#2456c8', 3: '#d42a2a', 4: '#6b2fa0', 5: '#f07d18',
  6: '#1d7a44', 7: '#8a2b2b', 8: '#15161c', 9: '#f2c230', 10: '#2456c8',
  11: '#d42a2a', 12: '#6b2fa0', 13: '#f07d18', 14: '#1d7a44', 15: '#8a2b2b',
};

type Ball = { n: number; x: number; y: number; pocketed?: boolean };

function normBalls(raw: any): Ball[] {
  if (!Array.isArray(raw)) return [];
  const pts = raw.map((b: any) => Array.isArray(b)
    ? { n: Number(b[0]), x: Number(b[1]), y: Number(b[2]), pocketed: false }
    : {
    n: Number(b.n ?? b.number ?? b.id ?? 0),
    x: Number(b.x ?? b.pos?.x ?? 0), y: Number(b.y ?? b.pos?.y ?? 0),
    pocketed: !!(b.pocketed ?? b.inPocket ?? b.out ?? b.onTable === false),
  }).filter(b => Number.isFinite(b.x) && Number.isFinite(b.y));
  if (!pts.length) return pts;
  const maxX = Math.max(...pts.map(b => Math.abs(b.x)));
  const maxY = Math.max(...pts.map(b => Math.abs(b.y)));
  // Server may send fractions 0..1, table units 1000x500, or another scale.
  if (maxX <= 3 && maxY <= 2) pts.forEach(b => { b.x = b.x / 2.54 * W; b.y = b.y / 1.27 * H; });
  else if (maxX <= 1.5 && maxY <= 1.5) pts.forEach(b => { b.x *= W; b.y *= H; });
  else if (maxX > W * 1.3 || maxY > H * 1.3) {
    const sx = W / (maxX || W), sy = H / (maxY || H);
    pts.forEach(b => { b.x *= sx; b.y *= sy; });
  }
  return pts;
}

function normState(r: any) {
  const g = r?.game ?? r?.state ?? r ?? {};
  const players = (g.players ?? []).map((p: any, i: number) => ({
    index: p.index ?? i,
    nickname: p.nickname ?? p.name ?? (p.isBot || p.bot ? 'Бот' : `Игрок ${i + 1}`),
    isBot: !!(p.isBot ?? p.bot), isMe: !!(p.isMe ?? p.me),
    group: p.group ?? null, // 'solid' | 'stripe' | null
    score: p.score ?? p.pocketedCount ?? null,
    rating: p.rating ?? null,
  }));
  const balls = normBalls(g.state?.balls ?? g.balls ?? g.table?.balls);
  const myIndex = g.youAre ?? g.myIndex ?? players.findIndex((p: any) => p.isMe);
  const turn = g.state?.turn ?? g.turn ?? g.currentPlayer ?? null;
  const groups: any[] = g.state?.groups ?? g.groups ?? [null, null];
  const modeNum = g.mode === 9 || g.mode === '9ball' || g.state?.mode === 9 ? 9 : 8;
  const myGroup = myIndex === 0 || myIndex === 1 ? groups[myIndex] : null;
  const groupLeft = myGroup === 'solid'
    ? balls.some(b => b.n >= 1 && b.n <= 7 && !b.pocketed)
    : myGroup === 'stripe'
      ? balls.some(b => b.n >= 9 && b.n <= 15 && !b.pocketed) : true;
  const needsCalledPocket = !!(g.needsCalledPocket ?? g.callPocket) ||
    (modeNum === 8 && !(g.state?.openTable ?? true) && !!myGroup && !groupLeft &&
     balls.some(b => b.n === 8 && !b.pocketed) && turn === myIndex &&
     !(g.finished ?? g.status === 'finished'));
  if (!players.length && (myIndex === 0 || myIndex === 1)) {
    const oppName = g.opponent === 'bot' ? 'Бот' : g.opponent === 'training' ? 'Тренировка' : 'Соперник';
    for (const idx of [0, 1]) players.push({
      index: idx,
      nickname: idx === myIndex ? 'Вы' : oppName,
      isBot: idx !== myIndex && g.opponent === 'bot',
      isMe: idx === myIndex,
      group: groups[idx] ?? null, score: null, rating: null,
    });
  } else {
    players.forEach((pl: any) => { if (!pl.group) pl.group = groups[pl.index] ?? null; });
  }
  return {
    raw: g,
    gameId: g.gameId ?? g.id ?? r?.gameId ?? r?.id,
    code: g.code ?? null,
    status: g.status ?? (g.finished ? 'finished' : 'playing'),
    finished: !!(g.finished ?? g.status === 'finished'),
    mode: modeNum === 9 ? '9ball' : '8ball',
    balls,
    players,
    myIndex,
    turn,
    breakShot: !!(g.state?.breakShot ?? g.breakShot),
    ballInHand: !!(g.state?.ballInHand ?? g.ballInHand ?? g.cueBallInHand),
    needsCalledPocket,
    foul: g.foul ?? g.lastFoul ?? null,
    message: g.state?.lastMessage ?? g.message ?? null,
    winner: g.state?.winner ?? g.winner ?? null,
    net: g.net ?? r?.net ?? null,
    ratingDelta: g.ratingDelta ?? r?.ratingDelta ?? null,
    ratingAfter: g.ratingAfter ?? r?.ratingAfter ?? null,
    shotNumber: g.state?.shotNumber ?? g.shotNumber ?? g.shot ?? 0,
    cloth: g.cloth ?? null,
  };
}

const GOLD = '#d4af37';
const segBtn = (active: boolean): React.CSSProperties => ({
  flex: 1, padding: '8px 4px', minWidth: 0, borderRadius: 12, fontWeight: 800, fontSize: 13.5,
  border: `1px solid ${active ? GOLD : 'var(--border)'}`,
  background: active ? 'rgba(212,175,55,.18)' : 'rgba(255,255,255,.05)',
  color: active ? '#ffd76a' : 'var(--text)',
});
const label: React.CSSProperties = { fontSize: 12.5, fontWeight: 800, letterSpacing: .6, textTransform: 'uppercase', color: 'var(--muted)', margin: '10px 0 6px' };

export function BilliardGame({ ctx }: { ctx: Ctx }) {
  const [screen, setScreen] = useState<'setup' | 'table'>('setup');
  const [mode, setMode] = useState<'8ball' | '9ball'>('8ball');
  const [opponent, setOpponent] = useState<'bot' | 'online' | 'training'>('bot');
  const [difficulty, setDifficulty] = useState('amateur');
  const [bet, setBetState] = useState<number>(() => {
    try { const v = Number(localStorage.getItem('lc-bet-billiard')); return [0,50,100,250,500].includes(v) ? v : 0; } catch { return 0; }
  });
  const setBet = (v: number) => { setBetState(v); try { localStorage.setItem('lc-bet-billiard', String(v)); } catch { /* noop */ } };
  const [isPrivate, setPrivate] = useState(false);
  const [ranked, setRanked] = useState(false);
  const [guides, setGuides] = useState(true);
  const [open, setOpen] = useState<any[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [state, setState] = useState<any>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [busy, setBusy] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [angle, setAngle] = useState(0);
  const [power, setPower] = useState(0.45);
  const [spin, setSpin] = useState({ x: 0, y: 0 });
  const [calledPocket, setCalledPocket] = useState<number | null>(null);
  const [queue, setQueue] = useState<any>(null);
  const [showRules, setShowRules] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 360, h: 480 });
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const landscape = viewport.w > viewport.h;
  const compact = landscape || viewport.h < 720;
  useEffect(() => {
    const on = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);
  const gameIdRef = useRef<any>(null);
  const ballsRef = useRef<Ball[]>([]);
  ballsRef.current = balls;
  const skipAnimRef = useRef(false);
  const dragRef = useRef<{ kind: 'aim' | 'cue' | 'power'; startAngle: number; startPointerAngle: number; startY: number; startPower: number } | null>(null);

  const portrait = box.h > box.w * 1.05;
  const myTurn = state && state.turn === state.myIndex && !state.finished;

  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 40 && h > 40) setBox(prev => (prev.w === w && prev.h === h ? prev : { w, h }));
    });
    ro.observe(el); return () => ro.disconnect();
  }, [screen]);

  const loadOpen = useCallback(() => {
    api.get('/api/billiard/open').then(r => setOpen(r.games ?? r.tables ?? r.open ?? [])).catch(() => {});
  }, []);
  useEffect(() => { if (screen === 'setup') loadOpen(); }, [screen, loadOpen]);

  const applyState = useCallback((r: any) => {
    const s = normState(r);
    if (s.gameId) gameIdRef.current = s.gameId;
    // 10.5.1: App exit-confirm reads lc-billiard-game; clear on finish.
    try {
      if (s.gameId && !s.finished) localStorage.setItem('lc-billiard-game', String(s.gameId));
      else if (s.finished) localStorage.removeItem('lc-billiard-game');
    } catch { /* noop */ }
    setState(s);
    if (s.balls.length) setBalls(s.balls);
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

  // Poll opponent turn / waiting.
  useEffect(() => {
    if (screen !== 'table' || !gameIdRef.current || state?.finished || animating) return;
    if (myTurn && state?.status === 'playing') return;
    const t = window.setInterval(() => {
      api.get(`/api/billiard/state?gameId=${encodeURIComponent(gameIdRef.current)}`)
        .then(r => applyState(r)).catch(() => {});
    }, 1800);
    return () => window.clearInterval(t);
  }, [screen, state?.finished, state?.status, myTurn, animating, applyState]);

  // 10.9 contract audit: queue `game` is the game NAME, always truthy —
  // a match is status 'matched' + gameId, entered via billiard/state.
  // Poll queue/status so waiting ticks matchmaking on the server.
  useEffect(() => {
    if (!queue) return;
    const t = window.setInterval(() => {
      api.get('/api/ranked/queue/status').then(async r => {
        if (r.status === 'matched' && r.gameId) {
          const st = await api.get(`/api/billiard/state?gameId=${encodeURIComponent(r.gameId)}`);
          applyState(st); setQueue(null);
        } else setQueue(r);
      }).catch(() => {});
    }, 2000);
    return () => window.clearInterval(t);
  }, [queue, applyState]);

  const create = () => {
    audio.click();
    if (ranked) {
      call(async () => {
        const r = await api.post('/api/ranked/queue', { game: mode === '9ball' ? 'billiard9' : 'billiard8', mode });
        if (r.status === 'matched' && r.gameId)
          return api.get(`/api/billiard/state?gameId=${encodeURIComponent(r.gameId)}`);
        setQueue(r.status ? r : { status: 'searching' });
        return null;
      });
      return;
    }
    call(() => api.post('/api/billiard/create', {
      mode: mode === '9ball' ? 9 : 8, opponent, difficulty, bet: opponent === 'training' ? 0 : bet,
      private: isPrivate, ranked: false,
    }));
  };

  /* ---------- geometry: table <-> canvas ---------- */
  const geom = useMemo(() => {
    const rail = Math.max(20, box.w * 0.055);
    const availW = box.w - rail * 2, availH = box.h - rail * 2;
    // portrait: table rotated 90deg (length vertical)
    const scale = portrait ? Math.min(availW / H, availH / W) : Math.min(availW / W, availH / H);
    const tw = (portrait ? H : W) * scale, th = (portrait ? W : H) * scale;
    return { rail, scale, ox: (box.w - tw) / 2, oy: (box.h - th) / 2, tw, th };
  }, [box, portrait]);

  const toCanvas = useCallback((x: number, y: number) => portrait
    ? { cx: geom.ox + y * geom.scale, cy: geom.oy + (W - x) * geom.scale }
    : { cx: geom.ox + x * geom.scale, cy: geom.oy + y * geom.scale }, [geom, portrait]);
  const toTable = useCallback((cx: number, cy: number) => portrait
    ? { x: W - (cy - geom.oy) / geom.scale, y: (cx - geom.ox) / geom.scale }
    : { x: (cx - geom.ox) / geom.scale, y: (cy - geom.oy) / geom.scale }, [geom, portrait]);

  const cue = balls.find(b => b.n === 0 && !b.pocketed);

  const aimInfo = useMemo(() => {
    if (!cue) return null;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let best: { ball: Ball; dist: number; gx: number; gy: number } | null = null;
    for (const b of balls) {
      if (b.n === 0 || b.pocketed) continue;
      const vx = b.x - cue.x, vy = b.y - cue.y;
      const proj = vx * dx + vy * dy;
      if (proj <= 0) continue;
      const perp2 = vx * vx + vy * vy - proj * proj;
      if (perp2 > (2 * R) ** 2) continue;
      const back = Math.sqrt(Math.max(0, (2 * R) ** 2 - perp2));
      const dist = proj - back;
      if (!best || dist < best.dist) best = { ball: b, dist, gx: cue.x + dx * dist, gy: cue.y + dy * dist };
    }
    // rail hit
    let railDist = Infinity;
    if (dx > 0.001) railDist = Math.min(railDist, (W - R - cue.x) / dx);
    if (dx < -0.001) railDist = Math.min(railDist, (R - cue.x) / dx);
    if (dy > 0.001) railDist = Math.min(railDist, (H - R - cue.y) / dy);
    if (dy < -0.001) railDist = Math.min(railDist, (R - cue.y) / dy);
    return { dx, dy, hit: best, endDist: best ? best.dist : Math.max(0, railDist) };
  }, [cue, balls, angle]);

  /* ---------- drawing ---------- */
  const draw = useCallback(() => {
    const cv = canvasRef.current; if (!cv) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (cv.width !== box.w * dpr) { cv.width = box.w * dpr; cv.height = box.h * dpr; }
    const c = cv.getContext('2d'); if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, box.w, box.h);
    const { rail, ox, oy, tw, th, scale } = geom;
    // wooden rail
    const wood = c.createLinearGradient(0, 0, box.w, box.h);
    wood.addColorStop(0, '#5a3418'); wood.addColorStop(.5, '#3d2210'); wood.addColorStop(1, '#59331a');
    c.fillStyle = wood;
    roundRect(c, ox - rail, oy - rail, tw + rail * 2, th + rail * 2, rail * 0.9); c.fill();
    c.strokeStyle = 'rgba(212,175,55,.5)'; c.lineWidth = 1.5; c.stroke();
    // cushion
    c.fillStyle = '#0a4d2c';
    roundRect(c, ox - rail * 0.38, oy - rail * 0.38, tw + rail * 0.76, th + rail * 0.76, rail * 0.45); c.fill();
    // cloth
    const cloth = c.createRadialGradient(box.w / 2, box.h / 2, 40, box.w / 2, box.h / 2, Math.max(tw, th) * 0.75);
    cloth.addColorStop(0, '#177a45'); cloth.addColorStop(.65, '#0f6136'); cloth.addColorStop(1, '#0a4a29');
    c.fillStyle = cloth; c.fillRect(ox, oy, tw, th);
    // cloth noise
    c.fillStyle = 'rgba(255,255,255,.045)';
    for (let i = 0; i < 260; i++) {
      const nx = ox + ((i * 137.5) % tw), ny = oy + ((i * 89.3) % th);
      c.fillRect(nx, ny, 1.4, 1.4);
    }
    // markings: head string + spots
    c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1.2;
    const hs1 = toCanvas(W * 0.25, 0), hs2 = toCanvas(W * 0.25, H);
    c.beginPath(); c.moveTo(hs1.cx, hs1.cy); c.lineTo(hs2.cx, hs2.cy); c.stroke();
    for (const [sx, sy] of [[W * 0.25, H / 2], [W * 0.5, H / 2], [W * 0.75, H / 2]]) {
      const p = toCanvas(sx, sy);
      c.fillStyle = 'rgba(255,255,255,.5)';
      c.beginPath(); c.arc(p.cx, p.cy, 2.4, 0, Math.PI * 2); c.fill();
    }
    // rail diamonds
    c.fillStyle = '#e8dcc0';
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      for (const yy of [-rail * 0.62, th + rail * 0.62]) {
        diamond(c, ox + (tw / 8) * i, oy + yy, 3.4);
      }
    }
    for (let i = 1; i < 4; i++) {
      for (const xx of [-rail * 0.62, tw + rail * 0.62]) diamond(c, ox + xx, oy + (th / 4) * i, 3.4);
    }
    // pockets
    POCKETS.forEach((p, i) => {
      const pc = toCanvas(p.x, p.y);
      const pr = (i % 3 === 1 ? 19 : 21) * scale * (1000 / W) * (W / 1000) * 1.9;
      const g = c.createRadialGradient(pc.cx, pc.cy, 2, pc.cx, pc.cy, pr);
      g.addColorStop(0, '#000'); g.addColorStop(.8, '#0a0a0c'); g.addColorStop(1, '#2a2c33');
      c.fillStyle = g; c.beginPath(); c.arc(pc.cx, pc.cy, pr, 0, Math.PI * 2); c.fill();
      c.strokeStyle = calledPocket === i ? '#ffd76a' : 'rgba(212,175,55,.55)';
      c.lineWidth = calledPocket === i ? 3 : 1.6; c.stroke();
      if (state?.needsCalledPocket) {
        c.fillStyle = '#ffd76a'; c.font = `900 ${Math.max(11, pr)}px sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(i + 1), pc.cx, pc.cy);
      }
    });

    const ballR = R * scale;
    // aim guides
    if (guides && myTurn && cue && aimInfo && !animating) {
      const start = toCanvas(cue.x, cue.y);
      const end = toCanvas(cue.x + aimInfo.dx * aimInfo.endDist, cue.y + aimInfo.dy * aimInfo.endDist);
      c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.6; c.setLineDash([7, 6]);
      c.beginPath(); c.moveTo(start.cx, start.cy); c.lineTo(end.cx, end.cy); c.stroke();
      c.setLineDash([]);
      if (aimInfo.hit) {
        c.strokeStyle = 'rgba(255,215,106,.9)'; c.lineWidth = 1.6;
        c.beginPath(); c.arc(end.cx, end.cy, ballR, 0, Math.PI * 2); c.stroke();
        const tb = aimInfo.hit.ball;
        let tx = tb.x - aimInfo.hit.gx, ty = tb.y - aimInfo.hit.gy;
        const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const tEnd = toCanvas(tb.x + tx * 90, tb.y + ty * 90);
        const tStart = toCanvas(tb.x, tb.y);
        c.strokeStyle = 'rgba(255,215,106,.85)';
        c.beginPath(); c.moveTo(tStart.cx, tStart.cy); c.lineTo(tEnd.cx, tEnd.cy); c.stroke();
      }
      // cue stick behind cue ball, pulled back by power
      const pull = 26 + power * 90;
      const bx = cue.x - aimInfo.dx * (R + pull / scale * 0.55);
      const by = cue.y - aimInfo.dy * (R + pull / scale * 0.55);
      const tip = toCanvas(bx, by);
      const butt = toCanvas(bx - aimInfo.dx * 330, by - aimInfo.dy * 330);
      const grad = c.createLinearGradient(tip.cx, tip.cy, butt.cx, butt.cy);
      grad.addColorStop(0, '#e8d9b8'); grad.addColorStop(.25, '#c8a468'); grad.addColorStop(.7, '#4a2c14'); grad.addColorStop(1, '#1c1c22');
      c.strokeStyle = grad; c.lineCap = 'round';
      c.lineWidth = Math.max(3, ballR * 0.34);
      c.beginPath(); c.moveTo(tip.cx, tip.cy); c.lineTo(butt.cx, butt.cy); c.stroke();
      c.fillStyle = '#3a6ea8';
      c.beginPath(); c.arc(tip.cx, tip.cy, Math.max(2, ballR * 0.2), 0, Math.PI * 2); c.fill();
    }

    // balls
    for (const b of balls) {
      if (b.pocketed) continue;
      const p = toCanvas(b.x, b.y);
      // shadow
      c.fillStyle = 'rgba(0,0,0,.4)';
      c.beginPath(); c.ellipse(p.cx + ballR * 0.22, p.cy + ballR * 0.34, ballR * 0.95, ballR * 0.62, 0, 0, Math.PI * 2); c.fill();
      const stripe = b.n > 8;
      const base = b.n === 0 ? '#f6f2e8' : COLORS[b.n] ?? '#888';
      const g = c.createRadialGradient(p.cx - ballR * 0.38, p.cy - ballR * 0.42, ballR * 0.15, p.cx, p.cy, ballR * 1.05);
      g.addColorStop(0, '#ffffff'); g.addColorStop(.28, stripe ? '#f6f2e8' : base); g.addColorStop(1, shade(base, -55));
      c.fillStyle = g;
      c.beginPath(); c.arc(p.cx, p.cy, ballR, 0, Math.PI * 2); c.fill();
      if (stripe) {
        c.save();
        c.beginPath(); c.arc(p.cx, p.cy, ballR, 0, Math.PI * 2); c.clip();
        c.fillStyle = base;
        c.fillRect(p.cx - ballR, p.cy - ballR * 0.52, ballR * 2, ballR * 1.04);
        c.restore();
      }
      if (b.n > 0) {
        c.fillStyle = '#f8f5ec';
        c.beginPath(); c.arc(p.cx, p.cy, ballR * 0.52, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#16181f';
        c.font = `900 ${Math.max(8, ballR * 0.72)}px sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(b.n), p.cx, p.cy + 0.5);
      }
      // specular
      c.fillStyle = 'rgba(255,255,255,.75)';
      c.beginPath(); c.ellipse(p.cx - ballR * 0.36, p.cy - ballR * 0.44, ballR * 0.2, ballR * 0.12, -0.6, 0, Math.PI * 2); c.fill();
    }
  }, [box, geom, balls, angle, power, guides, myTurn, cue, aimInfo, animating, calledPocket, state?.needsCalledPocket, toCanvas]);

  useEffect(() => { draw(); }, [draw]);

  /* ---------- shot playback ---------- */
  const playTrajectory = useCallback((shot: any) => new Promise<void>(resolve => {
    const framesRaw = shot?.samples ?? shot?.trajectory ?? shot?.frames ?? shot?.path ?? [];
    const frames: Ball[][] = (Array.isArray(framesRaw) ? framesRaw : [])
      .map((f: any) => normBalls(f.balls ?? f.positions ?? f))
      .filter((f: Ball[]) => f.length);
    // 10.9 contract audit: server sends events as an OBJECT
    // ({duration, pocketed, collisions, ...}), not a timed array —
    // spreading it threw TypeError and every shot hung the client.
    const eventsRaw = shot?.events;
    const events: any[] = Array.isArray(eventsRaw) ? eventsRaw : [];
    const pocketedCount = Array.isArray(eventsRaw?.pocketed) ? eventsRaw.pocketed.length : 0;
    if (!frames.length) { resolve(); return; }
    setAnimating(true);
    skipAnimRef.current = false;
    const simSeconds = Number(eventsRaw?.duration) || frames.length / 30;
    const total = Math.min(6500, Math.max(450, simSeconds * 1000 / 1.35));
    const frameMs = total / frames.length;
    const t0 = performance.now();
    let evIdx = 0;
    let stepPocketPlayed = false;
    const sortedEvents = [...events].sort((a, b) => (a.t ?? a.time ?? 0) - (b.t ?? b.time ?? 0));
    const step = (now: number) => {
      const elapsed = now - t0;
      const pos = Math.min(frames.length - 1, elapsed / frameMs);
      const i0 = Math.floor(pos), i1 = Math.min(frames.length - 1, i0 + 1), frac = pos - i0;
      const interp = frames[i0].map(b0 => {
        const b1 = frames[i1].find(b => b.n === b0.n) ?? b0;
        return { ...b0, x: b0.x + (b1.x - b0.x) * frac, y: b0.y + (b1.y - b0.y) * frac, pocketed: frac > 0.5 ? b1.pocketed : b0.pocketed };
      });
      setBalls(interp);
      if (pocketedCount && elapsed > total * 0.75 && !stepPocketPlayed) { stepPocketPlayed = true; audio.ballPocket(); }
      while (evIdx < sortedEvents.length && (sortedEvents[evIdx].t ?? sortedEvents[evIdx].time ?? 0) <= elapsed) {
        const ev = sortedEvents[evIdx++];
        const inten = Math.min(1, Math.abs(ev.intensity ?? ev.force ?? 0.6));
        if (ev.type === 'pocket') audio.ballPocket();
        else if (ev.type === 'collision' || ev.type === 'ball' || ev.type === 'rail' || ev.type === 'cushion') audio.ballClick(inten);
      }
      if (elapsed < total && !skipAnimRef.current) requestAnimationFrame(step);
      else { setBalls(frames[frames.length - 1]); setAnimating(false); resolve(); }
    };
    requestAnimationFrame(step);
  }), []);

  const shoot = async () => {
    if (!myTurn || busy || animating || !cue) return;
    if (state.needsCalledPocket && calledPocket === null) { ctx.toast('Сначала выберите лузу для восьмёрки — тап по лузе'); return; }
    setBusy(true);
    try {
      audio.ballClick(0.4 + power * 0.6); haptic('medium');
      const placing = state.ballInHand || state.breakShot;
      const r = await api.post('/api/billiard/shot', {
        gameId: gameIdRef.current,
        angle, power, spinX: spin.x, spinY: spin.y,
        ...(placing ? { cuePos: { x: cue.x / W * 2.54, y: cue.y / H * 1.27 } } : {}),
        calledPocket, shotNumber: (state.shotNumber ?? 0) + 1,
      });
      const shotList = Array.isArray(r.shots) && r.shots.length ? r.shots : [r.shot ?? r];
      for (const one of shotList) await playTrajectory(one);
      applyState(r);
      setCalledPocket(null);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); haptic('error'); }
    finally { setBusy(false); }
  };

  /* ---------- pointer controls ---------- */
  const pointerPos = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { cx: e.clientX - rect.left, cy: e.clientY - rect.top };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!myTurn || animating) return;
    const { cx, cy } = pointerPos(e);
    const t = toTable(cx, cy);
    // called pocket tap
    if (state.needsCalledPocket) {
      const idx = POCKETS.findIndex(p => Math.hypot(p.x - t.x, p.y - t.y) < 70);
      if (idx >= 0) { setCalledPocket(idx); audio.click(); return; }
    }
    if (state.ballInHand && cue && Math.hypot(cue.x - t.x, cue.y - t.y) < 90) {
      dragRef.current = { kind: 'cue', startAngle: angle, startPointerAngle: 0, startY: cy, startPower: power };
      return;
    }
    if (cue) {
      dragRef.current = {
        kind: 'aim', startAngle: angle,
        startPointerAngle: Math.atan2(t.y - cue.y, t.x - cue.x),
        startY: cy, startPower: power,
      };
    }
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const { cx, cy } = pointerPos(e);
    const t = toTable(cx, cy);
    if (!d) {
      // mouse hover aims directly
      if (e.pointerType === 'mouse' && myTurn && cue && !animating) {
        setAngle(Math.atan2(t.y - cue.y, t.x - cue.x));
      }
      return;
    }
    if (d.kind === 'cue') {
      setBalls(bs => bs.map(b => b.n === 0
        ? { ...b, x: Math.max(R, Math.min(W - R, t.x)), y: Math.max(R, Math.min(H - R, t.y)), pocketed: false }
        : b));
    } else if (d.kind === 'aim' && cue) {
      const pa = Math.atan2(t.y - cue.y, t.x - cue.x);
      let delta = pa - d.startPointerAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      setAngle(d.startAngle + delta);
    }
  };
  const onPointerUp = () => { dragRef.current = null; };

  if (screen === 'setup') {
    return (
      <GameShell ctx={ctx} title="Бильярд">
        <div className="card" style={{ padding: 14, position: 'relative', zIndex: 1 }}>
          <div style={{ ...label, marginTop: 0 }}>Режим</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={segBtn(mode === '8ball')} onClick={() => setMode('8ball')}>8 Ball</button>
            <button style={segBtn(mode === '9ball')} onClick={() => setMode('9ball')}>9 Ball</button>
          </div>
          <div style={label}>Соперник</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={segBtn(opponent === 'bot')} onClick={() => setOpponent('bot')}>Бот</button>
            <button style={segBtn(opponent === 'online')} onClick={() => setOpponent('online')}>Онлайн / друг</button>
            <button style={segBtn(opponent === 'training')} onClick={() => setOpponent('training')}>Тренировка</button>
          </div>
          {opponent === 'bot' && <>
            <div style={label}>Сложность бота</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[['novice', 'Новичок'], ['amateur', 'Любитель'], ['pro', 'Профи'], ['master', 'Мастер']].map(([v, t]) =>
                <button key={v} style={segBtn(difficulty === v)} onClick={() => setDifficulty(v)}>{t}</button>)}
            </div>
          </>}
          <div style={label}>Ставка фишками</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {[0, 50, 100, 250, 500].map(v => <button key={v} style={segBtn(bet === v)} onClick={() => setBet(v)}>{v === 0 ? 'Без ставки' : fmt(v)}</button>)}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <button style={segBtn(isPrivate)} onClick={() => setPrivate(!isPrivate)}>Приватная</button>
            <button style={segBtn(ranked)} onClick={() => setRanked(!ranked)}>Рейтинговая</button>
            <button style={segBtn(guides)} onClick={() => setGuides(!guides)}>Подсказки прицела</button>
          </div>
          {queue ? (
            <div style={{ textAlign: 'center', marginTop: 18 }}>
              <div style={{ fontWeight: 800 }}>Ищем соперника…</div>
              <div className="muted" style={{ fontSize: 13 }}>Рейтинг {mode === '8ball' ? '8 Ball' : '9 Ball'} · бот не будет выдан за игрока</div>
              <button className="btn btn-ghost" style={{ marginTop: 10, width: '100%' }}
                onClick={() => { api.post('/api/ranked/cancel', { game: mode === '9ball' ? 'billiard9' : 'billiard8' }).catch(() => {}); setQueue(null); }}>Отменить поиск</button>
            </div>
          ) : (
            <button className="btn btn-gold" style={{ width: '100%', marginTop: 18, padding: 15, fontSize: 16 }} disabled={busy} onClick={create}>
              {ranked ? 'Найти рейтинговый матч' : opponent === 'training' ? 'Свободная тренировка' : 'К столу'}
            </button>
          )}
          <button className="btn btn-ghost" style={{ width: '100%', marginTop: 10 }} onClick={() => setShowRules(true)}>Правила</button>
        </div>
        <div className="card" style={{ padding: 16, marginTop: 14 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>Открытые столы</div>
          {open.length === 0 && <div className="muted" style={{ marginTop: 8 }}>Пока нет открытых столов.</div>}
          {open.map((g: any, i: number) => (
            <div key={g.gameId ?? g.id ?? i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800 }}>{g.host?.nickname ?? g.hostName ?? (typeof g.host === 'string' ? g.host : 'Стол')} · {(g.mode === 9 || g.mode === '9ball') ? '9 Ball' : '8 Ball'}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>Ставка {fmt(g.bet ?? 0)}</div>
              </div>
              <button className="btn btn-emerald" disabled={busy}
                onClick={() => call(() => api.post('/api/billiard/join', { gameId: g.gameId ?? g.id, code: g.code }))}>Играть</button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <input value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} placeholder="Код приватного стола"
              style={{ flex: 1, minWidth: 0, padding: 11, borderRadius: 12, textAlign: 'center', fontWeight: 800, letterSpacing: 2 }} />
            <button className="btn btn-ghost" disabled={busy || !joinCode.trim()}
              onClick={() => call(() => api.post('/api/billiard/join', { code: joinCode.trim() }))}>По коду</button>
          </div>
        </div>
        {showRules && <RulesOverlay mode={mode} onClose={() => setShowRules(false)} />}
      </GameShell>
    );
  }

  const solidsLeft = balls.filter(b => b.n >= 1 && b.n <= 7 && !b.pocketed).length;
  const stripesLeft = balls.filter(b => b.n >= 9 && !b.pocketed).length;

  const statusLine = state?.foul ? `Фол: ${String(state.foul)}`
    : state?.ballInHand && myTurn ? 'Биток с руки — перетащите белый шар'
    : state?.needsCalledPocket && myTurn ? 'Закажите лузу для восьмёрки — тап по лузе'
    : state?.message ? String(state.message)
    : state?.code ? `Код стола: ${state.code}` : '';
  return (
    <GameShell ctx={ctx} title={`Бильярд · ${state?.mode === '9ball' ? '9 Ball' : '8 Ball'}`}>
    {/* Весь стол+управление в одном экране: 100dvh минус шапка игры (в потоке)
        и safe-area. Прокрутки страницы нет, перекрытий нет. */}
    <div style={{
      display: 'flex', flexDirection: 'column', overflow: 'hidden',
      height: landscape
        ? 'calc(100dvh - 76px - env(safe-area-inset-bottom))'
        : 'calc(100dvh - 132px - env(safe-area-inset-bottom))',
      minHeight: 0,
    }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 6, flex: '0 0 auto' }}>
        {(state?.players ?? []).map((p: any) => (
          <div key={p.index} style={{
            flex: 1, minWidth: 0, padding: compact ? '5px 8px' : '8px 10px', borderRadius: 14, textAlign: 'center',
            background: state.turn === p.index ? 'rgba(212,175,55,.18)' : 'rgba(255,255,255,.05)',
            border: `1px solid ${state.turn === p.index ? GOLD : 'var(--border)'}`,
          }}>
            <div style={{ fontWeight: 900, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {p.nickname}{p.isBot ? ' · BOT' : ''}{p.isMe ? ' (вы)' : ''}
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              {p.group === 'solid' ? `Сплошные · осталось ${solidsLeft}` : p.group === 'stripe' ? `Полосатые · осталось ${stripesLeft}` : 'Группа не определена'}
              {p.rating ? ` · ${p.rating}` : ''}
            </div>
          </div>
        ))}
      </div>
      <div aria-live="polite" style={{
        height: 20, flex: '0 0 20px', textAlign: 'center', fontWeight: 800, fontSize: 13,
        color: state?.foul ? '#ff8a8e' : '#ffd76a',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>{statusLine}</div>

      <div style={{ display: 'flex', flexDirection: landscape ? 'row' : 'column', flex: 1, minHeight: 0, gap: 10 }}>
      <div ref={wrapRef} style={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <canvas ref={canvasRef} width={box.w} height={box.h}
          style={{ width: box.w, height: box.h, display: 'block', touchAction: 'none', borderRadius: 18 }}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove}
          onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
      </div>

      {state?.finished ? (
        <div style={{ textAlign: 'center', marginTop: landscape ? 0 : 8, flex: '0 0 auto', width: landscape ? 232 : undefined, alignSelf: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 900, color: '#ffd76a' }}>
            {state.winner === state.myIndex ? 'Победа!' : 'Матч завершён'}
          </div>
          {state.net !== null && <div style={{ fontWeight: 800, color: state.net >= 0 ? '#3ef0b2' : '#ff8a8e' }}>{state.net >= 0 ? '+' : ''}{fmt(state.net)} фишек</div>}
          {state.ratingDelta !== null && <div className="muted">Рейтинг {state.ratingDelta >= 0 ? '+' : ''}{state.ratingDelta}{state.ratingAfter !== null ? ` · теперь ${fmt(state.ratingAfter)}` : ''}</div>}
          <button className="btn btn-gold" style={{ marginTop: 8, width: '100%', padding: 12 }}
            onClick={() => { setScreen('setup'); setState(null); ctx.refresh(); }}>Новый матч</button>
        </div>
      ) : (
        <div style={{
          display: 'flex', gap: 10, marginTop: landscape ? 0 : 8, flex: '0 0 auto',
          flexDirection: landscape ? 'column' : 'row',
          alignItems: landscape ? 'center' : 'stretch',
          width: landscape ? 232 : undefined, justifyContent: 'center',
        }}>
          {/* spin picker */}
          <div style={{ textAlign: 'center' }}>
            <div
              style={{
                width: compact ? 56 : 74, height: compact ? 56 : 74, borderRadius: '50%', position: 'relative', cursor: 'crosshair', touchAction: 'none',
                background: 'radial-gradient(circle at 35% 30%, #ffffff, #e8e2d2 55%, #b8b09a)',
                boxShadow: '0 6px 16px rgba(0,0,0,.5)',
              }}
              onPointerDown={e => {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const x = ((e.clientX - r.left) / r.width) * 2 - 1;
                const y = ((e.clientY - r.top) / r.height) * 2 - 1;
                const len = Math.hypot(x, y);
                const k = len > 0.85 ? 0.85 / len : 1;
                setSpin({ x: x * k, y: -y * k }); audio.click();
              }}
            >
              <div style={{
                position: 'absolute', width: 13, height: 13, borderRadius: '50%', background: '#d42a2a',
                left: `calc(${50 + spin.x * 42}% - 6.5px)`, top: `calc(${50 - spin.y * 42}% - 6.5px)`,
                boxShadow: '0 1px 4px rgba(0,0,0,.5)',
              }} />
            </div>
            {!compact && <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>Точка удара</div>}
            <button className="btn btn-ghost" style={{ padding: '4px 10px', fontSize: 11.5, marginTop: 4 }} onClick={() => setSpin({ x: 0, y: 0 })}>Центр</button>
          </div>
          {/* power + shoot */}
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: compact ? 6 : 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button className="btn btn-ghost" style={{ padding: '8px 12px' }} disabled={!myTurn}
                onClick={() => setAngle(a => a - 0.004)}>◀</button>
              <div style={{ flex: 1 }}>
                <div style={{ height: 16, borderRadius: 9, background: 'rgba(255,255,255,.08)', overflow: 'hidden', border: '1px solid var(--border)' }}
                  onPointerDown={e => {
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setPower(Math.max(0.05, Math.min(1, (e.clientX - r.left) / r.width)));
                  }}
                  onPointerMove={e => {
                    if (e.buttons !== 1) return;
                    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    setPower(Math.max(0.05, Math.min(1, (e.clientX - r.left) / r.width)));
                  }}>
                  <div style={{
                    height: '100%', width: `${power * 100}%`,
                    background: 'linear-gradient(90deg,#3ef0b2,#ffd76a 60%,#f0666b)',
                    transition: 'width .05s',
                  }} />
                </div>
                <div className="muted" style={{ fontSize: 11.5, textAlign: 'center', marginTop: 3 }}>
                  Сила {Math.round(power * 100)}% · вращение {spin.y > 0.15 ? 'накат' : spin.y < -0.15 ? 'оттяжка' : 'центр'}{Math.abs(spin.x) > 0.15 ? (spin.x > 0 ? ' + правое' : ' + левое') : ''}
                </div>
              </div>
              <button className="btn btn-ghost" style={{ padding: '8px 12px' }} disabled={!myTurn}
                onClick={() => setAngle(a => a + 0.004)}>▶</button>
            </div>
            <button className="btn btn-gold" style={{ padding: compact ? 11 : 15, fontSize: 16.5 }}
              disabled={animating ? false : (!myTurn || busy)}
              onClick={animating ? () => { skipAnimRef.current = true; } : shoot}>
              {animating ? 'Шары катятся… Пропустить' : myTurn ? 'Удар' : 'Ход соперника…'}
            </button>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-ghost" style={{ flex: '1 1 90px', minHeight: 42, padding: '8px 4px' }} onClick={() => setGuides(!guides)}>
                Прицел: {guides ? 'вкл' : 'выкл'}
              </button>
              <button className="btn btn-ghost" style={{ flex: '1 1 90px', minHeight: 42, padding: '8px 4px' }} onClick={() => setShowRules(true)}>
                Правила
              </button>
              <button className="btn btn-ghost" style={{ flex: '1 1 110px', minHeight: 42, padding: '8px 4px' }}
                onClick={() => setConfirmLeave(true)}>
                Покинуть матч
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
    {confirmLeave && (
      <div className="modal-backdrop" onClick={() => !leaving && setConfirmLeave(false)}>
        <div className="modal" onClick={e => e.stopPropagation()}>
          <h2>Покинуть матч?</h2>
          <p className="muted">Матч будет завершён на сервере и засчитан как поражение, даже если сейчас ход соперника.</p>
          <div className="btn-row">
            <button className="btn btn-ghost" disabled={leaving} onClick={() => setConfirmLeave(false)}>Продолжить игру</button>
            <button className="btn btn-red" disabled={leaving} onClick={async () => {
              if (leaving) return;
              setLeaving(true);
              try { await api.post('/api/billiard/leave', { gameId: gameIdRef.current }); }
              catch { /* сервер мог уже завершить матч */ }
              try { localStorage.removeItem('lc-billiard-game'); } catch { /* noop */ }
              setLeaving(false); setConfirmLeave(false);
              setScreen('setup'); setState(null); void ctx.refresh();
            }}>{leaving ? 'Выходим…' : 'Покинуть'}</button>
          </div>
        </div>
      </div>
    )}
    {showRules && <RulesOverlay mode={state?.mode ?? mode} onClose={() => setShowRules(false)} />}
    </GameShell>
  );
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
function diamond(c: CanvasRenderingContext2D, x: number, y: number, s: number) {
  c.beginPath();
  c.moveTo(x, y - s); c.lineTo(x + s, y); c.lineTo(x, y + s); c.lineTo(x - s, y);
  c.closePath(); c.fill();
}
function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
  return `rgb(${r},${g},${b})`;
}

function RulesOverlay({ mode, onClose }: { mode: string; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}
        style={{ maxHeight: 'calc(100dvh - 48px)', overflowY: 'auto', textAlign: 'left' }}>
        <Rules mode={mode} />
        <button className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>Понятно</button>
      </div>
    </div>
  );
}

function Rules({ mode }: { mode: string }) {
  return (
    <div style={{ lineHeight: 1.55, fontSize: 14 }}>
      <div style={{ fontWeight: 900, marginBottom: 6 }}>Бильярд — {mode === '9ball' ? '9 Ball' : '8 Ball'}</div>
      {mode === '9ball' ? <>
        <p>На столе девять шаров ромбом. Первым касанием биток обязан попасть в шар с минимальным номером на столе.</p>
        <p>Забили любой шар легально — продолжаете серию. Комбинации разрешены: девятку можно забить через другой шар.</p>
        <p>Фол (нет касания минимального, биток в лузе, шар не дошёл до борта) — соперник получает биток с руки. Победа — за легально забитую девятку.</p>
      </> : <>
        <p>15 шаров: сплошные 1–7, восьмёрка, полосатые 9–15. После разбоя стол открытый; группа определяется первым легально забитым шаром.</p>
        <p>Забили свой шар — продолжаете. Фол (биток в лузе, нет касания своего шара, шар не дошёл до борта) — соперник играет битком с руки.</p>
        <p>Восьмёрку бьют последней и только в заказанную лузу. Восьмёрка раньше времени или не в ту лузу — поражение.</p>
      </>}
      <p>Управление: ведите палец или мышь, чтобы повернуть кий; сила — ползунок, точка удара — на увеличенном битке; стрелки ◀ ▶ — точная настройка угла.</p>
    </div>
  );
}
