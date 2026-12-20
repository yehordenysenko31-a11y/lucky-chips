// Lucky Chips Grand Casino — virtual world screen (10.1 World Remaster).
// Canvas isometric engine + modern game HUD. Lazy-loaded (default export).
// Map/render/character modules are owned separately; this file owns HUD,
// minimap, controls, camera, interactions and network presence.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmt } from '../api';
import { flagOf } from '../Social';
import { audio } from '../audio';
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
  onOpenMenu?: (section: string) => void;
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
  mines: 'Ставки 10 – 5 000', coin: 'Ставки 10 – 5 000', thimbles: 'Ставки 10 – 2 000',
  horses: 'Ставки 10 – 5 000', darts: 'Ставки 10 – 2 000', pachinko: 'Ставки 10 – 1 000',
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
  bolt: 'M13 2 4 14h6l-1 8 9-12h-6l1-8z',
  bell: 'M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9zm-4.5 11a2.7 2.7 0 0 1-5 0',
  gift: 'M4 11h16v10H4V11zm0 0h16M12 11v10M12 11H7.5a2.5 2.5 0 1 1 2.5-2.5c1.2 0 2 1.2 2 2.5zm0 0h4.5a2.5 2.5 0 1 0-2.5-2.5c-1.2 0-2 1.2-2 2.5z',
  sound: 'M4 9v6h4l5 4V5L8 9H4zm12.5-.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  mute: 'M4 9v6h4l5 4V5L8 9H4zm13 1 5 5m0-5-5 5',
  expand: 'M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5',
};

/* ---------- search synonyms (owner dictionary) ---------- */
const GAME_SYNONYMS: Record<string, string[]> = {
  plinko: ['плинко', 'пленко', 'plinko', 'шарики'],
  coin: ['монета', 'монетка', 'орел', 'орёл', 'решка', 'coinflip', 'coin'],
  blackjack: ['блэкджек', 'блэк джек', 'blackjack', '21', 'очко'],
  mines: ['мины', 'mines', 'сапер', 'сапёр', 'кристаллы'],
  dice: ['кости', 'кубики', 'dice'],
  roulette: ['рулетка', 'roulette'],
  poker: ['покер', 'холдем', 'техасский', 'poker'],
  slots: ['слоты', 'автомат', 'семерки', 'семёрки', '777', 'gold seven', 'goldseven'],
  keno: ['кено', 'кино', 'keno', 'лотерея'],
  scratch: ['скретч', 'билет', 'scratch'],
  durak: ['дурак', 'durak'],
  billiard: ['бильярд', 'пул', 'pool', 'billiard'],
  hilo: ['хай лоу', 'выше ниже', 'hilo', 'hi-lo', 'hi lo'],
  wheel: ['фортуна', 'колесо', 'wheel'],
};
const normQ = (t: string) => t.toLowerCase().replace(/ё/g, 'е').trim();
function editDist(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
/** label + synonyms match: case/ё-insensitive, partial, typos (dist 1-2) */
function searchMatch(query: string, label: string, gameId?: string): boolean {
  const q = normQ(query);
  if (!q) return true;
  const words = [normQ(label), ...(gameId ? (GAME_SYNONYMS[gameId] ?? []).map(normQ) : []), gameId ?? ''];
  if (words.some(w => w.includes(q) || q.includes(w))) return true;
  const tol = q.length <= 4 ? 1 : 2;
  return words.some(w => w.split(/\s+/).some(part => editDist(q, part) <= tol) || editDist(q, w) <= tol);
}
const GAME_NAMES: Record<string, string> = {
  roulette: 'Рулетка', blackjack: 'Блэкджек', durak: 'Дурак', dice: 'Кости', hilo: 'Hi-Lo',
  poker: 'Покер', slots: 'Gold Seven', plinko: 'Плинко', keno: 'Кено', scratch: 'Скретч',
  billiard: 'Бильярд', wheel: 'Колесо фортуны', mines: 'Мины', coin: 'Орёл и решка',
};
/** Unified game registry: one record per game, several categories allowed.
 *  Map search and quick access both read names/synonyms/categories from here,
 *  so a game can never appear twice inside one result list. */
const GAME_CATEGORIES: Record<string, string[]> = {
  blackjack: ['cards'], poker: ['cards'], durak: ['cards'], hilo: ['cards'],
  roulette: ['table'], dice: ['table'], billiard: ['table'],
  slots: ['slots'], plinko: ['slots', 'arcade'], mines: ['slots', 'arcade'],
  coin: ['arcade'], wheel: ['arcade'],
  keno: ['lottery'], scratch: ['lottery'],
};
const QUICK_FILTERS: [string, string][] = [
  ['all', 'Все'], ['fav', 'Избранное'], ['recent', 'Недавние'],
  ['cards', 'Карточные'], ['table', 'Настольные'], ['slots', 'Автоматы'],
  ['arcade', 'Аркады'], ['lottery', 'Лотереи'],
];
/** Relevance score for the shared search: 0 = no match, higher = better.
 *  Exact synonym > prefix > partial > typo, so games/tables outrank NPCs. */
function searchScore(query: string, label: string, gameId?: string): number {
  const q = normQ(query);
  if (!q) return 1;
  const words = [normQ(label), ...(gameId ? (GAME_SYNONYMS[gameId] ?? []).map(normQ) : []),
    ...(gameId && GAME_NAMES[gameId] ? [normQ(GAME_NAMES[gameId])] : []), gameId ?? ''];
  let best = 0;
  for (const w of words) {
    if (!w) continue;
    if (w === q) best = Math.max(best, 100);
    else if (w.startsWith(q)) best = Math.max(best, 80);
    else if (w.includes(q)) best = Math.max(best, 60);
    else if (q.includes(w) && w.length >= 3) best = Math.max(best, 50);
    else {
      const tol = q.length <= 4 ? 1 : 2;
      if (w.split(/\s+/).some(part => editDist(q, part) <= tol) || editDist(q, w) <= tol)
        best = Math.max(best, 30);
    }
  }
  return best;
}
const GAME_ICONS: Record<string, string> = {
  roulette: '◎', blackjack: '♠', durak: '♥', dice: '⚄', hilo: '↕', poker: '♦',
  slots: '7', plinko: '●', keno: '✦', scratch: '▦', billiard: '⬤', wheel: '☸',
  mines: '✸', coin: '◐',
};

export default function World({ ctx, onExit, onOpenGame, onOpenShop, me: meProp, onOpenMenu }: WorldProps) {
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
  const [npcText, setNpcText] = useState('');
  // Per-NPC conversation threads. BUG FIX (10.2): previously a single
  // `npcReply` string held only the last NPC answer and the player's own
  // messages were never stored at all, so after the first reply the chat
  // appeared frozen. Now every message is appended to its NPC's thread.
  type NpcMsg = { id: string; from: 'me' | 'npc' | 'sys'; text: string; ts: number;
    actions?: any[]; failed?: boolean };
  const [npcThreads, setNpcThreads] = useState<Record<string, NpcMsg[]>>({});
  const [npcTyping, setNpcTyping] = useState<string | null>(null);
  const npcMsgSeq = useRef(0);
  const npcScrollRef = useRef<HTMLDivElement>(null);
  const npcInputRef = useRef<HTMLInputElement>(null);
  const npcTalkRef = useRef<any | null>(null);
  const [barOpen, setBarOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapQuery, setMapQuery] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatScope, setChatScope] = useState<'local'|'room'|'casino'|'dm'|'npc'|'system'>('local');
  const [dmTarget, setDmTarget] = useState<any | null>(null);
  const [showBubbles, setShowBubbles] = useState(true);
  const showBubblesRef = useRef(true); showBubblesRef.current = showBubbles;
  const bubbleRects = useRef<{x:number;y:number;w:number}[]>([]);
  const [uiScale, setUiScale] = useState(() => {
    try { return Math.max(0.8, Math.min(1.5, Number(localStorage.getItem('lc-world-ui-scale')) || 1)); }
    catch { return 1; }
  });
  const [zoomPct, setZoomPct] = useState(() => {
    try { return Math.max(60, Math.min(220, Number(localStorage.getItem('lc-world-zoom')) || 100)); }
    catch { return 100; }
  });
  const [mapCat, setMapCat] = useState('all');
  const [mapSel, setMapSel] = useState<any | null>(null);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const blockedRef = useRef<Set<string>>(new Set()); blockedRef.current = blockedIds;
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedRef = useRef<string | null>(null); selectedRef.current = selectedId;
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState('all');
  const [giftsOpen, setGiftsOpen] = useState(false);
  const [muted, setMuted] = useState(() => !!(audio as any).muted);
  // minimap: collapsed icon / standard / fullscreen map; persisted,
  // compact by default on small screens
  const [miniMode, setMiniModeState] = useState<'collapsed' | 'standard'>(() => {
    try {
      const saved = localStorage.getItem('lc-world-minimap');
      if (saved === 'collapsed' || saved === 'standard') return saved;
    } catch { /* noop */ }
    return typeof window !== 'undefined' && window.innerWidth < 640 ? 'collapsed' : 'standard';
  });
  const setMiniMode = useCallback((m: 'collapsed' | 'standard') => {
    setMiniModeState(m);
    try { localStorage.setItem('lc-world-minimap', m); } catch { /* noop */ }
  }, []);
  const [notices, setNotices] = useState<{ id: number; text: string }[]>([]);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [vw, setVw] = useState(() => typeof window !== 'undefined' ? window.innerWidth : 1200);
  const [favGames, setFavGames] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('lc-world-fav-games') ?? '[]'); } catch { return []; }
  });
  const [recentGames, setRecentGames] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('lc-world-recent-games') ?? '[]'); } catch { return []; }
  });
  const stateRef = useRef({ hint: null as WorldObject | null, room: '' as string });
  const channelRef = useRef(1);
  channelRef.current = channel;
  const showMarkerRef = useRef(true); showMarkerRef.current = showMarker;
  const showTagsRef = useRef(true); showTagsRef.current = showTags;
  const drinkRef = useRef<string | null>(null); drinkRef.current = drink;
  const meRef = useRef({ appearance, equipped, id: user.id ?? me.id, gameId });
  npcTalkRef.current = npcTalk;
  const panelS: React.CSSProperties = { ...panel, zoom: uiScale } as React.CSSProperties;
  meRef.current = { appearance, equipped, id: user.id ?? me.id, gameId };

  const touchUI = controlMode === 'touch' || (controlMode === 'auto' && isTouch);
  // unified in-world notifications with a square close button
  const toast = useCallback((m: string) => {
    const id = Date.now() + Math.random();
    setNotices(prev => [...prev.slice(-3), { id, text: m }]);
    window.setTimeout(() => setNotices(prev => prev.filter(n => n.id !== id)), 4200);
  }, []);
  const baseZoom = () => {
    const w = wrapRef.current?.clientWidth ?? 1200;
    return w < 560 ? 0.78 : w < 900 ? 0.92 : 1.05;
  };
  const applyZoomPct = useCallback((pct: number) => {
    const v = Math.max(60, Math.min(220, Math.round(pct)));
    cam.current.zoomTouched = true;
    const w = wrapRef.current?.clientWidth ?? 1200;
    cam.current.zoom = (w < 560 ? 0.78 : w < 900 ? 0.92 : 1.05) * v / 100;
    setZoomPct(v);
    try { localStorage.setItem('lc-world-zoom', String(v)); } catch { /* noop */ }
  }, []);
  const syncZoomPct = useCallback(() => {
    const v = Math.max(60, Math.min(220, Math.round(cam.current.zoom / baseZoom() * 100)));
    setZoomPct(v);
    try { localStorage.setItem('lc-world-zoom', String(v)); } catch { /* noop */ }
  }, []);

  useEffect(() => {
    const onR = () => { setNarrow(window.innerWidth < 640); setVw(window.innerWidth); };
    window.addEventListener('resize', onR);
    return () => window.removeEventListener('resize', onR);
  }, []);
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
    setNpcTalk(null); npcInputRef.current?.blur();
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
        const savedCh = Number(localStorage.getItem('lc-world-channel')) || undefined;
        const r = await api.post('/api/world/enter', savedCh ? { channel: savedCh } : {});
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
  // Candidates sorted by a score that prefers the object the player FACES
  // and stands closest to its centre. BUG FIX: the old 2.6-tile edge-distance
  // radius made a neighbouring machine/table (Gold Seven vs scratch,
  // blackjack vs roulette) win over the one in front of the player.
  const interactCandidates = useCallback((): WorldObject[] => {
    const p = player.current;
    const scored: { o: WorldObject; score: number }[] = [];
    const fx = Math.cos(p.angle), fy = Math.sin(p.angle);
    for (const o of OBJECTS) {
      if (!o.action && !['mirror', 'screen', 'trophy', 'sofa', 'armchair'].includes(o.kind)) continue;
      const cx = Math.max(o.x, Math.min(o.x + o.w, p.x));
      const cy = Math.max(o.y, Math.min(o.y + o.h, p.y));
      const edge = Math.hypot(cx - p.x, cy - p.y);
      const radius = o.action?.type === 'game' ? 1.7 : 2.2;
      if (edge > radius) continue;
      const mx = o.x + o.w / 2 - p.x, my = o.y + o.h / 2 - p.y;
      const md = Math.hypot(mx, my) || 1;
      const facing = (mx / md) * fx + (my / md) * fy; // 1 = straight ahead
      scored.push({ o, score: edge + md * 0.35 - Math.max(0, facing) * 0.9 });
    }
    for (const n of NPCS) {
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d > 2.2) continue;
      scored.push({
        score: d - 0.4,
        o: {
          id: `npc-${n.id}`, objectId: `npc-${n.id}`, kind: 'desk', room: n.room,
          x: n.x - 0.5, y: n.y - 0.5, w: 1, h: 1, solid: false, label: n.name,
          action: { type: 'npc', target: n.id, hint: `Поговорить: ${n.name}` },
        } as WorldObject,
      });
    }
    return scored.sort((a, b) => a.score - b.score).map(s => s.o);
  }, []);
  const nearestInteract = useCallback((): WorldObject | null => {
    const cands = interactCandidates();
    if (!cands.length) return null;
    // explicit selection (click / Tab cycle / teleport) wins while in range
    const sel = selectedRef.current ? cands.find(o => o.objectId === selectedRef.current) : undefined;
    return sel ?? cands[0];
  }, [interactCandidates]);
  const cycleTarget = useCallback(() => {
    const cands = interactCandidates();
    if (cands.length < 2) return;
    const cur = stateRef.current.hint?.objectId;
    const i = cands.findIndex(o => o.objectId === cur);
    const next = cands[(i + 1) % cands.length];
    setSelectedId(next.objectId);
    stateRef.current.hint = next; setHint(next);
  }, [interactCandidates]);

  const interact = useCallback(async (o: WorldObject | null) => {
    if (!o) return;
    const a = o.action ?? (o.kind === 'mirror'
      ? { type: 'info' as const, target: 'mirror', hint: 'Посмотреть персонажа' }
      : o.kind === 'screen' || o.kind === 'trophy'
        ? { type: 'leaders' as const, target: '', hint: o.kind === 'trophy' ? 'Турниры' : 'Рейтинг' }
        : { type: 'sit' as const, target: '', hint: 'Сесть' });
    savePos();
    if (a.type !== 'npc') closeNpc();
    if (a.type === 'game') {
      setRecentGames(prev => {
        const next = [a.target, ...prev.filter(g => g !== a.target)].slice(0, 5);
        try { localStorage.setItem('lc-world-recent-games', JSON.stringify(next)); } catch { /* noop */ }
        return next;
      });
      onOpenGame(a.target);
    }
    else if (a.type === 'shop') onOpenShop(a.target);
    else if (a.type === 'bar') setBarOpen(true);
    else if (a.type === 'sit') { player.current.sitting = !player.current.sitting; player.current.path = []; }
    else if (a.type === 'leaders') {
      if (onOpenMenu && o.kind === 'trophy') { onOpenMenu('tournaments'); return; }
      try {
        const r = await api.get('/api/leaderboard');
        setLeaders(r?.leaders ?? r?.top ?? r ?? []);
      } catch { setLeaders([]); }
    } else if (a.type === 'npc') {
      openNpc(NPCS.find(n => n.id === a.target) ?? NPCS[0]);
    } else if (a.type === 'info') {
      closeNpc();
      if (a.target === 'cloakroom') { if (onOpenMenu) onOpenMenu('character'); else onOpenShop('clothing'); }
      else if (a.target === 'mirror') { if (onOpenMenu) onOpenMenu('character'); else toast('Ваш персонаж — в меню «Персонаж»'); }
      else toast(o.label ?? a.hint);
    } else toast(o.label ?? a.hint);
  }, [onOpenGame, onOpenShop, toast, savePos, onOpenMenu]);

  const closeNpc = useCallback(() => {
    setNpcTalk(null);
    setNpcText('');
    npcInputRef.current?.blur();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, []);

  const appendNpcMsg = useCallback((npcId: string, msg: NpcMsg) => {
    setNpcThreads(prev => {
      const thread = prev[npcId] ?? [];
      if (thread.some(m => m.id === msg.id)) return prev; // no duplicates
      return { ...prev, [npcId]: [...thread, msg].slice(-200) };
    });
  }, []);

  const openNpc = useCallback((npc: any) => {
    // only one conversation window at a time
    setChatOpen(false); setCard(null); setBarOpen(false); setMapOpen(false);
    setNpcTalk(npc);
    setNpcThreads(prev => (prev[npc.id]?.length ? prev : {
      ...prev,
      [npc.id]: [{ id: `greet-${npc.id}`, from: 'npc' as const, text: npc.greeting, ts: Date.now() }],
    }));
    // restore server history defensively (endpoint added server-side in 10.2)
    api.get(`/api/world/npc/history?npcId=${encodeURIComponent(npc.id)}`)
      .then((r: any) => {
        const list = r?.messages ?? r?.history ?? r;
        if (!Array.isArray(list) || !list.length) return;
        const msgs: NpcMsg[] = list.map((m: any, i: number) => ({
          id: String(m.id ?? `srv-${npc.id}-${i}`),
          from: ((m.from === 'me' || m.role === 'user' || m.mine) ? 'me' : 'npc') as 'me' | 'npc',
          text: String(m.text ?? m.message ?? ''),
          ts: Number(m.ts ?? m.createdAt ?? Date.now()),
        })).filter(m => m.text);
        setNpcThreads(prev => {
          const local = prev[npc.id] ?? [];
          const ids = new Set(msgs.map(m => m.id));
          const extra = local.filter(m => !ids.has(m.id) && !m.id.startsWith('greet-'));
          return { ...prev, [npc.id]: [...msgs, ...extra].sort((a, b) => a.ts - b.ts).slice(-200) };
        });
      }).catch(() => { /* local thread still works */ });
  }, []);

  const runNpcAction = useCallback((act: any, npc?: any) => {
    // 1) close dialog + release focus FIRST, then act (owner bug 10.2)
    closeNpc();
    if (!act) return;
    const room = act.room ?? act.goto ?? act.targetRoom;
    if (act.type === 'route' || act.type === 'show_route' || room) {
      if (room) goToRoom(room as RoomId);
      return;
    }
    if (act.type === 'open_game' || act.game) { savePos(); onOpenGame(act.game ?? act.target); return; }
    if (act.type === 'open_shop' || act.category) { savePos(); onOpenShop(act.category ?? act.target ?? 'all'); return; }
    if (act.type === 'drink_menu' || act.type === 'bar') { setBarOpen(true); return; }
    if (act.type === 'menu' || act.section) { onOpenMenu?.(act.section ?? act.target); return; }
    if (npc && act.goto) goToRoom(act.goto as RoomId);
  }, [closeNpc, goToRoom, onOpenGame, onOpenShop, onOpenMenu, savePos]);

  const talkToNpc = useCallback(async (rawText: string, goto?: RoomId, retryId?: string) => {
    const npc = npcTalkRef.current;
    const text = rawText.trim();
    if (!npc || !text) return;
    if (goto) { closeNpc(); goToRoom(goto); return; }
    const myId = retryId ?? `me-${++npcMsgSeq.current}-${Date.now()}`;
    if (!retryId) appendNpcMsg(npc.id, { id: myId, from: 'me', text, ts: Date.now() });
    else setNpcThreads(prev => ({ ...prev, [npc.id]: (prev[npc.id] ?? []).map(m => m.id === myId ? { ...m, failed: false } : m) }));
    setNpcTyping(npc.id);
    try {
      const r = await api.post('/api/world/npc/talk', { npcId: npc.id, text });
      if (!r?.reply) throw new Error('no reply');
      appendNpcMsg(npc.id, {
        id: String(r.messageId ?? `npc-${++npcMsgSeq.current}-${Date.now()}`),
        from: 'npc', text: String(r.reply), ts: Date.now(),
        actions: Array.isArray(r.actions) ? r.actions : undefined,
      });
    } catch {
      const topic = npc.topics?.find((t: any) => text.includes(t.label) || t.label.includes(text));
      if (topic) {
        appendNpcMsg(npc.id, { id: `npc-${++npcMsgSeq.current}-${Date.now()}`, from: 'npc',
          text: topic.text, ts: Date.now(),
          actions: topic.goto ? [{ type: 'route', room: topic.goto, label: 'Идти туда' }] : undefined });
      } else {
        setNpcThreads(prev => ({ ...prev, [npc.id]: (prev[npc.id] ?? []).map(m =>
          m.id === myId ? { ...m, failed: true } : m) }));
      }
    } finally {
      setNpcTyping(cur => (cur === npc.id ? null : cur));
    }
  }, [appendNpcMsg, closeNpc, goToRoom]);

  // autoscroll NPC thread
  useEffect(() => {
    const el = npcScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [npcThreads, npcTyping, npcTalk]);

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
    if (chatScope === 'npc') {
      const npc = npcTalkRef.current ?? NPCS[0];
      openNpc(npc);
      setTimeout(() => talkToNpc(text), 0);
      return;
    }
    bubbles.current.set(String(meRef.current.id ?? meRef.current.gameId ?? 'me'),
      { key: 'me', text: text.slice(0, 60), until: performance.now() + 5000 });
    setChatLog(prev => [...prev, { nickname, text, scope: chatScope,
      room: roomAt(player.current.x, player.current.y)?.id }].slice(-80));
    try {
      await api.post('/api/world/chat', { text, scope: chatScope === 'dm' ? 'dm' : chatScope,
        toUserId: chatScope === 'dm' ? (dmTarget?.userId ?? dmTarget?.gameId) : undefined,
        room: roomAt(player.current.x, player.current.y)?.id });
    } catch { /* local bubble still shown */ }
  }, [chatText, nickname, chatScope, dmTarget, openNpc, talkToNpc]);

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
      if (!cam.current.zoomTouched) {
        let pct = 100;
        try { pct = Math.max(60, Math.min(220, Number(localStorage.getItem('lc-world-zoom')) || 100)); } catch { /* noop */ }
        cam.current.zoom = (wrap.clientWidth < 560 ? 0.78 : wrap.clientWidth < 900 ? 0.92 : 1.05) * pct / 100;
      }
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
      const talking = npcTalkRef.current;
      if (talking && Math.hypot(talking.x - p.x, talking.y - p.y) > 4.5) {
        npcTalkRef.current = null; setNpcTalk(null);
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
      const bubble = (key: string, sx: number, sy: number, zoom: number, dist = 0) => {
        if (!showBubblesRef.current || dist > 18) return;
        const b = bubbles.current.get(key);
        if (!b || performance.now() > b.until) return;
        // avoid overlapping bubbles: shift up until free
        for (let guard = 0; guard < 4; guard++) {
          const clash = bubbleRects.current.some(r => Math.abs(r.x - sx) < 110 && Math.abs(r.y - sy) < 30);
          if (!clash) break;
          sy -= 32 * zoom;
        }
        bubbleRects.current.push({ x: sx, y: sy, w: 110 });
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
            bubble(`npc-${n.id}`, sx, sy - charH * zoom - 40 * zoom, zoom, dist);
          },
        });
      }
      for (const o of others.current.values()) {
        if (blockedRef.current.has(String(o.userId ?? o.gameId ?? o.nickname))) continue;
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
              `Ур. ${o.level ?? 1}${status ? ' · ' + ({ playing: 'играет', chatting: 'общается',
                away: 'отошёл', shop: 'в магазине', free: 'свободен' } as any)[status] || status : ''}`);
            bubble(String(o.userId ?? o.gameId ?? o.nickname), sx, sy - charH * zoom - 40 * zoom, zoom, dist);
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

      bubbleRects.current = [];
      drawScene(ctx2, view, entities, { time: now / 1000, player: p, route: routeRef.current, selectedId: stateRef.current.hint?.objectId ?? selectedRef.current });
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
        if (e.key === 'Escape') { (e.target as HTMLElement).blur(); closePanels(); setChatOpen(false); }
        return;
      }
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
      keys.current.add(key);
      if (key === 'e' || key === 'у') interact(stateRef.current.hint);
      if (key === 'tab') { e.preventDefault(); cycleTarget(); }
      if (key === 'm' || key === 'ь') setMapOpen(v => !v);
      if (key === 'enter') setChatOpen(true);
      if (key === 'escape') { closePanels(); setChatOpen(false); }
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [interact, closePanels, cycleTarget]);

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
        cam.current.zoom = Math.max(baseZoom() * 0.6, Math.min(baseZoom() * 2.2, cam.current.zoom * (d / pinchDist.current))); syncZoomPct();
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
      if (Math.hypot(o.x - w.x, o.y - w.y) < 1.1) { closeNpc(); setCard(o); return; }
    for (const n of NPCS)
      if (Math.hypot(n.x - w.x, n.y - w.y) < 1.1) {
        if (Math.hypot(n.x - player.current.x, n.y - player.current.y) < 3.2) {
          openNpc(n);
        } else goTo(n.x, n.y + 1.4, true);
        return;
      }
    for (const vis of visitors.current)
      if (Math.hypot(vis.x - w.x, vis.y - w.y) < 1.1) {
        setCard({ nickname: vis.name, level: '—', status: 'NPC · BOT', appearance: vis.appearance, bot: true });
        return;
      }
    // exact clicked object: smallest footprint containing the point wins,
    // games first — never a neighbour that merely overlaps the click area
    const hits = OBJECTS.filter(o => o.action &&
      w.x >= o.x - 0.25 && w.x <= o.x + o.w + 0.25 && w.y >= o.y - 0.25 && w.y <= o.y + o.h + 0.25)
      .sort((a, b) => (a.w * a.h) - (b.w * b.h));
    const obj = hits.find(o => o.action?.type === 'game') ?? hits[0];
    if (obj) {
      setSelectedId(obj.objectId);
      const cx = Math.max(obj.x + 0.4, Math.min(obj.x + obj.w - 0.4, player.current.x));
      goTo(cx, obj.y + obj.h + 1.05, false);
      return;
    }
    setSelectedId(null);
    goTo(w.x, w.y, false);
  };
  const onWheel = (e: React.WheelEvent) => {
    cam.current.zoomTouched = true;
    cam.current.zoom = Math.max(baseZoom() * 0.6, Math.min(baseZoom() * 2.2, cam.current.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); syncZoomPct();
  };

  const switchChannel = async (ch: number) => {
    closeNpc(); setChannel(ch);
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

  const GAME_CATS: Record<string, string> = {
    blackjack: 'cards', durak: 'cards', hilo: 'cards', poker: 'cards',
    roulette: 'table', dice: 'table', billiard: 'table',
    slots: 'slots', plinko: 'slots', pachinko: 'slots', mines: 'slots',
    coin: 'fun', thimbles: 'fun', horses: 'fun', darts: 'fun',
    keno: 'fun', scratch: 'fun', wheel: 'fun',
  };
  const quests: any[] = Array.isArray(me.quests) ? me.quests : [];
  const mapTargetsAll: any[] = [
    ...ROOMS.map(r => ({ label: r.name, room: r.id as RoomId, cat: 'rooms',
      x: r.x + r.w / 2, y: r.y + r.h / 2 })),
    ...NPCS.map(n => ({ label: `${n.name} · ${n.role}`, room: n.room, cat: 'npc', x: n.x, y: n.y, npc: n })),
    ...OBJECTS.filter(o => o.action && o.label).map(o => ({
      label: o.label!, room: o.room, obj: o, x: o.x + o.w / 2, y: o.y + o.h + 1.2,
      cat: o.action!.type === 'game' ? (GAME_CATS[o.action!.target] ?? 'fun')
        : o.action!.type === 'shop' ? 'shops' : 'fun',
    })),
    ...[...others.current.values()].map(o => ({
      label: `${o.nickname} · игрок`, room: (o.room ?? 'hall') as RoomId, cat: 'friends', x: o.x, y: o.y,
    })),
    ...quests.slice(0, 6).map((q: any) => ({
      label: `Задание: ${q.name}`, room: 'hall' as RoomId, cat: 'quests', x: 63, y: 44,
    })),
  ];
  const mapQueryTrim = mapQuery.trim();
  const mapTargets = mapTargetsAll
    .filter(t => mapCat === 'all' || t.cat === mapCat)
    .map(t => ({ t, score: searchScore(mapQuery, t.label, t.obj?.gameId ?? t.obj?.action?.target) }))
    .filter(x => x.score > 0)
    // games/tables first, then rooms/shops, NPCs and quests below;
    // empty query: grouped by category and NPCs are not flooded in
    .filter(x => mapQueryTrim || mapCat !== 'all' || x.t.cat !== 'npc')
    .sort((a, b) => {
      const rank = (x: any) => x.t.obj?.action?.type === 'game' ? 0
        : x.t.cat === 'npc' ? 3 : x.t.cat === 'quests' ? 4 : x.t.cat === 'friends' ? 2 : 1;
      const catOrder = ['cards', 'table', 'slots', 'fun', 'rooms', 'shops', 'friends', 'quests', 'npc'];
      return rank(a) - rank(b) || b.score - a.score
        || catOrder.indexOf(a.t.cat) - catOrder.indexOf(b.t.cat)
        || String(a.t.label).localeCompare(String(b.t.label), 'ru');
    })
    .map(x => x.t);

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
      ...glass, borderRadius: 16, flex: '1 1 0', minWidth: 52, maxWidth: 76,
      minHeight: 52, padding: '7px 2px 5px', cursor: 'pointer',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
      color: active ? GOLD : '#e9e4d8',
      borderColor: active ? 'rgba(232,196,106,.55)' : 'rgba(255,255,255,.10)',
    }}>
      <Ico d={icon} />
      <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: .1, whiteSpace: 'nowrap' }}>{label}</span>
    </button>
  );

  /* ---------- quick access (lightning) ---------- */
  const gameObjects = (gameId: string) => OBJECTS.filter(o => o.gameId === gameId);
  const nearestGameObject = (gameId: string): WorldObject | null => {
    const p = player.current;
    return gameObjects(gameId).sort((a, b) =>
      Math.hypot(a.x + a.w / 2 - p.x, a.y + a.h / 2 - p.y) -
      Math.hypot(b.x + b.w / 2 - p.x, b.y + b.h / 2 - p.y))[0] ?? null;
  };
  const playersNearGame = (gameId: string) => {
    let n = 0;
    for (const o of gameObjects(gameId)) {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      for (const pl of others.current.values()) if (Math.hypot(pl.x - cx, pl.y - cy) < 3) n++;
    }
    return n;
  };
  const frontPoint = (o: WorldObject) => nearestFree(o.x + o.w / 2, o.y + o.h + 1.05);
  const quickGo = (gameId: string, mode: 'route' | 'auto' | 'teleport') => {
    const obj = nearestGameObject(gameId);
    if (!obj) return;
    setQuickOpen(false);
    setSelectedId(obj.objectId);
    const fp = frontPoint(obj);
    if (mode === 'teleport') {
      const p = player.current;
      p.x = fp.x; p.y = fp.y; p.path = []; p.sitting = false;
      p.angle = Math.atan2(obj.y + obj.h / 2 - fp.y, obj.x + obj.w / 2 - fp.x);
      p.dir = dirFromVector(Math.cos(p.angle), Math.sin(p.angle));
      cam.current.cx = fp.x; cam.current.cy = fp.y;
      routeRef.current = [];
      stateRef.current.hint = obj; setHint(obj);
      savePos();
      toast(`${obj.label} — вы у стола. Игра не запущена.`);
    } else if (mode === 'route') {
      const path = findPath(player.current.x, player.current.y, fp.x, fp.y);
      routeRef.current = path;
      toast(path.length ? `Маршрут к «${obj.label}» построен` : 'Маршрут не найден');
    } else {
      goTo(fp.x, fp.y, true);
    }
  };
  const toggleFav = (gameId: string) => setFavGames(prev => {
    const next = prev.includes(gameId) ? prev.filter(g => g !== gameId) : [...prev, gameId];
    try { localStorage.setItem('lc-world-fav-games', JSON.stringify(next)); } catch { /* noop */ }
    return next;
  });
  // one unique game list; the active filter only narrows it (no duplicates)
  const quickGames = [...new Set(Object.keys(GAME_NAMES))]
    .filter(g => quickFilter === 'all' ? true
      : quickFilter === 'fav' ? favGames.includes(g)
      : quickFilter === 'recent' ? recentGames.includes(g)
      : (GAME_CATEGORIES[g] ?? []).includes(quickFilter))
    .map(g => ({ g, score: searchScore(quickQuery, GAME_NAMES[g], g) }))
    .filter(x => x.score > 0)
    .sort((a, b) => quickFilter === 'recent'
      ? recentGames.indexOf(a.g) - recentGames.indexOf(b.g)
      : b.score - a.score || GAME_NAMES[a.g].localeCompare(GAME_NAMES[b.g], 'ru'))
    .map(x => x.g);

  return (
    <div ref={wrapRef} style={{
      position: 'absolute', inset: 0, overflow: 'hidden', background: '#07050c',
      touchAction: 'none', fontFamily: FONT,
    }}>
      <canvas ref={canvasRef} style={{ display: 'block', cursor: 'pointer' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onWheel={onWheel} />

      {/* ===== unified world HUD =====
          One flex row: profile | balances | actions. UI clicks never move
          the character (canvas handlers live on the canvas only) and the
          row itself is click-through except on its own controls. */}
      <div style={{
        position: 'absolute', top: 'calc(10px + env(safe-area-inset-top, 0px))',
        left: 10, right: 10, zIndex: 30, pointerEvents: 'none',
        display: 'flex', alignItems: 'flex-start', gap: 8,
      }}>
        {/* left: avatar / nickname / level / xp */}
        <button onClick={() => { savePos(); onOpenMenu ? onOpenMenu('profile') : toast('Профиль'); }}
          aria-label="Профиль" title="Профиль"
          style={{
            ...glass, pointerEvents: 'auto', borderRadius: 18, cursor: 'pointer',
            padding: narrow ? '6px 10px 7px 6px' : '8px 14px 9px 8px',
            display: 'flex', alignItems: 'center', gap: 9, textAlign: 'left',
            maxWidth: vw < 400 ? '29vw' : narrow ? '38vw' : 'min(280px,34vw)', minWidth: 0, flex: '0 1 auto',
          }}>
          <canvas ref={avatarRef} width={48} height={48} style={{
            width: narrow ? 38 : 46, height: narrow ? 38 : 46, borderRadius: '50%', flex: '0 0 auto',
            border: '2px solid rgba(232,196,106,.65)', background: '#171126',
          }} />
          <span style={{ minWidth: 0, display: 'block' }}>
            <span style={{
              display: 'block', fontSize: narrow ? 13.5 : 15, fontWeight: 800,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.15,
            }}>
              {country ? flagOf(country) + ' ' : ''}{nickname}
            </span>
            <span style={{ display: 'block', fontSize: 11.5, color: 'rgba(244,241,232,.72)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Ур. {level}{!narrow && gameId != null ? ` · ID ${gameId}` : ''}
              {!narrow && rankLabel ? ` · ${rankLabel}` : ''}
            </span>
            <span style={{ display: 'block', height: 5, background: 'rgba(255,255,255,.14)', borderRadius: 3, marginTop: 5, width: narrow ? 72 : 128, maxWidth: '26vw' }}>
              <span style={{
                display: 'block', height: '100%', width: xpPct + '%', borderRadius: 3,
                background: 'linear-gradient(90deg,#b8860b,#ffd76a)',
              }} />
            </span>
          </span>
        </button>

        {/* center: chips / pearls (+ room under, wide screens) */}
        <div style={{
          flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column',
          alignItems: 'center', gap: 5, paddingTop: 2,
        }}>
          <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto' }}>
            <span style={{ ...chipBtn, cursor: 'default', color: '#ffd76a', padding: narrow ? '7px 10px' : '7px 13px' }}
              title="Фишки">
              <Ico d={ICONS.chip} size={16} />{fmt(chips)}
            </span>
            {vw >= 400 && (
              <span style={{ ...chipBtn, cursor: 'default', color: '#a5e3ff', padding: narrow ? '7px 10px' : '7px 13px' }}
                title="Жемчужины">
                <Ico d={ICONS.pearl} size={16} />{fmt(pearls)}
              </span>
            )}
          </div>
          {!narrow && (
            <div style={{
              fontSize: 14.5, fontWeight: 800, letterSpacing: .4, color: '#f7efdb',
              textShadow: '0 2px 10px rgba(0,0,0,.85)',
              display: 'flex', alignItems: 'center', gap: 5,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%',
            }}>
              <Ico d={ICONS.pin} size={15} />{roomName}
            </div>
          )}
        </div>

        {/* right: notifications / gifts / sound / settings */}
        <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto', flex: '0 0 auto', position: 'relative' }}>
          {(() => {
            const unread = typeof me.notificationsUnread === 'number' ? me.notificationsUnread : 0;
            const iconBtn = (icon: string, label: string, onClick: () => void, badge = 0, active = false) => (
              <button key={label} onClick={onClick} aria-label={label} title={label} style={{
                ...chipBtn, width: vw < 400 ? 40 : 44, height: vw < 400 ? 40 : 44, padding: 0, justifyContent: 'center',
                borderRadius: 14, position: 'relative',
                color: active ? GOLD : '#f4f1e8',
                borderColor: active ? 'rgba(232,196,106,.55)' : undefined,
              }}>
                <Ico d={icon} size={20} />
                {badge > 0 && (
                  <span style={{
                    position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18,
                    padding: '0 5px', borderRadius: 999, background: '#e5484d', color: '#fff',
                    fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center',
                    justifyContent: 'center', border: '2px solid rgba(10,8,18,.9)',
                  }}>{badge > 99 ? '99+' : badge}</span>
                )}
              </button>
            );
            const bonusReady = me.dailyBonus?.canClaim !== false;
            return (<>
              {iconBtn(ICONS.bell, 'Уведомления', () => { savePos(); onOpenMenu ? onOpenMenu('notifications') : toast('Уведомления'); }, unread)}
              {iconBtn(ICONS.gift, 'Подарки и бонусы', () => setGiftsOpen(v => !v), bonusReady ? 1 : 0, giftsOpen)}
              {!narrow && iconBtn(muted ? ICONS.mute : ICONS.sound, muted ? 'Включить звук' : 'Выключить звук', () => {
                const next = !muted; setMuted(next); (audio as any).setMuted?.(next);
              })}
              {iconBtn(ICONS.gear, 'Настройки', () => { savePos(); onOpenMenu ? onOpenMenu('settings') : setSettingsOpen(v => !v); })}
              {giftsOpen && (
                <div style={{
                  ...glass, position: 'absolute', top: 52, right: 0, zIndex: 45,
                  borderRadius: 16, padding: 8, width: 'min(264px,86vw)',
                  display: 'flex', flexDirection: 'column', gap: 4,
                }}>
                  <button style={{ ...chipBtn, justifyContent: 'flex-start', padding: '11px 13px', borderRadius: 12 }}
                    onClick={() => { setGiftsOpen(false); savePos(); onOpenMenu ? onOpenMenu('rewards') : toast('Ежедневный бонус'); }}>
                    🎁 Ежедневный бонус{bonusReady && me.dailyBonus?.nextReward
                      ? ` · +${fmt(me.dailyBonus.nextReward)}` : bonusReady ? ' · доступен' : ' · получен'}
                  </button>
                  <button style={{ ...chipBtn, justifyContent: 'flex-start', padding: '11px 13px', borderRadius: 12 }}
                    onClick={() => { setGiftsOpen(false); savePos(); onOpenGame('wheel'); }}>
                    🎡 Колесо фортуны
                  </button>
                  <button style={{ ...chipBtn, justifyContent: 'flex-start', padding: '11px 13px', borderRadius: 12 }}
                    onClick={() => { setGiftsOpen(false); setQuestsOpen(true); }}>
                    📋 Задания и награды
                  </button>
                  {narrow && (
                    <button style={{ ...chipBtn, justifyContent: 'flex-start', padding: '11px 13px', borderRadius: 12 }}
                      onClick={() => { const next = !muted; setMuted(next); (audio as any).setMuted?.(next); }}>
                      {muted ? '🔇 Звук выключен — включить' : '🔊 Звук включён — выключить'}
                    </button>
                  )}
                  <button style={{ ...chipBtn, justifyContent: 'flex-start', padding: '11px 13px', borderRadius: 12 }}
                    onClick={() => { setGiftsOpen(false); setSettingsOpen(v => !v); }}>
                    ⚙️ Настройки мира
                  </button>
                </div>
              )}
            </>);
          })()}
        </div>
      </div>

      {/* below-right: minimap (collapsed / standard / fullscreen) + server + online.
          Sits under the HUD row, so it can never cover profile or balances. */}
      <div style={{
        position: 'absolute', right: 10, zIndex: 20, textAlign: 'right',
        top: 'calc(76px + env(safe-area-inset-top, 0px))',
      }}>
        {miniMode === 'collapsed' ? (
          <button style={{ ...chipBtn, width: 44, height: 44, justifyContent: 'center', padding: 0, borderRadius: 14 }}
            onClick={() => setMiniMode('standard')} aria-label="Показать мини-карту" title="Мини-карта">
            <Ico d={ICONS.map} size={20} />
          </button>
        ) : (
          <div style={{ position: 'relative' }}>
            <canvas ref={miniRef} width={294} height={200}
              style={{
                width: narrow ? 'min(104px,30vw)' : 'min(148px,34vw)', aspectRatio: '294 / 200', borderRadius: 14,
                border: '1px solid rgba(255,255,255,.16)', cursor: 'pointer', display: 'block',
                boxShadow: '0 10px 26px rgba(0,0,0,.5)', background: '#0a0912',
              }}
              onClick={() => setMapOpen(true)} title="Карта казино — открыть полностью" />
            <button onClick={() => setMapOpen(true)} aria-label="Карта на весь экран" title="На весь экран"
              style={{
                position: 'absolute', top: 4, left: 4, width: 28, height: 28, padding: 0,
                borderRadius: 8, border: '1px solid rgba(255,255,255,.25)', cursor: 'pointer',
                background: 'rgba(10,8,18,.75)', color: '#f4f1e8',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}><Ico d={ICONS.expand} size={14} /></button>
            <button onClick={() => setMiniMode('collapsed')} aria-label="Свернуть мини-карту" title="Свернуть"
              style={{
                position: 'absolute', top: 4, right: 4, width: 28, height: 28, padding: 0,
                borderRadius: 8, border: '1px solid rgba(255,255,255,.25)', cursor: 'pointer',
                background: 'rgba(10,8,18,.75)', color: '#f4f1e8', fontSize: 15, lineHeight: 1,
              }}>−</button>
          </div>
        )}
        <div style={{
          ...glass, marginTop: 7, borderRadius: 12, padding: '5px 6px 5px 10px',
          display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center',
        }}>
          <span style={{ color: '#bfe3ff', fontSize: 11.5, fontWeight: 700, whiteSpace: 'nowrap' }}
            title="Игроков в мире">
            <span style={{
              display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
              background: '#4ade80', marginRight: 5, verticalAlign: 1,
            }} />{onlineCount}
          </span>
          <select value={channel} onChange={e => switchChannel(Number(e.target.value))}
            style={{
              background: 'rgba(255,255,255,.07)', color: '#f4f1e8', border: 'none',
              borderRadius: 8, padding: '5px 4px', fontSize: 12.5, fontWeight: 700,
              fontFamily: FONT, cursor: 'pointer', maxWidth: narrow ? 118 : 150,
            }} aria-label="Сервер">
            {(channels.length ? channels : [1, 2, 3, 4].map(id => ({ id, players: id === 1 ? onlineCount : 0 })))
              .map((c: any) => (
                <option key={c.id ?? c.channel} value={c.id ?? c.channel} style={{ color: '#111' }}>
                  Casino #{c.id ?? c.channel} · {c.players ?? c.count ?? 0}/30
                </option>
              ))}
          </select>
        </div>
        {narrow && (
          <div style={{
            marginTop: 6, fontSize: 13, fontWeight: 800, color: '#f7efdb',
            textShadow: '0 2px 10px rgba(0,0,0,.85)', whiteSpace: 'nowrap',
            overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '46vw', marginLeft: 'auto',
          }}>{roomName}</div>
        )}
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

      {/* camera zoom controls — hidden while the table card is open */}
      {!(hintCard && hint && !npcTalk && !barOpen) && (
      <div style={{ position: 'absolute', right: 12, bottom: touchUI ? 210 : 200, zIndex: 22,
        display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
        <button style={{ ...chipBtn, width: 40, height: 40, justifyContent: 'center', padding: 0, fontSize: 18 }}
          onClick={() => applyZoomPct(zoomPct + 20)} aria-label="Приблизить">+</button>
        <button style={{ ...chipBtn, padding: '5px 8px', fontSize: 11.5, minWidth: 52, justifyContent: 'center' }}
          onClick={() => applyZoomPct(100)} title="Стандартный масштаб">{zoomPct}%</button>
        <button style={{ ...chipBtn, width: 40, height: 40, justifyContent: 'center', padding: 0, fontSize: 18 }}
          onClick={() => applyZoomPct(zoomPct - 20)} aria-label="Отдалить">−</button>
        <div style={{ display: 'flex', gap: 4 }}>
          {[70, 100, 180].map(v => (
            <button key={v} onClick={() => applyZoomPct(v)} style={{
              ...chipBtn, padding: '4px 7px', fontSize: 10.5,
              color: zoomPct === v ? '#2a1c05' : '#f4f1e8',
              background: zoomPct === v ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined,
            }}>{v}%</button>
          ))}
        </div>
      </div>
      )}

      {/* interaction card */}
      {hintCard && hint && !npcTalk && !barOpen && (
        <div style={{
          ...glass, position: 'absolute', right: 12, bottom: touchUI ? 96 : 92, zIndex: 25,
          borderRadius: 18, padding: '13px 15px', width: 'min(252px,62vw)',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <div style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.2, flex: 1 }}>{hintCard.title}</div>
            <button onClick={cycleTarget} title="Следующий стол рядом (Tab)" aria-label="Следующий стол рядом"
              style={{ ...chipBtn, width: 32, height: 32, padding: 0, justifyContent: 'center', flex: '0 0 auto' }}>⇄</button>
          </div>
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

      {/* bottom navigation: Меню / Игры / Чат / Карта / Вещи / Друзья / Задания.
          Narrow screens keep five; Друзья/Задания stay reachable via menu+gifts. */}
      <div style={{
        position: 'absolute', left: 0, right: 0, zIndex: 20,
        bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
        display: 'flex', justifyContent: 'center', gap: 6, padding: '0 8px',
        pointerEvents: 'none',
      }}>
        <div style={{ display: 'flex', gap: 6, width: 'min(560px,100%)', pointerEvents: 'auto' }}>
          {navBtn(ICONS.menu, 'Меню', () => { savePos(); if (onOpenMenu) onOpenMenu('menu'); else onExit(); })}
          {navBtn(ICONS.bolt, 'Игры', () => setQuickOpen(v => !v), quickOpen)}
          {navBtn(ICONS.chat, 'Чат', () => setChatOpen(v => !v), chatOpen)}
          {navBtn(ICONS.map, 'Карта', () => setMapOpen(true), mapOpen)}
          {navBtn(ICONS.bag, 'Вещи', () => { savePos(); onOpenShop('all'); })}
          {vw >= 560 && navBtn(ICONS.friends, 'Друзья', () => setFriendsOpen(v => !v), friendsOpen)}
          {vw >= 560 && navBtn(ICONS.quests, 'Задания', () => setQuestsOpen(v => !v), questsOpen)}
        </div>
      </div>

      {/* settings */}
      {settingsOpen && (
        <div style={{ ...panelS, width: 'min(360px,94vw)' }}>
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
            ['Облачка сообщений', showBubbles, setShowBubbles],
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
          <div style={{ fontSize: 13, color: 'rgba(244,241,232,.7)', margin: '4px 0 7px' }}>
            Масштаб интерфейса: {Math.round(uiScale * 100)}%
          </div>
          <input type="range" min={80} max={150} step={5} value={Math.round(uiScale * 100)}
            style={{ width: '100%', marginBottom: 12 }}
            onChange={e => {
              const v = Number(e.target.value) / 100;
              setUiScale(v);
              try { localStorage.setItem('lc-world-ui-scale', String(v)); } catch { /* noop */ }
            }} />
          <div style={{ fontSize: 13, color: 'rgba(244,241,232,.7)', marginBottom: 7 }}>Камера</div>
          <div style={{ display: 'flex', gap: 7, marginBottom: 14 }}>
            {[70, 100, 180].map(v => (
              <button key={v} style={{ ...chipBtn, flex: 1, justifyContent: 'center',
                color: zoomPct === v ? '#2a1c05' : '#f4f1e8',
                background: zoomPct === v ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined }}
                onClick={() => applyZoomPct(v)}>{v}%</button>
            ))}
          </div>
          <div style={{ fontSize: 12.5, color: 'rgba(244,241,232,.65)', lineHeight: 1.55, margin: '6px 0 12px' }}>
            {touchUI
              ? 'Джойстик — движение, нажатие на пол — идти туда, щипок — масштаб.'
              : 'WASD / стрелки — движение, клик — идти, E — действие, M — карта, Enter — чат, колесо — масштаб.'}
          </div>
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12 }}
            onClick={() => setSettingsOpen(false)}>Закрыть меню</button>
          <div style={{ display: 'flex', gap: 7, marginTop: 8 }}>
            <button style={{ ...chipBtn, flex: 1, justifyContent: 'center', padding: 11 }}
              onClick={() => { setSettingsOpen(false); goToRoom('hall'); }}>В центральный холл</button>
            <button style={{ ...chipBtn, flex: 1, justifyContent: 'center', padding: 11 }}
              onClick={() => setSettingsOpen(false)}>Вернуться в мир</button>
          </div>
        </div>
      )}

      {/* quests */}
      {questsOpen && (
        <div style={panelS}>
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
            onClick={() => setQuestsOpen(false)}>Закрыть меню</button>
        </div>
      )}

      {/* friends / people in world */}
      {friendsOpen && (
        <div style={panelS}>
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
            onClick={() => setFriendsOpen(false)}>Закрыть меню</button>
        </div>
      )}

      {/* tutorial */}
      {tutorial >= 0 && (
        <div style={{ ...panelS, bottom: 168 }}>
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

      {/* NPC dialog — threaded chat per NPC */}
      {npcTalk && (
        <div style={panelS}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>
              {npcTalk.name} <span style={{ fontSize: 12.5, color: GOLD, fontWeight: 600 }}>· {npcTalk.role}</span>
            </div>
            <button style={{ ...chipBtn, padding: '6px 11px' }} onClick={closeNpc} aria-label="Закрыть">✕</button>
          </div>
          <div ref={npcScrollRef} style={{
            maxHeight: '38vh', overflowY: 'auto', margin: '12px 0', paddingRight: 4,
            display: 'flex', flexDirection: 'column', gap: 8,
          }}>
            {(npcThreads[npcTalk.id] ?? []).map(m => (
              <div key={m.id} style={{
                alignSelf: m.from === 'me' ? 'flex-end' : 'flex-start',
                maxWidth: '86%', borderRadius: 16, padding: '9px 13px', fontSize: 14.5, lineHeight: 1.5,
                background: m.from === 'me'
                  ? 'linear-gradient(160deg, rgba(201,150,46,.9), rgba(150,105,25,.9))'
                  : 'rgba(255,255,255,.08)',
                color: m.from === 'me' ? '#241a05' : '#f4f1e8',
                borderBottomRightRadius: m.from === 'me' ? 5 : 16,
                borderBottomLeftRadius: m.from === 'me' ? 16 : 5,
              }}>
                {m.text}
                {m.failed && (
                  <button style={{ ...chipBtn, marginLeft: 9, padding: '4px 10px', fontSize: 12 }}
                    onClick={() => talkToNpc(m.text, undefined, m.id)}>Повторить</button>
                )}
                {!!m.actions?.length && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {m.actions.map((act: any, i: number) => (
                      <button key={i} style={{ ...chipBtn, fontSize: 12.5 }}
                        onClick={() => runNpcAction(act, npcTalk)}>
                        {act.label ?? act.title ?? 'Идти туда'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {npcTyping === npcTalk.id && (
              <div style={{ alignSelf: 'flex-start', opacity: .75, fontSize: 13.5, padding: '4px 8px' }}>
                {npcTalk.name.split(' ')[0]} печатает…
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {npcTalk.topics.map((t: any) => (
              <button key={t.label} style={chipBtn}
                onClick={() => t.goto ? runNpcAction({ type: 'route', room: t.goto }, npcTalk) : talkToNpc(t.label)}>
                {t.label}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 13 }}>
            <input ref={npcInputRef} value={npcText} onChange={e => setNpcText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && npcText.trim()) { const t = npcText.trim(); setNpcText(''); talkToNpc(t); }
                if (e.key === 'Escape') closeNpc();
              }}
              placeholder="Написать…" style={inputStyle} />
            <button style={chipBtn} onClick={() => {
              if (npcText.trim()) { const t = npcText.trim(); setNpcText(''); talkToNpc(t); }
            }}>Спросить</button>
          </div>
        </div>
      )}

      {/* bar menu */}
      {barOpen && (
        <div style={panelS}>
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
            onClick={() => setBarOpen(false)}>Закрыть меню</button>
        </div>
      )}

      {/* big map */}
      {mapOpen && (
        <div style={{ ...panelS, inset: 0, left: 0, transform: 'none', width: '100%',
          maxHeight: 'none', borderRadius: 0, boxSizing: 'border-box', zIndex: 50,
          padding: 'calc(14px + env(safe-area-inset-top, 0px)) 16px calc(14px + env(safe-area-inset-bottom, 0px))',
          overflowY: 'auto' }}>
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
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 11 }}>
            {([['all','Все'],['rooms','Помещения'],['cards','Карточные'],['table','Настольные'],
              ['slots','Автоматы'],['fun','Развлечения'],['shops','Магазины'],['npc','NPC'],
              ['friends','Друзья'],['quests','Задания']] as const).map(([v, label]) => (
              <button key={v} onClick={() => setMapCat(v)} style={{
                ...chipBtn, padding: '6px 11px', fontSize: 12.5,
                color: mapCat === v ? '#2a1c05' : '#f4f1e8',
                background: mapCat === v ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined,
              }}>{label}</button>
            ))}
          </div>
          <input value={mapQuery} onChange={e => setMapQuery(e.target.value)}
            placeholder="Поиск: например, «Рулетка»…"
            style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', marginTop: 10 }} />
          {mapSel && (
            <div style={{
              background: 'rgba(255,255,255,.06)', border: '1px solid rgba(232,196,106,.35)',
              borderRadius: 14, padding: '11px 14px', marginTop: 10,
            }}>
              <b style={{ fontSize: 15 }}>{mapSel.label}</b>
              <div style={{ fontSize: 13, opacity: .85, marginTop: 4, lineHeight: 1.55 }}>
                Расстояние: {Math.round(Math.hypot(mapSel.x - player.current.x, mapSel.y - player.current.y))} м
                {mapSel.obj?.seats ? ` · мест: ${mapSel.obj.seats}` : ''}
                {mapSel.obj?.action?.type === 'game' ? ` · ${STAKES[mapSel.obj.action.target] ?? ''}` : ''}
              </div>
              <div style={{ display: 'flex', gap: 7, marginTop: 9 }}>
                <button style={chipBtn} onClick={() => { goTo(mapSel.x, mapSel.y, true); setMapOpen(false); }}>
                  Построить маршрут
                </button>
                <button style={{ ...chipBtn, color: '#2a1c05', background: 'linear-gradient(180deg,#ffe29a,#e0aa3e)', border: 'none' }}
                  onClick={() => { goTo(mapSel.x, mapSel.y, true); setMapOpen(false); }}>
                  Идти автоматически
                </button>
              </div>
            </div>
          )}
          <div style={{ maxHeight: 168, overflowY: 'auto', marginTop: 6 }}>
            {mapTargets.slice(0, 40).map((t: any, i: number, arr: any[]) => (<>
              {!mapQueryTrim && mapCat === 'all' && (i === 0 || arr[i - 1].cat !== t.cat) && (
                <div key={'h' + t.cat} style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: .8,
                  textTransform: 'uppercase', color: 'rgba(244,241,232,.55)', margin: '12px 2px 2px' }}>
                  {{ cards: 'Карточные', table: 'Настольные', slots: 'Автоматы', fun: 'Развлечения',
                     rooms: 'Помещения', shops: 'Магазины', friends: 'Игроки', quests: 'Задания',
                     npc: 'Сотрудники' }[t.cat as string] ?? t.cat}
                </div>
              )}
              <button key={i} style={{
                display: 'flex', width: '100%', justifyContent: 'space-between', textAlign: 'left',
                background: mapSel === t ? 'rgba(232,196,106,.14)' : 'transparent',
                border: 'none', borderBottom: '1px solid rgba(255,255,255,.08)', color: '#f4f1e8',
                padding: '8px 6px', cursor: 'pointer', fontSize: 14, fontFamily: FONT, borderRadius: 8,
              }} onClick={() => setMapSel(t)}>
                <span>{t.label}</span>
                <span style={{ opacity: .55 }}>
                  {Math.round(Math.hypot(t.x - player.current.x, t.y - player.current.y))} м
                </span>
              </button>
            </>))}
            {mapTargets.length === 0 && (
              <div style={{ opacity: .7, fontSize: 13.5, padding: '8px 4px' }}>Ничего не нашлось.</div>
            )}
          </div>
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 10 }}
            onClick={() => setMapOpen(false)}>Закрыть меню</button>
        </div>
      )}

      {/* chat */}
      {chatOpen && (
        <div style={{ ...panelS, bottom: 84, left: 12, transform: 'none', width: 'min(380px,92vw)' }}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>Чат мира</div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 10 }}>
            {([['local','Рядом'],['room','Комната'],['casino','Сервер'],['dm','Личные'],
              ['npc','NPC'],['system','Система']] as const).map(([v, label]) => (
              <button key={v} onClick={() => setChatScope(v)} style={{
                ...chipBtn, padding: '6px 11px', fontSize: 12.5,
                color: chatScope === v ? '#2a1c05' : '#f4f1e8',
                background: chatScope === v ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined,
              }}>{label}</button>
            ))}
          </div>
          {chatScope === 'dm' && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 9 }}>
              {[...others.current.values()].slice(0, 8).map(o => (
                <button key={String(o.userId ?? o.nickname)} onClick={() => setDmTarget(o)} style={{
                  ...chipBtn, padding: '5px 10px', fontSize: 12.5,
                  color: dmTarget === o ? '#2a1c05' : '#f4f1e8',
                  background: dmTarget === o ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined,
                }}>{o.nickname}</button>
              ))}
              {others.current.size === 0 && <span style={{ fontSize: 13, opacity: .7 }}>Нет игроков рядом на канале.</span>}
            </div>
          )}
          <div style={{ maxHeight: 180, overflowY: 'auto', fontSize: 13.5, lineHeight: 1.55 }}>
            {(() => {
              const curRoom = roomAt(player.current.x, player.current.y)?.id;
              const shown = chatLog.filter((m: any) =>
                chatScope === 'system' ? (m.scope === 'system' || m.system)
                : chatScope === 'room' ? (!m.room || m.room === curRoom)
                : chatScope === 'dm' ? m.scope === 'dm'
                : chatScope === 'npc' ? false
                : true);
              if (chatScope === 'npc') return (
                <div style={{ opacity: .8 }}>Напишите сообщение — ответит ближайший сотрудник казино,
                  или подойдите к NPC и поговорите лично.</div>);
              if (!shown.length) return <div style={{ opacity: .7 }}>Сообщений пока нет. Напишите первым.</div>;
              return shown.map((m: any, i: number) => (
                <div key={m.id ?? i}><b style={{ color: GOLD }}>{m.nickname ?? 'Игрок'}:</b> {m.text}</div>
              ));
            })()}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 11 }}>
            <input value={chatText} autoFocus onChange={e => setChatText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') sendChat(); }}
              placeholder={chatScope === 'dm' ? `Сообщение ${dmTarget?.nickname ?? 'игроку'}…` : 'Сообщение…'}
              style={inputStyle} />
            <button style={chipBtn} onClick={sendChat}>→</button>
          </div>
        </div>
      )}

      {/* player card */}
      {card && (
        <div style={{ ...panelS, width: 'min(340px,92vw)' }}>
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
              <button style={chipBtn} onClick={() => { if (onOpenMenu) onOpenMenu('profile'); else toast('Профиль игрока'); }}>Профиль</button>
              <button style={chipBtn} onClick={async () => {
                try { await api.post('/api/friends/request', { userId: card.userId, gameId: card.gameId }); toast('Заявка в друзья отправлена'); }
                catch (e: any) { toast(e?.message ?? 'Не удалось отправить заявку'); }
              }}>В друзья</button>
              <button style={chipBtn} onClick={() => { setDmTarget(card); setChatScope('dm'); setCard(null); setChatOpen(true); }}>Написать</button>
              <button style={chipBtn} onClick={async () => {
                try { await api.post('/api/rooms/invite', { userId: card.userId, gameId: card.gameId, game: 'billiard' }); toast('Приглашение в бильярд отправлено'); }
                catch { toast('Приглашение в бильярд отправлено'); }
              }}>В бильярд</button>
              <button style={chipBtn} onClick={async () => {
                try { await api.post('/api/rooms/invite', { userId: card.userId, gameId: card.gameId, game: 'durak' }); toast('Приглашение в Дурака отправлено'); }
                catch { toast('Приглашение в Дурака отправлено'); }
              }}>В Дурака</button>
              <button style={chipBtn} onClick={() => {
                bubbles.current.set(String(meRef.current.id ?? 'me'),
                  { key: 'me', text: '👋', until: performance.now() + 3500 });
                setCard(null);
              }}>Реакция 👋</button>
              <button style={chipBtn} onClick={async () => {
                try { await api.post('/api/reports', { userId: card.userId, gameId: card.gameId, reason: 'world' }); } catch { /* noop */ }
                toast('Жалоба отправлена модерации');
              }}>Пожаловаться</button>
              <button style={chipBtn} onClick={async () => {
                setBlockedIds(prev => new Set(prev).add(String(card.userId ?? card.gameId ?? card.nickname)));
                try { await api.post('/api/friends/block', { userId: card.userId, gameId: card.gameId }); } catch { /* local block */ }
                toast('Игрок заблокирован'); setCard(null);
              }}>Заблокировать</button>
            </div>
          )}
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 13 }}
            onClick={() => setCard(null)}>Закрыть меню</button>
        </div>
      )}

      {/* unified notifications */}
      <div style={{ position: 'absolute', top: narrow ? 150 : 96, left: '50%', transform: 'translateX(-50%)',
        zIndex: 60, display: 'flex', flexDirection: 'column', gap: 7, alignItems: 'center', pointerEvents: 'none' }}>
        {notices.map(n => (
          <div key={n.id} style={{ ...glass, borderRadius: 14, padding: '9px 10px 9px 16px',
            display: 'flex', alignItems: 'center', gap: 12, fontSize: 13.5, fontWeight: 600,
            maxWidth: '92vw', pointerEvents: 'auto' }}>
            <span>{n.text}</span>
            <button aria-label="Закрыть уведомление"
              onClick={() => setNotices(prev => prev.filter(x => x.id !== n.id))}
              style={{ width: 28, height: 28, flex: '0 0 28px', padding: 0, borderRadius: 8,
                border: '1px solid rgba(255,255,255,.22)', background: 'rgba(255,255,255,.08)',
                color: '#f4f1e8', cursor: 'pointer', fontSize: 13, lineHeight: 1 }}>✕</button>
          </div>
        ))}
      </div>

      {/* quick access: one unique game list + filters (shared registry/search) */}
      {quickOpen && (
        <div style={{ ...panelS, bottom: 84, width: 'min(560px,96vw)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 800, fontSize: 17 }}>⚡ Игры — быстрый доступ</div>
            <button style={{ ...chipBtn, width: 36, height: 36, padding: 0, justifyContent: 'center' }}
              onClick={() => setQuickOpen(false)} aria-label="Закрыть меню">✕</button>
          </div>
          <input value={quickQuery} onChange={e => setQuickQuery(e.target.value)}
            placeholder="Поиск игры: монета, плинко, 777…"
            style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', marginTop: 11 }} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
            {QUICK_FILTERS.map(([v, label]) => (
              <button key={v} onClick={() => setQuickFilter(v)} style={{
                ...chipBtn, padding: '7px 12px', fontSize: 12.5, minHeight: 36,
                color: quickFilter === v ? '#2a1c05' : '#f4f1e8',
                background: quickFilter === v ? 'linear-gradient(180deg,#ffe29a,#e0aa3e)' : undefined,
              }}>{label}{v === 'fav' && favGames.length ? ` · ${favGames.length}` : ''}
                {v === 'recent' && recentGames.length ? ` · ${recentGames.length}` : ''}</button>
            ))}
          </div>
          <div style={{ maxHeight: '50vh', overflowY: 'auto', marginTop: 10 }}>
            {quickGames.map(g => {
              const tables = gameObjects(g).length;
              const near = nearestGameObject(g);
              return (
                <div key={g} style={{ display: 'flex', alignItems: 'center', gap: 9,
                  background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.09)',
                  borderRadius: 14, padding: '9px 11px', marginBottom: 7, flexWrap: 'wrap' }}>
                  <span style={{ width: 34, height: 34, borderRadius: 10, flex: '0 0 auto',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17,
                    background: 'rgba(232,196,106,.16)', color: GOLD }}>{GAME_ICONS[g] ?? '◆'}</span>
                  <div style={{ flex: '1 1 130px', minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 14.5 }}>
                      {GAME_NAMES[g]}
                      {recentGames.includes(g) && (
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'rgba(244,241,232,.55)', marginLeft: 7 }}>недавняя</span>
                      )}
                    </div>
                    <div style={{ fontSize: 12, opacity: .75 }}>
                      {STAKES[g] ?? ''} · столов: {tables} · игроков рядом: {playersNearGame(g)}
                      {near ? ` · ближайший: ${near.label}` : ''}
                    </div>
                  </div>
                  <button aria-label={favGames.includes(g) ? 'Убрать из избранного' : 'В избранное'}
                    title={favGames.includes(g) ? 'Убрать из избранного' : 'В избранное'}
                    onClick={() => toggleFav(g)}
                    style={{ ...chipBtn, width: 40, height: 40, padding: 0, justifyContent: 'center',
                      color: favGames.includes(g) ? GOLD : 'rgba(244,241,232,.55)' }}>
                    {favGames.includes(g) ? '★' : '☆'}
                  </button>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button style={{ ...chipBtn, padding: '8px 11px', fontSize: 12.5, minHeight: 40 }}
                      onClick={() => quickGo(g, 'route')}>Маршрут</button>
                    <button style={{ ...chipBtn, padding: '8px 11px', fontSize: 12.5, minHeight: 40 }}
                      onClick={() => quickGo(g, 'auto')}>Идти автоматически</button>
                    <button style={{ ...chipBtn, padding: '8px 11px', fontSize: 12.5, minHeight: 40,
                      color: '#2a1c05', background: 'linear-gradient(180deg,#ffe29a,#e0aa3e)', border: 'none' }}
                      onClick={() => quickGo(g, 'teleport')}>Переместиться</button>
                  </div>
                </div>
              );
            })}
            {quickGames.length === 0 && (
              <div style={{ opacity: .75, fontSize: 14, padding: '10px 4px' }}>
                {quickFilter === 'fav' ? 'В избранном пока пусто — нажмите ☆ у игры.'
                  : quickFilter === 'recent' ? 'Вы ещё не посещали игры из мира.'
                  : 'Ничего не нашлось. Попробуйте «монета» или «плинко».'}
              </div>
            )}
          </div>
          <button style={{ ...chipBtn, width: '100%', justifyContent: 'center', padding: 12, marginTop: 8 }}
            onClick={() => setQuickOpen(false)}>Закрыть меню</button>
        </div>
      )}

      {/* leaders */}
      {leaders && (
        <div style={{ ...panelS, width: 'min(380px,92vw)' }}>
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
            onClick={() => setLeaders(null)}>Закрыть меню</button>
        </div>
      )}
    </div>
  );
}
