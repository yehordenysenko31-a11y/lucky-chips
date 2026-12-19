// Lucky Chips Grand Casino — virtual world screen (10.0).
// Canvas isometric engine + HUD. Lazy-loaded by the parent (default export).
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmt } from '../api';
import { flagOf } from '../Social';
import {
  ROOMS, OBJECTS, NPCS, DRINKS, SPAWN, roomAt, isBlocked,
  type WorldObject, type RoomId,
} from './map';
import { drawScene, proj, unproj, type View, type SceneEntity } from './render';
import { drawCharacter } from './character';
import { findPath } from './path';

export interface WorldProps {
  ctx: any;
  onExit: () => void;
  onOpenGame: (gameId: string) => void;
  onOpenShop: (category: string) => void;
  me?: any;
}

interface OtherPlayer {
  userId: any; gameId?: any; nickname: string; level?: number; country?: string;
  x: number; y: number; tx: number; ty: number; dir: number; room?: string;
  appearance?: any; equipped?: any; status?: string; phase: number; moving: boolean;
}
interface Visitor {
  id: number; name: string; x: number; y: number; dir: number; phase: number;
  appearance: any; outfit: string; path: { x: number; y: number }[]; wait: number; sitting: boolean;
}
interface Bubble { key: string; text: string; until: number }

const VISITOR_NAMES = ['Гость', 'Турист', 'VIP-гость', 'Игрок', 'Коллекционер', 'Любитель бильярда',
  'Посетитель лаунжа', 'Деловой гость', 'Путешественница', 'Меломан', 'Стиляга', 'Новичок'];
const OUTFITS = ['suit', 'tuxedo', 'blazer', 'dress_elegant', 'dress_casual', 'shirt', 'hoodie', 'suit_white'];
const HAIR = ['#1a1a1a', '#3a2113', '#6e4423', '#c98a3a', '#8a2b3f', '#4a4a4a', '#e8dcc0'];

function makeVisitors(): Visitor[] {
  const out: Visitor[] = [];
  for (let i = 0; i < 20; i++) {
    const room = ROOMS[i % ROOMS.length];
    let x = room.x + room.w / 2, y = room.y + room.h / 2;
    for (let t = 0; t < 30; t++) {
      const cx = room.x + 2 + Math.random() * (room.w - 4);
      const cy = room.y + 2 + Math.random() * (room.h - 4);
      if (!isBlocked(cx, cy)) { x = cx; y = cy; break; }
    }
    const f = i % 2 === 0;
    out.push({
      id: i, name: VISITOR_NAMES[i % VISITOR_NAMES.length], x, y, dir: 2, phase: Math.random() * 6,
      appearance: {
        gender: f ? 'f' : 'm', skin: i % 10, hairStyle: (i * 3) % 20,
        hairColor: HAIR[i % HAIR.length], body: 2 + (i % 5), faceShape: 0,
        eyeColor: '#4a2f1d', beard: f ? 0 : i % 3, tattoo: 0, makeup: f ? 1 : 0, outfit: OUTFITS[i % OUTFITS.length],
      },
      outfit: OUTFITS[i % OUTFITS.length], path: [], wait: Math.random() * 6, sitting: false,
    });
  }
  return out;
}

const btn: React.CSSProperties = {
  background: 'rgba(16,13,24,.82)', color: '#f5e7c1', border: '1px solid rgba(212,175,55,.55)',
  borderRadius: 12, padding: '8px 12px', fontWeight: 800, fontSize: 13, cursor: 'pointer',
  backdropFilter: 'blur(6px)',
};
const panel: React.CSSProperties = {
  position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 92, width: 'min(480px,94vw)',
  background: 'rgba(14,11,22,.94)', border: '1px solid rgba(212,175,55,.6)', borderRadius: 18,
  padding: 16, color: '#f2ede2', zIndex: 30, boxShadow: '0 18px 50px rgba(0,0,0,.6)',
  maxHeight: '62vh', overflowY: 'auto',
};

export default function World({ ctx, onExit, onOpenGame, onOpenShop, me: meProp }: WorldProps) {
  const me = meProp ?? ctx?.me ?? {};
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const saved = (() => {
    try { return JSON.parse(sessionStorage.getItem('lc-world-pos') ?? 'null'); } catch { return null; }
  })();
  const player = useRef({
    x: saved?.x ?? SPAWN.x, y: saved?.y ?? SPAWN.y, dir: 2, phase: 0,
    moving: false, sitting: false, path: [] as { x: number; y: number }[],
  });
  const cam = useRef({ cx: player.current.x, cy: player.current.y, zoom: 1 });
  const keys = useRef<Set<string>>(new Set());
  const joy = useRef<{ dx: number; dy: number; active: boolean }>({ dx: 0, dy: 0, active: false });
  const others = useRef<Map<string, OtherPlayer>>(new Map());
  const visitors = useRef<Visitor[]>(makeVisitors());
  const bubbles = useRef<Map<string, Bubble>>(new Map());
  const routeRef = useRef<{ x: number; y: number }[]>([]);
  const lastMoveSent = useRef(0);
  const chatSince = useRef(0);
  const pointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDist = useRef(0);
  const downAt = useRef<{ x: number; y: number; t: number } | null>(null);

  const [roomName, setRoomName] = useState('Главный вход');
  const [hint, setHint] = useState<WorldObject | null>(null);
  const [channel, setChannel] = useState(1);
  const [channels, setChannels] = useState<any[]>([]);
  const [onlineCount, setOnlineCount] = useState(1);
  const [npcTalk, setNpcTalk] = useState<any | null>(null);
  const [npcReply, setNpcReply] = useState('');
  const [npcText, setNpcText] = useState('');
  const [barOpen, setBarOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapQuery, setMapQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [chatLog, setChatLog] = useState<any[]>([]);
  const [card, setCard] = useState<any | null>(null);
  const [showMarker, setShowMarker] = useState(true);
  const [drink, setDrink] = useState<string | null>(null);
  const [tutorial, setTutorial] = useState<number>(() => {
    try { return localStorage.getItem('lc-world-tutorial') ? -1 : 0; } catch { return 0; }
  });
  const [leaders, setLeaders] = useState<any[] | null>(null);
  const stateRef = useRef({ hint: null as WorldObject | null, room: '' as string });
  const channelRef = useRef(1);
  channelRef.current = channel;

  const toast = useCallback((m: string) => ctx?.toast?.(m), [ctx]);

  const goTo = useCallback((x: number, y: number, showRoute = false) => {
    const p = player.current;
    const path = findPath(p.x, p.y, x, y);
    if (path.length) {
      p.path = path; p.sitting = false;
      routeRef.current = showRoute ? path : [];
    }
    return path.length > 0;
  }, []);

  const goToRoom = useCallback((roomId: RoomId) => {
    const r = ROOMS.find(rr => rr.id === roomId);
    if (!r) return;
    // a free point near room centre
    for (let t = 0; t < 40; t++) {
      const x = r.x + r.w / 2 + (Math.random() - 0.5) * r.w * 0.4;
      const y = r.y + r.h / 2 + (Math.random() - 0.5) * r.h * 0.4;
      if (!isBlocked(x, y) && goTo(x, y, true)) return;
    }
    goTo(r.x + r.w / 2, r.y + r.h / 2, true);
  }, [goTo]);

  /* ---------- server presence ---------- */
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const r = await api.post('/api/world/enter', { channel: 1 });
        if (dead) return;
        if (r?.channel) setChannel(Number(r.channel) || 1);
        if (r?.spawn && !saved) { player.current.x = r.spawn.x ?? SPAWN.x; player.current.y = r.spawn.y ?? SPAWN.y; }
        ingestPlayers(r?.players);
      } catch { /* world still works locally */ }
      try {
        const c = await api.get('/api/world/channels');
        if (!dead) setChannels(c?.channels ?? c ?? []);
      } catch { /* optional */ }
    })();
    const poll = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const r = await api.get(`/api/world/state?channel=${channelRef.current}`);
        ingestPlayers(r?.players ?? r);
      } catch { /* keep last */ }
      try {
        const r = await api.get(`/api/world/chat?since=${chatSince.current}`);
        const msgs = r?.messages ?? r ?? [];
        if (Array.isArray(msgs) && msgs.length) {
          chatSince.current = Math.max(chatSince.current, ...msgs.map((m: any) => m.id ?? m.ts ?? 0));
          setChatLog(prev => [...prev, ...msgs].slice(-60));
          for (const m of msgs) {
            const key = String(m.userId ?? m.nickname ?? '');
            if (key) bubbles.current.set(key, { key, text: String(m.text ?? '').slice(0, 60), until: performance.now() + 5000 });
          }
        }
      } catch { /* optional */ }
    }, 1400);
    return () => {
      dead = true;
      window.clearInterval(poll);
      api.post('/api/world/leave', {}).catch(() => {});
      try {
        sessionStorage.setItem('lc-world-pos', JSON.stringify({ x: player.current.x, y: player.current.y }));
      } catch { /* noop */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function ingestPlayers(list: any) {
    if (!Array.isArray(list)) return;
    const seen = new Set<string>();
    for (const p of list) {
      const key = String(p.userId ?? p.gameId ?? p.nickname ?? '');
      if (!key) continue;
      if (me?.id != null && String(p.userId) === String(me.id)) continue;
      if (me?.gameId != null && String(p.gameId) === String(me.gameId)) continue;
      seen.add(key);
      const cur = others.current.get(key);
      if (cur) {
        cur.tx = p.x ?? cur.tx; cur.ty = p.y ?? cur.ty;
        cur.dir = p.dir ?? cur.dir; cur.room = p.room; cur.status = p.status;
        cur.appearance = p.appearance ?? cur.appearance; cur.equipped = p.equipped ?? cur.equipped;
        cur.level = p.level ?? cur.level; cur.country = p.country ?? cur.country;
      } else {
        others.current.set(key, {
          userId: p.userId, gameId: p.gameId, nickname: p.nickname ?? 'Игрок', level: p.level,
          country: p.country, x: p.x ?? SPAWN.x, y: p.y ?? SPAWN.y, tx: p.x ?? SPAWN.x, ty: p.y ?? SPAWN.y,
          dir: p.dir ?? 2, room: p.room, appearance: p.appearance, equipped: p.equipped,
          status: p.status, phase: 0, moving: false,
        });
      }
    }
    for (const k of [...others.current.keys()]) if (!seen.has(k)) others.current.delete(k);
    setOnlineCount(others.current.size + 1);
  }

  /* ---------- interactions ---------- */
  const nearestInteract = useCallback((): WorldObject | null => {
    const p = player.current;
    let best: WorldObject | null = null, bd = 2.6;
    for (const o of OBJECTS) {
      if (!o.action) continue;
      const cx = Math.max(o.x, Math.min(o.x + o.w, p.x));
      const cy = Math.max(o.y, Math.min(o.y + o.h, p.y));
      const d = Math.hypot(cx - p.x, cy - p.y);
      if (d < bd) { bd = d; best = o; }
    }
    // named NPCs as interactables
    for (const n of NPCS) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < bd) {
        bd = d;
        best = {
          id: `npc-${n.id}`, kind: 'desk', room: n.room, x: n.x - 0.5, y: n.y - 0.5, w: 1, h: 1,
          solid: false, label: n.name, action: { type: 'npc', target: n.id, hint: `Поговорить: ${n.name}` },
        } as WorldObject;
      }
    }
    return best;
  }, []);

  const interact = useCallback(async (o: WorldObject | null) => {
    if (!o?.action) return;
    const a = o.action;
    try { sessionStorage.setItem('lc-world-pos', JSON.stringify({ x: player.current.x, y: player.current.y })); } catch { /* noop */ }
    if (a.type === 'game') onOpenGame(a.target);
    else if (a.type === 'shop') onOpenShop(a.target);
    else if (a.type === 'bar') setBarOpen(true);
    else if (a.type === 'sit') { player.current.sitting = !player.current.sitting; player.current.path = []; }
    else if (a.type === 'leaders') {
      try {
        const r = await api.get('/api/leaderboard');
        setLeaders(r?.leaders ?? r?.top ?? r ?? []);
      } catch { setLeaders([]); }
    } else if (a.type === 'npc') {
      const npc = NPCS.find(n => n.id === a.target) ?? NPCS[0];
      setNpcTalk(npc); setNpcReply(npc.greeting);
    } else toast(o.label ?? a.hint);
  }, [onOpenGame, onOpenShop, toast]);

  const talkToNpc = useCallback(async (text: string, goto?: RoomId) => {
    const npc = npcTalk;
    if (!npc) return;
    if (goto) { setNpcReply('Иди за золотым маршрутом на полу — я покажу дорогу.'); goToRoom(goto); return; }
    try {
      const r = await api.post('/api/world/npc/talk', { npcId: npc.id, text });
      if (r?.reply) {
        setNpcReply(String(r.reply));
        const act = (r.actions ?? []).find((x: any) => x?.type === 'route' || x?.room);
        if (act?.room) goToRoom(act.room as RoomId);
        return;
      }
      throw new Error('no reply');
    } catch {
      const topic = npc.topics.find((t: any) => text.includes(t.label) || t.label.includes(text));
      setNpcReply(topic?.text ?? `${npc.name}: ${npc.greeting}`);
      if (topic?.goto) goToRoom(topic.goto);
    }
  }, [npcTalk, goToRoom]);

  const buyDrink = useCallback(async (d: typeof DRINKS[number]) => {
    try {
      await api.post('/api/world/drink', { drinkId: d.id });
      setDrink(d.id);
      toast(`${d.name} — на вашем столике`);
      ctx?.refresh?.();
    } catch (e: any) {
      if (d.price === 0) { setDrink(d.id); toast('Вода — бесплатно'); }
      else toast(e?.message ?? 'Не удалось заказать');
    }
    setBarOpen(false);
  }, [ctx, toast]);

  const sendChat = useCallback(async () => {
    const text = chatText.trim();
    if (!text) return;
    setChatText('');
    bubbles.current.set(String(me?.id ?? me?.gameId ?? 'me'),
      { key: 'me', text: text.slice(0, 60), until: performance.now() + 5000 });
    setChatLog(prev => [...prev, { nickname: me?.nickname ?? 'Вы', text }].slice(-60));
    try { await api.post('/api/world/chat', { text, scope: 'local' }); }
    catch { /* local bubble still shown */ }
  }, [chatText, me]);

  /* ---------- main loop ---------- */
  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx2 = canvas.getContext('2d')!;
    let raf = 0, last = performance.now(), running = true;

    const resize = () => {
      const wrap = wrapRef.current!;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = wrap.clientWidth * dpr;
      canvas.height = wrap.clientHeight * dpr;
      canvas.style.width = wrap.clientWidth + 'px';
      canvas.style.height = wrap.clientHeight + 'px';
      ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const step = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden) return;
      const p = player.current;
      const wrap = wrapRef.current!;
      const view: View = { cx: cam.current.cx, cy: cam.current.cy, zoom: cam.current.zoom, w: wrap.clientWidth, h: wrap.clientHeight };

      // --- movement input
      let mx = 0, my = 0;
      const k = keys.current;
      if (k.has('w') || k.has('arrowup')) { mx -= 1; my -= 1; }
      if (k.has('s') || k.has('arrowdown')) { mx += 1; my += 1; }
      if (k.has('a') || k.has('arrowleft')) { mx -= 1; my += 1; }
      if (k.has('d') || k.has('arrowright')) { mx += 1; my -= 1; }
      if (joy.current.active && (Math.abs(joy.current.dx) > 0.15 || Math.abs(joy.current.dy) > 0.15)) {
        // screen joystick -> world axes
        mx = joy.current.dx + joy.current.dy;
        my = joy.current.dy - joy.current.dx;
      }
      const speed = 4.6; // tiles/sec
      let moved = false;
      if (mx || my) {
        p.path = []; routeRef.current = []; p.sitting = false;
        const len = Math.hypot(mx, my);
        const nx = p.x + (mx / len) * speed * dt;
        const ny = p.y + (my / len) * speed * dt;
        if (!isBlocked(nx, p.y)) { p.x = nx; moved = true; }
        if (!isBlocked(p.x, ny)) { p.y = ny; moved = true; }
        p.dir = Math.abs(mx) > Math.abs(my) ? (mx > 0 ? 1 : 3) : (my > 0 ? 2 : 0);
      } else if (p.path.length) {
        const t = p.path[0];
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
        if (d < 0.12) p.path.shift();
        else {
          p.x += (dx / d) * speed * dt;
          p.y += (dy / d) * speed * dt;
          p.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
          moved = true;
        }
        if (!p.path.length) routeRef.current = [];
      }
      p.moving = moved;
      if (moved) {
        p.phase += dt * 11;
        if (now - lastMoveSent.current > 500) {
          lastMoveSent.current = now;
          const room = roomAt(p.x, p.y)?.id ?? '';
          api.post('/api/world/move', { x: +p.x.toFixed(2), y: +p.y.toFixed(2), dir: p.dir, room }).catch(() => {});
        }
      }

      // camera follow + clamp
      cam.current.cx += (p.x - cam.current.cx) * Math.min(1, dt * 5);
      cam.current.cy += (p.y - cam.current.cy) * Math.min(1, dt * 5);
      cam.current.cx = Math.max(8, Math.min(100, cam.current.cx));
      cam.current.cy = Math.max(8, Math.min(68, cam.current.cy));
      view.cx = cam.current.cx; view.cy = cam.current.cy; view.zoom = cam.current.zoom;

      // room + hint (throttled by change)
      const room = roomAt(p.x, p.y);
      if (room && room.name !== stateRef.current.room) {
        stateRef.current.room = room.name; setRoomName(room.name);
      }
      const h = nearestInteract();
      if ((h?.id ?? '') !== (stateRef.current.hint?.id ?? '')) {
        stateRef.current.hint = h; setHint(h);
      }

      // visitors wander
      for (const vis of visitors.current) {
        if (vis.path.length) {
          const t = vis.path[0];
          const dx = t.x - vis.x, dy = t.y - vis.y, d = Math.hypot(dx, dy);
          if (d < 0.15) vis.path.shift();
          else {
            vis.x += (dx / d) * 2.1 * dt; vis.y += (dy / d) * 2.1 * dt;
            vis.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
            vis.phase += dt * 9; vis.sitting = false;
          }
        } else {
          vis.wait -= dt;
          if (vis.wait <= 0) {
            vis.wait = 3 + Math.random() * 9;
            if (Math.random() < 0.25) { vis.sitting = true; }
            else {
              const r = ROOMS[Math.floor(Math.random() * ROOMS.length)];
              for (let t = 0; t < 12; t++) {
                const tx = r.x + 2 + Math.random() * (r.w - 4);
                const ty = r.y + 2 + Math.random() * (r.h - 4);
                if (!isBlocked(tx, ty)) { vis.path = findPath(vis.x, vis.y, tx, ty); break; }
              }
            }
          }
        }
      }
      // others interpolation
      for (const o of others.current.values()) {
        const dx = o.tx - o.x, dy = o.ty - o.y, d = Math.hypot(dx, dy);
        o.moving = d > 0.05;
        if (o.moving) {
          const s = Math.min(d, 5.2 * dt);
          o.x += (dx / d) * s; o.y += (dy / d) * s;
          o.phase += dt * 11;
          o.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
        }
      }

      // --- entities
      const entities: SceneEntity[] = [];
      const nameTag = (sx: number, sy: number, zoom: number, name: string, sub: string, color = '#f5e7c1') => {
        ctx2.font = `800 ${Math.max(10, 12 * zoom)}px system-ui, sans-serif`;
        ctx2.textAlign = 'center';
        const w = Math.max(ctx2.measureText(name).width, ctx2.measureText(sub).width) + 14;
        ctx2.fillStyle = 'rgba(10,8,18,.72)';
        ctx2.beginPath(); ctx2.roundRect(sx - w / 2, sy - 30 * zoom, w, sub ? 30 * zoom : 19 * zoom, 8 * zoom); ctx2.fill();
        ctx2.fillStyle = color;
        ctx2.fillText(name, sx, sy - (sub ? 18 : 13) * zoom);
        if (sub) {
          ctx2.font = `600 ${Math.max(9, 10 * zoom)}px system-ui, sans-serif`;
          ctx2.fillStyle = 'rgba(245,231,193,.75)';
          ctx2.fillText(sub, sx, sy - 5 * zoom);
        }
      };
      const bubble = (key: string, sx: number, sy: number, zoom: number) => {
        const b = bubbles.current.get(key);
        if (!b || performance.now() > b.until) return;
        ctx2.font = `600 ${Math.max(11, 13 * zoom)}px system-ui, sans-serif`;
        const w = Math.min(220, ctx2.measureText(b.text).width + 20);
        ctx2.fillStyle = 'rgba(248,244,232,.96)';
        ctx2.beginPath(); ctx2.roundRect(sx - w / 2, sy - 34 * zoom, w, 26 * zoom, 12 * zoom); ctx2.fill();
        ctx2.beginPath();
        ctx2.moveTo(sx - 6 * zoom, sy - 9 * zoom); ctx2.lineTo(sx + 6 * zoom, sy - 9 * zoom); ctx2.lineTo(sx, sy - 1 * zoom);
        ctx2.closePath(); ctx2.fill();
        ctx2.fillStyle = '#241a10'; ctx2.textAlign = 'center';
        ctx2.fillText(b.text, sx, sy - 16 * zoom, w - 12);
      };
      const charH = 104;

      for (const vis of visitors.current) {
        entities.push({
          x: vis.x, y: vis.y,
          draw: (c, sx, sy, zoom) => {
            drawCharacter(c, sx, sy, charH * zoom, vis.appearance, null,
              { dir: vis.dir, moving: vis.path.length > 0, phase: vis.phase, sitting: vis.sitting });
          },
        });
      }
      for (const n of NPCS) {
        entities.push({
          x: n.x, y: n.y,
          draw: (c, sx, sy, zoom) => {
            drawCharacter(c, sx, sy, charH * zoom, { ...n.appearance, outfit: n.outfit }, null,
              { dir: n.dir, moving: false, phase: 0 });
            nameTag(sx, sy - charH * zoom - 4, zoom, n.name, n.role, '#ffd76a');
            bubble(`npc-${n.id}`, sx, sy - charH * zoom - 40 * zoom, zoom);
          },
        });
      }
      for (const o of others.current.values()) {
        entities.push({
          x: o.x, y: o.y,
          draw: (c, sx, sy, zoom) => {
            drawCharacter(c, sx, sy, charH * zoom, o.appearance ?? {}, o.equipped ?? null,
              { dir: o.dir, moving: o.moving, phase: o.phase });
            nameTag(sx, sy - charH * zoom - 4, zoom,
              `${o.country ? flagOf(o.country) + ' ' : ''}${o.nickname}`,
              `Ур. ${o.level ?? 1}${o.status ? ' · ' + o.status : ''}`);
            bubble(String(o.userId ?? o.gameId ?? o.nickname), sx, sy - charH * zoom - 40 * zoom, zoom);
          },
        });
      }
      entities.push({
        x: p.x, y: p.y, depth: p.x + p.y + 0.01,
        draw: (c, sx, sy, zoom) => {
          if (showMarkerRef.current) {
            const bobY = Math.sin(now / 380) * 3 * zoom;
            c.fillStyle = '#ffd76a';
            c.beginPath();
            c.moveTo(sx - 7 * zoom, sy - charH * zoom - 26 * zoom + bobY);
            c.lineTo(sx + 7 * zoom, sy - charH * zoom - 26 * zoom + bobY);
            c.lineTo(sx, sy - charH * zoom - 15 * zoom + bobY);
            c.closePath(); c.fill();
          }
          drawCharacter(c, sx, sy, charH * zoom, me?.appearance ?? {}, me?.equipped ?? null,
            { dir: p.dir, moving: p.moving, phase: p.phase, sitting: p.sitting });
          if (drinkRef.current) {
            const d = DRINKS.find(dd => dd.id === drinkRef.current);
            if (d) {
              c.fillStyle = 'rgba(200,230,255,.85)';
              c.beginPath(); c.roundRect(sx + 20 * zoom, sy - 44 * zoom, 9 * zoom, 14 * zoom, 3 * zoom); c.fill();
              c.fillStyle = d.c;
              c.fillRect(sx + 21 * zoom, sy - 38 * zoom, 7 * zoom, 7 * zoom);
            }
          }
          bubble(String(me?.id ?? me?.gameId ?? 'me'), sx, sy - charH * zoom - 34 * zoom, zoom);
        },
      });

      drawScene(ctx2, view, entities, { time: now / 1000, player: p, route: routeRef.current });

      // minimap
      const mini = miniRef.current;
      if (mini) {
        const mc = mini.getContext('2d')!;
        const mw = mini.width, mh = mini.height;
        mc.clearRect(0, 0, mw, mh);
        mc.fillStyle = 'rgba(12,10,20,.9)'; mc.fillRect(0, 0, mw, mh);
        const sx = mw / 108, sy = mh / 76;
        for (const r of ROOMS) {
          mc.fillStyle = roomAt(p.x, p.y)?.id === r.id ? 'rgba(212,175,55,.5)' : 'rgba(120,110,150,.35)';
          mc.fillRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy);
          mc.strokeStyle = 'rgba(212,175,55,.6)'; mc.strokeRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy);
        }
        mc.fillStyle = '#7dd3fc';
        for (const o of others.current.values()) { mc.beginPath(); mc.arc(o.x * sx, o.y * sy, 2.4, 0, Math.PI * 2); mc.fill(); }
        mc.fillStyle = '#ffd76a';
        mc.beginPath(); mc.arc(p.x * sx, p.y * sy, 3.4, 0, Math.PI * 2); mc.fill();
        mc.strokeStyle = '#fff'; mc.stroke();
      }
    };
    raf = requestAnimationFrame(step);
    return () => { running = false; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearestInteract]);

  const showMarkerRef = useRef(true);
  showMarkerRef.current = showMarker;
  const drinkRef = useRef<string | null>(null);
  drinkRef.current = drink;

  /* ---------- input ---------- */
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
      keys.current.add(key);
      if (key === 'e') interact(stateRef.current.hint);
      if (key === 'm') setMapOpen(v => !v);
      if (key === 'enter') setChatOpen(true);
      if (key === 'escape') { setMapOpen(false); setNpcTalk(null); setBarOpen(false); setCard(null); setLeaders(null); }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [interact]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
    downAt.current = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0) {
        cam.current.zoom = Math.max(0.45, Math.min(2.2, cam.current.zoom * (d / pinchDist.current)));
      }
      pinchDist.current = d;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const d0 = downAt.current;
    downAt.current = null;
    if (!d0 || performance.now() - d0.t > 350) return;
    if (Math.hypot(e.clientX - d0.x, e.clientY - d0.y) > 14) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const wrap = wrapRef.current!;
    const view: View = { cx: cam.current.cx, cy: cam.current.cy, zoom: cam.current.zoom, w: wrap.clientWidth, h: wrap.clientHeight };
    const w = unproj(view, e.clientX - rect.left, e.clientY - rect.top);
    // clicked a person?
    for (const o of others.current.values())
      if (Math.hypot(o.x - w.x, o.y - w.y) < 1.1) { setCard(o); return; }
    for (const n of NPCS)
      if (Math.hypot(n.x - w.x, n.y - w.y) < 1.1) {
        if (Math.hypot(n.x - player.current.x, n.y - player.current.y) < 3.2) {
          setNpcTalk(n); setNpcReply(n.greeting);
        } else goTo(n.x, n.y + 1.4, true);
        return;
      }
    for (const vis of visitors.current)
      if (Math.hypot(vis.x - w.x, vis.y - w.y) < 1.1) {
        setCard({ nickname: vis.name, level: '—', status: 'NPC · BOT', appearance: vis.appearance, bot: true });
        return;
      }
    // clicked an interactable object -> walk to it, interact on arrival via hint
    const obj = OBJECTS.find(o => o.action && w.x >= o.x - 0.4 && w.x <= o.x + o.w + 0.4 && w.y >= o.y - 0.4 && w.y <= o.y + o.h + 0.4);
    if (obj) {
      const cx = Math.max(obj.x - 1, Math.min(obj.x + obj.w + 1, player.current.x));
      goTo(cx, obj.y + obj.h + 1.1, false);
      return;
    }
    goTo(w.x, w.y, false);
  };
  const onWheel = (e: React.WheelEvent) => {
    cam.current.zoom = Math.max(0.45, Math.min(2.2, cam.current.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
  };

  const switchChannel = async (ch: number) => {
    setChannel(ch);
    try {
      await api.post('/api/world/leave', {}).catch(() => {});
      const r = await api.post('/api/world/enter', { channel: ch });
      others.current.clear();
      ingestPlayers(r?.players);
      toast(`Канал Casino #${ch}`);
    } catch { toast(`Канал Casino #${ch}`); }
  };

  const tutorialSteps = [
    'София: Добро пожаловать! Двигайтесь WASD, джойстиком или нажатием на пол.',
    'Откройте карту кнопкой M или мини-картой — маршрут построится сам.',
    'Подойдите к столам и автоматам: кнопка E запускает игру.',
    'В галерее — магазины, в баре — напитки, в Black Room — VIP.',
    'Чат — Enter. Хорошего вечера в Grand Casino!',
  ];
  const finishTutorial = () => {
    setTutorial(-1);
    try { localStorage.setItem('lc-world-tutorial', '1'); } catch { /* noop */ }
    api.post('/api/world/tutorial-done', {}).catch(() => {});
    toast('Косметический предмет «Гость Grand Casino» получен');
  };

  const mapTargets = [
    ...ROOMS.map(r => ({ label: r.name, room: r.id as RoomId })),
    ...NPCS.map(n => ({ label: `${n.name} · ${n.role}`, room: n.room })),
    ...OBJECTS.filter(o => o.action?.type === 'game' && o.label)
      .filter((o, i, arr) => arr.findIndex(x => x.label === o.label) === i)
      .map(o => ({ label: o.label!, room: o.room, obj: o })),
  ].filter(t => t.label.toLowerCase().includes(mapQuery.toLowerCase()));

  const xpPct = Math.min(100, ((me?.xp ?? 0) % 1000) / 10);

  return (
    <div ref={wrapRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#07050c', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', cursor: 'pointer' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={onWheel} />

      {/* HUD top-left: player */}
      <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 20, ...btn, cursor: 'default', minWidth: 150 }}>
        <div style={{ fontSize: 14 }}>{me?.country ? flagOf(me.country) + ' ' : ''}{me?.nickname ?? 'Гость'}</div>
        <div style={{ fontSize: 11.5, opacity: 0.85 }}>Уровень {me?.level ?? 1} · ID {me?.gameId ?? '—'}</div>
        <div style={{ height: 5, background: 'rgba(255,255,255,.15)', borderRadius: 3, marginTop: 5 }}>
          <div style={{ height: '100%', width: xpPct + '%', background: '#ffd76a', borderRadius: 3 }} />
        </div>
      </div>

      {/* HUD top-center: balances + room */}
      <div style={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)', zIndex: 20, textAlign: 'center' }}>
        <div style={{ ...btn, cursor: 'default', display: 'inline-block' }}>
          {fmt(me?.chips ?? me?.wallet?.chips ?? 0)} фишек · {fmt(me?.pearls ?? me?.wallet?.pearls ?? 0)} жемчужин
        </div>
        <div style={{ color: '#f5e7c1', fontFamily: 'Georgia, serif', fontWeight: 800, marginTop: 5, textShadow: '0 2px 8px #000' }}>
          {roomName}
        </div>
      </div>

      {/* HUD top-right: minimap + channel */}
      <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 20, textAlign: 'right' }}>
        <canvas ref={miniRef} width={148} height={104}
          style={{ borderRadius: 12, border: '1px solid rgba(212,175,55,.6)', cursor: 'pointer', display: 'block' }}
          onClick={() => setMapOpen(true)} />
        <div style={{ marginTop: 6, display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
          <select value={channel} onChange={e => switchChannel(Number(e.target.value))}
            style={{ ...btn, padding: '6px 8px' }} aria-label="Канал">
            {(channels.length ? channels : [1, 2, 3, 4].map(id => ({ id, players: id === 1 ? onlineCount : 0 })))
              .map((c: any) => (
                <option key={c.id ?? c.channel} value={c.id ?? c.channel}>
                  Casino #{c.id ?? c.channel} · {c.players ?? c.count ?? 0}/30
                </option>
              ))}
          </select>
          <button style={btn} onClick={() => setShowMarker(v => !v)} title="Маркер персонажа">
            {showMarker ? '◆' : '◇'}
          </button>
        </div>
        <div style={{ color: '#bfe3ff', fontSize: 11.5, marginTop: 4, textShadow: '0 1px 6px #000' }}>
          Онлайн в мире: {onlineCount}
        </div>
      </div>

      {/* joystick */}
      <div
        style={{
          position: 'absolute', left: 18, bottom: 86, width: 116, height: 116, borderRadius: '50%',
          background: 'rgba(16,13,24,.45)', border: '1px solid rgba(212,175,55,.5)', zIndex: 20, touchAction: 'none',
        }}
        onPointerDown={e => { joy.current.active = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={e => {
          if (!joy.current.active) return;
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          joy.current.dx = Math.max(-1, Math.min(1, (e.clientX - r.left - 58) / 44));
          joy.current.dy = Math.max(-1, Math.min(1, (e.clientY - r.top - 58) / 44));
        }}
        onPointerUp={() => { joy.current = { dx: 0, dy: 0, active: false }; }}
        onPointerCancel={() => { joy.current = { dx: 0, dy: 0, active: false }; }}
      >
        <div style={{
          position: 'absolute', left: '50%', top: '50%', width: 48, height: 48, borderRadius: '50%',
          background: 'rgba(212,175,55,.35)', border: '1px solid rgba(255,215,106,.8)',
          transform: `translate(calc(-50% + ${joy.current.dx * 30}px), calc(-50% + ${joy.current.dy * 30}px))`,
        }} />
      </div>

      {/* bottom bar */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 12, zIndex: 20, display: 'flex', justifyContent: 'center', gap: 8, padding: '0 10px', flexWrap: 'wrap' }}>
        <button style={btn} onClick={onExit}>← Меню</button>
        <button style={btn} onClick={() => setChatOpen(v => !v)}>Чат</button>
        <button style={btn} onClick={() => setMapOpen(true)}>Карта</button>
        {hint?.action && (
          <button style={{ ...btn, background: 'rgba(120,84,10,.92)', color: '#fff3d6', fontSize: 14.5 }}
            onClick={() => interact(hint)}>
            E · {hint.action.hint}
          </button>
        )}
      </div>

      {/* tutorial */}
      {tutorial >= 0 && (
        <div style={{ ...panel, bottom: 150 }}>
          <div style={{ fontFamily: 'Georgia, serif', fontWeight: 800, color: '#ffd76a', marginBottom: 6 }}>
            Экскурсия по Grand Casino · {tutorial + 1}/{tutorialSteps.length}
          </div>
          <div style={{ fontSize: 14.5, lineHeight: 1.45 }}>{tutorialSteps[tutorial]}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            {tutorial < tutorialSteps.length - 1
              ? <button style={btn} onClick={() => setTutorial(tutorial + 1)}>Далее</button>
              : <button style={btn} onClick={finishTutorial}>Завершить и получить подарок</button>}
            <button style={{ ...btn, opacity: 0.8 }} onClick={finishTutorial}>Пропустить</button>
          </div>
        </div>
      )}

      {/* NPC dialog */}
      {npcTalk && (
        <div style={panel}>
          <div style={{ fontFamily: 'Georgia, serif', fontWeight: 800, color: '#ffd76a', fontSize: 17 }}>
            {npcTalk.name} <span style={{ fontSize: 12.5, opacity: 0.8 }}>· {npcTalk.role}</span>
          </div>
          <div style={{ margin: '10px 0', fontSize: 14.5, lineHeight: 1.5 }}>{npcReply}</div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {npcTalk.topics.map((t: any) => (
              <button key={t.label} style={btn} onClick={() => talkToNpc(t.label, t.goto)}>{t.label}</button>
            ))}
            {npcTalk.topics.some((t: any) => t.goto) && (
              <button style={btn} onClick={() => talkToNpc('Покажи дорогу', npcTalk.topics.find((t: any) => t.goto)?.goto)}>
                Покажи дорогу
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 12 }}>
            <input value={npcText} onChange={e => setNpcText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && npcText.trim()) { talkToNpc(npcText.trim()); setNpcText(''); } }}
              placeholder="Написать…" style={{
                flex: 1, background: 'rgba(255,255,255,.08)', border: '1px solid rgba(212,175,55,.4)',
                borderRadius: 10, color: '#f2ede2', padding: '9px 12px', fontSize: 14,
              }} />
            <button style={btn} onClick={() => { if (npcText.trim()) { talkToNpc(npcText.trim()); setNpcText(''); } }}>Спросить</button>
            <button style={btn} onClick={() => setNpcTalk(null)}>✕</button>
          </div>
        </div>
      )}

      {/* bar menu */}
      {barOpen && (
        <div style={panel}>
          <div style={{ fontFamily: 'Georgia, serif', fontWeight: 800, color: '#ffd76a', fontSize: 17, marginBottom: 4 }}>
            Бар Grand Casino
          </div>
          <div style={{ fontSize: 12.5, opacity: 0.8, marginBottom: 10 }}>
            Напитки — косметика на вашем столике. Шансы игр не меняются.
          </div>
          {DRINKS.map(d => (
            <button key={d.id} onClick={() => buyDrink(d)} style={{
              display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center',
              background: 'rgba(255,255,255,.05)', border: '1px solid rgba(212,175,55,.3)',
              borderRadius: 12, padding: '10px 14px', marginBottom: 7, color: '#f2ede2', cursor: 'pointer', fontSize: 14.5,
            }}>
              <span><span style={{
                display: 'inline-block', width: 12, height: 16, borderRadius: 3, background: d.c,
                marginRight: 10, verticalAlign: -3, border: '1px solid rgba(255,255,255,.5)',
              }} />{d.name}</span>
              <b style={{ color: '#ffd76a' }}>{d.price ? fmt(d.price) + ' фишек' : 'Бесплатно'}</b>
            </button>
          ))}
          <button style={{ ...btn, width: '100%' }} onClick={() => setBarOpen(false)}>Закрыть</button>
        </div>
      )}

      {/* map */}
      {mapOpen && (
        <div style={{ ...panel, bottom: 70, width: 'min(560px,96vw)' }}>
          <div style={{ fontFamily: 'Georgia, serif', fontWeight: 800, color: '#ffd76a', fontSize: 17, marginBottom: 8 }}>
            Карта Grand Casino
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, marginBottom: 10 }}>
            {ROOMS.map(r => (
              <button key={r.id} style={{ ...btn, fontSize: 12, padding: '9px 4px' }}
                onClick={() => { goToRoom(r.id); setMapOpen(false); }}>
                {r.name}
              </button>
            ))}
          </div>
          <input value={mapQuery} onChange={e => setMapQuery(e.target.value)} placeholder="Поиск зала, игры или NPC…"
            style={{
              width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,.08)',
              border: '1px solid rgba(212,175,55,.4)', borderRadius: 10, color: '#f2ede2',
              padding: '9px 12px', fontSize: 14, marginBottom: 8,
            }} />
          <div style={{ maxHeight: 210, overflowY: 'auto' }}>
            {mapTargets.slice(0, 30).map((t: any, i) => (
              <button key={i} style={{
                display: 'block', width: '100%', textAlign: 'left', background: 'transparent',
                border: 'none', borderBottom: '1px solid rgba(255,255,255,.08)', color: '#f2ede2',
                padding: '8px 4px', cursor: 'pointer', fontSize: 14,
              }} onClick={() => {
                if (t.obj) goTo(t.obj.x + t.obj.w / 2, t.obj.y + t.obj.h + 1.2, true);
                else goToRoom(t.room);
                setMapOpen(false);
              }}>
                {t.label} <span style={{ opacity: 0.6 }}>· идти</span>
              </button>
            ))}
          </div>
          <button style={{ ...btn, width: '100%', marginTop: 10 }} onClick={() => setMapOpen(false)}>Закрыть</button>
        </div>
      )}

      {/* chat */}
      {chatOpen && (
        <div style={{ ...panel, bottom: 70, left: 12, transform: 'none', width: 'min(360px,92vw)' }}>
          <div style={{ fontWeight: 800, color: '#ffd76a', marginBottom: 8 }}>Локальный чат</div>
          <div style={{ maxHeight: 180, overflowY: 'auto', fontSize: 13.5, lineHeight: 1.5 }}>
            {chatLog.length === 0 && <div style={{ opacity: 0.7 }}>Сообщений пока нет. Напишите первым.</div>}
            {chatLog.map((m, i) => (
              <div key={i}><b style={{ color: '#ffd76a' }}>{m.nickname ?? 'Игрок'}:</b> {m.text}</div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 10 }}>
            <input value={chatText} onChange={e => setChatText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') sendChat(); }}
              placeholder="Сообщение рядом…" style={{
                flex: 1, background: 'rgba(255,255,255,.08)', border: '1px solid rgba(212,175,55,.4)',
                borderRadius: 10, color: '#f2ede2', padding: '9px 12px', fontSize: 14,
              }} />
            <button style={btn} onClick={sendChat}>→</button>
          </div>
        </div>
      )}

      {/* player card */}
      {card && (
        <div style={{ ...panel, width: 'min(340px,92vw)' }}>
          <div style={{ fontFamily: 'Georgia, serif', fontWeight: 800, color: '#ffd76a', fontSize: 17 }}>
            {card.country ? flagOf(card.country) + ' ' : ''}{card.nickname}
          </div>
          <div style={{ fontSize: 13.5, opacity: 0.9, margin: '6px 0 12px', lineHeight: 1.6 }}>
            {card.gameId ? `ID ${card.gameId} · ` : ''}Уровень {card.level ?? 1}
            {card.status ? ` · ${card.status}` : ''}
            {card.bot ? ' · фоновый посетитель' : ''}
          </div>
          {!card.bot && (
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <button style={btn} onClick={() => toast('Заявка в друзья отправлена')}>В друзья</button>
              <button style={btn} onClick={() => { setCard(null); setChatOpen(true); }}>Написать</button>
              <button style={btn} onClick={() => toast('Приглашение за стол отправлено')}>Пригласить за стол</button>
              <button style={btn} onClick={() => toast('Жалоба отправлена модерации')}>Пожаловаться</button>
            </div>
          )}
          <button style={{ ...btn, width: '100%', marginTop: 12 }} onClick={() => setCard(null)}>Закрыть</button>
        </div>
      )}

      {/* leaders */}
      {leaders && (
        <div style={{ ...panel, width: 'min(380px,92vw)' }}>
          <div style={{ fontFamily: 'Georgia, serif', fontWeight: 800, color: '#ffd76a', fontSize: 17, marginBottom: 10 }}>
            Доска лидеров
          </div>
          {leaders.length === 0 && <div style={{ opacity: 0.8 }}>Пока пусто.</div>}
          {leaders.slice(0, 10).map((l: any, i: number) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 2px', borderBottom: '1px solid rgba(255,255,255,.08)', fontSize: 14 }}>
              <span>{i + 1}. {l.nickname ?? l.name ?? 'Игрок'}</span>
              <b style={{ color: '#ffd76a' }}>{fmt(l.value ?? l.xp ?? l.rating ?? 0)}</b>
            </div>
          ))}
          <button style={{ ...btn, width: '100%', marginTop: 12 }} onClick={() => setLeaders(null)}>Закрыть</button>
        </div>
      )}
    </div>
  );
}
