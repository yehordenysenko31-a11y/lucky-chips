// Lucky Chips 10.0 — Casino World server module.
//
// NETWORK MODEL (honest): Vercel serverless cannot hold persistent
// WebSockets and Turso is remote-only (every statement is a round trip),
// so presence is POLLING-based, not realtime sockets:
//   - client POSTs /api/world/move at most ~2x/sec and only while moving
//     (server additionally throttles to 1 accepted move / 300ms / user);
//   - client polls GET /api/world/state (suggested 1-2s) and interpolates
//     other players between snapshots on the client;
//   - presence rows older than 15s are invisible (crashed/closed clients
//     disappear on their own); coordinates are NEVER written per frame.
// Expected latency for seeing another player move: ~1-3s. That is fine
// for a social casino floor, not for twitch gameplay. For true realtime
// (WebSocket presence at 10-20Hz) an external service is required — see
// docs/world-realtime.md for the prepared integration plan; the API here
// (channels/enter/move/state/chat) maps 1:1 onto socket events later.
//
// Self-contained module in the admin8/ratings style: owns its tables
// (created idempotently on register, additive only), balances change ONLY
// through applyTx (bar drinks, achievement rewards), NPC dialogue is an
// intent system (no LLM, no paid API) and can never move money or reveal
// game outcomes. Ban/mute/rate-limit are enforced by the app preHandler.
//
// Wiring (app.ts owner):
//   import { registerWorld, WORLD_ACHIEVEMENTS } from './world.js';
//   registerWorld(app, db);           // after preHandler sets req.user
//   // merge WORLD_ACHIEVEMENTS into the achievements catalog for display;
//   // checkWorldAchievements(db, userId) is already called internally on
//   // enter/move-room/drink/npc/route/event, unlocked ids ride along in
//   // those responses as `unlocked`.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError, applyTx, idempotent, notify, wallet, type DB, type UserRow } from './db.js';
import { levelFromXp } from './config.js';
import { ITEMS } from './catalog.js';

// ------------------------------------------------------------------ consts
export const WORLD_W = 120;              // map size in tiles
export const WORLD_H = 80;
export const MAX_SPEED = 6;              // tiles per second
export const SPEED_TOLERANCE = 2;        // tiles of slack (jitter/lag)
export const PRESENCE_TTL_MS = 15_000;   // stale presence is invisible
export const MOVE_THROTTLE_MS = 300;     // server-side accepted-move floor
export const CHANNEL_CAPACITY = 30;
export const CHANNELS = [1, 2, 3, 4];
export const LOCAL_CHAT_RADIUS = 12;     // tiles
export const VIP_LEVEL = 10;             // Silver hall level, or active VIP pass
export const SPAWN = { x: 60, y: 74, room: 'entrance' };

export interface WorldRoom { id: string; name: string; x: number; y: number }
export const WORLD_ROOMS: WorldRoom[] = [
  { id: 'entrance', name: 'Главный вход', x: 60, y: 74 },
  { id: 'hall', name: 'Центральный холл', x: 60, y: 58 },
  { id: 'game_hall', name: 'Главный игровой зал', x: 28, y: 40 },
  { id: 'poker', name: 'Покерный зал', x: 14, y: 18 },
  { id: 'slots', name: 'Зал игровых автоматов', x: 44, y: 16 },
  { id: 'billiard', name: 'Бильярдная', x: 78, y: 16 },
  { id: 'bar', name: 'Бар и лаунж', x: 98, y: 34 },
  { id: 'gallery', name: 'Торговая галерея', x: 96, y: 58 },
  { id: 'vip', name: 'VIP-зона и Black Room', x: 60, y: 10 },
];
export const ROOM_IDS = WORLD_ROOMS.map(r => r.id);
const roomName = (id: string) => WORLD_ROOMS.find(r => r.id === id)?.name ?? id;

const STATUSES = ['idle', 'walking', 'sitting', 'playing', 'chatting'];

// ------------------------------------------------------------------ drinks
export interface DrinkDef { id: string; name: string; price: number; icon: string }
export const DRINKS: DrinkDef[] = [
  { id: 'water', name: 'Вода', price: 0, icon: '💧' },
  { id: 'coffee', name: 'Кофе', price: 25, icon: '☕' },
  { id: 'tea', name: 'Чай', price: 25, icon: '🍵' },
  { id: 'lemonade', name: 'Лимонад', price: 50, icon: '🍋' },
  { id: 'mojito', name: 'Мохито без алкоголя', price: 100, icon: '🌿' },
  { id: 'tropical', name: 'Тропический коктейль', price: 150, icon: '🍍' },
  { id: 'royal', name: 'Royal Cocktail', price: 250, icon: '🍸' },
  { id: 'golden', name: 'Golden Special', price: 500, icon: '✨' },
];

// ------------------------------------------------------------------ tables
const ensured = new WeakSet<DB>();
export function ensureWorldTables(db: DB) {
  if (ensured.has(db)) return;
  db.exec(`
  CREATE TABLE IF NOT EXISTS world_presence(
    user_id INTEGER PRIMARY KEY, channel INTEGER NOT NULL,
    x REAL NOT NULL, y REAL NOT NULL, dir REAL NOT NULL DEFAULT 0,
    room TEXT NOT NULL DEFAULT 'entrance', status TEXT NOT NULL DEFAULT 'idle',
    updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_world_presence ON world_presence(channel, updated_at);
  CREATE TABLE IF NOT EXISTS world_state(
    user_id INTEGER PRIMARY KEY,
    first_visit_at INTEGER NOT NULL DEFAULT 0,
    tutorial_done INTEGER NOT NULL DEFAULT 0,
    pos_x REAL, pos_y REAL, pos_room TEXT,
    enters INTEGER NOT NULL DEFAULT 0,
    routes INTEGER NOT NULL DEFAULT 0,
    chats INTEGER NOT NULL DEFAULT 0,
    spectated INTEGER NOT NULL DEFAULT 0,
    friend_meets INTEGER NOT NULL DEFAULT 0,
    shop_visits INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS world_visits(
    user_id INTEGER NOT NULL, room TEXT NOT NULL, day TEXT NOT NULL,
    visits INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(user_id, room, day));
  CREATE TABLE IF NOT EXISTS world_chat(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel INTEGER NOT NULL, user_id INTEGER NOT NULL,
    scope TEXT NOT NULL, room TEXT NOT NULL DEFAULT '',
    x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0,
    text TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_world_chat ON world_chat(channel, id);
  CREATE INDEX IF NOT EXISTS idx_world_chat_user ON world_chat(user_id, created_at);
  CREATE TABLE IF NOT EXISTS world_drinks(
    user_id INTEGER NOT NULL, drink_id TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, drink_id));
  CREATE TABLE IF NOT EXISTS npc_memory(
    user_id INTEGER NOT NULL, npc_id TEXT NOT NULL,
    talks INTEGER NOT NULL DEFAULT 0, last_topic TEXT NOT NULL DEFAULT '',
    facts TEXT NOT NULL DEFAULT '{}', last_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, npc_id));
  CREATE TABLE IF NOT EXISTS npc_messages(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL, npc_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('user','npc')),
    text TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_npc_messages ON npc_messages(user_id, npc_id, id);
  `);
  // 10.2: saved facing + channel next to saved coordinates (additive).
  for (const col of ['pos_dir REAL NOT NULL DEFAULT 0', 'pos_channel INTEGER']) {
    try { db.exec(`ALTER TABLE world_state ADD COLUMN ${col}`); } catch { /* exists */ }
  }
  ensured.add(db);
}

const todayUtc = () => new Date().toISOString().slice(0, 10);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function stateRow(db: DB, userId: number): any {
  db.prepare('INSERT OR IGNORE INTO world_state(user_id) VALUES (?)').run(userId);
  return db.prepare('SELECT * FROM world_state WHERE user_id=?').get(userId);
}
function recordVisit(db: DB, userId: number, room: string) {
  if (!ROOM_IDS.includes(room)) return;
  db.prepare(`INSERT INTO world_visits(user_id,room,day,visits) VALUES (?,?,?,1)
    ON CONFLICT(user_id,room,day) DO UPDATE SET visits=visits+1`).run(userId, room, todayUtc());
  if (room === 'gallery')
    db.prepare('UPDATE world_state SET shop_visits=shop_visits+1 WHERE user_id=?').run(userId);
}
function channelCounts(db: DB): Map<number, number> {
  const rows = db.prepare(
    'SELECT channel, COUNT(*) c FROM world_presence WHERE updated_at>? GROUP BY channel')
    .all(Date.now() - PRESENCE_TTL_MS) as any[];
  return new Map(rows.map(r => [r.channel, r.c]));
}
function vipInfo(db: DB, user: UserRow) {
  const level = levelFromXp(user.xp);
  const s = db.prepare('SELECT vip_until FROM settings WHERE user_id=?').get(user.id) as any;
  const pass = (s?.vip_until ?? 0) > Date.now();
  return {
    allowed: level >= VIP_LEVEL || pass,
    level, requiredLevel: VIP_LEVEL, vipPass: pass,
    requirement: `VIP-зона открывается на ${VIP_LEVEL} уровне или по VIP-пропуску. Ваш уровень: ${level}.`,
  };
}

// ------------------------------------------------------------- achievements
export interface WorldAchievement {
  id: string; name: string; desc: string; icon: string;
  chips: number; pearls: number; metric: string; target: number;
}
const ach = (id: string, name: string, desc: string, icon: string, chips: number, pearls: number, metric: string, target: number): WorldAchievement =>
  ({ id, name, desc, icon, chips, pearls, metric, target });

/** 28 achievements for Casino World. Metrics are computed from world
 *  tables by worldMetrics(); integration may pass extra metrics. */
export const WORLD_ACHIEVEMENTS: WorldAchievement[] = [
  ach('world_welcome', 'Добро пожаловать', 'Впервые войти в Lucky Chips Grand Casino', '🏛️', 500, 1, 'world_enters', 1),
  ach('world_explorer', 'Исследователь', 'Посетить все помещения казино', '🗺️', 5000, 8, 'world_rooms', WORLD_ROOMS.length),
  ach('world_rooms_5', 'Знаток залов', 'Посетить 5 разных помещений', '🧭', 1500, 3, 'world_rooms', 5),
  ach('world_npc_1', 'Знакомство', 'Поговорить с первым NPC', '👋', 300, 1, 'world_npc_met', 1),
  ach('world_npc_5', 'Душа компании', 'Познакомиться с пятью NPC', '🥂', 1500, 3, 'world_npc_met', 5),
  ach('world_npc_15', 'Свой человек', 'Познакомиться со всеми постоянными NPC', '🤝', 6000, 10, 'world_npc_met', 15),
  ach('world_npc_talks_25', 'Собеседник', 'Провести 25 разговоров с NPC', '💬', 2500, 4, 'world_npc_talks', 25),
  ach('world_regular_3', 'Завсегдатай', 'Посетить казино в 3 разных дня', '📅', 2000, 4, 'world_days', 3),
  ach('world_regular_7', 'Почти резидент', 'Посетить казино в 7 разных дней', '🗓️', 5000, 8, 'world_days', 7),
  ach('world_gourmet_1', 'Первый напиток', 'Заказать напиток в баре', '🍸', 300, 1, 'world_drinks', 1),
  ach('world_gourmet', 'Гурман', 'Попробовать 4 разных напитка', '🍹', 2000, 4, 'world_drink_variety', 4),
  ach('world_gourmet_all', 'Вся карта бара', 'Попробовать все напитки меню', '✨', 6000, 10, 'world_drink_variety', DRINKS.length),
  ach('world_drinks_25', 'Любитель лаунжа', 'Заказать 25 напитков', '🛋️', 3000, 5, 'world_drinks', 25),
  ach('world_stylist', 'Стиляга', 'Посетить торговую галерею', '👔', 500, 1, 'world_shop_visits', 1),
  ach('world_new_look', 'Новый образ', 'Изменить внешность после визита в галерею', '💇', 1500, 3, 'world_look_changed', 1),
  ach('world_tattoo_fan', 'Ценитель искусства', 'Поговорить с тату-мастером Леоном', '🎨', 800, 2, 'world_tattoo_talk', 1),
  ach('world_vip', 'VIP-гость', 'Получить доступ в VIP-зону', '👑', 8000, 12, 'world_vip', 1),
  ach('world_cartographer', 'Картограф', 'Построить маршрут по карте', '📍', 500, 1, 'world_routes', 1),
  ach('world_routes_10', 'Навигатор', 'Построить 10 маршрутов', '🧭', 2000, 4, 'world_routes', 10),
  ach('world_friend_meet', 'Встреча друзей', 'Встретить друга в одном помещении', '👥', 1500, 3, 'world_friend_meets', 1),
  ach('world_spectator', 'Зритель', 'Посмотреть публичную партию', '👀', 800, 2, 'world_spectated', 1),
  ach('world_tutorial', 'Экскурсия', 'Завершить обучение в казино', '🎓', 1000, 2, 'world_tutorial', 1),
  ach('world_chat_10', 'Голос зала', 'Отправить 10 сообщений в чат мира', '🗣️', 800, 2, 'world_chats', 10),
  ach('world_chat_50', 'Душа зала', 'Отправить 50 сообщений в чат мира', '📣', 3000, 5, 'world_chats', 50),
  ach('world_enters_10', 'Частый гость', 'Войти в казино 10 раз', '🚪', 2000, 4, 'world_enters', 10),
  ach('world_enters_50', 'Резидент Grand Casino', 'Войти в казино 50 раз', '🏰', 8000, 12, 'world_enters', 50),
  ach('world_visits_50', 'Прогулка по залам', 'Сделать 50 переходов между помещениями', '👣', 2500, 4, 'world_room_visits', 50),
  ach('world_golden', 'Golden Special', 'Заказать Golden Special в баре', '🌟', 1000, 2, 'world_golden_drink', 1),
];

export function worldMetrics(db: DB, userId: number): Record<string, number> {
  ensureWorldTables(db);
  const st = stateRow(db, userId);
  const agg = db.prepare(`SELECT
      (SELECT COUNT(DISTINCT room) FROM world_visits WHERE user_id=?) rooms,
      (SELECT COUNT(DISTINCT day) FROM world_visits WHERE user_id=?) days,
      (SELECT COALESCE(SUM(visits),0) FROM world_visits WHERE user_id=?) room_visits,
      (SELECT COUNT(*) FROM npc_memory WHERE user_id=? AND talks>0) npc_met,
      (SELECT COALESCE(SUM(talks),0) FROM npc_memory WHERE user_id=?) npc_talks,
      (SELECT talks FROM npc_memory WHERE user_id=? AND npc_id='leon_wolf') tattoo_talk,
      (SELECT COALESCE(SUM(count),0) FROM world_drinks WHERE user_id=?) drinks,
      (SELECT COUNT(*) FROM world_drinks WHERE user_id=? AND count>0) variety,
      (SELECT count FROM world_drinks WHERE user_id=? AND drink_id='golden') golden`)
    .get(userId, userId, userId, userId, userId, userId, userId, userId, userId) as any;
  const u = db.prepare('SELECT xp FROM users WHERE id=?').get(userId) as any;
  return {
    world_enters: st.enters, world_rooms: agg.rooms, world_days: agg.days,
    world_room_visits: agg.room_visits, world_npc_met: agg.npc_met,
    world_npc_talks: agg.npc_talks, world_tattoo_talk: agg.tattoo_talk ? 1 : 0,
    world_drinks: agg.drinks, world_drink_variety: agg.variety,
    world_golden_drink: agg.golden ? 1 : 0,
    world_shop_visits: st.shop_visits, world_routes: st.routes,
    world_chats: st.chats, world_spectated: st.spectated,
    world_friend_meets: st.friend_meets, world_tutorial: st.tutorial_done,
    world_vip: u && levelFromXp(u.xp) >= VIP_LEVEL ? 1 : 0,
  };
}

/** Grant world achievements whose target is met. Idempotent via
 *  user_achievements PK; rewards through the ledger. Returns new ids. */
export function checkWorldAchievements(db: DB, userId: number, extra: Record<string, number> = {}): string[] {
  ensureWorldTables(db);
  const values = { ...worldMetrics(db, userId), ...extra };
  const already = new Set((db.prepare('SELECT achievement_id FROM user_achievements WHERE user_id=?')
    .all(userId) as any[]).map(r => r.achievement_id));
  const unlocked: string[] = [];
  for (const a of WORLD_ACHIEVEMENTS) {
    if (already.has(a.id) || (values[a.metric] ?? 0) < a.target) continue;
    try {
      db.prepare('INSERT OR IGNORE INTO achievements(id,name,desc,pearls,metric,target) VALUES (?,?,?,?,?,?)')
        .run(a.id, a.name, a.desc, a.pearls, a.metric, a.target);
    } catch { /* catalog table absent in standalone use */ }
    const info = db.prepare('INSERT OR IGNORE INTO user_achievements VALUES (?,?,?)').run(userId, a.id, Date.now());
    if (info.changes > 0) {
      if (a.chips > 0) applyTx(db, userId, 'chips', a.chips, 'achievement', a.id);
      if (a.pearls > 0) applyTx(db, userId, 'pearls', a.pearls, 'achievement', a.id);
      try { notify(db, userId, 'achievement', `Достижение: ${a.name}`, a.desc, { achievementId: a.id, link: 'achievements' }); } catch { /* optional */ }
      unlocked.push(a.id);
    }
  }
  return unlocked;
}

// --------------------------------------------------------------------- NPC
export interface NpcDef {
  id: string; name: string; role: string; age: number; room: string;
  x: number; y: number; character: string; bio: string; style: string;
  appearance: Record<string, unknown>;
}
const npc = (id: string, name: string, role: string, age: number, room: string, dx: number, dy: number,
  character: string, bio: string, style: string, appearance: Record<string, unknown>): NpcDef => {
  const r = WORLD_ROOMS.find(v => v.id === room)!;
  return { id, name, role, age, room, x: r.x + dx, y: r.y + dy, character, bio, style, appearance };
};
/** 16 permanent staff NPCs. Marked NPC in UI; never counted as online. */
export const NPCS: NpcDef[] = [
  npc('viktor_morelli', 'Виктор Морелли', 'Управляющий казино', 52, 'hall', -6, -3, 'Серьёзный, деловой',
    'Тридцать лет в игорном бизнесе: начинал крупье в Монте-Карло, теперь управляет Grand Casino и знает каждый стол по номеру.',
    'Коротко, по делу, с уважением', { gender: 'm', skin: 2, hairStyle: 3, hairColor: '#4a4a52', outfit: 'suit_black' }),
  npc('sofia_ricci', 'София Риччи', 'Администратор', 29, 'entrance', 3, -2, 'Вежливая, дружелюбная',
    'Встречает гостей у главного входа, проводит экскурсии и помнит постоянных посетителей по именам.',
    'Тёплая, приветливая', { gender: 'f', skin: 1, hairStyle: 5, hairColor: '#2a1a12', outfit: 'dress_red' }),
  npc('marco_bellini', 'Марко Беллини', 'Крупье', 38, 'game_hall', 0, -4, 'Спокойный, профессиональный',
    'Крупье высшей категории, ведёт рулетку и блэкджек, объясняет правила новичкам без суеты.',
    'Размеренный, точный', { gender: 'm', skin: 2, hairStyle: 2, hairColor: '#1a1a1a', outfit: 'dealer' }),
  npc('daniel_brooks', 'Даниэль Брукс', 'Бармен', 34, 'bar', 0, -3, 'Общительный, с юмором',
    'Автор фирменного Golden Special. Считает, что хороший бармен — наполовину психолог.',
    'Лёгкий, шутливый', { gender: 'm', skin: 4, hairStyle: 1, hairColor: '#0f0f0f', outfit: 'bartender' }),
  npc('isabella_ross', 'Изабелла Росс', 'Стилист', 31, 'gallery', -5, -2, 'Уверенная, модная',
    'Отвечает за бутики галереи: подберёт образ от делового костюма до вечернего выхода в Black Room.',
    'Энергичная, с вкусом', { gender: 'f', skin: 0, hairStyle: 8, hairColor: '#c8a24a', outfit: 'dress_gold' }),
  npc('leon_wolf', 'Леон Вольф', 'Тату-мастер', 36, 'gallery', 6, 2, 'Неформальный, ироничный',
    'Делает татуировки в салоне галереи. Каждая его работа — маленькая история, а не просто рисунок.',
    'Прямой, с иронией', { gender: 'm', skin: 1, hairStyle: 4, hairColor: '#3a2a6a', outfit: 'street' }),
  npc('michael_stone', 'Майкл Стоун', 'Тренер по бильярду', 47, 'billiard', -6, 3, 'Терпеливый, опытный',
    'Бывший профессиональный игрок в пул. Учит позиции битка и ударам от борта любого, кто готов слушать.',
    'Спокойный, наставнический', { gender: 'm', skin: 3, hairStyle: 2, hairColor: '#6a6a72', outfit: 'smart_casual' }),
  npc('alexander_ray', 'Александр Рэй', 'Охранник VIP-зала', 41, 'vip', 0, 4, 'Сдержанный',
    'Стоит у входа в Black Room. Вежлив, но непреклонен: правила доступа одинаковы для всех.',
    'Короткий, официальный', { gender: 'm', skin: 2, hairStyle: 1, hairColor: '#1a1a1a', outfit: 'security' }),
  npc('emily_carter', 'Эмили Картер', 'Консультант', 27, 'hall', 6, 2, 'Открытая, внимательная',
    'Помогает разобраться в играх, рангах и событиях казино. Знает расписание всего на неделю вперёд.',
    'Дружелюбная, подробная', { gender: 'f', skin: 1, hairStyle: 6, hairColor: '#7a3a1a', outfit: 'consultant' }),
  npc('oliver_grant', 'Оливер Грант', 'Организатор турниров', 33, 'poker', 5, -3, 'Энергичный',
    'Ведёт покерные и рейтинговые турниры. Его голос слышно раньше, чем его самого видно.',
    'Бодрый, азартный', { gender: 'm', skin: 2, hairStyle: 3, hairColor: '#5a3a1a', outfit: 'blazer' }),
  npc('clara_moreau', 'Клара Моро', 'Крупье покерного зала', 30, 'poker', -5, 0, 'Внимательная, невозмутимая',
    'Раздаёт карты в покерном зале и следит за порядком за столами. Замечает всё, комментирует мало.',
    'Тихая, точная', { gender: 'f', skin: 0, hairStyle: 4, hairColor: '#1a1210', outfit: 'dealer' }),
  npc('tomas_keller', 'Томас Келлер', 'Техник игровых автоматов', 44, 'slots', 0, 4, 'Практичный, добродушный',
    'Обслуживает автоматы зала Gold Seven. Утверждает, что слышит неисправность раньше, чем видит.',
    'Простой, с юмором', { gender: 'm', skin: 1, hairStyle: 2, hairColor: '#8a6a4a', outfit: 'technician' }),
  npc('nadia_haddad', 'Надия Хаддад', 'Ювелир', 39, 'gallery', 0, -4, 'Изысканная, спокойная',
    'Держит ювелирный бутик галереи. Расскажет о каждом камне так, будто это семейная реликвия.',
    'Мягкая, уверенная', { gender: 'f', skin: 3, hairStyle: 7, hairColor: '#120c0a', outfit: 'dress_emerald' }),
  npc('pavel_orlov', 'Павел Орлов', 'Барбер', 35, 'gallery', -8, 3, 'Дружелюбный, перфекционист',
    'Барбер салона красоты. Считает причёску половиной образа и не отпускает клиента, пока не доволен сам.',
    'Тёплый, обстоятельный', { gender: 'm', skin: 1, hairStyle: 5, hairColor: '#2a1a12', outfit: 'barber' }),
  npc('grace_lin', 'Грейс Лин', 'Хостес Black Room', 28, 'vip', -4, 0, 'Элегантная, тактичная',
    'Встречает гостей VIP-зоны, знает предпочтения каждого постоянного гостя Black Room.',
    'Вежливая, ненавязчивая', { gender: 'f', skin: 1, hairStyle: 9, hairColor: '#0f0f12', outfit: 'dress_black' }),
  npc('hugo_santos', 'Уго Сантос', 'Музыкант лаунжа', 50, 'bar', 7, 3, 'Романтичный, неторопливый',
    'Играет джаз в баре по вечерам. Между сетами охотно рассказывает истории из гастролей.',
    'Мягкий, образный', { gender: 'm', skin: 3, hairStyle: 6, hairColor: '#3a3a3a', outfit: 'musician' }),
];

export interface NpcAction { id: string; label: string; room?: string; category?: string; game?: string } // ids: show_route|open_shop|open_game|open_bonus|drink_menu|vip_info|open_profile|thanks|about
const route = (room: string): NpcAction => ({ id: 'show_route', label: `Покажи дорогу: ${roomName(room)}`, room });
const shop = (category: string, label: string): NpcAction => ({ id: 'open_shop', label, category });
const game = (g: string, label: string): NpcAction => ({ id: 'open_game', label, game: g });

const ROOM_KEYWORDS: [string, string[]][] = [
  ['billiard', ['бильярд', 'пул', 'кий', 'billiard']],
  ['poker', ['покер', 'poker']],
  ['slots', ['автомат', 'слот', 'gold seven', 'плинко', 'plinko', 'кено', 'скретч']],
  ['game_hall', ['рулетк', 'блэкджек', 'блекджек', 'blackjack', 'дурак', 'кости', 'hi-lo', 'хай-лоу']],
  ['bar', ['бар', 'выпить', 'напит', 'коктейл', 'кофе', 'лаунж']],
  ['gallery', ['магазин', 'одежд', 'купить', 'тату', 'барбер', 'причёск', 'прическ', 'ювелир', 'аксессуар', 'галере']],
  ['vip', ['vip', 'вип', 'black room', 'блэк рум']],
  ['hall', ['холл', 'колесо фортуны', 'лидер', 'турнирн куб']],
  ['entrance', ['выход', 'вход', 'гардероб']],
];
const ROOM_HINTS: Record<string, string> = {
  billiard: 'Бильярдная — в развлекательном крыле, там четыре стола и тренер Майкл Стоун.',
  poker: 'Покерный зал — тихое крыло с овальными столами и приглушённым светом.',
  slots: 'Зал автоматов — Gold Seven, Plinko, кено и скретч-карты рядами.',
  game_hall: 'Главный игровой зал — рулетка, блэкджек, Дурак, кости и Hi-Lo.',
  bar: 'Бар и лаунж — стойка Даниэля, диваны и панорамные окна на ночной город.',
  gallery: 'Торговая галерея — одежда, аксессуары, ювелирный, барбершоп и тату-салон.',
  vip: 'VIP-зона и Black Room — чёрный мрамор, золото и персональный администратор.',
  hall: 'Центральный холл — люстра, фонтан, доска лидеров и колесо фортуны.',
  entrance: 'Главный вход — красная дорожка, стойка приветствия и гардероб.',
};

interface TalkCtx {
  user: UserRow; level: number; room: string; talks: number; lastTopic: string;
  facts: Record<string, any>; vipAllowed: boolean;
}
function npcReply(db: DB, npcDef: NpcDef, rawText: string, ctx: TalkCtx): { reply: string; actions: NpcAction[]; topic: string } {
  const text = rawText.toLowerCase().replace(/ё/g, 'е');
  const name = ctx.user.nickname;
  const first = ctx.talks === 0;
  const greet = first
    ? `Добро пожаловать в Grand Casino, ${name}! Я ${npcDef.name}, ${npcDef.role.toLowerCase()}.`
    : `Снова здравствуйте, ${name}! ${npcDef.name} к вашим услугам.`;
  const has = (...ws: string[]) => ws.some(w => text.includes(w));

  // Memory question.
  if (has('уже общались', 'помнишь меня', 'мы знакомы', 'встречались')) {
    return { topic: 'memory', actions: [],
      reply: ctx.talks > 0
        ? `Конечно, ${name}! Мы общались уже ${ctx.talks} раз${ctx.lastTopic ? `, в прошлый раз тема была: ${ctx.lastTopic.replace('route_', 'дорога — ')}` : ''}. Я ${npcDef.name}, ${npcDef.role.toLowerCase()}.`
        : `Пока нет, ${name} — это наш первый разговор. Я ${npcDef.name}, ${npcDef.role.toLowerCase()}. Теперь точно запомню вас.` };
  }
  // Today's real result from the ledger (game-related chip transactions).
  if (has('сегодня выиграл', 'сегодня проиграл', 'сколько я сегодня', 'итог дня', 'результат сегодня')) {
    const start = new Date(); start.setUTCHours(0, 0, 0, 0);
    const r = db.prepare(`SELECT COALESCE(SUM(amount),0) net, COUNT(*) c FROM transactions
      WHERE user_id=? AND currency='chips' AND created_at>=?
        AND type IN ('bet','payout','blackjack','hilo','mines','poker_buyin','poker_cashout','poker_rebuy',
          'poker_room_buyin','poker_room_cashout','durak_bet','durak_win','durak_refund',
          'billiard_bet','billiard_payout','billiard_refund','scratch_buy','scratch_payout',
          'tournament_entry','tournament_prize')`).get(ctx.user.id, start.getTime()) as any;
    const net = r?.net ?? 0;
    return { topic: 'today_net', actions: [{ id: 'open_profile', label: 'История операций' }],
      reply: r?.c
        ? `По журналу операций за сегодня (UTC) ваш игровой итог: ${net >= 0 ? '+' : ''}${net} фишек (${r.c} операций). Это только игры, без бонусов и покупок.`
        : 'Сегодня игровых операций в журнале ещё нет — итог дня пока нулевой.' };
  }
  // Daily bonus location.
  if (has('ежедневн', 'бонус', 'награда за вход')) {
    return { topic: 'daily_bonus', actions: [{ id: 'open_bonus', label: 'Забрать ежедневную награду' }, route('hall')],
      reply: 'Ежедневную награду можно забрать прямо отсюда кнопкой ниже или в меню наград. Серия дней подряд увеличивает выплату, пропуск дня сбрасывает серию.' };
  }
  // Guard: exits.
  if (npcDef.id === 'alexander_ray' && has('выход', 'выйти', 'эвакуац')) {
    return { topic: 'exits', actions: [route('entrance')],
      reply: 'Главный выход — через центральный холл к стеклянным дверям главного входа, там же гардероб. Покажу дорогу.' };
  }
  // Seller: real catalog prices.
  if (['isabella_ross','nadia_haddad','pavel_orlov','leon_wolf'].includes(npcDef.id)
      && has('сколько стоит', 'цена', 'цены', 'подбери', 'посоветуй', 'что купить', 'недорог')) {
    const cat = npcDef.id === 'nadia_haddad' ? 'jewelry' : 'clothing';
    const items = ITEMS.filter(i => i.category === cat && i.levelReq <= ctx.level)
      .sort((a, b) => (a.priceChips || 1e9) - (b.priceChips || 1e9)).slice(0, 3);
    const list = items.map(i => `«${i.name}» — ${i.priceChips ? i.priceChips + ' фишек' : i.pricePearls + ' жемчужин'}`).join(', ');
    return { topic: 'shop_prices', actions: [shop(cat, 'Открыть магазин'), route('gallery')],
      reply: list ? `По вашему уровню ${ctx.level} могу предложить: ${list}. Цены из каталога магазина, без сюрпризов. Открыть отдел?`
                   : 'Сейчас по вашему уровню в моём отделе пусто — загляните после пары уровней.' };
  }
  // Dealer: last rounds of the player.
  if (['marco_bellini','clara_moreau'].includes(npcDef.id) && has('последн', 'мои раунды', 'как я сыграл', 'мои ставки')) {
    let tail = ' Завершённых раундов в журнале пока нет.';
    try {
      const rows = db.prepare(`SELECT game,bet,payout FROM game_rounds
        WHERE user_id=? AND status='finished' ORDER BY id DESC LIMIT 3`).all(ctx.user.id) as any[];
      if (rows.length) tail = ' Последние раунды: ' + rows.map(r =>
        `${r.game} ставка ${r.bet} → выплата ${r.payout}`).join('; ') + '.';
    } catch { /* rounds table belongs to core */ }
    return { topic: 'last_rounds', actions: [{ id: 'open_profile', label: 'История игр' }],
      reply: `Лимиты столов видны на карточке стола перед посадкой — минимальная и максимальная ставка указаны там.${tail}` };
  }
  // Route / where-is questions win over everything else.
  for (const [room, kws] of ROOM_KEYWORDS) {
    if (has(...kws) && has('где', 'как пройти', 'покажи', 'дорог', 'найти', 'хочу', 'можно', 'играть', 'поиграть', ...kws)) {
      if (room === 'vip' && !ctx.vipAllowed) {
        return {
          topic: 'vip',
          reply: `${ROOM_HINTS.vip} Но вход пока закрыт: нужен ${VIP_LEVEL} уровень или VIP-пропуск, у вас сейчас ${ctx.level}. Поднимите уровень в играх — и Александр у двери пропустит вас без вопросов.`,
          actions: [{ id: 'vip_info', label: 'Условия VIP-доступа' }],
        };
      }
      const GAME_KW: [string, string, string][] = [
        ['рулетк', 'roulette', 'Рулетка'], ['блэкджек', 'blackjack', 'Блэкджек'], ['блекджек', 'blackjack', 'Блэкджек'],
        ['покер', 'poker', 'Покер'], ['дурак', 'durak', 'Дурак'], ['бильярд', 'billiard', 'Бильярд'],
        ['кости', 'dice', 'Кости'], ['hi-lo', 'hilo', 'Hi-Lo'], ['автомат', 'slots', 'Gold Seven'],
        ['плинко', 'plinko', 'Plinko'], ['кено', 'keno', 'Кено'], ['скретч', 'scratch', 'Скретч'],
        ['колесо', 'wheel', 'Колесо фортуны'],
      ];
      const g = GAME_KW.find(([kw]) => text.includes(kw));
      return {
        topic: `route_${room}`,
        reply: `${first ? greet + ' ' : ''}${ROOM_HINTS[room]} Могу показать дорогу — на полу появится маршрут.`,
        actions: [route(room), ...(g ? [game(g[1], `Играть: ${g[2]}`)] : []), { id: 'thanks', label: 'Спасибо' }],
      };
    }
  }
  if (has('привет', 'здравствуй', 'добрый', 'hello', 'hi')) {
    const extra = ctx.lastTopic.startsWith('route_')
      ? ` В прошлый раз вы искали: ${roomName(ctx.lastTopic.slice(6)).toLowerCase()}. Нашли дорогу?` : '';
    return {
      topic: 'greeting',
      reply: `${greet}${extra} Чем могу помочь? Могу подсказать, где что находится, рассказать о залах или играх.`,
      actions: [route('game_hall'), route('billiard'), { id: 'about', label: 'Расскажи о казино' }],
    };
  }
  if (has('кто ты', 'расскажи о себе', 'твоя история', 'биограф'))
    return { topic: 'bio', reply: `${npcDef.bio} Мой характер — ${npcDef.character.toLowerCase()}. А вы, ${name}, уже ${ctx.level} уровня — приятно видеть рост.`, actions: [{ id: 'thanks', label: 'Спасибо' }] };
  if (has('правил', 'как играть', 'научить', 'обучен')) {
    const byRole: Record<string, [string, NpcAction[]]> = {
      marco_bellini: ['За рулеткой всё честно: ставки на числа, цвета и сектора, выплаты по таблице стола. В блэкджеке цель — 21 очко, не перебрав. Начните с малого стола, я подскажу по ходу.', [game('roulette', 'Открыть рулетку'), game('blackjack', 'Открыть блэкджек')]],
      michael_stone: ['В бильярде главное — позиция битка после удара, а не сила. Цельтесь через точку-призрак, бейте мягко и думайте на удар вперёд. Могу открыть тренировку.', [game('billiard', 'Тренировка бильярда')]],
      clara_moreau: ['В покере играйте меньше рук, но сильнее: позиция и терпение важнее азарта. Турнирные столы — у Оливера.', [game('poker', 'Открыть покер')]],
    };
    const [reply, actions] = byRole[npcDef.id] ?? ['Правила каждой игры есть прямо за столом — подойдите к любому столу и нажмите «Правила». Если хотите экскурсию, София у входа покажет всё казино.', [route('entrance')]];
    return { topic: 'rules', reply, actions };
  }
  if (has('турнир', 'соревнов', 'рейтинг', 'ранг'))
    return {
      topic: 'tournaments',
      reply: 'Рейтинговые матчи идут в Дураке и бильярде: первые пять — калибровочные, дальше Elo честно считает силу соперников. Турниры объявляет Оливер Грант в покерном зале, а кубки стоят в витрине центрального холла.',
      actions: [route('poker'), route('hall')],
    };
  if (has('напит', 'меню', 'выпить', 'коктейл', 'кофе', 'чай') || (npcDef.id === 'daniel_brooks' && has('что посоветуешь', 'посоветуй'))) {
    return {
      topic: 'drinks',
      reply: `Меню бара: вода бесплатно, кофе и чай по 25, лимонад 50, мохито без алкоголя 100, тропический 150, Royal Cocktail 250 и мой Golden Special за 500 фишек. Напитки — чистая косметика для столика, на шансы не влияют.${ctx.facts.lastDrink ? ` В прошлый раз вы брали «${ctx.facts.lastDrink}» — повторить?` : ''}`,
      actions: [{ id: 'drink_menu', label: 'Открыть меню напитков' }, route('bar')],
    };
  }
  if (has('одежд', 'костюм', 'образ', 'купить', 'магазин', 'стиль', 'прическ', 'тату', 'ювелир')) {
    const cat = has('тату') ? 'tattoo' : has('прическ', 'барбер') ? 'hair' : has('ювелир') ? 'jewelry' : 'clothing';
    const memory = ctx.facts.lastShopTopic && npcDef.id === 'isabella_ross'
      ? ` Помню, вы смотрели «${ctx.facts.lastShopTopic}» — покажу похожие варианты.` : '';
    return {
      topic: 'shop',
      reply: `В торговой галерее всё по отделам: одежда, аксессуары, ювелирный, барбершоп и тату у Леона.${memory} Открыть каталог нужного отдела?`,
      actions: [shop(cat, 'Открыть магазин'), route('gallery')],
    };
  }
  if (has('vip', 'вип', 'black room')) {
    return {
      topic: 'vip',
      reply: ctx.vipAllowed
        ? 'Ваш доступ в Black Room открыт. Чёрный мрамор, отдельные столы и Грейс Лин встретит вас внутри. Шансы игр там те же — просто атмосфера дороже.'
        : `Black Room открывается на ${VIP_LEVEL} уровне или по VIP-пропуску. У вас ${ctx.level} уровень — ещё немного игр, и дверь ваша. Шансы внутри, кстати, ровно те же.`,
      actions: ctx.vipAllowed ? [route('vip')] : [{ id: 'vip_info', label: 'Условия VIP-доступа' }],
    };
  }
  if (has('статистик', 'мои победы', 'как я играю', 'прогресс')) {
    let stat = '';
    try {
      if (npcDef.id === 'michael_stone') {
        const r = db.prepare(`SELECT COUNT(*) c, SUM(CASE WHEN winner_id=? THEN 1 ELSE 0 END) w
          FROM billiard_games WHERE host_id=? OR guest_id=?`).get(ctx.user.id, ctx.user.id, ctx.user.id) as any;
        stat = r?.c ? ` По моим записям у вас ${r.c} матчей в бильярд и ${r.w ?? 0} побед. ${r.c >= 5 ? 'Хотите потренировать удары от борта?' : 'Продолжайте — позиция битка придёт с практикой.'}` : ' Матчей в бильярд у вас пока не было — начнём с тренировки?';
      } else {
        const r = db.prepare('SELECT * FROM durak_stats WHERE user_id=?').get(ctx.user.id) as any;
        if (r?.games) stat = ` В Дураке у вас ${r.games} партий: ${r.wins} побед, ${r.losses} поражений.`;
      }
    } catch { /* stats tables belong to other modules; absent = no stat */ }
    return { topic: 'stats', reply: `Вы ${ctx.level} уровня, ${name}.${stat} Полная статистика — в вашем профиле, вкладка «Соревнования».`, actions: [{ id: 'open_profile', label: 'Мой профиль' }] };
  }
  if (has('спасибо', 'благодар'))
    return { topic: 'thanks', reply: `Всегда пожалуйста, ${name}. Приятного вечера в Grand Casino!`, actions: [] };
  if (has('пока', 'до свидания', 'бывай'))
    return { topic: 'bye', reply: `До встречи, ${name}! Двери Grand Casino открыты круглосуточно.`, actions: [] };
  if (has('фишк', 'деньг', 'вывести', 'купить фишки', 'реальные'))
    return {
      topic: 'chips',
      reply: 'Фишки у нас виртуальные: их нельзя купить, вывести или обменять на деньги. Это социальный клуб для игры и общения — баланс растёт только за столами, в квестах и достижениях.',
      actions: [route('game_hall')],
    };
  // Default: role-flavoured small talk with useful exits.
  const flavour: Record<string, string> = {
    viktor_morelli: 'Казино работает как часы: залы, турниры, гости. Если что-то не так — скажите мне лично.',
    sofia_ricci: 'Если вы впервые, могу провести короткую экскурсию: холл, игровой зал, бильярдная и галерея.',
    daniel_brooks: 'Бар открыт. Кофе, лимонад или что-нибудь фирменное? Golden Special сегодня особенно хорош.',
    isabella_ross: 'Ваш образ уже неплох, но в галерее есть вещи, которые поднимут его на уровень Black Room.',
    leon_wolf: 'Татуировка — это подпись на собственном теле. Заходите в салон, обсудим эскиз без спешки.',
    alexander_ray: 'Порядок в VIP-зоне — моя работа. Вопросы по доступу — ко мне.',
    emily_carter: 'Спрашивайте что угодно: игры, ранги, события, где что находится.',
    oliver_grant: 'Скоро очередной турнир! Рейтинговые столы Дурака и бильярда ждут участников.',
    hugo_santos: 'Джаз, приглушённый свет и хороший разговор — вот рецепт вечера в нашем баре.',
  };
  return {
    topic: 'smalltalk',
    reply: `${first ? greet + ' ' : ''}${flavour[npcDef.id] ?? 'Рад видеть вас в Grand Casino. Спросите, где что находится, — покажу дорогу.'} Вы сейчас: ${roomName(ctx.room).toLowerCase()}.`,
    actions: [route('hall'), { id: 'about', label: 'Что тут есть?' }],
  };
}

// ------------------------------------------------------------------- routes
export function registerWorld(app: FastifyInstance, db: DB) {
  ensureWorldTables(db);
  const user = (req: FastifyRequest): UserRow => {
    const u = (req as any).user as UserRow | undefined;
    if (!u) throw new ApiError(401, 'Не удалось подтвердить пользователя Telegram');
    return u;
  };
  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, any>;
  const lastMoveAt = new Map<number, number>();

  /** Players of a channel, fresh presence only. 2 SQL statements total
   *  (presence+users+settings join, then equipped for those ids). */
  const playersOf = (channel: number) => {
    const rows = db.prepare(`SELECT p.user_id, p.x, p.y, p.dir, p.room, p.status, p.updated_at,
        u.game_id, u.nickname, u.country, u.xp, u.appearance,
        COALESCE(s.title,'') title
      FROM world_presence p JOIN users u ON u.id=p.user_id
      LEFT JOIN settings s ON s.user_id=p.user_id
      WHERE p.channel=? AND p.updated_at>? ORDER BY p.user_id`)
      .all(channel, Date.now() - PRESENCE_TTL_MS) as any[];
    const equipped = new Map<number, Record<string, string>>();
    if (rows.length) {
      const ids = rows.map(r => r.user_id);
      const eq = db.prepare(
        `SELECT user_id, slot, item_id FROM equipped WHERE user_id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids) as any[];
      for (const e of eq) {
        if (!equipped.has(e.user_id)) equipped.set(e.user_id, {});
        equipped.get(e.user_id)![e.slot] = e.item_id;
      }
    }
    return rows.map(r => ({
      userId: r.user_id, gameId: r.game_id, nickname: r.nickname, country: r.country,
      level: levelFromXp(r.xp), title: r.title || null,
      appearance: safeJson(r.appearance), equipped: equipped.get(r.user_id) ?? {},
      x: r.x, y: r.y, dir: r.dir, room: r.room, status: r.status, updatedAt: r.updated_at,
    }));
  };
  const safeJson = (s: unknown) => { try { return JSON.parse(String(s || '{}')); } catch { return {}; } };

  app.get('/api/world/channels', async (req) => {
    user(req);
    const counts = channelCounts(db);
    return {
      channels: CHANNELS.map(id => ({
        id, name: `Casino #${id}`, players: counts.get(id) ?? 0, capacity: CHANNEL_CAPACITY,
      })),
    };
  });

  app.post('/api/world/enter', async (req) => {
    const u = user(req);
    const b = body(req);
    const counts = channelCounts(db);
    const mine = db.prepare('SELECT channel FROM world_presence WHERE user_id=? AND updated_at>?')
      .get(u.id, Date.now() - PRESENCE_TTL_MS) as any;
    const stEarly = stateRow(db, u.id);
    let channel = Number(b.channel);
    if ((b.channel === undefined || b.channel === null) && stEarly.pos_channel
        && CHANNELS.includes(stEarly.pos_channel)
        && ((counts.get(stEarly.pos_channel) ?? 0) < CHANNEL_CAPACITY || mine?.channel === stEarly.pos_channel))
      channel = stEarly.pos_channel;
    if (b.channel !== undefined && b.channel !== null) {
      if (!CHANNELS.includes(channel)) throw new ApiError(400, 'Канал должен быть от 1 до 4');
      const taken = (counts.get(channel) ?? 0) - (mine?.channel === channel ? 1 : 0);
      if (taken >= CHANNEL_CAPACITY) {
        const suggested = CHANNELS.find(c => c !== channel && (counts.get(c) ?? 0) < CHANNEL_CAPACITY) ?? null;
        throw new ApiError(409, suggested
          ? `Casino #${channel} заполнено (${CHANNEL_CAPACITY} игроков). Попробуйте Casino #${suggested}.`
          : 'Все каналы казино заполнены, попробуйте чуть позже.');
      }
    } else if (!channel) {
      channel = CHANNELS
        .filter(c => (counts.get(c) ?? 0) < CHANNEL_CAPACITY || mine?.channel === c)
        .sort((a, c) => (counts.get(a) ?? 0) - (counts.get(c) ?? 0))[0];
      if (!channel) throw new ApiError(409, 'Все каналы казино заполнены, попробуйте чуть позже.');
    }
    const st = stateRow(db, u.id);
    const firstVisit = !st.first_visit_at;
    const spawn = st.pos_x !== null && st.pos_room && ROOM_IDS.includes(st.pos_room)
      ? { x: st.pos_x, y: st.pos_y, room: st.pos_room, dir: st.pos_dir ?? 0, channel }
      : { ...SPAWN, dir: 0, channel };
    const now = Date.now();
    db.prepare(`INSERT INTO world_presence(user_id,channel,x,y,dir,room,status,updated_at)
        VALUES (?,?,?,?,?,?,'idle',?)
      ON CONFLICT(user_id) DO UPDATE SET channel=excluded.channel, x=excluded.x, y=excluded.y,
        dir=excluded.dir, room=excluded.room, status='idle', updated_at=excluded.updated_at`)
      .run(u.id, channel, spawn.x, spawn.y, spawn.dir, spawn.room, now);
    db.prepare(`UPDATE world_state SET enters=enters+1, updated_at=?,
        first_visit_at=CASE WHEN first_visit_at=0 THEN ? ELSE first_visit_at END WHERE user_id=?`)
      .run(now, now, u.id);
    recordVisit(db, u.id, spawn.room);
    const unlocked = checkWorldAchievements(db, u.id);
    return {
      channel, spawn, players: playersOf(channel),
      firstVisit, tutorialDone: !!st.tutorial_done,
      vip: vipInfo(db, u), rooms: WORLD_ROOMS, unlocked,
      serverTime: now,
    };
  });

  app.post('/api/world/move', async (req) => {
    const u = user(req);
    const b = body(req);
    const now = Date.now();
    // Server throttle: extra moves are ignored, not an error — the client
    // interpolates locally and the next accepted move resyncs everyone.
    if (now - (lastMoveAt.get(u.id) ?? 0) < MOVE_THROTTLE_MS)
      return { ok: true, ignored: true };
    const x = Number(b.x), y = Number(b.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApiError(400, 'Нужны координаты x и y');
    const prev = db.prepare('SELECT * FROM world_presence WHERE user_id=?').get(u.id) as any;
    if (!prev) throw new ApiError(409, 'Сначала войдите в мир: POST /api/world/enter');
    let nx = clamp(x, 0, WORLD_W), ny = clamp(y, 0, WORLD_H);
    let corrected = nx !== x || ny !== y;
    const dt = (now - prev.updated_at) / 1000;
    if (dt <= PRESENCE_TTL_MS / 1000) {
      // Speed cap: teleporting is clamped along the movement vector, so a
      // laggy honest client keeps walking and a cheater gains nothing.
      const dx = nx - prev.x, dy = ny - prev.y;
      const dist = Math.hypot(dx, dy);
      const maxDist = MAX_SPEED * dt + SPEED_TOLERANCE;
      if (dist > maxDist && dist > 0) {
        nx = prev.x + (dx / dist) * maxDist;
        ny = prev.y + (dy / dist) * maxDist;
        corrected = true;
      }
    }
    const room = typeof b.room === 'string' && ROOM_IDS.includes(b.room) ? b.room : prev.room;
    const status = STATUSES.includes(b.status) ? b.status : (corrected ? prev.status : 'walking');
    const dir = Number.isFinite(Number(b.dir)) ? Number(b.dir) : prev.dir;
    db.prepare('UPDATE world_presence SET x=?,y=?,dir=?,room=?,status=?,updated_at=? WHERE user_id=?')
      .run(nx, ny, dir, room, status, now, u.id);
    lastMoveAt.set(u.id, now);
    let unlocked: string[] = [];
    if (room !== prev.room) {
      recordVisit(db, u.id, room);
      unlocked = checkWorldAchievements(db, u.id);
    }
    return { ok: true, x: nx, y: ny, room, corrected, unlocked };
  });

  app.get('/api/world/state', async (req) => {
    const u = user(req);
    const q = req.query as any;
    let channel = Number(q.channel);
    if (!CHANNELS.includes(channel)) {
      const mine = db.prepare('SELECT channel FROM world_presence WHERE user_id=?').get(u.id) as any;
      channel = mine?.channel ?? 1;
    }
    // Budget: <=3 SQL (optional own-channel lookup + 2 in playersOf).
    return { channel, players: playersOf(channel), serverTime: Date.now() };
  });

  app.post('/api/world/leave', async (req) => {
    const u = user(req);
    const p = db.prepare('SELECT x,y,room,dir,channel FROM world_presence WHERE user_id=?').get(u.id) as any;
    if (p) db.prepare('UPDATE world_state SET pos_x=?,pos_y=?,pos_room=?,pos_dir=?,pos_channel=?,updated_at=? WHERE user_id=?')
      .run(p.x, p.y, p.room, p.dir ?? 0, p.channel ?? null, Date.now(), u.id);
    db.prepare('DELETE FROM world_presence WHERE user_id=?').run(u.id);
    lastMoveAt.delete(u.id);
    return { ok: true };
  });

  /** Rare safe-position save (room change / app background), not per step. */
  app.post('/api/world/position', async (req) => {
    const u = user(req);
    const b = body(req);
    const x = clamp(Number(b.x), 0, WORLD_W), y = clamp(Number(b.y), 0, WORLD_H);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApiError(400, 'Нужны координаты x и y');
    const room = ROOM_IDS.includes(b.room) ? b.room : 'hall';
    const dir = Number.isFinite(Number(b.dir)) ? Number(b.dir) : 0;
    const chan = CHANNELS.includes(Number(b.channel)) ? Number(b.channel) : null;
    stateRow(db, u.id);
    db.prepare(`UPDATE world_state SET pos_x=?,pos_y=?,pos_room=?,pos_dir=?,
        pos_channel=COALESCE(?,pos_channel),updated_at=? WHERE user_id=?`)
      .run(x, y, room, dir, chan, Date.now(), u.id);
    // Keep live presence in sync so a following /leave does not overwrite
    // the saved spot with the older presence coordinates.
    db.prepare('UPDATE world_presence SET x=?,y=?,room=?,dir=?,updated_at=? WHERE user_id=?')
      .run(x, y, room, dir, Date.now(), u.id);
    return { ok: true, position: { x, y, room, dir, channel: chan } };
  });

  // ------------------------------------------------------------------ chat
  app.post('/api/world/chat', async (req) => {
    const u = user(req);
    const b = body(req);
    const text = String(b.text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 240);
    if (!text) throw new ApiError(400, 'Сообщение пустое');
    const scope = ['local', 'room', 'casino'].includes(b.scope) ? b.scope : 'local';
    const p = db.prepare('SELECT * FROM world_presence WHERE user_id=? AND updated_at>?')
      .get(u.id, Date.now() - PRESENCE_TTL_MS) as any;
    if (!p) throw new ApiError(409, 'Сначала войдите в мир: POST /api/world/enter');
    const recent = db.prepare('SELECT COUNT(*) c FROM world_chat WHERE user_id=? AND created_at>?')
      .get(u.id, Date.now() - 10_000) as any;
    if (recent.c >= 5) throw new ApiError(429, 'Слишком быстро — подождите несколько секунд');
    const now = Date.now();
    db.prepare('DELETE FROM world_chat WHERE created_at<?').run(now - 3600_000);
    const info = db.prepare(
      'INSERT INTO world_chat(channel,user_id,scope,room,x,y,text,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(p.channel, u.id, scope, p.room, p.x, p.y, text, now);
    stateRow(db, u.id);
    db.prepare('UPDATE world_state SET chats=chats+1 WHERE user_id=?').run(u.id);
    const unlocked = checkWorldAchievements(db, u.id);
    return {
      ok: true, unlocked,
      message: { id: Number(info.lastInsertRowid), userId: u.id, nickname: u.nickname, gameId: u.game_id, scope, room: p.room, x: p.x, y: p.y, text, createdAt: now },
    };
  });

  app.get('/api/world/chat', async (req) => {
    const u = user(req);
    const q = req.query as any;
    const since = Math.max(0, Number(q.since) || 0);
    const p = db.prepare('SELECT * FROM world_presence WHERE user_id=?').get(u.id) as any;
    const channel = CHANNELS.includes(Number(q.channel)) ? Number(q.channel) : (p?.channel ?? 1);
    const myRoom = typeof q.room === 'string' ? q.room : (p?.room ?? '');
    const myX = Number.isFinite(Number(q.x)) ? Number(q.x) : (p?.x ?? -999);
    const myY = Number.isFinite(Number(q.y)) ? Number(q.y) : (p?.y ?? -999);
    // Scope filtering in SQL: casino = everyone, room = same room,
    // local = within LOCAL_CHAT_RADIUS tiles of the reader.
    const rows = db.prepare(`SELECT c.*, u.nickname, u.game_id FROM world_chat c
        JOIN users u ON u.id=c.user_id
      WHERE c.channel=? AND c.id>? AND (
        c.scope='casino'
        OR (c.scope='room' AND c.room=?)
        OR (c.scope='local' AND (c.x-?)*(c.x-?)+(c.y-?)*(c.y-?)<=?)
        OR c.user_id=?)
      ORDER BY c.id ASC LIMIT 100`)
      .all(channel, since, myRoom, myX, myX, myY, myY, LOCAL_CHAT_RADIUS ** 2, u.id) as any[];
    return {
      channel,
      messages: rows.map(r => ({
        id: r.id, userId: r.user_id, nickname: r.nickname, gameId: r.game_id,
        scope: r.scope, room: r.room, x: r.x, y: r.y, text: r.text, createdAt: r.created_at,
      })),
    };
  });

  // ------------------------------------------------------------------- NPC
  app.get('/api/world/npcs', async (req) => {
    user(req);
    return {
      npcs: NPCS.map(n => ({
        id: n.id, name: n.name, role: n.role, age: n.age, room: n.room,
        roomName: roomName(n.room), x: n.x, y: n.y, character: n.character,
        bio: n.bio, appearance: n.appearance, isNpc: true,
      })),
    };
  });

  app.post('/api/world/npc/talk', async (req) => {
    const u = user(req);
    const b = body(req);
    const npcDef = NPCS.find(n => n.id === b.npcId);
    if (!npcDef) throw new ApiError(404, 'Такого NPC нет в казино');
    const text = String(b.text ?? '').slice(0, 500);
    const mem = db.prepare('SELECT * FROM npc_memory WHERE user_id=? AND npc_id=?').get(u.id, npcDef.id) as any;
    const p = db.prepare('SELECT room FROM world_presence WHERE user_id=?').get(u.id) as any;
    const facts = safeJson(mem?.facts);
    const { reply, actions, topic } = npcReply(db, npcDef, text, {
      user: u, level: levelFromXp(u.xp), room: p?.room ?? npcDef.room,
      talks: mem?.talks ?? 0, lastTopic: mem?.last_topic ?? '', facts,
      vipAllowed: vipInfo(db, u).allowed,
    });
    if (topic === 'shop') facts.lastShopTopic = text.slice(0, 60);
    if (topic.startsWith('route_')) facts.lastRoomAsked = topic.slice(6);
    db.prepare(`INSERT INTO npc_memory(user_id,npc_id,talks,last_topic,facts,last_at) VALUES (?,?,1,?,?,?)
      ON CONFLICT(user_id,npc_id) DO UPDATE SET talks=talks+1, last_topic=excluded.last_topic,
        facts=excluded.facts, last_at=excluded.last_at`)
      .run(u.id, npcDef.id, topic, JSON.stringify(facts), Date.now());
    const now = Date.now();
    const userMsg = text
      ? db.prepare('INSERT INTO npc_messages(user_id,npc_id,role,text,created_at) VALUES (?,?,?, ?,?)')
          .run(u.id, npcDef.id, 'user', text, now)
      : null;
    const npcMsg = db.prepare('INSERT INTO npc_messages(user_id,npc_id,role,text,created_at) VALUES (?,?,?,?,?)')
      .run(u.id, npcDef.id, 'npc', reply, now);
    const unlocked = checkWorldAchievements(db, u.id);
    return {
      npc: { id: npcDef.id, name: npcDef.name, role: npcDef.role },
      reply, actions, topic, talks: (mem?.talks ?? 0) + 1, unlocked,
      messageId: Number(npcMsg.lastInsertRowid),
      userMessageId: userMsg ? Number(userMsg.lastInsertRowid) : null,
    };
  });

  /** Persistent per-NPC conversation history (survives restart, never
   *  mixes NPCs). Newest `limit` messages, returned oldest-first. */
  app.get('/api/world/npc/history', async (req) => {
    const u = user(req);
    const q = req.query as any;
    const npcDef = NPCS.find(n => n.id === q.npcId);
    if (!npcDef) throw new ApiError(404, 'Такого NPC нет в казино');
    const limit = clamp(Math.floor(Number(q.limit) || 50), 1, 200);
    const rows = db.prepare(`SELECT id,role,text,created_at FROM npc_messages
      WHERE user_id=? AND npc_id=? ORDER BY id DESC LIMIT ?`).all(u.id, npcDef.id, limit) as any[];
    const total = db.prepare('SELECT COUNT(*) c FROM npc_messages WHERE user_id=? AND npc_id=?')
      .get(u.id, npcDef.id) as any;
    return {
      npc: { id: npcDef.id, name: npcDef.name, role: npcDef.role },
      total: total.c,
      messages: rows.reverse().map(r => ({
        id: r.id, npcId: npcDef.id, role: r.role, text: r.text, createdAt: r.created_at,
      })),
    };
  });

  // ------------------------------------------------------------------- bar
  app.get('/api/world/drinks', async (req) => {
    const u = user(req);
    const counts = new Map((db.prepare('SELECT drink_id,count FROM world_drinks WHERE user_id=?')
      .all(u.id) as any[]).map(r => [r.drink_id, r.count]));
    return { drinks: DRINKS.map(d => ({ ...d, ordered: counts.get(d.id) ?? 0 })), wallet: wallet(db, u.id) };
  });

  app.post('/api/world/drink', async (req) => {
    const u = user(req);
    const b = body(req);
    const drink = DRINKS.find(d => d.id === b.drinkId);
    if (!drink) throw new ApiError(400, 'Такого напитка нет в меню');
    const buy = () => {
      // Cosmetic only: no odds, no bonuses. applyTx throws 400 when the
      // balance is short, so chips can never go negative here.
      if (drink.price > 0) applyTx(db, u.id, 'chips', -drink.price, 'world_drink', drink.id);
      db.prepare(`INSERT INTO world_drinks(user_id,drink_id,count) VALUES (?,?,1)
        ON CONFLICT(user_id,drink_id) DO UPDATE SET count=count+1`).run(u.id, drink.id);
      // Bartender remembers the last order for dialogue context.
      const mem = db.prepare("SELECT facts FROM npc_memory WHERE user_id=? AND npc_id='daniel_brooks'").get(u.id) as any;
      const facts = { ...safeJson(mem?.facts), lastDrink: drink.name };
      db.prepare(`INSERT INTO npc_memory(user_id,npc_id,talks,last_topic,facts,last_at) VALUES (?,'daniel_brooks',0,'drinks',?,?)
        ON CONFLICT(user_id,npc_id) DO UPDATE SET facts=excluded.facts`)
        .run(u.id, JSON.stringify(facts), Date.now());
      return {
        ok: true, drink, wallet: wallet(db, u.id),
        unlocked: checkWorldAchievements(db, u.id),
      };
    };
    const key = (req.headers['x-idempotency-key'] as string) || b.idempotencyKey;
    return key ? idempotent(db, u.id, String(key), buy) : buy();
  });

  // ------------------------------------------------------- tutorial / misc
  app.post('/api/world/tutorial-done', async (req) => {
    const u = user(req);
    stateRow(db, u.id);
    const upd = db.prepare('UPDATE world_state SET tutorial_done=1, updated_at=? WHERE user_id=? AND tutorial_done=0')
      .run(Date.now(), u.id);
    const alreadyDone = upd.changes === 0;
    if (!alreadyDone) {
      // One-time cosmetic reward: inventory item + title (only if the
      // player has no title yet — never overwrite their choice).
      db.prepare('INSERT OR IGNORE INTO inventory(user_id,item_id,acquired_at) VALUES (?,?,?)')
        .run(u.id, 'world_guest_grand_casino', Date.now());
      try {
        db.prepare("UPDATE settings SET title='Гость Grand Casino' WHERE user_id=? AND (title='' OR title IS NULL)").run(u.id);
      } catch { /* title column absent in standalone use */ }
    }
    return {
      ok: true, alreadyDone,
      reward: { itemId: 'world_guest_grand_casino', title: 'Гость Grand Casino' },
      unlocked: checkWorldAchievements(db, u.id),
    };
  });

  app.get('/api/world/vip', async (req) => vipInfo(db, user(req)));

  /** Client built a route on the map (achievement metric). */
  app.post('/api/world/route', async (req) => {
    const u = user(req);
    const room = body(req).room;
    if (!ROOM_IDS.includes(room)) throw new ApiError(400, 'Неизвестное помещение');
    stateRow(db, u.id);
    db.prepare('UPDATE world_state SET routes=routes+1 WHERE user_id=?').run(u.id);
    const target = WORLD_ROOMS.find(r => r.id === room)!;
    return { ok: true, target, unlocked: checkWorldAchievements(db, u.id) };
  });

  /** Small client-reported world events feeding achievements. */
  app.post('/api/world/event', async (req) => {
    const u = user(req);
    const type = body(req).type;
    const col = { spectate: 'spectated', friend_meet: 'friend_meets', shop: 'shop_visits' }[type as string];
    if (!col) throw new ApiError(400, 'Событие должно быть spectate, friend_meet или shop');
    stateRow(db, u.id);
    db.prepare(`UPDATE world_state SET ${col}=${col}+1 WHERE user_id=?`).run(u.id);
    if (type === 'shop') recordVisit(db, u.id, 'gallery');
    return { ok: true, unlocked: checkWorldAchievements(db, u.id) };
  });
}
