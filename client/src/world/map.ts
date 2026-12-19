// Lucky Chips Grand Casino — world map data (10.0).
// Coordinates are in tiles (float). Rooms are rectangles joined by door gaps
// in shared walls; objects carry a footprint used for collisions and depth
// sorting. Pure data + builders, no rendering here.

export type RoomId =
  | 'entrance' | 'hall' | 'gaming' | 'poker' | 'slots'
  | 'billiard' | 'bar' | 'gallery' | 'vip';

export interface Room {
  id: RoomId; name: string;
  x: number; y: number; w: number; h: number;
  floor: 'marble-light' | 'marble-dark-gold' | 'carpet-emerald' | 'parquet-dark' | 'arcade-dark' | 'parquet' | 'wood-natural' | 'stone-light' | 'black-marble';
  wall: string; accent: string;
}

export type ObjKind =
  | 'roulette' | 'blackjack' | 'durak' | 'dice' | 'hilo' | 'poker-table'
  | 'slot' | 'billiard-table' | 'sofa' | 'armchair' | 'plant' | 'column'
  | 'fountain' | 'chandelier' | 'bar-counter' | 'bar-stool' | 'cafe-table'
  | 'vitrine' | 'mannequin' | 'wheel' | 'screen' | 'painting' | 'desk'
  | 'cue-rack' | 'lamp' | 'rug' | 'rope' | 'trophy' | 'window' | 'neon'
  | 'barber-chair' | 'tattoo-bed' | 'shelf' | 'piano'
  | 'terminal' | 'glass-door' | 'statue' | 'clock' | 'clothes-rack' | 'shoe-shelf'
  | 'watch-case' | 'mirror' | 'fitting-room' | 'signpost' | 'waiter-tray';

export interface WorldObject {
  id: string; kind: ObjKind; room: RoomId;
  /** stable unique ids: visual, label, card and launch all read this record */
  objectId: string; gameId?: string; tableId?: string; interactionType?: string;
  x: number; y: number; w: number; h: number; // footprint in tiles
  label?: string;
  /** interaction payload */
  action?: { type: 'game' | 'shop' | 'bar' | 'leaders' | 'sit' | 'npc' | 'info'; target: string; hint: string };
  /** visual variant seed / colour */
  c1?: string; c2?: string; seed?: number;
  solid: boolean;
  tall?: boolean; // can occlude the player (fade when in front)
  seats?: number;
}

export interface NpcDef {
  id: string; name: string; role: string; room: RoomId;
  x: number; y: number; dir: number;
  appearance: Record<string, any>; outfit: string;
  greeting: string; topics: { label: string; text: string; goto?: RoomId }[];
}

export const MAP_W = 108;
export const MAP_H = 76;

export const ROOMS: Room[] = [
  { id: 'poker',    name: 'Покерный зал',      x: 4,  y: 4,  w: 30, h: 20, floor: 'parquet-dark',    wall: '#2a1018', accent: '#c9a44a' },
  { id: 'slots',    name: 'Зал автоматов',     x: 34, y: 4,  w: 36, h: 20, floor: 'arcade-dark', wall: '#1a0f2a', accent: '#e879f9' },
  { id: 'billiard', name: 'Бильярдная',        x: 70, y: 4,  w: 34, h: 20, floor: 'parquet',          wall: '#20150c', accent: '#1d7a44' },
  { id: 'gaming',   name: 'Главный игровой зал', x: 4, y: 24, w: 30, h: 24, floor: 'carpet-emerald', wall: '#0c2016', accent: '#d4af37' },
  { id: 'hall',     name: 'Центральный холл',  x: 34, y: 24, w: 36, h: 24, floor: 'marble-dark-gold',        wall: '#1e1810', accent: '#d4af37' },
  { id: 'bar',      name: 'Бар и лаунж',       x: 70, y: 24, w: 34, h: 24, floor: 'wood-natural',          wall: '#141222', accent: '#7dd3fc' },
  { id: 'gallery',  name: 'Торговая галерея',  x: 4,  y: 48, w: 30, h: 24, floor: 'stone-light',        wall: '#1a1620', accent: '#f0c75e' },
  { id: 'entrance', name: 'Главный вход',      x: 34, y: 48, w: 36, h: 24, floor: 'marble-light',        wall: '#1e1810', accent: '#d4af37' },
  { id: 'vip',      name: 'VIP · Black Room',  x: 70, y: 48, w: 34, h: 24, floor: 'black-marble',  wall: '#08080c', accent: '#d4af37' },
];

export const roomAt = (x: number, y: number): Room | null =>
  ROOMS.find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) ?? null;

/** Door gaps in shared walls: [x, y, length, horizontal?] */
export const DOORS: { x: number; y: number; len: number; horiz: boolean }[] = [
  // vertical walls (x const), gap along y
  { x: 34, y: 12, len: 4, horiz: false }, // poker <-> slots
  { x: 70, y: 12, len: 4, horiz: false }, // slots <-> billiard
  { x: 34, y: 34, len: 5, horiz: false }, // gaming <-> hall
  { x: 70, y: 34, len: 5, horiz: false }, // hall <-> bar
  { x: 34, y: 58, len: 5, horiz: false }, // gallery <-> entrance
  { x: 70, y: 58, len: 5, horiz: false }, // entrance <-> vip
  // horizontal walls (y const), gap along x
  { x: 17, y: 24, len: 5, horiz: true },  // poker <-> gaming
  { x: 50, y: 24, len: 5, horiz: true },  // slots <-> hall
  { x: 85, y: 24, len: 5, horiz: true },  // billiard <-> bar
  { x: 17, y: 48, len: 5, horiz: true },  // gaming <-> gallery
  { x: 50, y: 48, len: 6, horiz: true },  // hall <-> entrance
  { x: 85, y: 48, len: 5, horiz: true },  // bar <-> vip
];

const objs: WorldObject[] = [];
let seq = 0;
const tableSeq: Record<string, number> = {};
function add(kind: ObjKind, room: RoomId, x: number, y: number, w: number, h: number,
  extra: Partial<WorldObject> = {}): WorldObject {
  const id = `${kind}-${++seq}`;
  const o: WorldObject = { id, objectId: id, kind, room, x, y, w, h, solid: true, seed: seq * 7919 % 997, ...extra };
  // ids are derived from the SAME record that carries label + action, so the
  // visual model, caption, interaction card and launched game cannot diverge
  o.objectId = o.id;
  o.interactionType = o.action?.type;
  if (o.action?.type === 'game') {
    o.gameId = o.action.target;
    tableSeq[o.gameId] = (tableSeq[o.gameId] ?? 0) + 1;
    o.tableId = `${o.gameId}-table-${tableSeq[o.gameId]}`;
  }
  objs.push(o); return o;
}
const game = (target: string, hint: string) => ({ type: 'game' as const, target, hint });
const shop = (target: string, hint: string) => ({ type: 'shop' as const, target, hint });

/* ---------------- Главный вход ---------------- */
add('rug', 'entrance', 48, 52, 8, 19, { solid: false, c1: '#7f1d2d', c2: '#d4af37' });
add('neon', 'entrance', 47, 49.2, 10, 0.6, { label: 'LUCKY CHIPS', c1: '#ffd76a', solid: false, tall: true });
for (let i = 0; i < 5; i++) {
  add('rope', 'entrance', 47.2, 54 + i * 3.4, 0.5, 0.5, { c1: '#8e2f3f' });
  add('rope', 'entrance', 56.3, 54 + i * 3.4, 0.5, 0.5, { c1: '#8e2f3f' });
}
add('desk', 'entrance', 40, 52, 5, 1.6, { label: 'Стойка приветствия', action: { type: 'npc', target: 'sofia', hint: 'Поговорить с администратором' } });
add('desk', 'entrance', 60, 52, 5, 1.6, { label: 'Гардероб', action: { type: 'info', target: 'cloakroom', hint: 'Гардероб' } });
add('plant', 'entrance', 37, 50, 1.4, 1.4); add('plant', 'entrance', 66, 50, 1.4, 1.4);
add('plant', 'entrance', 37, 68, 1.4, 1.4); add('plant', 'entrance', 66, 68, 1.4, 1.4);
add('column', 'entrance', 42, 58, 1.2, 1.2, { tall: true }); add('column', 'entrance', 61, 58, 1.2, 1.2, { tall: true });
add('column', 'entrance', 42, 66, 1.2, 1.2, { tall: true }); add('column', 'entrance', 61, 66, 1.2, 1.2, { tall: true });
add('chandelier', 'entrance', 50.5, 58, 3, 3, { solid: false, tall: true });
add('screen', 'entrance', 38, 49.4, 4, 0.6, { label: 'GRAND CASINO', c1: '#123a5c', solid: false, tall: true });
add('screen', 'entrance', 62, 49.4, 4, 0.6, { label: 'WELCOME', c1: '#3a1230', solid: false, tall: true });
add('sofa', 'entrance', 38, 62, 3.4, 1.4, { c1: '#5c1220', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });
add('sofa', 'entrance', 62.6, 62, 3.4, 1.4, { c1: '#5c1220', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });

/* ---------------- Центральный холл ---------------- */
add('fountain', 'hall', 49, 33, 6, 6, { label: 'Фонтан' });
add('chandelier', 'hall', 40.5, 28.5, 3, 3, { solid: false, tall: true });
add('chandelier', 'hall', 60.5, 28.5, 3, 3, { solid: false, tall: true });
add('rug', 'hall', 45, 30, 14, 12, { solid: false, c1: '#5c1220', c2: '#d4af37' });
add('wheel', 'hall', 37, 27, 3, 2.4, { label: 'Колесо фортуны', action: game('wheel', 'Колесо фортуны') });
add('screen', 'hall', 58, 25.4, 8, 0.6, { label: 'ЛИДЕРЫ', c1: '#0e2a1e', solid: false, tall: true, action: { type: 'leaders', target: '', hint: 'Доска лидеров' } });
add('trophy', 'hall', 64, 27, 2.4, 1.6, { label: 'Кубки турниров', action: { type: 'leaders', target: '', hint: 'Витрина кубков' } });
add('desk', 'hall', 60, 42, 6, 1.8, { label: 'Администратор', action: { type: 'npc', target: 'sofia', hint: 'Администратор София' } });
for (const [x, y] of [[40, 31], [61, 31], [40, 40], [61, 40]] as const) {
  add('sofa', 'hall', x, y, 3.4, 1.4, { c1: '#274156', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });
  add('cafe-table', 'hall', x + 1.2, y + 2.1, 1, 1, { c1: '#3a2a1a' });
}
for (const [x, y] of [[38, 27], [65, 27], [38, 44], [65, 44]] as const)
  add('column', 'hall', x, y, 1.2, 1.2, { tall: true });
add('plant', 'hall', 36, 36, 1.4, 1.4); add('plant', 'hall', 66.6, 36, 1.4, 1.4);
add('painting', 'hall', 42, 25.3, 3, 0.5, { c1: '#7c2d12', solid: false, tall: true });
add('painting', 'hall', 47, 25.3, 3, 0.5, { c1: '#14532d', solid: false, tall: true });
add('neon', 'hall', 46, 45.8, 12, 0.6, { label: 'GRAND CASINO', c1: '#7dd3fc', solid: false, tall: true });

/* ---------------- Главный игровой зал ---------------- */
// Sectors with generous aisles: roulette west, blackjack south-west,
// dice/Hi-Lo centre, durak east column. Tables never closer than ~3 tiles.
const felt = ['#0d5c3a', '#7f1d2d', '#123a5c', '#3d0a4a'];
for (let i = 0; i < 4; i++)
  add('roulette', 'gaming', 6 + (i % 2) * 9.8, 27.5 + Math.floor(i / 2) * 9, 5.6, 3.4,
    { label: `Рулетка №${i + 1}`, c1: felt[i], seats: 6, action: game('roulette', `Сесть за рулетку №${i + 1}`) });
for (let i = 0; i < 4; i++)
  add('blackjack', 'gaming', 6 + (i % 2) * 10.5, 45.2 - Math.floor(i / 2) * 0 + (i > 1 ? 0 : 0), 5.6, 3,
    { label: `Блэкджек №${i + 1}`, c1: '#0d5c3a', seats: 5, action: game('blackjack', `Сесть за блэкджек №${i + 1}`) });
// two blackjack rows south, clear of roulette sector
objs.filter(o => o.kind === 'blackjack').forEach((o, i) => { o.x = 6 + (i % 2) * 9.8; o.y = i < 2 ? 41.4 : 44.9; o.h = 2.6; });
for (let i = 0; i < 3; i++)
  add('durak', 'gaming', 27.8, 27.5 + i * 7.2, 3.8, 3.8,
    { label: `Дурак №${i + 1}`, c1: '#14532d', seats: 4, action: game('durak', `Стол дурака №${i + 1}`) });
for (let i = 0; i < 2; i++)
  add('dice', 'gaming', 21.9, 30.5 + i * 8.5, 4.6, 3,
    { label: `Кости №${i + 1}`, c1: '#123a5c', seats: 6, action: game('dice', `Кости №${i + 1}`) });
for (let i = 0; i < 2; i++)
  add('hilo', 'gaming', 22.1 + i * 0, 37.8 + i * 8.5, 3.8, 2.8,
    { label: `Hi-Lo №${i + 1}`, c1: '#3d0a4a', seats: 4, action: game('hilo', `Hi-Lo №${i + 1}`) });
objs.filter(o => o.kind === 'hilo').forEach((o, i) => { o.y = i === 0 ? 35.2 : 43.8; });
add('lamp', 'gaming', 8.5, 28.6, 1, 1, { solid: false, tall: true });
add('lamp', 'gaming', 19, 28.6, 1, 1, { solid: false, tall: true });
add('lamp', 'gaming', 8.5, 42.6, 1, 1, { solid: false, tall: true });
add('plant', 'gaming', 5.3, 25.3, 1.4, 1.4); add('plant', 'gaming', 31.2, 45.4, 1.4, 1.4);
add('screen', 'gaming', 11, 25.3, 8, 0.6, { label: 'JACKPOT', c1: '#3a2a08', solid: false, tall: true });
add('signpost', 'gaming', 20.6, 25.6, 1, 1, { label: 'Рулетка · Блэкджек · Дурак' });

/* ---------------- Покерный зал ---------------- */
for (let i = 0; i < 4; i++)
  add('poker-table', 'poker', 7 + (i % 2) * 14, 8 + Math.floor(i / 2) * 8, 6.4, 3.8,
    { label: `Покер №${i + 1}`, c1: i % 2 ? '#5c1220' : '#0d5c3a', seats: 6, action: game('poker', `Покерный стол №${i + 1}`) });
add('desk', 'poker', 24, 5.6, 6, 1.6, { label: 'Регистрация турниров', action: { type: 'npc', target: 'oliver', hint: 'Организатор турниров' } });
add('screen', 'poker', 8, 5.4, 9, 0.6, { label: 'ТУРНИРЫ', c1: '#141222', solid: false, tall: true });
add('sofa', 'poker', 26, 18, 3.4, 1.4, { c1: '#2a1018', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });
add('lamp', 'poker', 9.8, 9.4, 1, 1, { solid: false, tall: true });
add('lamp', 'poker', 23.8, 9.4, 1, 1, { solid: false, tall: true });
add('lamp', 'poker', 9.8, 17.4, 1, 1, { solid: false, tall: true });
add('lamp', 'poker', 23.8, 17.4, 1, 1, { solid: false, tall: true });
add('plant', 'poker', 5.5, 21, 1.4, 1.4);

/* ---------------- Зал автоматов ---------------- */
const slotGames = [
  { t: 'slots', n: 'Gold Seven', c: '#b8860b' }, { t: 'plinko', n: 'Plinko', c: '#7c3aed' },
  { t: 'keno', n: 'Кено', c: '#0e7490' }, { t: 'scratch', n: 'Скретч', c: '#be185d' },
];
for (let row = 0; row < 3; row++)
  for (let i = 0; i < 8; i++) {
    const g = slotGames[Math.floor(i / 2) % 4];
    add('slot', 'slots', 37 + i * 3.9, 7 + row * 5.6, 2.2, 1.8,
      { label: g.n, c1: g.c, c2: '#ffd76a', action: game(g.t, `Автомат ${g.n}`) });
  }
add('neon', 'slots', 44, 5.2, 16, 0.6, { label: 'GOLD SEVEN', c1: '#f0abfc', solid: false, tall: true });
add('rug', 'slots', 36, 9.4, 32, 12, { solid: false, c1: '#2a1245', c2: '#e879f9' });
add('plant', 'slots', 35.5, 21, 1.4, 1.4); add('plant', 'slots', 67, 21, 1.4, 1.4);

/* ---------------- Бильярдная ---------------- */
for (let i = 0; i < 4; i++)
  add('billiard-table', 'billiard', 74 + (i % 2) * 16, 8 + Math.floor(i / 2) * 8.4, 7, 4,
    { label: `Бильярд №${i + 1}`, c1: '#0d5c3a', seats: 2, action: game('billiard', `Бильярдный стол №${i + 1}`) });
add('cue-rack', 'billiard', 71.5, 6, 1.2, 4, { label: 'Стойка киёв', action: shop('cue', 'Магазин киёв') });
add('cue-rack', 'billiard', 101.3, 6, 1.2, 4, { label: 'Стойка киёв', action: shop('cue', 'Магазин киёв') });
add('sofa', 'billiard', 84, 20.4, 5, 1.6, { c1: '#4a2c17', action: { type: 'sit', target: '', hint: 'Сесть и смотреть партию' } });
add('screen', 'billiard', 82, 5.4, 10, 0.6, { label: '8 BALL · 9 BALL', c1: '#0e2a1e', solid: false, tall: true });
add('lamp', 'billiard', 77, 9.5, 1, 1, { solid: false, tall: true });
add('lamp', 'billiard', 93, 9.5, 1, 1, { solid: false, tall: true });
add('lamp', 'billiard', 77, 17.9, 1, 1, { solid: false, tall: true });
add('lamp', 'billiard', 93, 17.9, 1, 1, { solid: false, tall: true });

/* ---------------- Бар и лаунж ---------------- */
add('bar-counter', 'bar', 73, 26.5, 16, 2.2, { label: 'Барная стойка', action: { type: 'bar', target: '', hint: 'Поговорить с барменом' } });
for (let i = 0; i < 6; i++)
  add('bar-stool', 'bar', 74.4 + i * 2.6, 29.6, 0.9, 0.9, { c1: '#7f1d2d', action: { type: 'bar', target: '', hint: 'Заказать напиток' } });
add('shelf', 'bar', 73, 25.2, 16, 0.7, { label: 'Бутылки', solid: false, tall: true });
add('piano', 'bar', 95, 27, 4.6, 3, { label: 'Рояль', action: { type: 'info', target: 'piano', hint: 'Рояль' } });
for (const [x, y] of [[76, 36], [84, 36], [92, 36], [76, 42], [84, 42], [92, 42]] as const) {
  add('cafe-table', 'bar', x, y, 1.6, 1.6, { c1: '#e8e4da', action: { type: 'sit', target: '', hint: 'Сесть за столик' } });
  add('armchair', 'bar', x - 1.6, y + 0.2, 1.2, 1.2, { c1: '#274156', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
  add('armchair', 'bar', x + 2, y + 0.2, 1.2, 1.2, { c1: '#274156', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
}
for (let i = 0; i < 4; i++)
  add('window', 'bar', 101.8, 28 + i * 5, 0.8, 4, { solid: false, tall: true, label: 'Ночной город' });
add('sofa', 'bar', 97, 41, 4.4, 1.6, { c1: '#1d3a2e', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });
add('plant', 'bar', 71.5, 45, 1.4, 1.4); add('plant', 'bar', 100.5, 45, 1.4, 1.4);
add('neon', 'bar', 92, 25.3, 9, 0.6, { label: 'LOUNGE', c1: '#7dd3fc', solid: false, tall: true });

/* ---------------- Торговая галерея ---------------- */
const shops: { x: number; y: number; label: string; cat: string; c: string }[] = [
  { x: 6, y: 51, label: 'Мужская одежда', cat: 'clothing', c: '#2b3a55' },
  { x: 15, y: 51, label: 'Женская одежда', cat: 'clothing', c: '#5c1220' },
  { x: 24, y: 51, label: 'Аксессуары', cat: 'accessory', c: '#3d0a4a' },
  { x: 6, y: 62, label: 'Ювелирный', cat: 'jewelry', c: '#8a6d1f' },
  { x: 15, y: 62, label: 'Барбершоп', cat: 'barber', c: '#274156' },
  { x: 24, y: 62, label: 'Тату-салон', cat: 'tattoo', c: '#1d1d24' },
];
for (const s of shops) {
  add('vitrine', 'gallery', s.x, s.y, 7, 2.2, { label: s.label, c1: s.c, action: shop(s.cat, s.label) });
  add('mannequin', 'gallery', s.x + 1, s.y + 3, 1, 1, { c1: s.c, action: shop(s.cat, s.label) });
  add('mannequin', 'gallery', s.x + 5.4, s.y + 3, 1, 1, { c1: s.c, c2: '#d4af37', action: shop(s.cat, s.label) });
  add('neon', 'gallery', s.x, s.y - 1.2, 7, 0.6, { label: s.label.toUpperCase(), c1: '#f0c75e', solid: false, tall: true });
}
add('barber-chair', 'gallery', 17.5, 66.5, 1.4, 1.4, { action: shop('barber', 'Барбершоп') });
add('tattoo-bed', 'gallery', 26, 66.5, 2.6, 1.4, { action: shop('tattoo', 'Тату-салон') });
add('rug', 'gallery', 12, 56, 10, 5, { solid: false, c1: '#2a1018', c2: '#d4af37' });
add('plant', 'gallery', 5.5, 57, 1.4, 1.4); add('plant', 'gallery', 31, 57, 1.4, 1.4);
add('sofa', 'gallery', 15.3, 57.4, 3.4, 1.4, { c1: '#4a2c4a', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });

/* ---------------- VIP Black Room ---------------- */
add('rug', 'vip', 78, 54, 18, 12, { solid: false, c1: '#14141c', c2: '#d4af37' });
add('roulette', 'vip', 75, 53, 5.4, 3.4, { label: 'VIP Рулетка', c1: '#14141c', seats: 6, action: game('roulette', 'VIP рулетка') });
add('blackjack', 'vip', 94, 53, 5.4, 3, { label: 'VIP Блэкджек', c1: '#14141c', seats: 5, action: game('blackjack', 'VIP блэкджек') });
add('poker-table', 'vip', 84, 62, 6.4, 3.8, { label: 'VIP Покер', c1: '#14141c', seats: 6, action: game('poker', 'VIP покер') });
add('bar-counter', 'vip', 73, 66, 10, 2, { label: 'VIP бар', c1: '#08080c', action: { type: 'bar', target: '', hint: 'VIP бар' } });
add('sofa', 'vip', 96, 63, 4.4, 1.6, { c1: '#101014', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });
add('sofa', 'vip', 96, 67, 4.4, 1.6, { c1: '#101014', action: { type: 'sit', target: '', hint: 'Сесть на диван' } });
add('chandelier', 'vip', 85.5, 57, 3, 3, { solid: false, tall: true });
for (let i = 0; i < 4; i++)
  add('window', 'vip', 101.8, 51 + i * 5.2, 0.8, 4.2, { solid: false, tall: true, label: 'Панорама города' });
add('neon', 'vip', 80, 50.2, 14, 0.6, { label: 'BLACK ROOM', c1: '#d4af37', solid: false, tall: true });
add('column', 'vip', 76, 58, 1.2, 1.2, { tall: true, c1: '#14141c' });
add('column', 'vip', 97, 58, 1.2, 1.2, { tall: true, c1: '#14141c' });
add('plant', 'vip', 71.5, 50, 1.4, 1.4);

/* ---------------- 10.1 Remaster dressing ---------------- */
// Entrance: glass doors with gold frames at south wall, waiting zones, signs
add('glass-door', 'entrance', 47, 70.6, 10, 1.2, { label: 'LUCKY CHIPS', solid: false, tall: true });
add('signpost', 'entrance', 45.6, 64, 1, 1, { label: 'Холл · Игры · Бар' });
add('signpost', 'entrance', 57.6, 64, 1, 1, { label: 'Галерея · VIP' });
add('armchair', 'entrance', 38.6, 64.6, 1.3, 1.3, { c1: '#5c1220', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
add('armchair', 'entrance', 64.2, 64.6, 1.3, 1.3, { c1: '#5c1220', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
add('cafe-table', 'entrance', 39.8, 62.2, 1.1, 1.1, { c1: '#e8e0cc' });
add('cafe-table', 'entrance', 63.2, 62.2, 1.1, 1.1, { c1: '#e8e0cc' });
add('painting', 'entrance', 44, 49.3, 3.4, 0.5, { c1: '#7c2d12', solid: false, tall: true });
add('painting', 'entrance', 57, 49.3, 3.4, 0.5, { c1: '#123a5c', solid: false, tall: true });
add('clock', 'entrance', 51.4, 49.3, 1.2, 0.6, { solid: false, tall: true });
// Hall: statues flanking fountain, clock, wall of fame, rest zones
add('statue', 'hall', 45.6, 34.6, 1.3, 1.3, { tall: true });
add('statue', 'hall', 57.2, 34.6, 1.3, 1.3, { tall: true });
add('clock', 'hall', 51.4, 25.3, 1.2, 0.6, { solid: false, tall: true });
add('screen', 'hall', 36, 25.3, 6, 0.6, { label: 'СТЕНА СЛАВЫ', c1: '#2a1a08', solid: false, tall: true, action: { type: 'leaders', target: '', hint: 'Стена славы' } });
add('armchair', 'hall', 44.6, 43.6, 1.3, 1.3, { c1: '#274156', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
add('armchair', 'hall', 58.2, 43.6, 1.3, 1.3, { c1: '#274156', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
add('signpost', 'hall', 51.6, 44.6, 1, 1, { label: 'Игры ← · Бар → · Вход ↓' });
// Boutique: clothes racks with garments, shoe shelves, watch cases, mirrors, fitting rooms, till
for (const [x, y, cat, c] of [[6, 54.6, 'clothing', '#2b3a55'], [15, 54.6, 'clothing', '#5c1220'], [24, 54.6, 'accessory', '#3d0a4a']] as const)
  add('clothes-rack', 'gallery', x, y, 7, 1.1, { c1: c, action: shop(cat, 'Вешалка с одеждой') });
add('shoe-shelf', 'gallery', 6, 65.8, 7, 1.1, { action: shop('clothing', 'Обувь') });
add('watch-case', 'gallery', 15, 65.8, 7, 1.1, { action: shop('jewelry', 'Часы и украшения') });
add('mirror', 'gallery', 31.6, 52, 0.8, 3.4, { solid: false, tall: true });
add('mirror', 'gallery', 31.6, 63, 0.8, 3.4, { solid: false, tall: true });
add('fitting-room', 'gallery', 5.4, 68.4, 3.2, 2.6, { label: 'Примерочная', tall: true });
add('fitting-room', 'gallery', 9.2, 68.4, 3.2, 2.6, { label: 'Примерочная', tall: true });
add('desk', 'gallery', 26, 68.6, 5, 1.6, { label: 'Касса бутика', action: shop('clothing', 'Касса') });
add('armchair', 'gallery', 20.4, 68.8, 1.3, 1.3, { c1: '#4a2c4a', action: { type: 'sit', target: '', hint: 'Сесть в кресло' } });
// Bar / poker / slots / billiard / VIP details
add('painting', 'bar', 92, 25.3, 3.4, 0.5, { c1: '#14532d', solid: false, tall: true });
add('clock', 'poker', 15.4, 5.3, 1.2, 0.6, { solid: false, tall: true });
add('statue', 'vip', 72.4, 50.6, 1.3, 1.3, { tall: true, c1: '#14141c' });
add('statue', 'vip', 100.2, 50.6, 1.3, 1.3, { tall: true, c1: '#14141c' });
add('signpost', 'slots', 51.6, 21.6, 1, 1, { label: 'Gold Seven · Plinko · Кено' });
add('signpost', 'billiard', 86.6, 21.6, 1, 1, { label: '8 Ball · 9 Ball' });


/* ---------------- 10.2: недостающие игры — терминалы ---------------- */
// Мины — электронный терминал в зале автоматов, монета — зона быстрых игр.
add('terminal', 'slots', 42, 20.4, 2.4, 1.8, { label: 'Мины', c1: '#0e7490', c2: '#7dd3fc', seats: 1, action: game('mines', 'Терминал «Мины»') });
add('terminal', 'slots', 58, 20.4, 2.4, 1.8, { label: 'Орёл и решка', c1: '#b8860b', c2: '#ffd76a', seats: 1, action: game('coin', 'Орёл и решка') });
add('signpost', 'slots', 49.6, 20.6, 1, 1, { label: 'Быстрые игры · Мины · Монета' });

export const OBJECTS = objs;
export const SPAWN = { x: 52, y: 67.5 };

/** Walls as blocked segments derived from room perimeters minus doors. */
export interface WallSeg { x: number; y: number; w: number; h: number; room: RoomId }
export const WALLS: WallSeg[] = (() => {
  const segs: WallSeg[] = [];
  const T = 0.45;
  const doorAt = (horiz: boolean, fixed: number, pos: number) =>
    DOORS.some(d => d.horiz === horiz && Math.abs((horiz ? d.y : d.x) - fixed) < 0.01 &&
      pos >= (horiz ? d.x : d.y) && pos < (horiz ? d.x : d.y) + d.len);
  for (const r of ROOMS) {
    // top & bottom (horizontal), left & right (vertical), step 1 tile
    for (let x = r.x; x < r.x + r.w; x += 1) {
      if (!doorAt(true, r.y, x + 0.5)) segs.push({ x, y: r.y - T / 2, w: 1, h: T, room: r.id });
      if (!doorAt(true, r.y + r.h, x + 0.5)) segs.push({ x, y: r.y + r.h - T / 2, w: 1, h: T, room: r.id });
    }
    for (let y = r.y; y < r.y + r.h; y += 1) {
      if (!doorAt(false, r.x, y + 0.5)) segs.push({ x: r.x - T / 2, y, w: T, h: 1, room: r.id });
      if (!doorAt(false, r.x + r.w, y + 0.5)) segs.push({ x: r.x + r.w - T / 2, y, w: T, h: 1, room: r.id });
    }
  }
  // dedupe shared walls
  const seen = new Set<string>();
  return segs.filter(s => {
    const k = `${s.x.toFixed(2)},${s.y.toFixed(2)},${s.w},${s.h}`;
    if (seen.has(k)) return false; seen.add(k); return true;
  });
})();

export function isBlocked(x: number, y: number, pad = 0.28): boolean {
  if (x < 4.4 || y < 4.4 || x > MAP_W - 4.4 || y > MAP_H - 4.4) return true;
  for (const w of WALLS)
    if (x > w.x - pad && x < w.x + w.w + pad && y > w.y - pad && y < w.y + w.h + pad) return true;
  for (const o of OBJECTS) {
    if (!o.solid) continue;
    if (x > o.x - pad && x < o.x + o.w + pad && y > o.y - pad && y < o.y + o.h + pad) return true;
  }
  return false;
}

/* ---------------- Именные NPC ---------------- */
const ap = (gender: 'm' | 'f', skin: number, hairStyle: number, hairColor: string, body = 4, extra: any = {}) =>
  ({ gender, skin, hairStyle, hairColor, body, faceShape: 0, eyeColor: '#4a2f1d', beard: 0, tattoo: 0, ...extra });

export const NPCS: NpcDef[] = [
  { id: 'sofia', name: 'София Риччи', role: 'Администратор', room: 'entrance', x: 42.5, y: 54.6, dir: 2,
    appearance: ap('f', 1, 14, '#3a2113', 3, { makeup: 2, bust: 2 }), outfit: 'dress_elegant',
    greeting: 'Добро пожаловать в Lucky Chips Grand Casino! Я София. Помочь сориентироваться?',
    topics: [
      { label: 'Где бильярд?', text: 'Бильярдная — в развлекательном крыле, справа от центрального холла. Могу показать дорогу.', goto: 'billiard' },
      { label: 'Где покер?', text: 'Покерный зал — слева вверху, там приглушённый свет и турниры.', goto: 'poker' },
      { label: 'Расскажи о казино', text: 'У нас девять залов: игры, автоматы, бар, галерея магазинов и Black Room для VIP. Всё на виртуальные фишки.' },
    ] },
  { id: 'viktor', name: 'Виктор Морелли', role: 'Управляющий', room: 'hall', x: 63, y: 44.6, dir: 2,
    appearance: ap('m', 2, 2, '#1a1a1a', 5, { beard: 2 }), outfit: 'tuxedo_gold',
    greeting: 'Виктор Морелли, управляющий. Слежу, чтобы вечер был безупречным.',
    topics: [{ label: 'О Black Room', text: 'VIP-зона открывается с ростом уровня. Там тише, дороже и вид на город.', goto: 'vip' },
             { label: 'Правила дома', text: 'Виртуальные фишки, честная математика, уважение к другим гостям.' }] },
  { id: 'marco', name: 'Марко Беллини', role: 'Крупье', room: 'gaming', x: 9.7, y: 26.2, dir: 2,
    appearance: ap('m', 3, 3, '#241207', 4), outfit: 'suit',
    greeting: 'Ставки сделаны? Я Марко, крупье рулетки.',
    topics: [{ label: 'Совет новичку', text: 'Начни с небольших ставок и не гонись за проигрышем.' },
             { label: 'Где блэкджек?', text: 'Столы блэкджека — в южной части этого зала.', goto: 'gaming' }] },
  { id: 'daniel', name: 'Даниэль Брукс', role: 'Бармен', room: 'bar', x: 80, y: 25.6, dir: 2,
    appearance: ap('m', 5, 6, '#101010', 4, { beard: 1 }), outfit: 'blazer',
    greeting: 'Вечер добрый! Даниэль за стойкой. Что налить — кофе или Golden Special?',
    topics: [{ label: 'Меню', text: 'Вода бесплатно, кофе 25, Royal Cocktail 250, Golden Special 500 фишек. Всё косметика, шансов не меняет.' },
             { label: 'Что нового?', text: 'Новый зал, старые друзья. Загляни в бильярдную — там жарко.', goto: 'billiard' }] },
  { id: 'isabella', name: 'Изабелла Росс', role: 'Стилист', room: 'gallery', x: 18.5, y: 55.2, dir: 2,
    appearance: ap('f', 0, 18, '#8a2b3f', 3, { makeup: 3, bust: 2 }), outfit: 'dress_couture',
    greeting: 'Изабелла. Вижу потенциал — давай подберём образ под этот зал.',
    topics: [{ label: 'Что в моде?', text: 'Чёрное с золотом. Как Black Room, только на тебе.', goto: 'vip' },
             { label: 'Где одежда?', text: 'Мужская и женская одежда — витрины северной стены галереи.', goto: 'gallery' }] },
  { id: 'leon', name: 'Леон Вольф', role: 'Тату-мастер', room: 'gallery', x: 27.5, y: 65.2, dir: 2,
    appearance: ap('m', 2, 9, '#2a2a3a', 5, { tattoo: 2, beard: 2 }), outfit: 'hoodie',
    greeting: 'Леон. Рукав, шея, лопатка — расскажу, что подойдёт.',
    topics: [{ label: 'Больно?', text: 'Виртуально — ни капли. Выбирай в салоне.', goto: 'gallery' }] },
  { id: 'michael', name: 'Майкл Стоун', role: 'Тренер по бильярду', room: 'billiard', x: 87, y: 19.2, dir: 2,
    appearance: ap('m', 4, 1, '#4a4a4a', 5, { beard: 3 }), outfit: 'shirt',
    greeting: 'Майкл. Учу читать стол: сначала позиция битка, потом удар.',
    topics: [{ label: 'Совет по удару', text: 'Целься в точку контакта, а не в шар. И не бей сильнее, чем нужно.' },
             { label: 'Где тренировка?', text: 'Любой свободный стол — подойди и начни партию.', goto: 'billiard' }] },
  { id: 'alexander', name: 'Александр Рэй', role: 'Охранник VIP', room: 'vip', x: 72.5, y: 59.5, dir: 1,
    appearance: ap('m', 6, 0, '#0a0a0a', 6), outfit: 'tuxedo',
    greeting: 'Александр. Black Room — по уровню доступа. Всё спокойно.',
    topics: [{ label: 'Как попасть в VIP?', text: 'Расти в уровне, играй и заглядывай — дверь откроется.' }] },
  { id: 'emily', name: 'Эмили Картер', role: 'Консультант', room: 'slots', x: 52, y: 21.2, dir: 2,
    appearance: ap('f', 1, 12, '#c98a3a', 3, { makeup: 1 }), outfit: 'dress_casual',
    greeting: 'Эмили! Помогу с автоматами: Gold Seven, Plinko, Кено и скретч.',
    topics: [{ label: 'Что попробовать?', text: 'Plinko — наглядно, Кено — спокойно, Gold Seven — классика.' }] },
  { id: 'oliver', name: 'Оливер Грант', role: 'Организатор турниров', room: 'poker', x: 27, y: 8.2, dir: 2,
    appearance: ap('m', 2, 5, '#6e4423', 4), outfit: 'blazer',
    greeting: 'Оливер! Турниры каждые 15 минут, когда открываешь вкладку.',
    topics: [{ label: 'Как участвовать?', text: 'Открой турниры в быстром меню или садись за покерный стол.', goto: 'poker' }] },
  { id: 'clara', name: 'Клара Вейн', role: 'Крупье блэкджека', room: 'gaming', x: 22.7, y: 39.2, dir: 2,
    appearance: ap('f', 2, 15, '#1a1a1a', 3, { makeup: 2 }), outfit: 'suit',
    greeting: 'Клара. Блэкджек любит терпеливых.',
    topics: [{ label: 'Совет', text: 'Следи за открытой картой дилера и не бери лишнего на 17.' }] },
  { id: 'hugo', name: 'Хуго Ларсен', role: 'Сомелье', room: 'bar', x: 97, y: 39, dir: 3,
    appearance: ap('m', 0, 4, '#b8a888', 4, { beard: 2 }), outfit: 'suit_white',
    greeting: 'Хуго. В лаунже главное — темп вечера.',
    topics: [{ label: 'Что заказать?', text: 'Royal Cocktail у Даниэля. Скажи, что от меня.' }] },
  { id: 'nadia', name: 'Надя Ким', role: 'Ювелир', room: 'gallery', x: 9.5, y: 66.2, dir: 2,
    appearance: ap('f', 1, 20, '#101018', 3, { makeup: 2 }), outfit: 'dress_elegant',
    greeting: 'Надя. Золото, жемчуг и немного смелости.',
    topics: [{ label: 'Что посмотреть?', text: 'Ювелирная витрина — юго-запад галереи.', goto: 'gallery' }] },
  { id: 'pavel', name: 'Павел Орлов', role: 'Дилер дурака', room: 'gaming', x: 27.3, y: 26.2, dir: 2,
    appearance: ap('m', 2, 7, '#3a2a1a', 4, { beard: 1 }), outfit: 'shirt_casual',
    greeting: 'Павел. Дурак — игра не про карты, а про терпение.',
    topics: [{ label: 'Совет', text: 'Козыри береги до конца колоды.' }] },
  { id: 'aurelia', name: 'Аурелия Монт', role: 'Хозяйка Black Room', room: 'vip', x: 87, y: 60.5, dir: 2,
    appearance: ap('f', 8, 16, '#e8dcc0', 3, { makeup: 3, bust: 2 }), outfit: 'vip_black_gold',
    greeting: 'Аурелия. В Black Room вечера длятся дольше.',
    topics: [{ label: 'О зале', text: 'Чёрный мрамор, золото и панорама. Никаких преимуществ в шансах — только атмосфера.' }] },
  { id: 'guard1', name: 'Роман Кейн', role: 'Охрана', room: 'entrance', x: 45.8, y: 68.8, dir: 2,
    appearance: ap('m', 4, 0, '#101010', 6), outfit: 'tuxedo',
    greeting: 'Добро пожаловать. Гардероб слева, холл прямо.',
    topics: [{ label: 'Где холл?', text: 'По красной дорожке на север.', goto: 'hall' }] },
  { id: 'guard2', name: 'Игорь Савин', role: 'Охрана', room: 'entrance', x: 58.2, y: 68.8, dir: 2,
    appearance: ap('m', 6, 1, '#1a1a1a', 6, { beard: 2 }), outfit: 'tuxedo',
    greeting: 'Вечер добрый. VIP-зона — по уровню доступа.',
    topics: [{ label: 'Где VIP?', text: 'Восточное крыло, за галереей входа.', goto: 'vip' }] },
  { id: 'waiter1', name: 'Лука Ферро', role: 'Официант', room: 'bar', x: 88, y: 33.4, dir: 2,
    appearance: ap('m', 2, 3, '#241207', 4), outfit: 'suit_white',
    greeting: 'Лука, к вашим услугам. Напитки — у Даниэля за стойкой.',
    topics: [{ label: 'Меню бара', text: 'Кофе 25, Royal Cocktail 250, Golden Special 500.', goto: 'bar' }] },
  { id: 'waiter2', name: 'Мира Соколова', role: 'Официантка', room: 'hall', x: 47.6, y: 41.8, dir: 1,
    appearance: ap('f', 1, 14, '#3a2113', 3, { makeup: 1 }), outfit: 'dress_casual',
    greeting: 'Мира. Отдыхаете у фонтана? Могу подсказать дорогу.',
    topics: [{ label: 'Где игры?', text: 'Западное крыло холла.', goto: 'gaming' }] },
  { id: 'dealer1', name: 'Жан Дюпон', role: 'Крупье рулетки', room: 'gaming', x: 20.2, y: 26.4, dir: 2,
    appearance: ap('m', 0, 2, '#4a4a4a', 4), outfit: 'suit',
    greeting: 'Жан. Рулетка не про удачу, а про дисциплину.',
    topics: [{ label: 'Совет', text: 'Ставь на то, что готов потерять.' }] },
  { id: 'dealer2', name: 'Сара Линд', role: 'Дилер покера', room: 'poker', x: 16.6, y: 7.2, dir: 2,
    appearance: ap('f', 0, 12, '#c98a3a', 3, { makeup: 2 }), outfit: 'suit',
    greeting: 'Сара. За столом все равны — до ривера.',
    topics: [{ label: 'Турниры', text: 'Оливер у стойки регистрации всё расскажет.', goto: 'poker' }] },
  { id: 'seller1', name: 'Анна Верса', role: 'Продавец бутика', room: 'gallery', x: 12.6, y: 57.6, dir: 2,
    appearance: ap('f', 2, 18, '#8a2b3f', 3, { makeup: 2, bust: 2 }), outfit: 'dress_couture',
    greeting: 'Анна. Костюмы слева, платья справа, примерочные в глубине.',
    topics: [{ label: 'Что нового?', text: 'Коллекция Black Room — чёрное с золотом.', goto: 'gallery' }] },
  { id: 'seller2', name: 'Тимур Алиев', role: 'Консультант', room: 'gallery', x: 27.6, y: 57.6, dir: 2,
    appearance: ap('m', 3, 5, '#101010', 4, { beard: 1 }), outfit: 'blazer',
    greeting: 'Тимур. Часы и аксессуары — моя территория.',
    topics: [{ label: 'Часы', text: 'Витрина у южной стены галереи.', goto: 'gallery' }] },
  { id: 'cleaner', name: 'Ольга Миронова', role: 'Служба зала', room: 'slots', x: 40, y: 21.4, dir: 1,
    appearance: ap('f', 1, 16, '#6e4423', 4), outfit: 'shirt_casual',
    greeting: 'Ольга. Слежу, чтобы зал сиял.',
    topics: [{ label: 'Спасибо', text: 'Хорошего вечера!' }] },
  { id: 'vipmanager', name: 'Себастьян Ро', role: 'VIP-менеджер', room: 'vip', x: 92, y: 60.4, dir: 3,
    appearance: ap('m', 2, 2, '#1a1a1a', 5), outfit: 'tuxedo_gold',
    greeting: 'Себастьян. В Black Room всё уже подготовлено.',
    topics: [{ label: 'О зале', text: 'Тишина, панорама и персональные столы.' }] },

];

export const DRINKS = [
  { id: 'water', name: 'Вода', price: 0, c: '#bfe3ff' },
  { id: 'coffee', name: 'Кофе', price: 25, c: '#6b4226' },
  { id: 'tea', name: 'Чай', price: 25, c: '#c98a3a' },
  { id: 'lemonade', name: 'Лимонад', price: 50, c: '#f2e27a' },
  { id: 'mojito', name: 'Мохито б/а', price: 100, c: '#7dd87d' },
  { id: 'tropical', name: 'Тропический коктейль', price: 150, c: '#ff9a5c' },
  { id: 'royal', name: 'Royal Cocktail', price: 250, c: '#c04a7a' },
  { id: 'golden', name: 'Golden Special', price: 500, c: '#ffd76a' },
];

/** Audit: every interactive game object has unique ids matching its action. */
export function auditWorldObjects(): string[] {
  const problems: string[] = [];
  const seenObj = new Set<string>(), seenTable = new Set<string>();
  for (const o of OBJECTS) {
    if (!o.objectId || seenObj.has(o.objectId)) problems.push(`duplicate objectId ${o.objectId}`);
    seenObj.add(o.objectId);
    if (o.action?.type === 'game') {
      if (o.gameId !== o.action.target) problems.push(`${o.objectId}: gameId ${o.gameId} != action ${o.action.target}`);
      if (!o.tableId || seenTable.has(o.tableId)) problems.push(`duplicate tableId ${o.tableId}`);
      if (o.tableId) seenTable.add(o.tableId);
      if (!o.label) problems.push(`${o.objectId}: game object without label`);
    }
  }
  return problems;
}
