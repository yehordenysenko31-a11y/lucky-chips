// Lucky Chips Grand Casino — virtual world screen (10.1 World Remaster).
// Canvas isometric engine + modern game HUD. Lazy-loaded (default export).
// Map/render/character modules are owned separately; this file owns HUD,
// minimap, controls, camera, interactions and network presence.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmt } from '../api';
import { flagOf } from '../Social';
import {
  ROOMS, OBJECTS, NPCS, DRINKS, SPAWN, roomAt, isBlocked,
  type WorldObject, type RoomId,
} from './map';
import { drawScene, unproj, type View, type SceneEntity } from './render';
import { drawCharacter, dirFromVector } from './character';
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

const FONT = "'Inter','Segoe UI',system-ui,-apple-system,'Helvetica Neue',Arial,sans-serif";
const GOLD = '#e8c46a';
const glass: React.CSSProperties = {
  background: 'linear-gradient(160deg, rgba(24,20,34,.88), rgba(12,10,20,.86))',
  border: '1px solid rgba(255,255,255,.10)',
  boxShadow: '0 10px 30px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.07)',
  backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
  color: '#f4f1e8', fontFamily: FONT,
};
const chipBtn: React.CSSProperties = {
  ...glass, borderRadius: 999, padding: '7px 13px', fontWeight: 700, fontSize: 13,
  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7, lineHeight: 1,
};
const panel: React.CSSProperties = {
  ...glass, position: 'absolute', left: '50%', transform: 'translateX(-50%)',
  bottom: 96, width: 'min(480px,94vw)', borderRadius: 20, padding: 18, zIndex: 40,
  maxHeight: '64vh', overflowY: 'auto',
};
const inputStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, background: 'rgba(255,255,255,.07)',
  border: '1px solid rgba(255,255,255,.14)', borderRadius: 12,
  color: '#f4f1e8', padding: '10px 13px', fontSize: 14, fontFamily: FONT, outline: 'none',
};

/* ---------- world bounds / safe spawn ---------- */
const BOUNDS = (() => {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const r of ROOMS) {
    minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
  }
  return { minX, minY, maxX, maxY };
})();

function nearestFree(x: number, y: number): { x: number; y: number } {
  if (roomAt(x, y) && !isBlocked(x, y)) return { x, y };
  for (let rad = 0.5; rad <= 14; rad += 0.5) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      const cx = x + Math.cos(a) * rad, cy = y + Math.sin(a) * rad;
      if (roomAt(cx, cy) && !isBlocked(cx, cy)) return { x: cx, y: cy };
    }
  }
  return { x: SPAWN.x, y: SPAWN.y };
}
const safePoint = (p: any) =>
  p && Number.isFinite(p.x) && Number.isFinite(p.y) ? nearestFree(p.x, p.y) : nearestFree(SPAWN.x, SPAWN.y);

/* ---------- minimap static layer (real geometry) ---------- */
const FLOOR_COLOR: Record<string, string> = {
  marble: '#3d3a4a', 'carpet-red': '#5c1a28', 'carpet-green': '#173d2a',
  'carpet-purple': '#33204d', wood: '#3a2a1c', 'black-marble': '#17171f',
};
let miniStatic: HTMLCanvasElement | null = null;
function buildMinimapStatic(): HTMLCanvasElement {
  if (miniStatic) return miniStatic;
  const S = 4; // px per tile
  const c = document.createElement('canvas');
  c.width = (BOUNDS.maxX - BOUNDS.minX) * S;
  c.height = (BOUNDS.maxY - BOUNDS.minY) * S;
  const g = c.getContext('2d')!;
  const X = (x: number) => (x - BOUNDS.minX) * S;
  const Y = (y: number) => (y - BOUNDS.minY) * S;
  g.fillStyle = '#0a0912'; g.fillRect(0, 0, c.width, c.height);
  for (const r of ROOMS) {
    g.fillStyle = FLOOR_COLOR[r.floor] ?? '#333';
    g.fillRect(X(r.x), Y(r.y), r.w * S, r.h * S);
    // subtle floor pattern
    g.fillStyle = 'rgba(255,255,255,.045)';
    for (let x = r.x; x < r.x + r.w; x += 2)
      for (let y = r.y + ((x / 2) % 2); y < r.y + r.h; y += 2)
        g.fillRect(X(x), Y(y), S, S);
  }
  // furniture / tables / shops as footprints
  for (const o of OBJECTS) {
    if (!o.solid && o.kind !== 'rug') continue;
    let col = 'rgba(210,200,180,.28)';
    if (o.action?.type === 'game') col = o.kind === 'slot' ? '#b06ee8' : '#2f9e63';
    else if (o.action?.type === 'shop') col = '#e8b34a';
    else if (o.action?.type === 'bar') col = '#5aa7d6';
    else if (o.kind === 'fountain') col = '#4ab3d6';
    else if (o.kind === 'sofa' || o.kind === 'armchair') col = 'rgba(150,60,80,.75)';
    else if (o.kind === 'rug') col = 'rgba(140,30,45,.35)';
    g.fillStyle = col;
    g.fillRect(X(o.x), Y(o.y), Math.max(2, o.w * S), Math.max(2, o.h * S));
  }
  // walls: sample room perimeters, gaps appear where doors are
  g.fillStyle = '#e9e2cf';
  const step = 0.25;
  for (const r of ROOMS) {
    for (let x = r.x; x <= r.x + r.w; x += step) {
      if (isBlocked(x, r.y, 0.05)) g.fillRect(X(x) - 1, Y(r.y) - 1.6, 2.4, 3.2);
      if (isBlocked(x, r.y + r.h, 0.05)) g.fillRect(X(x) - 1, Y(r.y + r.h) - 1.6, 2.4, 3.2);
    }
    for (let y = r.y; y <= r.y + r.h; y += step) {
      if (isBlocked(r.x, y, 0.05)) g.fillRect(X(r.x) - 1.6, Y(y) - 1, 3.2, 2.4);
      if (isBlocked(r.x + r.w, y, 0.05)) g.fillRect(X(r.x + r.w) - 1.6, Y(y) - 1, 3.2, 2.4);
    }
  }
  // VIP gold outline
  const vip = ROOMS.find(r => r.id === 'vip');
  if (vip) {
    g.strokeStyle = GOLD; g.lineWidth = 2;
    g.strokeRect(X(vip.x) + 1, Y(vip.y) + 1, vip.w * S - 2, vip.h * S - 2);
  }
  miniStatic = c;
  return c;
}

/* ---------- visitors ---------- */
const VISITOR_NAMES = ['Гость', 'Турист', 'VIP-гость', 'Игрок', 'Коллекционер', 'Любитель бильярда',
  'Посетитель лаунжа', 'Деловой гость', 'Путешественница', 'Меломан', 'Стиляга', 'Новичок',
  'Постоянный клиент', 'Вечерний гость', 'Бизнесмен', 'Любитель покера'];
const OUTFITS = ['suit', 'tuxedo', 'blazer', 'dress_elegant', 'dress_casual', 'shirt', 'hoodie', 'suit_white'];
const HAIR = ['#1a1a1a', '#3a2113', '#6e4423', '#c98a3a', '#8a2b3f', '#4a4a4a', '#e8dcc0'];

function makeVisitors(): Visitor[] {
  const out: Visitor[] = [];
  for (let i = 0; i < 26; i++) {
    const room = ROOMS[i % ROOMS.length];
    let x = room.x + room.w / 2, y = room.y + room.h / 2;
    for (let t = 0; t < 40; t++) {
      const cx = room.x + 2 + Math.random() * (room.w - 4);
      const cy = room.y + 2 + Math.random() * (room.h - 4);
      if (!isBlocked(cx, cy)) { x = cx; y = cy; break; }
    }
    const f = i % 2 === 0;
    out.push({
      id: i, name: VISITOR_NAMES[i % VISITOR_NAMES.length], x, y, dir: 2, phase: Math.random() * 6,
      appearance: {
        gender: f ? 'f' : 'm', skin: i % 10, hairStyle: (i * 3) % 20,
        hairColor: HAIR[i % HAIR.length], body: 2 + (i % 5), faceShape: i % 4,
        eyeColor: '#4a2f1d', beard: f ? 0 : i % 3, tattoo: i % 7 === 0 ? 1 : 0,
        makeup: f ? 1 : 0, outfit: OUTFITS[i % OUTFITS.length],
      },
      outfit: OUTFITS[i % OUTFITS.length], path: [], wait: Math.random() * 6, sitting: false,
    });
  }
  return out;
}

const STAKES: Record<string, string> = {
  roulette: 'Ставки 10 – 10 000', blackjack: 'Ставки 100 – 5 000', durak: 'Ставки от 0 · рейтинг',
  dice: 'Ставки 10 – 5 000', hilo: 'Ставки 10 – 5 000', poker: 'Блайнды 10/20',
  slots: 'Ставки 10 – 1 000', plinko: 'Ставки 10 – 1 000', keno: 'Ставки 10 – 1 000',
  scratch: 'Билет от 50', billiard: 'Матч · рейтинг', wheel: 'Бесплатно по таймеру',
};

/* ---------- small SVG icons ---------- */
const Ico = ({ d, size = 19 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
const ICONS = {
  menu: 'M4 6h16M4 12h16M4 18h10',
  chat: 'M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5z',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14',
  bag: 'M5 8h14l-1 12H6L5 8zm4 0a3 3 0 0 1 6 0',
  friends: 'M16 19a4 4 0 0 0-8 0m8-9a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm5 9a4 4 0 0 0-3-3.9M17.5 7.1a3 3 0 0 1 0 5.8',
  quests: 'M6 3h12v18l-3-2.2L12 21l-3-2.2L6 21V3zm3 5h6m-6 4h6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8-3a8 8 0 0 1-.1 1.2l2 1.6-2 3.4-2.4-1a8 8 0 0 1-2 1.2L15 21h-4l-.5-2.6a8 8 0 0 1-2-1.2l-2.4 1-2-3.4 2-1.6A8 8 0 0 1 4 12a8 8 0 0 1 .1-1.2l-2-1.6 2-3.4 2.4 1a8 8 0 0 1 2-1.2L9 3h4l.5 2.6a8 8 0 0 1 2 1.2l2.4-1 2 3.4-2 1.6c.06.4.1.8.1 1.2z',
  chip: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  pearl: 'M7 4h10l3 5-8 11L4 9l3-5zm-3 5h16M12 20 8.5 9 12 4l3.5 5L12 20',
  pin: 'M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
};

export default function World({ ctx, onExit, onOpenGame, onOpenShop, me: meProp }: WorldProps) {
  const me = meProp ?? ctx?.me ?? {};
  const user = me.user ?? me;
  const nickname: string = user.nickname ?? me.nickname ?? 'Гость';
  const appearance = user.appearance ?? me.appearance ?? {};
  const equipped = me.equipped ?? user.equipped ?? null;
  const level = user.level ?? me.level ?? 1;
  const gameId = user.gameId ?? me.gameId;
  const country = user.country ?? me.country;
  const chips = me.wallet?.chips ?? me.chips ?? user.chips ?? 0;
  const pearls = me.wallet?.pearls ?? me.pearls ?? user.pearls ?? 0;
  const xpPct = (() => {
    const xp = user.xp ?? me.xp ?? 0, lo = user.xpForLevel ?? 0, hi = user.xpForNext ?? 0;
    return hi > lo ? Math.max(0, Math.min(100, (xp - lo) / (hi - lo) * 100)) : Math.min(100, (xp % 1000) / 10);
  })();
  const rankLabel: string | null = me.pinnedRank?.label ?? me.pinnedRank?.rank?.name ?? user.title ?? me.title ?? null;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const bigMapRef = useRef<HTMLCanvasElement>(null);
  const avatarRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const startPos = useMemo(() => {
    try { return safePoint(JSON.parse(sessionStorage.getItem('lc-world-pos') ?? 'null')); }
    catch { return safePoint(null); }
  }, []);
  const player = useRef({
    x: startPos.x, y: startPos.y, dir: 2, angle: Math.PI / 2, phase: 0,
    moving: false, sitting: false, path: [] as { x: number; y: number }[],
  });
  const cam = useRef({ cx: startPos.x, cy: startPos.y, zoom: 1, zoomTouched: false });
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

  const [roomName, setRoomName] = useState(() => roomAt(startPos.x, startPos.y)?.name ?? 'Главный вход');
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [showMarker, setShowMarker] = useState(true);
  const [showTags, setShowTags] = useState(true);
  const [drink, setDrink] = useState<string | null>(null);
  const [joyVec, setJoyVec] = useState({ dx: 0, dy: 0 });
  const [controlMode, setControlMode] = useState<'auto' | 'touch' | 'desktop'>(() => {
    try { return (localStorage.getItem('lc-world-controls') as any) || 'auto'; } catch { return 'auto'; }
  });
  const [isTouch, setIsTouch] = useState(() =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window));
  const [tutorial, setTutorial] = useState<number>(() => {
    try { return localStorage.getItem('lc-world-tutorial') ? -1 : 0; } catch { return 0; }
  });
  const [leaders, setLeaders] = useState<any[] | null>(null);
  const stateRef = useRef({ hint: null as WorldObject | null, room: '' as string });
  const channelRef = useRef(1);
  channelRef.current = channel;
  const showMarkerRef = useRef(true); showMarkerRef.current = showMarker;
  const showTagsRef = useRef(true); showTagsRef.current = showTags;
  const drinkRef = useRef<string | null>(null); drinkRef.current = drink;
  const meRef = useRef({ appearance, equipped, id: user.id ?? me.id, gameId });
  meRef.current = { appearance, equipped, id: user.id ?? me.id, gameId };

  const touchUI = controlMode === 'touch' || (controlMode === 'auto' && isTouch);
  const toast = useCallback((m: string) => ctx?.toast?.(m), [ctx]);

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    const on = () => setIsTouch(!!mq?.matches || 'ontouchstart' in window);
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);

  /* avatar bust */
  useEffect(() => {
    const c = avatarRef.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    const grad = g.createRadialGradient(24, 18, 4, 24, 24, 30);
    grad.addColorStop(0, '#3a2c50'); grad.addColorStop(1, '#171126');
    g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);
    try { drawCharacter(g, 24, 62, 58, appearance, equipped, { dir: 2, moving: false, phase: 0 }); }
    catch { /* avatar is decorative */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(appearance), JSON.stringify(equipped)]);

  const savePos = useCallback(() => {
    try {
      sessionStorage.setItem('lc-world-pos',
        JSON.stringify({ x: player.current.x, y: player.current.y }));
    } catch { /* noop */ }
  }, []);

  const goTo = useCallback((x: number, y: number, showRoute = false) => {
    const p = player.current;
    const t = nearestFree(x, y);
    const path = findPath(p.x, p.y, t.x, t.y);
    if (path.length) {
      p.path = path; p.sitting = false;
      routeRef.current = showRoute ? path : [];
    }
    return path.length > 0;
  }, []);

  const goToRoom = useCallback((roomId: RoomId) => {
    const r = ROOMS.find(rr => rr.id === roomId);
    if (!r) return;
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
    const onVis = () => { if (document.hidden) savePos(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      dead = true;
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVis);
      api.post('/api/world/leave', {}).catch(() => {});
      savePos();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function ingestPlayers(list: any) {
    if (!Array.isArray(list)) return;
    const seen = new Set<string>();
    for (const p of list) {
      const key = String(p.userId ?? p.gameId ?? p.nickname ?? '');
      if (!key) continue;
      if (meRef.current.id != null && String(p.userId) === String(meRef.current.id)) continue;
      if (meRef.current.gameId != null && String(p.gameId) === String(meRef.current.gameId)) continue;
      seen.add(key);
      const cur = others.current.get(key);
      if (cur) {
        cur.tx = p.x ?? cur.tx; cur.ty = p.y ?? cur.ty;
        cur.dir = p.dir ?? cur.dir; cur.room = p.room; cur.status = p.status;
        cur.appearance = p.appearance ?? cur.appearance; cur.equipped = p.equipped ?? cur.equipped;
        cur.level = p.level ?? cur.level; cur.country = p.country ?? cur.country;
      } else {
        const s = safePoint(p);
        others.current.set(key, {
          userId: p.userId, gameId: p.gameId, nickname: p.nickname ?? 'Игрок', level: p.level,
          country: p.country, x: s.x, y: s.y, tx: p.x ?? s.x, ty: p.y ?? s.y,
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
    savePos();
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
  }, [onOpenGame, onOpenShop, toast, savePos]);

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
    bubbles.current.set(String(meRef.current.id ?? meRef.current.gameId ?? 'me'),
      { key: 'me', text: text.slice(0, 60), until: performance.now() + 5000 });
    setChatLog(prev => [...prev, { nickname, text }].slice(-60));
    try { await api.post('/api/world/chat', { text, scope: 'local' }); }
    catch { /* local bubble still shown */ }
  }, [chatText, nickname]);

  const claimQuest = useCallback(async (q: any) => {
    try {
      await api.post('/api/quests/claim', { questId: q.id });
      toast('Награда за задание получена');
      ctx?.refresh?.();
    } catch (e: any) { toast(e?.message ?? 'Не удалось забрать награду'); }
  }, [ctx, toast]);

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
      if (!cam.current.zoomTouched)
        cam.current.zoom = wrap.clientWidth < 560 ? 0.78 : wrap.clientWidth < 900 ? 0.92 : 1.05;
    };
    resize();
    window.addEventListener('resize', resize);

    const clampCam = (view: View) => {
      // iso axes: d = x-y (screen X), s = x+y (screen Y). Keep the viewport
      // inside the map diamond so the black void outside never shows.
      const pad = 1.5;
      const dMin = BOUNDS.minX - BOUNDS.maxY - pad, dMax = BOUNDS.maxX - BOUNDS.minY + pad;
      const sMin = BOUNDS.minX + BOUNDS.minY - pad, sMax = BOUNDS.maxX + BOUNDS.maxY + pad;
      const halfD = view.w / (64 * view.zoom), halfS = view.h / (32 * view.zoom);
      let dc = cam.current.cx - cam.current.cy;
      let sc = cam.current.cx + cam.current.cy;
      dc = dMax - dMin <= halfD * 2 ? (dMin + dMax) / 2
        : Math.max(dMin + halfD, Math.min(dMax - halfD, dc));
      sc = sMax - sMin <= halfS * 2 ? (sMin + sMax) / 2
        : Math.max(sMin + halfS, Math.min(sMax - halfS, sc));
      cam.current.cx = (dc + sc) / 2;
      cam.current.cy = (sc - dc) / 2;
    };

    const drawMini = () => {
      const mini = miniRef.current;
      if (!mini) return;
      const mc = mini.getContext('2d')!;
      const mw = mini.width, mh = mini.height;
      const stat = buildMinimapStatic();
      mc.clearRect(0, 0, mw, mh);
      mc.drawImage(stat, 0, 0, mw, mh);
      const sx = mw / (BOUNDS.maxX - BOUNDS.minX), sy = mh / (BOUNDS.maxY - BOUNDS.minY);
      const X = (x: number) => (x - BOUNDS.minX) * sx;
      const Y = (y: number) => (y - BOUNDS.minY) * sy;
      // route destination
      const route = routeRef.current;
      if (route.length) {
        const end = route[route.length - 1];
        mc.strokeStyle = GOLD; mc.lineWidth = 1.6;
        mc.beginPath(); mc.arc(X(end.x), Y(end.y), 4, 0, Math.PI * 2); mc.stroke();
        mc.fillStyle = GOLD;
        mc.beginPath(); mc.arc(X(end.x), Y(end.y), 1.6, 0, Math.PI * 2); mc.fill();
      }
      mc.fillStyle = 'rgba(255,255,255,.55)';
      for (const n of NPCS) { mc.beginPath(); mc.arc(X(n.x), Y(n.y), 1.5, 0, Math.PI * 2); mc.fill(); }
      mc.fillStyle = '#7dd3fc';
      for (const o of others.current.values()) {
        mc.beginPath(); mc.arc(X(o.x), Y(o.y), 2.6, 0, Math.PI * 2); mc.fill();
        mc.strokeStyle = 'rgba(0,0,0,.6)'; mc.lineWidth = 1; mc.stroke();
      }
      // player arrow (direction)
      const p = player.current;
      const px = X(p.x), py = Y(p.y);
      const a = Math.atan2(Math.sin(p.angle), Math.cos(p.angle));
      mc.save();
      mc.translate(px, py); mc.rotate(a);
      mc.fillStyle = '#ffd76a'; mc.strokeStyle = '#241a10'; mc.lineWidth = 1.2;
      mc.beginPath();
      mc.moveTo(6, 0); mc.lineTo(-4, -4); mc.lineTo(-2, 0); mc.lineTo(-4, 4);
      mc.closePath(); mc.fill(); mc.stroke();
      mc.restore();
      mc.strokeStyle = 'rgba(255,255,255,.85)'; mc.lineWidth = 1.4;
      mc.beginPath(); mc.arc(px, py, 7.5, 0, Math.PI * 2); mc.stroke();
    };

    const step = (now: number) => {
      if (!running) return;
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (document.hidden) return;
      const p = player.current;
      const wrap = wrapRef.current!;
      const view: View = {
        cx: cam.current.cx, cy: cam.current.cy, zoom: cam.current.zoom,
        w: wrap.clientWidth, h: wrap.clientHeight,
      };

      // unstuck: never stand inside furniture / outside the building
      if (!roomAt(p.x, p.y) || isBlocked(p.x, p.y, 0.05)) {
        const s = nearestFree(p.x, p.y);
        p.x = s.x; p.y = s.y; p.path = [];
      }

      // --- movement input
      let mx = 0, my = 0;
      const k = keys.current;
      if (k.has('w') || k.has('arrowup') || k.has('ц')) { mx -= 1; my -= 1; }
      if (k.has('s') || k.has('arrowdown') || k.has('ы')) { mx += 1; my += 1; }
      if (k.has('a') || k.has('arrowleft') || k.has('ф')) { mx -= 1; my += 1; }
      if (k.has('d') || k.has('arrowright') || k.has('в')) { mx += 1; my -= 1; }
      if (joy.current.active && (Math.abs(joy.current.dx) > 0.15 || Math.abs(joy.current.dy) > 0.15)) {
        mx = joy.current.dx + joy.current.dy;
        my = joy.current.dy - joy.current.dx;
      }
      const speed = 4.6;
      let moved = false;
      if (mx || my) {
        p.path = []; routeRef.current = []; p.sitting = false;
        const len = Math.hypot(mx, my);
        const nx = p.x + (mx / len) * speed * dt;
        const ny = p.y + (my / len) * speed * dt;
        if (!isBlocked(nx, p.y)) { p.x = nx; moved = true; }
        if (!isBlocked(p.x, ny)) { p.y = ny; moved = true; }
        p.dir = dirFromVector(mx, my);
        p.angle = Math.atan2(my, mx);
      } else if (p.path.length) {
        const t = p.path[0];
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy);
        if (d < 0.12) p.path.shift();
        else {
          p.x += (dx / d) * speed * dt;
          p.y += (dy / d) * speed * dt;
          p.dir = dirFromVector(dx, dy);
          p.angle = Math.atan2(dy, dx);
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

      // camera: smooth follow, clamped to the world
      const lerp = Math.min(1, dt * 5.5);
      cam.current.cx += (p.x - cam.current.cx) * lerp;
      cam.current.cy += (p.y - cam.current.cy) * lerp;
      view.cx = cam.current.cx; view.cy = cam.current.cy; view.zoom = cam.current.zoom;
      clampCam(view);
      view.cx = cam.current.cx; view.cy = cam.current.cy;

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
            vis.dir = dirFromVector(dx, dy);
            vis.phase += dt * 9; vis.sitting = false;
          }
        } else {
          vis.wait -= dt;
          if (vis.wait <= 0) {
            vis.wait = 3 + Math.random() * 9;
            if (Math.random() < 0.25) vis.sitting = true;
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
      for (const o of others.current.values()) {
        const dx = o.tx - o.x, dy = o.ty - o.y, d = Math.hypot(dx, dy);
        o.moving = d > 0.05;
        if (o.moving) {
          const s = Math.min(d, 5.2 * dt);
          o.x += (dx / d) * s; o.y += (dy / d) * s;
          o.phase += dt * 11;
          o.dir = dirFromVector(dx, dy);
        }
      }

      // --- entities (cull far ones)
      const near = (x: number, y: number, r = 30) => Math.abs(x - p.x) + Math.abs(y - p.y) < r;
      const entities: SceneEntity[] = [];
      const nameTag = (sx: number, sy: number, zoom: number, name: string, sub: string, color = '#f5e7c1') => {
        if (!showTagsRef.current) return;
        ctx2.font = `700 ${Math.max(10, 12 * zoom)}px ${FONT}`;
        ctx2.textAlign = 'center';
        const w = Math.max(ctx2.measureText(name).width, sub ? ctx2.measureText(sub).width : 0) + 16;
        ctx2.fillStyle = 'rgba(10,8,18,.66)';
        ctx2.beginPath();
        ctx2.roundRect(sx - w / 2, sy - 30 * zoom, w, sub ? 30 * zoom : 19 * zoom, 9 * zoom);
        ctx2.fill();
        ctx2.fillStyle = color;
        ctx2.fillText(name, sx, sy - (sub ? 18 : 13) * zoom);
        if (sub) {
          ctx2.font = `500 ${Math.max(9, 10 * zoom)}px ${FONT}`;
          ctx2.fillStyle = 'rgba(245,231,193,.72)';
          ctx2.fillText(sub, sx, sy - 5 * zoom);
        }
      };
      const bubble = (key: string, sx: number, sy: number, zoom: number) => {
        const b = bubbles.current.get(key);
        if (!b || performance.now() > b.until) return;
        ctx2.font = `500 ${Math.max(11, 13 * zoom)}px ${FONT}`;
        const w = Math.min(220, ctx2.measureText(b.text).width + 20);
        ctx2.fillStyle = 'rgba(248,244,232,.96)';
        ctx2.beginPath(); ctx2.roundRect(sx - w / 2, sy - 34 * zoom, w, 26 * zoom, 12 * zoom); ctx2.fill();
        ctx2.beginPath();
        ctx2.moveTo(sx - 6 * zoom, sy - 9 * zoom); ctx2.lineTo(sx + 6 * zoom, sy - 9 * zoom);
        ctx2.lineTo(sx, sy - 1 * zoom);
        ctx2.closePath(); ctx2.fill();
        ctx2.fillStyle = '#241a10'; ctx2.textAlign = 'center';
        ctx2.fillText(b.text, sx, sy - 16 * zoom, w - 12);
      };
      const charH = 104;

      for (const vis of visitors.current) {
        if (!near(vis.x, vis.y)) continue;
        entities.push({
          x: vis.x, y: vis.y,
          draw: (c, sx, sy, zoom) => {
            drawCharacter(c, sx, sy, charH * zoom, vis.appearance, null,
              { dir: vis.dir, moving: vis.path.length > 0, phase: vis.phase, sitting: vis.sitting });
          },
        });
      }
      for (const n of NPCS) {
        if (!near(n.x, n.y)) continue;
        const dist = Math.hypot(n.x - p.x, n.y - p.y);
        entities.push({
          x: n.x, y: n.y,
          draw: (c, sx, sy, zoom) => {
            drawCharacter(c, sx, sy, charH * zoom, { ...n.appearance, outfit: n.outfit }, null,
              { dir: n.dir, moving: false, phase: 0 });
            if (dist < 13) nameTag(sx, sy - charH * zoom - 4, zoom, n.name, n.role, '#ffd76a');
            bubble(`npc-${n.id}`, sx, sy - charH * zoom - 40 * zoom, zoom);
          },
        });
      }
      for (const o of others.current.values()) {
        if (!near(o.x, o.y)) continue;
        const dist = Math.hypot(o.x - p.x, o.y - p.y);
        const status = o.status && !['idle', 'online'].includes(o.status) ? o.status : '';
        entities.push({
          x: o.x, y: o.y,
          draw: (c, sx, sy, zoom) => {
            drawCharacter(c, sx, sy, charH * zoom, o.appearance ?? {}, o.equipped ?? null,
              { dir: o.dir, moving: o.moving, phase: o.phase });
            if (dist < 16) nameTag(sx, sy - charH * zoom - 4, zoom,
              `${o.country ? flagOf(o.country) + ' ' : ''}${o.nickname}`,
              `Ур. ${o.level ?? 1}${status ? ' · ' + status : ''}`);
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
          drawCharacter(c, sx, sy, charH * zoom, meRef.current.appearance, meRef.current.equipped,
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
          bubble(String(meRef.current.id ?? meRef.current.gameId ?? 'me'), sx, sy - charH * zoom - 34 * zoom, zoom);
        },
      });

      drawScene(ctx2, view, entities, { time: now / 1000, player: p, route: routeRef.current });
      drawMini();
    };
    raf = requestAnimationFrame(step);
    return () => { running = false; cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearestInteract]);

  /* big map drawing */
  useEffect(() => {
    if (!mapOpen) return;
    const c = bigMapRef.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    const stat = buildMinimapStatic();
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(stat, 0, 0, c.width, c.height);
    const sx = c.width / (BOUNDS.maxX - BOUNDS.minX), sy = c.height / (BOUNDS.maxY - BOUNDS.minY);
    g.textAlign = 'center';
    for (const r of ROOMS) {
      const cx = (r.x + r.w / 2 - BOUNDS.minX) * sx, cy = (r.y + r.h / 2 - BOUNDS.minY) * sy;
      g.font = `700 13px ${FONT}`;
      const w = g.measureText(r.name).width + 14;
      g.fillStyle = 'rgba(8,6,14,.72)';
      g.beginPath(); g.roundRect(cx - w / 2, cy - 11, w, 22, 11); g.fill();
      g.fillStyle = '#f5e7c1';
      g.fillText(r.name, cx, cy + 4.5);
    }
    g.fillStyle = '#7dd3fc';
    for (const o of others.current.values()) {
      g.beginPath();
      g.arc((o.x - BOUNDS.minX) * sx, (o.y - BOUNDS.minY) * sy, 3.4, 0, Math.PI * 2);
      g.fill();
    }
    const p = player.current;
    g.fillStyle = '#ffd76a'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath();
    g.arc((p.x - BOUNDS.minX) * sx, (p.y - BOUNDS.minY) * sy, 5, 0, Math.PI * 2);
    g.fill(); g.stroke();
  }, [mapOpen]);

  /* ---------- input ---------- */
  const closePanels = useCallback(() => {
    setMapOpen(false); setNpcTalk(null); setBarOpen(false); setCard(null);
    setLeaders(null); setSettingsOpen(false); setQuestsOpen(false); setFriendsOpen(false);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
      keys.current.add(key);
      if (key === 'e' || key === 'у') interact(stateRef.current.hint);
      if (key === 'm' || key === 'ь') setMapOpen(v => !v);
      if (key === 'enter') setChatOpen(true);
      if (key === 'escape') { closePanels(); setChatOpen(false); }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [interact, closePanels]);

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
        cam.current.zoomTouched = true;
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
    const view: View = {
      cx: cam.current.cx, cy: cam.current.cy, zoom: cam.current.zoom,
      w: wrap.clientWidth, h: wrap.clientHeight,
    };
    const w = unproj(view, e.clientX - rect.left, e.clientY - rect.top);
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
    const obj = OBJECTS.find(o => o.action &&
      w.x >= o.x - 0.4 && w.x <= o.x + o.w + 0.4 && w.y >= o.y - 0.4 && w.y <= o.y + o.h + 0.4);
    if (obj) {
      const cx = Math.max(obj.x - 1, Math.min(obj.x + obj.w + 1, player.current.x));
      goTo(cx, obj.y + obj.h + 1.1, false);
      return;
    }
    goTo(w.x, w.y, false);
  };
  const onWheel = (e: React.WheelEvent) => {
    cam.current.zoomTouched = true;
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

  const quests: any[] = Array.isArray(me.quests) ? me.quests : [];
  const friendsList: any[] = Array.isArray(me.friends) ? me.friends : [];

  /* interaction card data */
  const hintCard = (() => {
    if (!hint?.action) return null;
    const a = hint.action;
    const seats = hint.seats ?? 0;
    let free: number | null = null;
    if (seats > 0) {
      const cx = hint.x + hint.w / 2, cy = hint.y + hint.h / 2;
      let taken = 0;
      for (const v of visitors.current) if (Math.hypot(v.x - cx, v.y - cy) < 2.6) taken++;
      for (const o of others.current.values()) if (Math.hypot(o.x - cx, o.y - cy) < 2.6) taken++;
      free = Math.max(0, seats - Math.min(seats, taken));
    }
    return {
      title: hint.label ?? a.hint,
      sub: a.type === 'game' ? (STAKES[a.target] ?? '') : a.type === 'shop' ? 'Магазин' : '',
      free, seats,
      cta: a.type === 'game' ? 'Сесть за стол' : a.hint,
    };
  })();

  const navBtn = (icon: string, label: string, onClick: () => void, active = false) => (
    <button key={label} onClick={onClick} aria-label={label} title={label} style={{
      ...glass, borderRadius: 16, width: 54, padding: '7px 0 5px', cursor: 'pointer',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
      color: active ? GOLD : '#e9e4d8',
      borderColor: active ? 'rgba(232,196,106,.55)' : 'rgba(255,255,255,.10)',
    }}>
      <Ico d={icon} />
      <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: .2 }}>{label}</span>
    </button>
  );

  return (
    <div ref={wrapRef} style={{
      position: 'absolute', inset: 0, overflow: 'hidden', background: '#07050c',
      touchAction: 'none', fontFamily: FONT,
    }}>
      <canvas ref={canvasRef} style={{ display: 'block', cursor: 'pointer' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={onWheel} />

      {/* HUD top-left: player */}
      <div style={{
        ...glass, position: 'absolute', top: 10, left: 10, zIndex: 20, borderRadius: 18,
        padding: '8px 14px 9px 8px', display: 'flex', alignItems: 'center', gap: 10,
        maxWidth: 'min(300px,52vw)',
      }}>
        <canvas ref={avatarRef} width={48} height={48} style={{
          width: 46, height: 46, borderRadius: '50%', flex: '0 0 auto',
          border: '2px solid rgba(232,196,106,.65)', background: '#171126',
        }} />
        <div style={{ minWidth: 0 }}>
          <div style={{
            fontSize: 15, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden',
            textOverflow: 'ellipsis', lineHeight: 1.15,
          }}>
            {country ? flagOf(country) + ' ' : ''}{nickname}
          </div>
          <div style={{ fontSize: 11.5, color: 'rgba(244,241,232,.72)', whiteSpace: 'nowrap' }}>
            Ур. {level}{gameId != null ? ` · ID ${gameId}` : ''}
            {rankLabel ? ` · ${rankLabel}` : ''}
          </div>
          <div style={{ height: 5, background: 'rgba(255,255,255,.14)', borderRadius: 3, marginTop: 5, width: 128, maxWidth: '34vw' }}>
            <div style={{
              height: '100%', width: xpPct + '%', borderRadius: 3,
              background: 'linear-gradient(90deg,#b8860b,#ffd76a)',
            }} />
          </div>
        </div>
      </div>

      {/* HUD top-center: balances + location */}
      <div style={{
        position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
        zIndex: 20, textAlign: 'center', pointerEvents: 'none',
      }}>
        <div style={{ display: 'flex', gap: 7, justifyContent: 'center' }}>
          <span style={{ ...chipBtn, cursor: 'default', color: '#ffd76a' }}>
            <Ico d={ICONS.chip} size={16} />{fmt(chips)}
          </span>
          <span style={{ ...chipBtn, cursor: 'default', color: '#a5e3ff' }}>
            <Ico d={ICONS.pearl} size={16} />{fmt(pearls)}
          </span>
        </div>
        <div style={{
          marginTop: 6, fontSize: 14.5, fontWeight: 800, letterSpacing: .4,
          color: '#f7efdb', textShadow: '0 2px 10px rgba(0,0,0,.85)',
          display: 'flex', alignItems: 'center', gap: 5, justifyContent: 'center',
        }}>
          <Ico d={ICONS.pin} size={15} />{roomName}
        </div>
      </div>

      {/* HUD top-right: minimap + channel + settings */}
      <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 20, textAlign: 'right' }}>
        <canvas ref={miniRef} width={294} height={200}
          style={{
            width: 'min(148px,34vw)', aspectRatio: '294 / 200', borderRadius: 14,
            border: '1px solid rgba(255,255,255,.16)', cursor: 'pointer', display: 'block',
            boxShadow: '0 10px 26px rgba(0,0,0,.5)', background: '#0a0912',
          }}
          onClick={() => setMapOpen(true)} title="Карта казино" />
        <div style={{ marginTop: 7, display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
          <select value={channel} onChange={e => switchChannel(Number(e.target.value))}
            style={{ ...chipBtn, padding: '7px 9px', fontSize: 12.5 }} aria-label="Сервер">
            {(channels.length ? channels : [1, 2, 3, 4].map(id => ({ id, players: id === 1 ? onlineCount : 0 })))
              .map((c: any) => (
                <option key={c.id ?? c.channel} value={c.id ?? c.channel} style={{ color: '#111' }}>
                  Casino #{c.id ?? c.channel} · {c.players ?? c.count ?? 0}/30
                </option>
              ))}
          </select>
          <button style={{ ...chipBtn, padding: 8, borderRadius: 12 }} aria-label="Настройки мира"
            onClick={() => setSettingsOpen(v => !v)}>
            <Ico d={ICONS.gear} size={17} />
          </button>
        </div>
        <div style={{
          color: '#bfe3ff', fontSize: 11.5, fontWeight: 600, marginTop: 5,
          textShadow: '0 1px 6px #000',
        }}>
          <span style={{
            display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
            background: '#4ade80', marginRight: 5, verticalAlign: 1,
          }} />
          В мире: {onlineCount}
        </div>
      </div>

      {/* joystick — touch only */}
      {touchUI && (
        <div
          style={{
            position: 'absolute', left: 16, bottom: 96, width: 118, height: 118, borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,255,255,.06), rgba(10,8,18,.5))',
            border: '1px solid rgba(255,255,255,.18)', zIndex: 20, touchAction: 'none',
            backdropFilter: 'blur(4px)',
          }}
          onPointerDown={e => { joy.current.active = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
          onPointerMove={e => {
            if (!joy.current.active) return;
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            joy.current.dx = Math.max(-1, Math.min(1, (e.clientX - r.left - 59) / 44));
            joy.current.dy = Math.max(-1, Math.min(1, (e.clientY - r.top - 59) / 44));
            setJoyVec({ dx: joy.current.dx, dy: joy.current.dy });
          }}
          onPointerUp={() => { joy.current = { dx: 0, dy: 0, active: false }; setJoyVec({ dx: 0, dy: 0 }); }}
          onPointerCancel={() => { joy.current = { dx: 0, dy: 0, active: false }; setJoyVec({ dx: 0, dy: 0 }); }}
        >
          <div style={{
            position: 'absolute', left: '50%', top: '50%', width: 50, height: 50, borderRadius: '50%',
            background: 'radial-gradient(circle at 35% 30%, rgba(255,215,106,.75), rgba(150,105,25,.65))',
            border: '1px solid rgba(255,230,160,.9)',
            boxShadow: '0 6px 16px rgba(0,0,0,.5)',
            transform: `translate(calc(-50% + ${joyVec.dx * 31}px), calc(-50% + ${joyVec.dy * 31}px))`,
          }} />
        </div>
      )}

      {/* interaction card */}
      {hintCard && hint && !npcTalk && !barOpen && (
        <div style={{
          ...glass, position: 'absolute', right: 12, bottom: touchUI ? 96 : 92, zIndex: 25,
          borderRadius: 18, padding: '13px 15px', width: 'min(252px,62vw)',
        }}>
          <div style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.2 }}>{hintCard.title}</div>
          {hintCard.free != null && (
            <div style={{ fontSize: 13, marginTop: 5, color: hintCard.free > 0 ? '#8fe3ae' : '#f0a3a3' }}>
              ● Свободно {hintCard.free} из {hintCard.seats} мест
            </div>
          )}
          {hintCard.sub && (
            <div style={{ fontSize: 13, marginTop: 3, color: 'rgba(244,241,232,.78)' }}>
              {hintCard.sub}
            </div>
          )}
          <button onClick={() => interact(hint)} style={{
            marginTop: 11, width: '100%', border: 'none', borderRadius: 12, cursor: 'pointer',
            padding: touchUI ? '14px 10px' : '11px 10px', fontSize: 14.5, fontWeight: 800,
            fontFamily: FONT, color: '#2a1c05',
            background: 'linear-gradient(180deg,#ffe29a,#e0aa3e)',
            boxShadow: '0 8px 20px rgba(224,170,62,.35)',
          }}>
            {!touchUI && (
              <span style={{
                display: 'inline-block', border: '1.5px solid rgba(42,28,5,.55)',
                borderBottomWidth: 3, borderRadius: 6, padding: '0 7px', marginRight: 8,
                fontSize: 12.5, lineHeight: '18px', verticalAlign: 1,
              }}>E</span>
            )}
            {hintCard.cta}
          </button>
        </div>
      )}

      {/* bottom navigation */}
      <div style={{
        position: 'absolute', left: 0, right: 0, bottom: 12, zIndex: 20,
        display: 'flex', justifyContent: 'center', gap: 7, padding: '0 8px',
      }}>
        {navBtn(ICONS.menu, 'Меню', onExit)}
        {navBtn(ICONS.chat, 'Чат', () => setChatOpen(v => !v), chatOpen)}
        {navBtn(ICONS.map, 'Карта', () => setMapOpen(true), mapOpen)}
        {navBtn(ICONS.bag, 'Инвентарь', () => { savePos(); onOpenShop('all'); })}
        {navBtn(ICONS.friends, 'Друзья', () => setFriendsOpen(v => !v), friendsOpen)}
        {navBtn(ICONS.quests, 'Задания', () => setQuestsOpen(v => !v), questsOpen)}
      </div>

      {/* settings */}
      {settingsOpen && (
        <div style={{ ...panel, width: 'min(360px,94vw)' }}>
          <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 12 }}>Настройки мира</div>
          <div style={{ fontSize: 13, color: 'rgba(244,241,232,.7)', marginBottom: 7 }}>Управление</div>
          <div style={{ display: 'flex', gap: 7, marginBottom: 14 }}>
            {([['auto', 'Авто'], ['desktop', 'Компьютер'], ['touch', 'Телефон']] as const).map(([v, label]) => (
              <button key={v} style={{
                ...chipBtn, flex: 1, justifyContent: 'center',
                color: controlMode === v ? '#2a1c05' : '#f4f1e8',
                background: controlMode === v ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined,
              }} onClick={() => {
                setControlMode(v);
                try { localStorage.setItem('lc-world-controls', v); } catch { /* noop */ }
              }}>{label}</button>
            ))}
          </div>
          {([
            ['Маркер над персонажем', showMarker, setShowMarker],
            ['Имена над персонажами', showTags, setShowTags],
          ] as const).map(([label, val, set]) => (
            <button key={label} onClick={() => (set as any)(!val)} style={{
              display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center',
              background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)',
              borderRadius: 12, padding: '11px 14px', marginBottom: 8, color: '#f4f1e8',
              cursor: 'pointer', fontSize: 14, fontFamily: FONT,
            }}>
              <span>{label}</span>
              <span style={{
                width: 42, height: 24, borderRadius: 999, position: 'relative', flex: '0 0 auto',
                background: val ? '#c9962e' : 'rgba(255,255,255,.18)', transition: 'background .2s',
              }}>
                <span style={{
                  position: 'absolute', top: 3, left: val ? 21 : 3, width: 18, height: 18,
                  borderRadius: '50%', background: '#fff', transition: 'left .2s',
                }} />
              </span>
            </button>
          ))}
          <div style={{ fontSize: 12.5, color: 'rgba(244,241,232,.65)', lineHeight: 1.55, margin: '6px 0 12px' }}>
            {touchUI
              ? 'Джойстик — движение, нажатие на пол — идти туда, щипок — масштаб.'
              : 'WASD / стрелки — движение, клик — идти, E — действие, M — карта, Enter — чат, колесо — масштаб.'}
          </div>
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12 }}
            onClick={() => setSettingsOpen(false)}>Готово</button>
        </div>
      )}

      {/* quests */}
      {questsOpen && (
        <div style={panel}>
          <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>Задания</div>
          {quests.length === 0 && (
            <div style={{ opacity: .75, fontSize: 14 }}>Заданий пока нет — загляните в «Активности».</div>
          )}
          {quests.slice(0, 8).map((q: any) => (
            <div key={q.id} style={{
              background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.09)',
              borderRadius: 14, padding: '11px 14px', marginBottom: 8,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <b style={{ fontSize: 14 }}>{q.name}</b>
                <span style={{ fontSize: 12.5, color: GOLD, whiteSpace: 'nowrap' }}>
                  {fmt(q.rewardChips ?? 0)} фишек{q.rewardPearls ? ` · ${q.rewardPearls} жемч.` : ''}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginTop: 8 }}>
                <div style={{ flex: 1, height: 6, background: 'rgba(255,255,255,.13)', borderRadius: 3 }}>
                  <div style={{
                    height: '100%', borderRadius: 3, background: 'linear-gradient(90deg,#2f9e63,#8fe3ae)',
                    width: Math.min(100, (q.progress ?? 0) / Math.max(1, q.target ?? 1) * 100) + '%',
                  }} />
                </div>
                <span style={{ fontSize: 12.5, opacity: .8 }}>{fmt(q.progress ?? 0)}/{fmt(q.target ?? 0)}</span>
                {q.done && !q.claimed && (
                  <button style={{ ...chipBtn, color: '#2a1c05', background: 'linear-gradient(180deg,#ffe29a,#e0aa3e)', border: 'none' }}
                    onClick={() => claimQuest(q)}>Забрать</button>
                )}
                {q.claimed && <span style={{ fontSize: 12.5, color: '#8fe3ae' }}>Получено</span>}
              </div>
            </div>
          ))}
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 4 }}
            onClick={() => setQuestsOpen(false)}>Закрыть</button>
        </div>
      )}

      {/* friends / people in world */}
      {friendsOpen && (
        <div style={panel}>
          <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>Друзья и гости</div>
          {friendsList.length > 0 && friendsList.slice(0, 8).map((f: any, i: number) => (
            <div key={i} style={{
              display: 'flex', justifyContent: 'space-between', padding: '8px 2px',
              borderBottom: '1px solid rgba(255,255,255,.08)', fontSize: 14,
            }}>
              <span>{f.country ? flagOf(f.country) + ' ' : ''}{f.nickname ?? f.name ?? 'Друг'}</span>
              <span style={{ opacity: .7 }}>{f.online ? 'онлайн' : ''}</span>
            </div>
          ))}
          <div style={{ fontSize: 13, color: 'rgba(244,241,232,.7)', margin: '10px 0 6px' }}>
            Сейчас в Casino #{channel}: {onlineCount}
          </div>
          {[...others.current.values()].length === 0 && (
            <div style={{ opacity: .75, fontSize: 14 }}>Других игроков на канале пока нет.</div>
          )}
          {[...others.current.values()].slice(0, 10).map(o => (
            <button key={String(o.userId ?? o.nickname)} onClick={() => { setFriendsOpen(false); setCard(o); }}
              style={{
                display: 'flex', width: '100%', justifyContent: 'space-between',
                background: 'transparent', border: 'none', borderBottom: '1px solid rgba(255,255,255,.08)',
                color: '#f4f1e8', padding: '9px 2px', cursor: 'pointer', fontSize: 14, fontFamily: FONT,
              }}>
              <span>{o.country ? flagOf(o.country) + ' ' : ''}{o.nickname}</span>
              <span style={{ opacity: .7 }}>Ур. {o.level ?? 1}</span>
            </button>
          ))}
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 12 }}
            onClick={() => setFriendsOpen(false)}>Закрыть</button>
        </div>
      )}

      {/* tutorial */}
      {tutorial >= 0 && (
        <div style={{ ...panel, bottom: 168 }}>
          <div style={{ fontWeight: 800, color: GOLD, marginBottom: 6 }}>
            Экскурсия по Grand Casino · {tutorial + 1}/{tutorialSteps.length}
          </div>
          <div style={{ fontSize: 14.5, lineHeight: 1.5 }}>{tutorialSteps[tutorial]}</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 13 }}>
            {tutorial < tutorialSteps.length - 1
              ? <button style={chipBtn} onClick={() => setTutorial(tutorial + 1)}>Далее</button>
              : <button style={chipBtn} onClick={finishTutorial}>Завершить и получить подарок</button>}
            <button style={{ ...chipBtn, opacity: .8 }} onClick={finishTutorial}>Пропустить</button>
          </div>
        </div>
      )}

      {/* NPC dialog */}
      {npcTalk && (
        <div style={panel}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>
            {npcTalk.name} <span style={{ fontSize: 12.5, color: GOLD, fontWeight: 600 }}>· {npcTalk.role}</span>
          </div>
          <div style={{ margin: '10px 0', fontSize: 14.5, lineHeight: 1.55 }}>{npcReply}</div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {npcTalk.topics.map((t: any) => (
              <button key={t.label} style={chipBtn} onClick={() => talkToNpc(t.label, t.goto)}>{t.label}</button>
            ))}
            {npcTalk.topics.some((t: any) => t.goto) && (
              <button style={chipBtn}
                onClick={() => talkToNpc('Покажи дорогу', npcTalk.topics.find((t: any) => t.goto)?.goto)}>
                Покажи дорогу
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 13 }}>
            <input value={npcText} onChange={e => setNpcText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && npcText.trim()) { talkToNpc(npcText.trim()); setNpcText(''); } }}
              placeholder="Написать…" style={inputStyle} />
            <button style={chipBtn} onClick={() => { if (npcText.trim()) { talkToNpc(npcText.trim()); setNpcText(''); } }}>
              Спросить
            </button>
            <button style={chipBtn} onClick={() => setNpcTalk(null)}>✕</button>
          </div>
        </div>
      )}

      {/* bar menu */}
      {barOpen && (
        <div style={panel}>
          <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 4 }}>Бар Grand Casino</div>
          <div style={{ fontSize: 12.5, opacity: .75, marginBottom: 11 }}>
            Напитки — косметика на вашем столике. Шансы игр не меняются.
          </div>
          {DRINKS.map(d => (
            <button key={d.id} onClick={() => buyDrink(d)} style={{
              display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center',
              background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)',
              borderRadius: 13, padding: '11px 14px', marginBottom: 7, color: '#f4f1e8',
              cursor: 'pointer', fontSize: 14.5, fontFamily: FONT,
            }}>
              <span><span style={{
                display: 'inline-block', width: 12, height: 16, borderRadius: 3, background: d.c,
                marginRight: 10, verticalAlign: -3, border: '1px solid rgba(255,255,255,.5)',
              }} />{d.name}</span>
              <b style={{ color: GOLD }}>{d.price ? fmt(d.price) + ' фишек' : 'Бесплатно'}</b>
            </button>
          ))}
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12 }}
            onClick={() => setBarOpen(false)}>Закрыть</button>
        </div>
      )}

      {/* big map */}
      {mapOpen && (
        <div style={{ ...panel, bottom: 84, width: 'min(620px,96vw)' }}>
          <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 4 }}>Карта Grand Casino</div>
          <div style={{ fontSize: 12.5, opacity: .72, marginBottom: 10 }}>
            Нажмите на место на карте — персонаж сам построит маршрут.
          </div>
          <canvas ref={bigMapRef} width={882} height={600}
            style={{
              width: '100%', aspectRatio: '882 / 600', borderRadius: 14, cursor: 'pointer',
              border: '1px solid rgba(255,255,255,.16)', display: 'block', background: '#0a0912',
            }}
            onClick={e => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const x = BOUNDS.minX + (e.clientX - r.left) / r.width * (BOUNDS.maxX - BOUNDS.minX);
              const y = BOUNDS.minY + (e.clientY - r.top) / r.height * (BOUNDS.maxY - BOUNDS.minY);
              if (goTo(x, y, true)) setMapOpen(false);
            }} />
          <input value={mapQuery} onChange={e => setMapQuery(e.target.value)}
            placeholder="Поиск зала, игры или NPC…"
            style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', marginTop: 11 }} />
          <div style={{ maxHeight: 168, overflowY: 'auto', marginTop: 6 }}>
            {mapTargets.slice(0, 30).map((t: any, i) => (
              <button key={i} style={{
                display: 'block', width: '100%', textAlign: 'left', background: 'transparent',
                border: 'none', borderBottom: '1px solid rgba(255,255,255,.08)', color: '#f4f1e8',
                padding: '8px 4px', cursor: 'pointer', fontSize: 14, fontFamily: FONT,
              }} onClick={() => {
                if (t.obj) goTo(t.obj.x + t.obj.w / 2, t.obj.y + t.obj.h + 1.2, true);
                else goToRoom(t.room);
                setMapOpen(false);
              }}>
                {t.label} <span style={{ opacity: .55 }}>· идти</span>
              </button>
            ))}
          </div>
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 10 }}
            onClick={() => setMapOpen(false)}>Закрыть</button>
        </div>
      )}

      {/* chat */}
      {chatOpen && (
        <div style={{ ...panel, bottom: 84, left: 12, transform: 'none', width: 'min(360px,92vw)' }}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>Локальный чат</div>
          <div style={{ maxHeight: 180, overflowY: 'auto', fontSize: 13.5, lineHeight: 1.55 }}>
            {chatLog.length === 0 && <div style={{ opacity: .7 }}>Сообщений пока нет. Напишите первым.</div>}
            {chatLog.map((m, i) => (
              <div key={i}><b style={{ color: GOLD }}>{m.nickname ?? 'Игрок'}:</b> {m.text}</div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 11 }}>
            <input value={chatText} autoFocus onChange={e => setChatText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') sendChat(); }}
              placeholder="Сообщение рядом…" style={inputStyle} />
            <button style={chipBtn} onClick={sendChat}>→</button>
          </div>
        </div>
      )}

      {/* player card */}
      {card && (
        <div style={{ ...panel, width: 'min(340px,92vw)' }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>
            {card.country ? flagOf(card.country) + ' ' : ''}{card.nickname}
          </div>
          <div style={{ fontSize: 13.5, opacity: .88, margin: '6px 0 13px', lineHeight: 1.6 }}>
            {card.gameId ? `ID ${card.gameId} · ` : ''}Уровень {card.level ?? 1}
            {card.status && !['idle', 'online'].includes(card.status) ? ` · ${card.status}` : ''}
            {card.bot ? ' · фоновый посетитель' : ''}
          </div>
          {!card.bot && (
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <button style={chipBtn} onClick={() => toast('Заявка в друзья отправлена')}>В друзья</button>
              <button style={chipBtn} onClick={() => { setCard(null); setChatOpen(true); }}>Написать</button>
              <button style={chipBtn} onClick={() => toast('Приглашение за стол отправлено')}>Пригласить за стол</button>
              <button style={chipBtn} onClick={() => toast('Жалоба отправлена модерации')}>Пожаловаться</button>
            </div>
          )}
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 13 }}
            onClick={() => setCard(null)}>Закрыть</button>
        </div>
      )}

      {/* leaders */}
      {leaders && (
        <div style={{ ...panel, width: 'min(380px,92vw)' }}>
          <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 10 }}>Доска лидеров</div>
          {leaders.length === 0 && <div style={{ opacity: .8 }}>Пока пусто.</div>}
          {leaders.slice(0, 10).map((l: any, i: number) => (
            <div key={i} style={{
              display: 'flex', justifyContent: 'space-between', padding: '7px 2px',
              borderBottom: '1px solid rgba(255,255,255,.08)', fontSize: 14,
            }}>
              <span>{i + 1}. {l.nickname ?? l.name ?? 'Игрок'}</span>
              <b style={{ color: GOLD }}>{fmt(l.value ?? l.xp ?? l.rating ?? 0)}</b>
            </div>
          ))}
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 12 }}
            onClick={() => setLeaders(null)}>Закрыть</button>
        </div>
      )}
    </div>
  );
}
