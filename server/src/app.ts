import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  openDb, getOrCreateUser, wallet, applyTx, idempotent, ApiError, today, dayOffset, dailyBonusState,
  questView, userStats, finishRound, notify, createRound, updateRoundState, checkAchievements, achievementMetrics, recordExternalRound, type DB, type UserRow,
} from './db.js';
import { CONFIG, levelFromXp, maxBetForLevel } from './config.js';
import { ITEMS, QUEST_POOL } from './catalog.js';
import { ACHIEVEMENTS_V2, LEVEL_REWARDS, WEEKLY_QUESTS, rewardForLevel } from './progression.js';
import {
  newShoe, handValue, isBlackjack, roulettePayout, SLOT_MACHINES, spinSlotsOnce,
  minesMultiplier, COIN_MULTIPLIER, PLINKO_TABLES, PLINKO_ROW_OPTIONS, rouletteBetNumbers, ROULETTE_MULTIPLIERS, ROULETTE_ORDER,
  dropPlinko, plinkoChances, plinkoVolatility, plinkoExactRtp, PLINKO_ALL_ROW_OPTIONS, randInt, rouletteBetsError, rouletteBetsTotal, type Card, type RouletteBet,
} from './games.js';
import { newServerSeed, hashSeed, minePositionsFromSeed, plinkoPathFromSeed } from './rng.js';
import { createTable, startHand, applyAction, botDecide, publicView, type PokerTable, type PokerAction } from './poker.js';
import { registerApp3 } from './app3.js';
import { KENO_TABLE, KENO_TABLES, KENO_DRAW, KENO_FIELD, KENO_MIN_PICKS, KENO_MAX_PICKS, kenoExactRtp, kenoWinChance, kenoProfitChance, SCRATCH_TICKETS } from './games2.js';
import { HALLS } from './config.js';
import { registerAdmin8, checkBanMute, isGameEnabled, getItemOverrides, recordServerError, isAdminUser } from './admin8.js';
import { registerDurak } from './durak-api.js';
import { newGame as newDurakGame } from './durak.js';
import { registerBilliard } from './billiard-api.js';
import { newGame as newBilliardGame } from './billiard.js';
import {
  registerRatings, applyRatedResult, checkNewAchievements, releaseActiveRated, rankOf,
  NEW_ACHIEVEMENTS, BILLIARD_ITEMS, type RatedGame,
} from './ratings.js';
import { randomBytes as randBytes9 } from 'node:crypto';
import { registerWorld, WORLD_ACHIEVEMENTS, worldMetrics } from './world.js';
import { registerSettings } from './settings.js';

// 9.0: billiard shop items merge into the shared catalog (cosmetic only).
const ALL_ITEMS = [...ITEMS, ...BILLIARD_ITEMS.filter(b => !ITEMS.some(i => i.id === b.id))];

// Static catalog/config payloads: built once per process, zero DB queries.
const SHOP_PAYLOAD = { items: ALL_ITEMS.filter(i => !i.id.startsWith('wheel_')) };
const KENO_RTP: Record<number, number> = {};
const KENO_WIN_CHANCE: Record<number, number> = {};
const KENO_PROFIT_CHANCE: Record<number, number> = {};
for (let picks = KENO_MIN_PICKS; picks <= KENO_MAX_PICKS; picks++) {
  KENO_RTP[picks] = Math.round(kenoExactRtp(picks) * 10000) / 10000;
  KENO_WIN_CHANCE[picks] = Math.round(kenoWinChance(picks) * 10000) / 10000;
  KENO_PROFIT_CHANCE[picks] = Math.round(kenoProfitChance(picks) * 10000) / 10000;
}
const PLINKO_CHANCES: Record<number, number[]> = {};
const PLINKO_VOLATILITY: Record<number, Record<string, number>> = {};
const PLINKO_RTP: Record<number, Record<string, number>> = {};
for (const rows of PLINKO_ALL_ROW_OPTIONS) {
  PLINKO_CHANCES[rows] = plinkoChances(rows).map(p => Math.round(p * 1e6) / 1e6);
  PLINKO_VOLATILITY[rows] = {};
  PLINKO_RTP[rows] = {};
  for (const risk of ['low', 'med', 'high']) {
    PLINKO_VOLATILITY[rows][risk] = Math.round(plinkoVolatility(PLINKO_TABLES[rows][risk]) * 10000) / 10000;
    PLINKO_RTP[rows][risk] = Math.round(plinkoExactRtp(PLINKO_TABLES[rows][risk]) * 10000) / 10000;
  }
}
const CONFIG_PAYLOAD = {
  games: CONFIG.games, limits: CONFIG.limits, dailyBonus: CONFIG.dailyBonus,
  slotMachines: SLOT_MACHINES, plinkoTables: PLINKO_TABLES, plinkoRows: PLINKO_ROW_OPTIONS,
  plinko: { rows: PLINKO_ROW_OPTIONS, legacyRows: [10, 14], tables: PLINKO_TABLES, chances: PLINKO_CHANCES, volatility: PLINKO_VOLATILITY, rtp: PLINKO_RTP },
  rouletteOrder: ROULETTE_ORDER, rouletteMultipliers: ROULETTE_MULTIPLIERS, coinMultiplier: COIN_MULTIPLIER,
  nicknameChangeCost: CONFIG.nicknameChangeCost, rescueChips: CONFIG.rescueChips, vipPass: CONFIG.vipPass,
  keno: {
    field: KENO_FIELD, draw: KENO_DRAW, minPicks: KENO_MIN_PICKS, maxPicks: KENO_MAX_PICKS,
    table: KENO_TABLE, tables: KENO_TABLES, rtp: KENO_RTP, winChance: KENO_WIN_CHANCE, profitChance: KENO_PROFIT_CHANCE,
  },
  halls: HALLS,
};

export interface AppOptions { dbPath?: string; botToken?: string; allowDevAuth?: boolean; requireInitData?: boolean; clientDist?: string; logger?: boolean }

declare module 'fastify' { interface FastifyRequest { user?: UserRow } }

export function validateInitData(initData: string, botToken: string): { id: string; name: string } | null {
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');
    const dcs = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(dcs).digest('hex');
    if (expected.length !== hash.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(hash))) return null;
    const authDate = Number(params.get('auth_date') ?? 0);
    if (Date.now() / 1000 - authDate > 86400) return null;
    const user = JSON.parse(params.get('user') ?? '{}');
    if (!user.id) return null;
    return { id: String(user.id), name: user.username || user.first_name || 'Игрок' };
  } catch { return null; }
}

// POST paths that start a new round, mapped to the admin game-flag name.
const GAME_START_PATHS: Record<string, string> = {
  '/api/games/blackjack/start': 'blackjack',
  '/api/games/roulette': 'roulette',
  '/api/games/slots': 'slots',
  '/api/games/dice': 'dice',
  '/api/games/coin': 'coin',
  '/api/games/plinko': 'plinko',
  '/api/games/mines/start': 'mines',
  '/api/games/poker/start': 'poker',
  '/api/games/hilo/start': 'hilo',
  '/api/games/keno': 'keno',
  '/api/scratch/buy': 'scratch',
  '/api/wheel/spin': 'wheel',
  '/api/rooms/poker/start': 'poker',
  '/api/rooms/roulette/bet': 'roulette',
  '/api/durak/create': 'durak',
  '/api/billiard/create': 'billiard',
  '/api/ranked/queue': 'ranked',
  '/api/world/enter': 'world',
};

export async function buildApp(opts: AppOptions = {}): Promise<{ app: FastifyInstance; db: DB }> {
  const db = openDb(opts.dbPath ?? process.env.DB_PATH ?? './data/lucky-chips.db');
  const botToken = opts.botToken ?? process.env.BOT_TOKEN ?? '';
  const allowDevAuth = opts.allowDevAuth ?? process.env.ALLOW_DEV_AUTH !== '0';
  const requireInitData = opts.requireInitData ?? process.env.REQUIRE_INITDATA === '1';
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, { origin: true });

  const rate = new Map<number, number[]>();
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) return reply.status(err.status).send({ error: err.message });
    app.log.error(err);
    recordServerError(db, String((err as Error)?.message ?? err), (err as Error)?.stack);
    return reply.status(500).send({ error: 'Внутренняя ошибка сервера' });
  });

  app.addHook('preHandler', async (req) => {
    if (!req.url.startsWith('/api/') || req.url === '/api/health') return;
    const initData = req.headers['x-init-data'] as string | undefined;
    let identity: { id: string; name: string } | null = null;
    if (initData && botToken) identity = validateInitData(initData, botToken);
    else if (initData && allowDevAuth) {
      // Dev only: no BOT_TOKEN configured, parse unverified (never in production: ALLOW_DEV_AUTH=0)
      try { const u = JSON.parse(new URLSearchParams(initData).get('user') ?? '{}'); if (u.id) identity = { id: String(u.id), name: u.username || u.first_name || 'Игрок' }; } catch { /* ignore */ }
    }
    if (!identity && allowDevAuth && !requireInitData) {
      identity = { id: `dev:${(req.headers['x-dev-user'] as string) || 'player1'}`, name: (req.headers['x-dev-name'] as string) || 'Гость' };
    }
    if (!identity) throw new ApiError(401, 'Не удалось подтвердить пользователя Telegram');
    req.user = getOrCreateUser(db, identity.id, identity.name);
    const now = Date.now();
    const hits = (rate.get(req.user.id) ?? []).filter(t => now - t < 60000);
    if (hits.length >= CONFIG.rateLimitPerMinute) throw new ApiError(429, 'Слишком много запросов, подождите минуту');
    hits.push(now); rate.set(req.user.id, hits);

    // 8.0 moderation + maintenance flags, enforced centrally so every
    // route (app.ts + app3.ts + admin8.ts) is covered. Only mutating
    // requests pay the extra query; GETs stay lean (presence polling and
    // /api/me are unaffected — mePayload reports banned/muted itself).
    // A banned player can still load the profile (client shows the ban),
    // read config, write to support and toggle settings/notifications;
    // games, chat, shop, economy, friends, rooms and tournaments are 403.
    // Admins keep access to /api/admin/* even if their account is banned.
    const path = req.url.split('?')[0];
    if (req.method === 'POST' && path !== '/api/presence') {
      const mod = checkBanMute(db, req.user.id);
      if (mod.banned) {
        const allowed = path.startsWith('/api/support') || path.startsWith('/api/notifications')
          || path === '/api/settings' || path === '/api/chat/clear-memory'
          || (path.startsWith('/api/admin/') && isAdminUser(db, req.user));
        if (!allowed)
          throw new ApiError(403, `Аккаунт заблокирован${mod.banReason ? ': ' + mod.banReason : ''}. Если это ошибка — напишите в поддержку.`);
      }
      if (mod.muted && path === '/api/chat')
        throw new ApiError(403, `Чат временно ограничен${mod.muteReason ? ': ' + mod.muteReason : ''}`);
      // Maintenance flags block STARTING a round; actions/cashout/leave
      // of an already-running round stay allowed so nobody loses a bet.
      const gameStart = GAME_START_PATHS[path];
      if (gameStart && !isGameEnabled(db, gameStart))
        throw new ApiError(503, 'Игра временно на обслуживании — попробуйте чуть позже');
    }
  });

  const body = (req: FastifyRequest) => (req.body ?? {}) as Record<string, any>;
  const idemKey = (req: FastifyRequest) => (req.headers['x-idempotency-key'] as string) || body(req).idempotencyKey as string | undefined;
  const settings = (userId: number) => db.prepare('SELECT * FROM settings WHERE user_id=?').get(userId) as any;

  function mePayload(user: UserRow) {
    // Hot path on Turso remote: every statement is a network round trip.
    // Budget: ~8 queries total (was 611 — achievementMetrics ran per
    // achievement). User+wallet+settings+bonus in ONE join, the four
    // per-user lists in ONE union, stats/metrics computed once and shared.
    const row = db.prepare(`SELECT u.*, u.language AS u_language,
        w.chips AS w_chips, w.pearls AS w_pearls,
        s.age_confirmed, s.music_volume, s.music_enabled, s.sfx_volume, s.ui_volume,
        s.muted, s.notifications, s.chat_enabled, s.daily_loss_limit, s.vip_until,
        s.favorites, s.recent_games, s.title, s.pinned_achievements, s.outfits,
        s.language AS s_language, s.bot_chat_enabled, s.hide_status, s.hide_feed,
        s.invite_policy, s.hall, s.start_mode, s.showcase_achievements, s.showcase_items, s.showcase_background, s.showcase_outfit, s.notification_prefs,
        b.last_claim_day AS bonus_last_claim_day, b.streak AS bonus_streak
      FROM users u
      LEFT JOIN wallets w ON w.user_id=u.id
      LEFT JOIN settings s ON s.user_id=u.id
      LEFT JOIN daily_bonus b ON b.user_id=u.id
      WHERE u.id=?`).get(user.id) as any;
    const fresh = row as UserRow;
    const w = { chips: row.w_chips ?? 0, pearls: row.w_pearls ?? 0 };
    const s = { ...row, language: row.s_language };
    const lists = db.prepare(`SELECT 'equipped' kind, slot AS k, item_id AS v FROM equipped WHERE user_id=?
      UNION ALL SELECT 'inventory', NULL, item_id FROM inventory WHERE user_id=?
      UNION ALL SELECT 'achievement', NULL, achievement_id FROM user_achievements WHERE user_id=?
      UNION ALL SELECT 'level', NULL, CAST(level AS TEXT) FROM level_rewards_claimed WHERE user_id=?`)
      .all(user.id, user.id, user.id, user.id) as any[];
    const equippedRows = lists.filter(r => r.kind === 'equipped');
    const inventory = lists.filter(r => r.kind === 'inventory').map(r => r.v);
    const unlocked = new Set(lists.filter(r => r.kind === 'achievement').map(r => r.v));
    const claimedLevels = new Set(lists.filter(r => r.kind === 'level').map(r => Number(r.v)));
    const level = levelFromXp(fresh.xp);
    const stats = userStats(db, user.id, {
      items: inventory.length, streak: row.bonus_streak ?? 0,
      xp: fresh.xp, maxMultiplier: fresh.max_multiplier,
    });
    const metrics = { ...achievementMetrics(db, user.id, stats), ...(() => { try { return worldMetrics(db, user.id); } catch { return {}; } })() };
    // 8.0: admin flag, moderation state and the referral link for the
    // profile/bot. +3 cheap queries, still far under the /api/me budget.
    const mod = checkBanMute(db, user.id);
    let referral: { code: string; link: string } | null = null;
    try {
      let row = db.prepare('SELECT code FROM referral_codes WHERE user_id=?').get(user.id) as any;
      if (!row) {
        const code = 'LC' + randomBytes(4).toString('hex').toUpperCase();
        db.prepare('INSERT OR IGNORE INTO referral_codes(user_id,code,created_at) VALUES (?,?,?)').run(user.id, code, Date.now());
        row = db.prepare('SELECT code FROM referral_codes WHERE user_id=?').get(user.id) as any;
      }
      if (row) referral = { code: row.code, link: `https://t.me/${process.env.BOT_USERNAME ?? 'meta_instaaa_bot'}?start=ref_${row.code}` };
    } catch { /* referral tables not created yet */ }
    let pinnedRank: any = null;
    try {
      const pg = (db.prepare('SELECT pinned_rank_game FROM settings WHERE user_id=?').get(user.id) as any)?.pinned_rank_game;
      if (pg) {
        const rr = db.prepare('SELECT rating FROM ratings WHERE user_id=? AND game=?').get(user.id, pg) as any;
        const rating = rr?.rating ?? 500;
        pinnedRank = { game: pg, rating, ...rankOf(rating) };
      }
    } catch { /* ratings tables not created yet */ }
    return {
      pinnedRank,
      isAdmin: isAdminUser(db, fresh),
      banned: mod.banned, banReason: mod.banned ? mod.banReason : null, bannedUntil: mod.bannedUntil,
      muted: mod.muted, mutedUntil: mod.mutedUntil,
      referral,
      user: { id: fresh.id, gameId: fresh.game_id, nickname: fresh.nickname, country: fresh.country, language: row.u_language, appearance: JSON.parse(fresh.appearance || '{}'), registered: !!fresh.registered, favoriteGame: fresh.favorite_game, xp: fresh.xp, level, createdAt: fresh.created_at, xpForNext: CONFIG.xp.levelXp(level + 1), xpForLevel: CONFIG.xp.levelXp(level), maxMultiplier: fresh.max_multiplier, clientSeed: fresh.client_seed },
      wallet: w,
      settings: { ageConfirmed: !!s.age_confirmed, musicVolume: s.music_volume, musicEnabled: !!s.music_enabled, sfxVolume: s.sfx_volume, uiVolume: s.ui_volume ?? 0.5, muted: !!s.muted, notifications: !!s.notifications, chatEnabled: s.chat_enabled === undefined ? true : !!s.chat_enabled, dailyLossLimit: s.daily_loss_limit, vipUntil: s.vip_until, favorites: JSON.parse(s.favorites || '[]'), recentGames: JSON.parse(s.recent_games || '[]'), title: s.title || '', pinnedAchievements: JSON.parse(s.pinned_achievements || '[]'), outfits: JSON.parse(s.outfits || '[]'), language: s.language || row.u_language || '', botChatEnabled: s.bot_chat_enabled === undefined ? true : !!s.bot_chat_enabled, hideStatus: !!s.hide_status, hideFeed: !!s.hide_feed, invitePolicy: s.invite_policy || 'friends', hall: s.hall || 'bronze', showcase: { achievements: JSON.parse(s.showcase_achievements || '[]'), items: JSON.parse(s.showcase_items || '[]'), background: s.showcase_background || '', outfit: s.showcase_outfit || '', title: s.title || '' }, notificationPrefs: JSON.parse(s.notification_prefs || '{}'), startMode: s.start_mode === 'world' ? 'world' : 'menu' },
      equipped: Object.fromEntries(equippedRows.map(r => [r.k, r.v])),
      inventory,
      // 6.1: once per calendar day (server UTC), consecutive-day streak,
      // reward cycles 1000→5000, cycle day 7 also pays pearls.
      dailyBonus: dailyBonusState(db, user.id, new Date(), { last_claim_day: row.bonus_last_claim_day, streak: row.bonus_streak ?? 0 }),
      rescue: { available: w.chips < CONFIG.limits.minBet && Date.now() - fresh.last_rescue_at > CONFIG.rescueCooldownHours * 3600000, amount: CONFIG.rescueChips },
      quests: questView(db, user.id),
      achievements: [...ACHIEVEMENTS_V2, ...NEW_ACHIEVEMENTS.filter(a => !ACHIEVEMENTS_V2.some(x => x.id === a.id)), ...WORLD_ACHIEVEMENTS.filter(a => !ACHIEVEMENTS_V2.some(x => x.id === a.id) && !NEW_ACHIEVEMENTS.some(x => x.id === a.id))]
        .map(a => ({ ...a, unlocked: unlocked.has(a.id), progress: Math.min(metrics[a.metric] ?? 0, a.target) })),
      levelRewards: LEVEL_REWARDS.map(r => ({ ...r, claimed: claimedLevels.has(r.level), available: level >= r.level && !claimedLevels.has(r.level) })),
      stats,
    };
  }

  function guardBet(user: UserRow, bet: unknown): number {
    const s = settings(user.id);
    if (!s.age_confirmed) throw new ApiError(403, 'Сначала подтвердите, что вам есть 18 лет');
    if (!Number.isInteger(bet) || (bet as number) < CONFIG.limits.minBet) throw new ApiError(400, `Минимальная ставка — ${CONFIG.limits.minBet} фишек`);
    const level = levelFromXp((db.prepare('SELECT xp FROM users WHERE id=?').get(user.id) as any).xp);
    if ((bet as number) > wallet(db, user.id).chips) throw new ApiError(400, 'Недостаточно фишек');
    const vipActive = s.vip_until > Date.now();
    if ((bet as number) > (vipActive ? CONFIG.limits.vipMaxBet : maxBetForLevel(level))) throw new ApiError(400, `Максимальная ставка на вашем уровне — ${maxBetForLevel(level)}`);
    if ((bet as number) > CONFIG.limits.highBet && level < CONFIG.limits.highBetLevel)
      throw new ApiError(403, `Ставки выше ${CONFIG.limits.highBet} открываются на ${CONFIG.limits.highBetLevel} уровне`);
    if (s.daily_loss_limit > 0) {
      const r = db.prepare(`SELECT COALESCE(SUM(bet-payout),0) net FROM game_rounds WHERE user_id=? AND status='finished' AND date(created_at/1000,'unixepoch')=?`).get(user.id, today()) as any;
      if (r.net >= s.daily_loss_limit) throw new ApiError(403, 'Достигнут ваш дневной лимит проигрыша');
    }
    return bet as number;
  }

  /** 5.0 roulette: NO table/hall/level limits — any positive integer total
   *  from 1 chip up to the balance. Age gate, balance and the player's own
   *  daily loss limit still apply. */
  function guardRouletteBet(user: UserRow, bet: unknown): number {
    const s = settings(user.id);
    if (!s.age_confirmed) throw new ApiError(403, 'Сначала подтвердите, что вам есть 18 лет');
    if (!Number.isSafeInteger(bet) || (bet as number) < 1)
      throw new ApiError(400, 'Ставка должна быть целым числом от 1 фишки');
    if ((bet as number) > wallet(db, user.id).chips) throw new ApiError(400, 'Недостаточно фишек');
    if (s.daily_loss_limit > 0) {
      const r = db.prepare(`SELECT COALESCE(SUM(bet-payout),0) net FROM game_rounds WHERE user_id=? AND status='finished' AND date(created_at/1000,'unixepoch')=?`).get(user.id, today()) as any;
      if (r.net >= s.daily_loss_limit) throw new ApiError(403, 'Достигнут ваш дневной лимит проигрыша');
    }
    return bet as number;
  }

  /** Instant game helper: debit, create round, settle — all in caller's idempotent tx. */
  function instantRound(user: UserRow, game: string, bet: number, outcome: { payout: number; state: any }) {
    applyTx(db, user.id, 'chips', -bet, 'bet', game);
    const roundId = createRound(db, user.id, game, bet, outcome.state);
    const fin = finishRound(db, roundId, outcome.payout, outcome.state);
    return { roundId, bet, payout: outcome.payout, net: outcome.payout - bet, ...fin, wallet: wallet(db, user.id), result: outcome.state };
  }

  app.get('/api/health', async () => ({ ok: true, service: 'lucky-chips' }));
  app.get('/api/config', async () => {
    let disabledGames: string[] = [];
    try {
      disabledGames = (db.prepare('SELECT game FROM game_flags WHERE enabled=0').all() as any[]).map(r => r.game);
    } catch { /* flags table not created yet */ }
    return { ...CONFIG_PAYLOAD, disabledGames };
  });
  app.get('/api/me', async (req) => mePayload(req.user!));

  // ---------- Economy ----------
  // 6.1: classic daily bonus — ONE claim per calendar day by server UTC
  // time (the 5.0 always-available bonus was an infinite farm; owner
  // reclassified it as a bug). Consecutive days build the streak and walk
  // the 1000→5000 cycle; cycle day 7 also pays pearls, the next day the
  // cycle restarts at day 1; missing a day resets the streak to day 1.
  // Double-claim is impossible even under races with different idempotency
  // keys: conditional UPDATE + UNIQUE(user_id, day) row, inside the
  // idempotent() transaction. Same key replays the stored response.
  app.post('/api/daily-bonus/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const day = today();
    const bonus = db.prepare('SELECT * FROM daily_bonus WHERE user_id=?').get(user.id) as any;
    const already = db.prepare('SELECT day FROM daily_bonus_claims WHERE user_id=? AND day=?').get(user.id, day);
    if (bonus.last_claim_day === day || already)
      throw new ApiError(409, 'Ежедневный бонус уже получен сегодня. Следующий — завтра.');
    const streak = bonus.last_claim_day === dayOffset(-1) ? bonus.streak + 1 : 1;
    const cycleDay = ((streak - 1) % 7) + 1; // 1..7 position in the reward cycle
    const reward = CONFIG.dailyBonus[cycleDay - 1];
    const pearls = cycleDay === 7 ? CONFIG.dailyBonusDay7Pearls : 0;
    const upd = db.prepare(`UPDATE daily_bonus SET last_claim_day=?, streak=?
      WHERE user_id=? AND (last_claim_day IS NULL OR last_claim_day<>?)`)
      .run(day, streak, user.id, day);
    if (upd.changes !== 1) throw new ApiError(409, 'Ежедневный бонус уже получен сегодня. Следующий — завтра.');
    db.prepare(`INSERT INTO daily_bonus_claims(user_id,day,cycle_day,reward,pearls,claimed_at)
      VALUES (?,?,?,?,?,?)`).run(user.id, day, cycleDay, reward, pearls, Date.now());
    applyTx(db, user.id, 'chips', reward, 'daily_bonus', `claim:${day}`);
    notify(db, user.id, 'reward', `+${reward} фишек · Ежедневный бонус`, `День ${cycleDay} серии`, { chips: reward, pearls, link: 'bonus' });
    if (pearls) applyTx(db, user.id, 'pearls', pearls, 'daily_bonus', `claim:${day}:cycle7`);
    checkAchievements(db, user.id);
    const state = dailyBonusState(db, user.id);
    return {
      reward, pearls, streak, cycleDay, claimedCycleDay: cycleDay,
      canClaim: false, nextCycleDay: state.nextCycleDay, nextReward: state.nextReward,
      nextPearls: state.nextPearls, lastClaimDay: day,
      nextClaimAt: state.nextClaimAt, nextClaimInSeconds: state.nextClaimInSeconds,
      wallet: wallet(db, user.id),
    };
  }));

  app.post('/api/rescue', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const fresh = db.prepare('SELECT * FROM users WHERE id=?').get(user.id) as UserRow;
    if (wallet(db, user.id).chips >= CONFIG.limits.minBet) throw new ApiError(409, 'Помощь доступна при балансе ниже минимальной ставки');
    if (Date.now() - fresh.last_rescue_at < CONFIG.rescueCooldownHours * 3600000) throw new ApiError(409, 'Помощь казино доступна раз в 6 часов');
    db.prepare('UPDATE users SET last_rescue_at=? WHERE id=?').run(Date.now(), user.id);
    applyTx(db, user.id, 'chips', CONFIG.rescueChips, 'rescue', 'casino_help');
    notify(db, user.id, 'reward', `+${CONFIG.rescueChips} фишек · Помощь казино`, 'Баланс был ниже минимальной ставки', { chips: CONFIG.rescueChips, link: 'bonus' });
    return { amount: CONFIG.rescueChips, wallet: wallet(db, user.id) };
  }));

  app.post('/api/vip/buy', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    applyTx(db, user.id, 'chips', -CONFIG.vipPass.costChips, 'vip_pass', `${CONFIG.vipPass.days}d`);
    const until = Math.max(Date.now(), settings(user.id).vip_until) + CONFIG.vipPass.days * 86400000;
    db.prepare('UPDATE settings SET vip_until=? WHERE user_id=?').run(until, user.id);
    return { vipUntil: until, cost: CONFIG.vipPass.costChips, wallet: wallet(db, user.id) };
  }));

  app.post('/api/quests/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const row = db.prepare('SELECT * FROM quests WHERE id=? AND user_id=?').get(body(req).questId, user.id) as any;
    if (!row) throw new ApiError(404, 'Квест не найден');
    if (row.claimed) throw new ApiError(409, 'Награда уже получена');
    if (row.progress < row.target) throw new ApiError(409, 'Квест ещё не выполнен');
    const def = [...QUEST_POOL, ...WEEKLY_QUESTS].find(q => q.id === row.quest_id);
    if (!def) throw new ApiError(404, 'Квест не найден');
    db.prepare('UPDATE quests SET claimed=1 WHERE id=?').run(row.id);
    if (def.rewardChips) applyTx(db, user.id, 'chips', def.rewardChips, 'quest', def.id);
    if (def.rewardPearls) applyTx(db, user.id, 'pearls', def.rewardPearls, 'quest', def.id);
    notify(db, user.id, 'reward', `+${def.rewardChips} фишек · Награда за квест`, def.name, { questId: def.id, chips: def.rewardChips, pearls: def.rewardPearls, link: 'quests' });
    return { rewardChips: def.rewardChips, rewardPearls: def.rewardPearls, wallet: wallet(db, user.id) };
  }));

  app.post('/api/levels/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const level = Number(body(req).level);
    const reward = rewardForLevel(level);
    if (!reward) throw new ApiError(404, 'Награда не найдена');
    const userLevel = levelFromXp((db.prepare('SELECT xp FROM users WHERE id=?').get(user.id) as any).xp);
    if (userLevel < level) throw new ApiError(403, `Нужен уровень ${level}`);
    const info = db.prepare('INSERT OR IGNORE INTO level_rewards_claimed VALUES (?,?,?)').run(user.id, level, Date.now());
    if (info.changes === 0) throw new ApiError(409, 'Награда уже получена');
    if (reward.chips) applyTx(db, user.id, 'chips', reward.chips, 'level_reward', `level:${level}`);
    if (reward.pearls) applyTx(db, user.id, 'pearls', reward.pearls, 'level_reward', `level:${level}`);
    if (reward.itemId) db.prepare('INSERT OR IGNORE INTO inventory VALUES (?,?,?)').run(user.id, reward.itemId, Date.now());
    notify(db, user.id, 'reward', `+${reward.chips ?? 0} фишек · Награда за уровень ${level}`, '', { chips: reward.chips ?? 0, pearls: reward.pearls ?? 0, level, link: 'path' });
    checkAchievements(db, user.id);
    return { reward, wallet: wallet(db, user.id) };
  }));
  app.post('/api/levels/claim-all', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const userLevel = levelFromXp((db.prepare('SELECT xp FROM users WHERE id=?').get(user.id) as any).xp);
    const claimed: number[] = [];
    for (const reward of LEVEL_REWARDS.filter(r => r.level <= userLevel)) {
      const info = db.prepare('INSERT OR IGNORE INTO level_rewards_claimed VALUES (?,?,?)').run(user.id, reward.level, Date.now());
      if (info.changes === 0) continue;
      if (reward.chips) applyTx(db, user.id, 'chips', reward.chips, 'level_reward', `level:${reward.level}`);
      if (reward.pearls) applyTx(db, user.id, 'pearls', reward.pearls, 'level_reward', `level:${reward.level}`);
      if (reward.itemId) db.prepare('INSERT OR IGNORE INTO inventory VALUES (?,?,?)').run(user.id, reward.itemId, Date.now());
      claimed.push(reward.level);
    }
    checkAchievements(db, user.id);
    return { claimed, wallet: wallet(db, user.id) };
  }));

  // ---------- Shop / profile ----------
  app.get('/api/shop', async () => {
    const overrides = getItemOverrides(db);
    if (!overrides.size) return SHOP_PAYLOAD;
    return {
      items: SHOP_PAYLOAD.items
        .filter(i => overrides.get(i.id)?.enabled !== false)
        .map(i => {
          const o = overrides.get(i.id);
          if (!o) return i;
          return {
            ...i,
            name: o.name ?? i.name, rarity: o.rarity ?? i.rarity,
            priceChips: o.priceChips ?? i.priceChips, pricePearls: o.pricePearls ?? i.pricePearls,
            levelReq: o.levelReq ?? i.levelReq,
          };
        }),
    };
  });
  app.post('/api/shop/buy', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const base = ALL_ITEMS.find(i => i.id === body(req).itemId);
    if (!base || base.id.startsWith('wheel_')) throw new ApiError(404, 'Предмет не найден');
    const o = getItemOverrides(db).get(base.id);
    if (o?.enabled === false) throw new ApiError(403, 'Предмет временно недоступен');
    const item = {
      ...base,
      priceChips: o?.priceChips ?? base.priceChips,
      pricePearls: o?.pricePearls ?? base.pricePearls,
      levelReq: o?.levelReq ?? base.levelReq,
    };
    const owned = db.prepare('SELECT 1 FROM inventory WHERE user_id=? AND item_id=?').get(user.id, item.id);
    if (owned) throw new ApiError(409, 'Предмет уже у вас есть');
    const level = levelFromXp((db.prepare('SELECT xp FROM users WHERE id=?').get(user.id) as any).xp);
    if (level < item.levelReq) throw new ApiError(403, `Нужен уровень ${item.levelReq}`);
    if (item.priceChips > 0) applyTx(db, user.id, 'chips', -item.priceChips, 'shop', item.id);
    if (item.pricePearls > 0) applyTx(db, user.id, 'pearls', -item.pricePearls, 'shop', item.id);
    db.prepare('INSERT INTO inventory VALUES (?,?,?)').run(user.id, item.id, Date.now());
    checkAchievements(db, user.id);
    return { itemId: item.id, wallet: wallet(db, user.id) };
  }));
  app.post('/api/shop/equip', async (req) => {
    const user = req.user!;
    const { itemId, slot } = body(req);
    if (!itemId) { db.prepare('DELETE FROM equipped WHERE user_id=? AND slot=?').run(user.id, slot); return { ok: true }; }
    const item = ALL_ITEMS.find(i => i.id === itemId);
    if (!item) throw new ApiError(404, 'Предмет не найден');
    if (getItemOverrides(db).get(item.id)?.enabled === false)
      throw new ApiError(403, 'Предмет временно недоступен');
    const owned = db.prepare('SELECT 1 FROM inventory WHERE user_id=? AND item_id=?').get(user.id, itemId);
    if (!owned) throw new ApiError(403, 'Сначала купите предмет');
    db.prepare('INSERT INTO equipped VALUES (?,?,?) ON CONFLICT(user_id,slot) DO UPDATE SET item_id=excluded.item_id').run(user.id, item.category, itemId);
    return { ok: true, slot: item.category, itemId };
  });
  app.post('/api/profile/nickname', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const nickname = String(body(req).nickname ?? '').trim();
    if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(nickname)) throw new ApiError(400, 'Ник: 2–24 символа, буквы, цифры, _ . -');
    if (db.prepare('SELECT id FROM users WHERE lower(nickname)=lower(?) AND id<>?').get(nickname, req.user!.id))
      throw new ApiError(409, 'Этот никнейм уже занят');
    applyTx(db, req.user!.id, 'chips', -CONFIG.nicknameChangeCost, 'nickname', null);
    db.prepare('UPDATE users SET nickname=? WHERE id=?').run(nickname, req.user!.id);
    return { nickname, wallet: wallet(db, req.user!.id) };
  }));
  app.post('/api/settings', async (req) => {
    const user = req.user!; const b = body(req);
    const s = settings(user.id);
    const clamp01 = (v: any, fallback: number) => v !== undefined ? Math.min(1, Math.max(0, Number(v))) : fallback;
    const jsonArr = (v: any, fallback: string) => Array.isArray(v) ? JSON.stringify(v.slice(0, 50)) : fallback;
    db.prepare(`UPDATE settings SET age_confirmed=?, music_volume=?, music_enabled=?, sfx_volume=?, ui_volume=?, muted=?, notifications=?, chat_enabled=?, pause_until=0, daily_loss_limit=?, favorites=?, recent_games=?, title=?, pinned_achievements=?, outfits=? WHERE user_id=?`)
      .run(
        // 6.0 audit: age confirmation is one-way — once confirmed on the
        // server it can never be reset via settings (no repeated 18+ gate).
        s.age_confirmed || b.ageConfirmed ? 1 : 0,
        clamp01(b.musicVolume, s.music_volume),
        b.musicEnabled !== undefined ? (b.musicEnabled ? 1 : 0) : (s.music_enabled ?? 0),
        clamp01(b.sfxVolume, s.sfx_volume),
        clamp01(b.uiVolume, s.ui_volume ?? 0.5),
        b.muted !== undefined ? (b.muted ? 1 : 0) : s.muted,
        b.notifications !== undefined ? (b.notifications ? 1 : 0) : s.notifications,
        b.chatEnabled !== undefined ? (b.chatEnabled ? 1 : 0) : (s.chat_enabled ?? 1),
        b.dailyLossLimit !== undefined ? Math.max(0, Math.floor(Number(b.dailyLossLimit)) || 0) : s.daily_loss_limit,
        jsonArr(b.favorites, s.favorites || '[]'),
        jsonArr(b.recentGames, s.recent_games || '[]'),
        typeof b.title === 'string' ? b.title.slice(0, 40) : (s.title || ''),
        jsonArr(b.pinnedAchievements, s.pinned_achievements || '[]'),
        jsonArr(b.outfits, s.outfits || '[]'),
        user.id);
    db.prepare(`UPDATE settings SET language=?, bot_chat_enabled=?, hide_status=?, hide_feed=?, invite_policy=?, hall=? WHERE user_id=?`)
      .run(
        ['ru','en','uk','de','es','fr','tr','kk','pl','pt'].includes(b.language) ? b.language : (s.language || ''),
        b.botChatEnabled !== undefined ? (b.botChatEnabled ? 1 : 0) : (s.bot_chat_enabled ?? 1),
        b.hideStatus !== undefined ? (b.hideStatus ? 1 : 0) : (s.hide_status ?? 0),
        b.hideFeed !== undefined ? (b.hideFeed ? 1 : 0) : (s.hide_feed ?? 0),
        ['all','friends','none'].includes(b.invitePolicy) ? b.invitePolicy : (s.invite_policy || 'friends'),
        HALLS.some(h => h.id === b.hall) ? b.hall : (s.hall || 'bronze'),
        user.id);
    if (b.startMode === 'world' || b.startMode === 'menu')
      db.prepare('UPDATE settings SET start_mode=? WHERE user_id=?').run(b.startMode, user.id);
    if (b.notificationPrefs && typeof b.notificationPrefs === 'object')
      db.prepare('UPDATE settings SET notification_prefs=? WHERE user_id=?')
        .run(JSON.stringify(Object.fromEntries(Object.entries(b.notificationPrefs).slice(0, 20).map(([k, v]) => [String(k).slice(0, 32), !!v]))), user.id);
    if (typeof b.clientSeed === 'string' && b.clientSeed.length >= 4 && b.clientSeed.length <= 64)
      db.prepare('UPDATE users SET client_seed=? WHERE id=?').run(b.clientSeed, user.id);
    return mePayload(user);
  });
  app.get('/api/leaderboard', async () => {
    const rows = db.prepare(`SELECT 'level' kind, nickname, xp, 0 m FROM (SELECT nickname, xp FROM users ORDER BY xp DESC LIMIT 20)
      UNION ALL SELECT 'mult', nickname, 0, max_multiplier FROM (SELECT nickname, max_multiplier FROM users WHERE max_multiplier>0 ORDER BY max_multiplier DESC LIMIT 20)`).all() as any[];
    return {
      byLevel: rows.filter(r => r.kind === 'level').map(r => ({ nickname: r.nickname, level: levelFromXp(r.xp), xp: r.xp })),
      byMultiplier: rows.filter(r => r.kind === 'mult').map(r => ({ nickname: r.nickname, maxMultiplier: Math.round(r.m * 100) / 100 })),
    };
  });

  // ---------- 8.0: stats / history / operations / notifications / showcase / outfits ----------
  const pageOf = (req: FastifyRequest) => Math.max(1, Math.min(10000, Number((req.query as any).page) || 1));
  app.get('/api/stats', async (req) => {
    const user = req.user!;
    const period = ['today','week','month','all'].includes((req.query as any).period) ? (req.query as any).period : 'all';
    const since = period === 'today' ? Date.parse(today() + 'T00:00:00Z')
      : period === 'week' ? Date.now() - 7 * 86400000
      : period === 'month' ? Date.now() - 30 * 86400000 : 0;
    const perGameRows = db.prepare(`SELECT game, COUNT(*) rounds,
      SUM(CASE WHEN payout>bet THEN 1 ELSE 0 END) wins, SUM(CASE WHEN payout<=bet THEN 1 ELSE 0 END) losses,
      COALESCE(SUM(bet),0) wagered, COALESCE(SUM(payout),0) returned,
      COALESCE(MAX(payout-bet),0) biggestWin, COALESCE(MAX(multiplier),0) maxMultiplier
      FROM game_rounds WHERE user_id=? AND status='finished' AND created_at>=? GROUP BY game ORDER BY rounds DESC`)
      .all(user.id, since) as any[];
    const agg = perGameRows.reduce((a, r) => ({
      rounds: a.rounds + r.rounds, wins: a.wins + (r.wins ?? 0), losses: a.losses + (r.losses ?? 0),
      wagered: a.wagered + r.wagered, returned: a.returned + r.returned,
      biggestWin: Math.max(a.biggestWin, r.biggestWin ?? 0), maxMultiplier: Math.max(a.maxMultiplier, r.maxMultiplier ?? 0),
    }), { rounds: 0, wins: 0, losses: 0, wagered: 0, returned: 0, biggestWin: 0, maxMultiplier: 0 });
    const extra = db.prepare(`SELECT
      (SELECT COALESCE(SUM(active_seconds),0) FROM activity WHERE user_id=?) active_seconds,
      (SELECT COUNT(*) FROM tournament_entries WHERE user_id=? AND claimed=1) tournaments,
      (SELECT COUNT(*) FROM user_achievements WHERE user_id=?) achievements,
      (SELECT COUNT(*) FROM inventory WHERE user_id=?) items,
      (SELECT COUNT(*) FROM friends WHERE (user_id=? OR friend_id=user_id) AND status='accepted') friends`)
      .get(user.id, user.id, user.id, user.id, user.id) as any;
    const perGame: Record<string, any> = {};
    for (const r of perGameRows) perGame[r.game] = {
      rounds: r.rounds, wins: r.wins ?? 0, losses: r.losses ?? 0,
      winRate: r.rounds ? Math.round(((r.wins ?? 0) / r.rounds) * 1000) / 10 : 0,
      wagered: r.wagered, returned: r.returned, net: r.returned - r.wagered,
      biggestWin: r.biggestWin ?? 0, maxMultiplier: Math.round((r.maxMultiplier ?? 0) * 100) / 100,
    };
    return {
      period, ...agg, net: agg.returned - agg.wagered,
      winRate: agg.rounds ? Math.round((agg.wins / agg.rounds) * 1000) / 10 : 0,
      maxMultiplier: Math.round(agg.maxMultiplier * 100) / 100,
      favoriteGame: perGameRows[0]?.game ?? null,
      timeInAppSeconds: extra.active_seconds ?? 0,
      tournamentsCompleted: extra.tournaments, achievements: extra.achievements,
      items: extra.items, friends: extra.friends, perGame,
    };
  });
  app.get('/api/history', async (req) => {
    const q = req.query as any;
    const page = pageOf(req); const limit = 20;
    const where = ['user_id=?', "status='finished'"]; const args: any[] = [req.user!.id];
    if (typeof q.game === 'string' && q.game) { where.push('game=?'); args.push(q.game.slice(0, 24)); }
    if (Number(q.from) > 0) { where.push('created_at>=?'); args.push(Number(q.from)); }
    if (Number(q.to) > 0) { where.push('created_at<=?'); args.push(Number(q.to)); }
    if (Number(q.minBet) > 0) { where.push('bet>=?'); args.push(Number(q.minBet)); }
    if (q.result === 'win') where.push('payout>bet');
    if (q.result === 'loss') where.push('payout<=bet');
    if (Number(q.minMult) > 0) { where.push('multiplier>=?'); args.push(Number(q.minMult)); }
    const total = (db.prepare(`SELECT COUNT(*) c FROM game_rounds WHERE ${where.join(' AND ')}`).get(...args) as any).c;
    const rows = db.prepare(`SELECT id,game,bet,payout,multiplier,state,server_seed_hash,client_seed,nonce,balance_before,balance_after,created_at,finished_at
      FROM game_rounds WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...args, limit, (page - 1) * limit) as any[];
    return {
      page, limit, total, pages: Math.max(1, Math.ceil(total / limit)),
      rounds: rows.map(r => {
        let state: any = {}; try { state = JSON.parse(r.state || '{}'); } catch { /* legacy */ }
        const fair = r.server_seed_hash || state.serverSeedHash
          ? { serverSeedHash: r.server_seed_hash ?? state.serverSeedHash, serverSeed: state.serverSeed ?? null, clientSeed: r.client_seed ?? state.clientSeed ?? null, nonce: r.nonce ?? state.nonce ?? null }
          : null;
        return {
          id: r.id, game: r.game, bet: r.bet, payout: r.payout, net: r.payout - r.bet,
          multiplier: Math.round(r.multiplier * 100) / 100,
          balanceBefore: r.balance_before ?? null, balanceAfter: r.balance_after ?? null,
          createdAt: r.created_at, finishedAt: r.finished_at,
          result: state.spin !== undefined ? { spin: state.spin } : state.roll !== undefined ? { roll: state.roll }
            : state.result !== undefined ? { result: state.result } : state.cell !== undefined ? { cell: state.cell, multiplier: state.multiplier }
            : state.matches !== undefined ? { matches: state.matches, drawn: state.drawn } : null,
          provablyFair: fair,
        };
      }),
    };
  });
  app.get('/api/operations', async (req) => {
    const q = req.query as any; const page = pageOf(req); const limit = 20;
    const where = ['user_id=?']; const args: any[] = [req.user!.id];
    if (typeof q.type === 'string' && q.type) { where.push('type=?'); args.push(q.type.slice(0, 40)); }
    if (['chips','pearls'].includes(q.currency)) { where.push('currency=?'); args.push(q.currency); }
    const total = (db.prepare(`SELECT COUNT(*) c FROM transactions WHERE ${where.join(' AND ')}`).get(...args) as any).c;
    const rows = db.prepare(`SELECT id,currency,amount,balance_after,type,ref,created_at FROM transactions
      WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit) as any[];
    return {
      page, limit, total, pages: Math.max(1, Math.ceil(total / limit)), wallet: wallet(db, req.user!.id),
      operations: rows.map(r => {
        const ref = String(r.ref ?? '');
        const m = ref.match(/^([a-z0-9_-]+)[:#](\d+)$/i) || ref.match(/^(?:round|session|room|durak|billiard)[:#](\d+)$/i);
        const SOURCE: Record<string,string> = { rescue:'Помощь казино', daily_bonus:'Ежедневный бонус', quest:'Награда за квест', level_reward:'Награда за уровень', achievement:'Достижение', bet:'Ставка', payout:'Выигрыш', start_bonus:'Стартовый бонус', shop:'Магазин', wheel:'Колесо фортуны', wheel_compensation:'Компенсация колеса', tournament_prize:'Приз турнира', tournament_entry:'Взнос в турнир', referral:'Реферальная награда', referral_bonus:'Реферальная награда', promocode:'Промокод', admin_grant:'Компенсация администрации', scratch_buy:'Покупка скретч-билета', scratch_payout:'Выигрыш скретч-билета', poker_buyin:'Бай-ин покера', poker_rebuy:'Докупка покера', poker_cashout:'Возврат стека покера', poker_room_buyin:'Бай-ин онлайн-покера', poker_room_cashout:'Возврат стека онлайн-покера', durak_bet:'Ставка в дураке', durak_win:'Выигрыш в дураке', durak_refund:'Возврат ставки дурака', billiard_bet:'Ставка в бильярде', billiard_payout:'Выигрыш в бильярде', billiard_refund:'Возврат ставки бильярда', world_drink:'Напиток в баре', vip_pass:'VIP-пропуск', nickname:'Смена никнейма', collection_bonus:'Бонус коллекции', crash_removed_refund:'Возврат за удалённую игру' };
        return { id: r.id, currency: r.currency, amount: r.amount, balanceBefore: r.balance_after - r.amount, balanceAfter: r.balance_after,
          type: r.type, ref: r.ref, game: m && !/^(round|session|room)$/.test(m[1]) ? m[1] : (r.type === 'bet' ? ref : null),
          roundId: m ? Number(m[m.length - 1]) : null, source: SOURCE[r.type] ?? r.type, createdAt: r.created_at };
      }),
    };
  });
  app.get('/api/notifications', async (req) => {
    const page = pageOf(req); const limit = 30;
    const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT ? OFFSET ?')
      .all(req.user!.id, limit, (page - 1) * limit) as any[];
    const unread = (db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read_at IS NULL').get(req.user!.id) as any).c;
    const s = settings(req.user!.id);
    return {
      page, limit, unread,
      prefs: { enabled: !!s.notifications, categories: JSON.parse(s.notification_prefs || '{}') },
      notifications: rows.map(r => ({ id: r.id, type: r.type, title: r.title, body: r.body, data: JSON.parse(r.data || '{}'), read: !!r.read_at, createdAt: r.created_at })),
    };
  });
  app.post('/api/notifications/read', async (req) => {
    const id = Number(body(req).id);
    if (!Number.isInteger(id)) throw new ApiError(400, 'Нужен id уведомления');
    db.prepare('UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL').run(Date.now(), id, req.user!.id);
    return { ok: true };
  });
  app.post('/api/notifications/read-all', async (req) => {
    db.prepare('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').run(Date.now(), req.user!.id);
    return { ok: true };
  });
  app.delete('/api/notifications/:id', async (req) => {
    db.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').run(Number((req.params as any).id), req.user!.id);
    return { ok: true };
  });
  app.put('/api/profile/showcase', async (req) => {
    const user = req.user!; const b = body(req);
    const ach = Array.isArray(b.achievements) ? [...new Set(b.achievements.map(String))].slice(0, 3) : [];
    const items = Array.isArray(b.items) ? [...new Set(b.items.map(String))].slice(0, 3) : [];
    if (ach.length) {
      const owned = new Set((db.prepare(`SELECT achievement_id FROM user_achievements WHERE user_id=? AND achievement_id IN (${ach.map(() => '?').join(',')})`).all(user.id, ...ach) as any[]).map(r => r.achievement_id));
      if (ach.some(a => !owned.has(a))) throw new ApiError(403, 'На витрину можно ставить только открытые достижения');
    }
    const ownedItems = items.length
      ? new Set((db.prepare(`SELECT item_id FROM inventory WHERE user_id=? AND item_id IN (${items.map(() => '?').join(',')})`).all(user.id, ...items) as any[]).map(r => r.item_id))
      : new Set<string>();
    if (items.some(i => !ownedItems.has(i))) throw new ApiError(403, 'На витрину можно ставить только свои предметы');
    const background = typeof b.background === 'string' ? b.background.slice(0, 64) : '';
    if (background && !ownedItems.has(background) &&
        !db.prepare('SELECT 1 FROM inventory WHERE user_id=? AND item_id=?').get(user.id, background))
      throw new ApiError(403, 'Фон профиля должен быть вашим предметом');
    const outfit = typeof b.outfit === 'string' ? b.outfit.slice(0, 64) : '';
    const title = typeof b.title === 'string' ? b.title.slice(0, 40) : undefined;
    db.prepare('UPDATE settings SET showcase_achievements=?, showcase_items=?, showcase_background=?, showcase_outfit=? WHERE user_id=?')
      .run(JSON.stringify(ach), JSON.stringify(items), background, outfit, user.id);
    if (title !== undefined) db.prepare('UPDATE settings SET title=? WHERE user_id=?').run(title, user.id);
    return { showcase: { achievements: ach, items, background, outfit, title: title ?? settings(user.id).title ?? '' } };
  });
  // Named outfit presets stored in settings.outfits JSON [{id,name,equipped}];
  // applying validates ownership of every item (preview stays client-only).
  const OUTFIT_PRESETS = ['Повседневный','Деловой','Спортивный','VIP','Турнирный'];
  app.get('/api/outfits', async (req) => {
    const s = settings(req.user!.id);
    let outfits: any[] = []; try { outfits = JSON.parse(s.outfits || '[]'); } catch { outfits = []; }
    return { presets: OUTFIT_PRESETS, outfits };
  });
  app.post('/api/outfits/save', async (req) => {
    const user = req.user!; const b = body(req);
    const name = String(b.name ?? '').trim().slice(0, 32);
    if (!name) throw new ApiError(400, 'Нужно название образа');
    const equipped = (db.prepare('SELECT slot,item_id FROM equipped WHERE user_id=?').all(user.id) as any[]);
    const s = settings(user.id);
    let outfits: any[] = []; try { outfits = JSON.parse(s.outfits || '[]'); } catch { outfits = []; }
    const entry = { id: `outfit_${Date.now()}`, name, equipped: Object.fromEntries(equipped.map(r => [r.slot, r.item_id])) };
    outfits = [...outfits.filter(o => o.name !== name), entry].slice(-10);
    db.prepare('UPDATE settings SET outfits=? WHERE user_id=?').run(JSON.stringify(outfits), user.id);
    return { outfit: entry, outfits };
  });
  app.post('/api/outfits/apply', async (req) => {
    const user = req.user!; const b = body(req);
    const s = settings(user.id);
    let outfits: any[] = []; try { outfits = JSON.parse(s.outfits || '[]'); } catch { outfits = []; }
    const outfit = outfits.find(o => o.id === b.outfitId || o.name === b.name);
    const wanted: Record<string, string> = outfit?.equipped ?? (b.equipped && typeof b.equipped === 'object' ? b.equipped : null);
    if (!wanted) throw new ApiError(404, 'Образ не найден');
    const entries = Object.entries(wanted).slice(0, 20);
    for (const [, itemId] of entries) {
      if (!ITEMS.some(i => i.id === itemId)) throw new ApiError(400, `Предмет ${itemId} не существует`);
      if (!db.prepare('SELECT 1 FROM inventory WHERE user_id=? AND item_id=?').get(user.id, itemId))
        throw new ApiError(403, 'Нельзя надеть предмет, которым вы не владеете');
    }
    db.transaction(() => {
      db.prepare('DELETE FROM equipped WHERE user_id=?').run(user.id);
      for (const [slot, itemId] of entries)
        db.prepare('INSERT INTO equipped VALUES (?,?,?)').run(user.id, slot, itemId);
    })();
    return { ok: true, equipped: Object.fromEntries(entries) };
  });

  app.post('/api/fair/verify', async (req) => {
    const { game, serverSeed, clientSeed, nonce, mines, rows } = body(req);
    if (!serverSeed || !clientSeed || nonce === undefined) throw new ApiError(400, 'Нужны serverSeed, clientSeed и nonce');
    const hash = hashSeed(String(serverSeed));
    if (game === 'mines') return { hash, minePositions: minePositionsFromSeed(String(serverSeed), String(clientSeed), Number(nonce), Math.min(24, Math.max(1, Number(mines) || 3))) };
    if (game === 'plinko') {
      const r = [8, 10, 12, 14, 16].includes(Number(rows)) ? Number(rows) : 12;
      const path = plinkoPathFromSeed(String(serverSeed), String(clientSeed), Number(nonce), r);
      return { hash, path, cell: path.reduce((a, b) => a + b, 0) };
    }
    throw new ApiError(400, 'Проверка доступна для мин и плинко');
  });

  // ---------- Blackjack ----------
  interface BjHand { cards: Card[]; bet: number; done: boolean; doubled: boolean; fromSplit: boolean }
  interface BjState { shoe: Card[]; dealer: Card[]; hands: BjHand[]; active: number; splitUsed: boolean; finished: boolean }
  const bjView = (roundId: number, st: BjState, extra: any = {}) => ({
    roundId, game: 'blackjack', finished: st.finished, activeHand: st.active, splitUsed: st.splitUsed,
    dealer: st.finished ? st.dealer : [st.dealer[0], { rank: '?', suit: '?' }],
    dealerTotal: st.finished ? handValue(st.dealer).total : cardValueSafe(st.dealer[0]),
    hands: st.hands.map(h => ({ cards: h.cards, bet: h.bet, total: handValue(h.cards).total, soft: handValue(h.cards).soft, done: h.done, blackjack: isBlackjack(h.cards) && !h.fromSplit })),
    canSplit: !st.finished && !st.splitUsed && st.hands[st.active]?.cards.length === 2 &&
      cardValueSafe(st.hands[st.active].cards[0]) === cardValueSafe(st.hands[st.active].cards[1]),
    canDouble: !st.finished && st.hands[st.active]?.cards.length === 2,
    ...extra,
  });
  function cardValueSafe(c: Card) { return c.rank === 'A' ? 11 : ['K','Q','J'].includes(c.rank) ? 10 : parseInt(c.rank, 10) || 0; }

  function bjSettle(user: UserRow, roundId: number, st: BjState) {
    st.finished = true;
    const anyAlive = st.hands.some(h => handValue(h.cards).total <= 21);
    while (anyAlive && handValue(st.dealer).total < 17) st.dealer.push(st.shoe.pop()!);
    const dealerTotal = handValue(st.dealer).total;
    const dealerBj = isBlackjack(st.dealer);
    let payout = 0;
    const handResults = st.hands.map(h => {
      const total = handValue(h.cards).total;
      let p = 0; let outcome = 'lose';
      if (total > 21) { p = 0; outcome = 'bust'; }
      else if (isBlackjack(h.cards) && !h.fromSplit) {
        if (dealerBj) { p = h.bet; outcome = 'push'; } else { p = Math.floor(h.bet * 2.5); outcome = 'blackjack'; }
      } else if (dealerBj) { p = 0; outcome = 'lose'; }
      else if (dealerTotal > 21 || total > dealerTotal) { p = h.bet * 2; outcome = 'win'; }
      else if (total === dealerTotal) { p = h.bet; outcome = 'push'; }
      payout += p;
      return { outcome, payout: p };
    });
    const totalBet = st.hands.reduce((a, h) => a + h.bet, 0);
    const fin = finishRound(db, roundId, payout, { ...st, shoe: [], handResults });
    return bjView(roundId, st, { payout, bet: totalBet, net: payout - totalBet, handResults, wallet: wallet(db, user.id), ...fin });
  }
  function bjAdvance(user: UserRow, roundId: number, st: BjState) {
    while (st.active < st.hands.length) {
      const h = st.hands[st.active];
      const total = handValue(h.cards).total;
      if (h.done || total >= 21) { h.done = true; st.active++; continue; }
      break;
    }
    if (st.active >= st.hands.length) return bjSettle(user, roundId, st);
    updateRoundState(db, roundId, st, st.hands.reduce((a, h) => a + h.bet, 0));
    return bjView(roundId, st, { wallet: wallet(db, user.id) });
  }

  app.post('/api/games/blackjack/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bet = guardBet(user, body(req).bet);
    applyTx(db, user.id, 'chips', -bet, 'bet', 'blackjack');
    const shoe = newShoe(CONFIG.games.blackjack.decks);
    const st: BjState = {
      shoe, dealer: [shoe.pop()!, shoe.pop()!],
      hands: [{ cards: [shoe.pop()!, shoe.pop()!], bet, done: false, doubled: false, fromSplit: false }],
      active: 0, splitUsed: false, finished: false,
    };
    // deal order above is dealer,player interleaved enough for a fresh shoe
    const roundId = createRound(db, user.id, 'blackjack', bet, st);
    if (isBlackjack(st.hands[0].cards) || isBlackjack(st.dealer)) return bjSettle(user, roundId, st);
    return bjView(roundId, st, { wallet: wallet(db, user.id) });
  }));

  app.post('/api/games/blackjack/action', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const { roundId, action } = body(req);
    const round = db.prepare('SELECT * FROM game_rounds WHERE id=? AND user_id=? AND game=?').get(roundId, user.id, 'blackjack') as any;
    if (!round || round.status !== 'active') throw new ApiError(409, 'Раунд не активен');
    const st = JSON.parse(round.state) as BjState;
    const hand = st.hands[st.active];
    if (!hand) throw new ApiError(409, 'Нет активной руки');
    if (action === 'hit') hand.cards.push(st.shoe.pop()!);
    else if (action === 'stand') hand.done = true;
    else if (action === 'double') {
      if (hand.cards.length !== 2) throw new ApiError(400, 'Удвоение только на первых двух картах');
      applyTx(db, user.id, 'chips', -hand.bet, 'bet', 'blackjack:double');
      hand.bet *= 2; hand.doubled = true;
      hand.cards.push(st.shoe.pop()!);
      hand.done = true;
    } else if (action === 'split') {
      if (st.splitUsed || hand.cards.length !== 2 || cardValueSafe(hand.cards[0]) !== cardValueSafe(hand.cards[1]))
        throw new ApiError(400, 'Сплит недоступен');
      applyTx(db, user.id, 'chips', -hand.bet, 'bet', 'blackjack:split');
      st.splitUsed = true;
      const [c1, c2] = hand.cards;
      const isAces = c1.rank === 'A';
      st.hands = [
        { cards: [c1, st.shoe.pop()!], bet: hand.bet, done: isAces, doubled: false, fromSplit: true },
        { cards: [c2, st.shoe.pop()!], bet: hand.bet, done: isAces, doubled: false, fromSplit: true },
      ];
      st.active = 0;
    } else throw new ApiError(400, 'Неизвестное действие');
    return bjAdvance(user, roundId, st);
  }));

  // ---------- Instant games ----------
  app.post('/api/games/roulette', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bets = body(req).bets as RouletteBet[];
    const err = rouletteBetsError(bets);
    if (err) throw new ApiError(400, err);
    const total = guardRouletteBet(user, rouletteBetsTotal(bets)); // 5.0: 1..balance, no table limits
    const spin = randInt(37);
    const payout = roulettePayout(bets, spin);
    const history = (db.prepare(`SELECT state FROM game_rounds WHERE user_id=? AND game='roulette' AND status='finished' ORDER BY id DESC LIMIT 29`).all(user.id) as any[])
      .map(r => JSON.parse(r.state).spin);
    return instantRound(user, 'roulette', total, { payout, state: { spin, bets, history: [spin, ...history] } });
  }));

  app.post('/api/games/slots', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bet = guardBet(user, body(req).bet);
    if (body(req).machineId === 'emerald') throw new ApiError(410, 'Автомат «Лунный свет» удалён из игры');
    const machine = SLOT_MACHINES.find(m => m.id === body(req).machineId);
    if (!machine) throw new ApiError(400, 'Автомат не найден');
    const spin = spinSlotsOnce(machine);
    let totalMult = spin.multiplier;
    const freeSpins: any[] = [];
    if (spin.scatters >= 3) {
      for (let i = 0; i < machine.freeSpins; i++) {
        const fs = spinSlotsOnce(machine);
        // no retrigger: scatter pays stay, but they don't extend the bonus
        freeSpins.push(fs);
        totalMult += fs.multiplier;
      }
    }
    const payout = Math.floor(bet * totalMult);
    return instantRound(user, 'slots', bet, { payout, state: { machineId: machine.id, spin, freeSpins, totalMultiplier: Math.round(totalMult * 100) / 100 } });
  }));

  app.post('/api/games/dice', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bet = guardBet(user, body(req).bet);
    const betType = body(req).betType;
    const value = body(req).value;
    const roll = randInt(6) + 1;
    let win = false; let multiplier = 0;
    if (betType === 'exact') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 6) throw new ApiError(400, 'Число от 1 до 6');
      win = roll === n; multiplier = 5.7;
    } else if (betType === 'parity') {
      if (!['even', 'odd'].includes(value)) throw new ApiError(400, 'value: even или odd');
      win = (value === 'even') === (roll % 2 === 0); multiplier = 1.94;
    } else if (betType === 'range') {
      if (!['low', 'high'].includes(value)) throw new ApiError(400, 'value: low или high');
      win = value === 'low' ? roll <= 3 : roll >= 4; multiplier = 1.94;
    } else throw new ApiError(400, 'Тип ставки: exact, parity или range');
    const payout = win ? Math.floor(bet * multiplier) : 0;
    return instantRound(user, 'dice', bet, { payout, state: { roll, betType, value, multiplier, win } });
  }));

  app.post('/api/games/coin', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bet = guardBet(user, body(req).bet);
    if (!['heads', 'tails'].includes(body(req).side)) throw new ApiError(400, 'side: heads или tails');
    const side = body(req).side as 'heads' | 'tails';
    const result = randInt(2) === 0 ? 'heads' : 'tails';
    const payout = result === side ? Math.floor(bet * COIN_MULTIPLIER) : 0;
    return instantRound(user, 'coin', bet, { payout, state: { side, result, multiplier: COIN_MULTIPLIER, win: result === side } });
  }));

  app.post('/api/games/plinko', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bet = guardBet(user, body(req).bet);
    if (body(req).risk !== undefined && !['low','med','high'].includes(body(req).risk)) throw new ApiError(400, 'risk: low, med или high');
    const risk = (body(req).risk ?? 'med') as 'low' | 'med' | 'high';
    if (body(req).rows !== undefined && !(PLINKO_ALL_ROW_OPTIONS as readonly number[]).includes(body(req).rows)) throw new ApiError(400, 'rows: 8, 12 или 16');
    const rows = (body(req).rows ?? 12) as number;
    // Provably fair (mines pattern): path is derived from a fresh server
    // seed committed by hash; seed is revealed in the response and anyone
    // can recompute the path via POST /api/fair/verify {game:'plinko'}.
    const fresh = db.prepare('SELECT * FROM users WHERE id=?').get(user.id) as UserRow;
    const nonce = fresh.nonce + 1;
    db.prepare('UPDATE users SET nonce=? WHERE id=?').run(nonce, user.id);
    const serverSeed = newServerSeed();
    const path = plinkoPathFromSeed(serverSeed, fresh.client_seed, nonce, rows);
    const cell = path.reduce((a, b) => a + b, 0);
    const multiplier = PLINKO_TABLES[rows][risk][cell];
    const payout = Math.floor(bet * multiplier);
    return instantRound(user, 'plinko', bet, {
      payout,
      state: {
        risk, rows, path, cell, bin: cell, multiplier,
        serverSeedHash: hashSeed(serverSeed), serverSeed, clientSeed: fresh.client_seed, nonce,
      },
    });
  }));

  // ---------- Mines (provably fair) ----------
  const minesView = (roundId: number, st: any, extra: any = {}) => ({
    roundId, game: 'mines', bet: st.bet, mines: st.mines, revealed: st.revealed,
    multiplier: minesMultiplier(st.mines, st.revealed.length),
    nextMultiplier: st.revealed.length < 25 - st.mines ? minesMultiplier(st.mines, st.revealed.length + 1) : null,
    serverSeedHash: st.hash, clientSeed: st.clientSeed, nonce: st.nonce, finished: st.finished,
    ...(st.finished ? { minePositions: st.positions, serverSeed: st.serverSeed } : {}),
    ...extra,
  });
  app.post('/api/games/mines/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const bet = guardBet(user, body(req).bet);
    const mines = Number(body(req).mines);
    if (!Number.isInteger(mines) || mines < 1 || mines > 24) throw new ApiError(400, 'Мин: от 1 до 24');
    applyTx(db, user.id, 'chips', -bet, 'bet', 'mines');
    const fresh = db.prepare('SELECT * FROM users WHERE id=?').get(user.id) as UserRow;
    const nonce = fresh.nonce + 1;
    db.prepare('UPDATE users SET nonce=? WHERE id=?').run(nonce, user.id);
    const serverSeed = newServerSeed();
    const st = { bet, mines, revealed: [] as number[], positions: minePositionsFromSeed(serverSeed, fresh.client_seed, nonce, mines), serverSeed, hash: hashSeed(serverSeed), clientSeed: fresh.client_seed, nonce, finished: false };
    const roundId = createRound(db, user.id, 'mines', bet, st, { serverSeed, hash: st.hash, clientSeed: fresh.client_seed, nonce });
    return minesView(roundId, st, { wallet: wallet(db, user.id) });
  }));
  const loadRound = (user: UserRow, roundId: any, game: string) => {
    const round = db.prepare('SELECT * FROM game_rounds WHERE id=? AND user_id=? AND game=?').get(roundId, user.id, game) as any;
    if (!round || round.status !== 'active') throw new ApiError(409, 'Раунд не активен');
    return round;
  };
  app.post('/api/games/mines/reveal', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const round = loadRound(user, body(req).roundId, 'mines');
    const st = JSON.parse(round.state);
    const cell = Number(body(req).cell);
    if (!Number.isInteger(cell) || cell < 0 || cell > 24) throw new ApiError(400, 'Ячейка 0–24');
    if (st.revealed.includes(cell)) throw new ApiError(400, 'Ячейка уже открыта');
    if (st.positions.includes(cell)) {
      st.finished = true; st.explodedCell = cell;
      const fin = finishRound(db, round.id, 0, st);
      return minesView(round.id, st, { payout: 0, net: -st.bet, explodedCell: cell, wallet: wallet(db, user.id), ...fin });
    }
    st.revealed.push(cell);
    if (st.revealed.length >= 25 - st.mines) {
      st.finished = true;
      const payout = Math.floor(st.bet * minesMultiplier(st.mines, st.revealed.length));
      const fin = finishRound(db, round.id, payout, st);
      return minesView(round.id, st, { payout, net: payout - st.bet, wallet: wallet(db, user.id), ...fin });
    }
    updateRoundState(db, round.id, st);
    return minesView(round.id, st, { wallet: wallet(db, user.id) });
  }));
  app.post('/api/games/mines/cashout', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const round = loadRound(user, body(req).roundId, 'mines');
    const st = JSON.parse(round.state);
    if (st.revealed.length === 0) throw new ApiError(400, 'Откройте хотя бы одну ячейку');
    st.finished = true;
    const payout = Math.floor(st.bet * minesMultiplier(st.mines, st.revealed.length));
    const fin = finishRound(db, round.id, payout, st);
    return minesView(round.id, st, { payout, net: payout - st.bet, wallet: wallet(db, user.id), ...fin });
  }));

  // 6.0 audit: resumable active rounds with full public state, so a page
  // reload mid-round restores blackjack/mines/hilo without losing chips.
  // Private data (shoe, deck, mine positions, dealer hole card) never leaks.
  app.get('/api/games/active', async (req) => {
    const rows = db.prepare(`SELECT id,game,bet,state,created_at FROM game_rounds WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 10`).all(req.user!.id) as any[];
    let scratch: any[] = [];
    try {
      scratch = (db.prepare('SELECT id,ticket_id,scratched,created_at FROM scratch_tickets WHERE user_id=? AND claimed=0 ORDER BY id DESC LIMIT 5').all(req.user!.id) as any[])
        .map(r => {
          const t = SCRATCH_TICKETS.find(x => x.id === r.ticket_id);
          let progress = 0; try { progress = Number(JSON.parse(r.scratched)?.totalProgress) || 0; } catch { /* legacy */ }
          return { roundId: r.id, game: 'scratch', bet: t?.price ?? null, ticketId: r.ticket_id, ticketName: t?.name ?? r.ticket_id,
            status: 'active', createdAt: r.created_at, resumable: true, view: { totalProgress: progress } };
        });
    } catch { /* table may not exist yet */ }
    return {
      active: [...scratch, ...rows.map(r => {
        const st = JSON.parse(r.state);
        let view: any = null;
        if (r.game === 'blackjack') view = bjView(r.id, st);
        else if (r.game === 'mines') view = minesView(r.id, st);
        else if (r.game === 'hilo') view = {
          roundId: r.id, game: 'hilo', finished: false, card: st.current,
          history: st.history, streak: st.streak, payout: Math.floor(st.bet * st.mult),
        };
        return { roundId: r.id, game: r.game, bet: r.bet, status: 'active', createdAt: r.created_at, resumable: true, view };
      })],
    };
  });

  // Audit: finish own unfinished round by the rules from the resume
  // dialog. Blackjack stands (settled normally), mines/hilo cash out when
  // eligible, otherwise the round is forfeited (bet already deducted at
  // start, never charged again). Scratch claims when eligible, else the
  // ticket is closed without payout. Foreign rounds are invisible (404).
  app.post('/api/games/active/finish', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const { roundId, game } = body(req);
    if (game === 'scratch') {
      const row = db.prepare('SELECT * FROM scratch_tickets WHERE id=? AND user_id=? AND claimed=0').get(roundId, user.id) as any;
      if (!row) throw new ApiError(404, 'Билет не найден');
      let progress = 0; try { progress = Number(JSON.parse(row.scratched)?.totalProgress) || 0; } catch { /* legacy */ }
      db.prepare('UPDATE scratch_tickets SET claimed=1 WHERE id=?').run(row.id);
      if (progress >= 0.70) {
        if (row.payout_chips > 0) applyTx(db, user.id, 'chips', row.payout_chips, 'scratch_payout', row.ticket_id);
        if (row.payout_pearls > 0) applyTx(db, user.id, 'pearls', row.payout_pearls, 'scratch_payout', row.ticket_id);
        if (row.payout_xp > 0) db.prepare('UPDATE users SET xp=xp+? WHERE id=?').run(row.payout_xp, user.id);
        return { finished: true, game, payout: row.payout_chips, wallet: wallet(db, user.id) };
      }
      return { finished: true, game, payout: 0, forfeited: true, wallet: wallet(db, user.id) };
    }
    const round = db.prepare("SELECT * FROM game_rounds WHERE id=? AND user_id=? AND status='active'").get(roundId, user.id) as any;
    if (!round) throw new ApiError(404, 'Активный раунд не найден');
    const st = JSON.parse(round.state);
    if (round.game === 'blackjack') {
      // stand on every remaining hand, then settle normally
      for (const h of st.hands) h.done = true;
      st.active = st.hands.length;
      return { finished: true, game: round.game, ...bjSettle(user, round.id, st) };
    }
    if (round.game === 'mines' && Array.isArray(st.revealed) && st.revealed.length > 0) {
      st.finished = true;
      const payout = Math.floor(st.bet * minesMultiplier(st.mines, st.revealed.length));
      const fin = finishRound(db, round.id, payout, st);
      return { finished: true, game: round.game, payout, wallet: wallet(db, user.id), ...fin };
    }
    if (round.game === 'hilo' && st.streak >= 1) {
      const payout = Math.floor(st.bet * st.mult);
      st.finished = true;
      const fin = finishRound(db, round.id, payout, { ...st, deck: [] });
      return { finished: true, game: round.game, payout, wallet: wallet(db, user.id), ...fin };
    }
    st.finished = true;
    const fin = finishRound(db, round.id, 0, { ...st, deck: undefined, shoe: undefined });
    return { finished: true, game: round.game, payout: 0, forfeited: true, wallet: wallet(db, user.id), ...fin };
  }));

  // ---------- Poker vs bots (session stack, cash out on leave) ----------
  interface PokerSession { table: PokerTable; buyIn: number; handStartStack: number; handRecorded: boolean }
  const pokerView = (sessionId: number, sess: PokerSession, steps: any[] = [], extra: any = {}) => ({
    sessionId, game: 'poker', buyIn: sess.buyIn, steps, table: publicView(sess.table), ...extra,
  });
  function pokerAdvanceBots(sess: PokerSession): any[] {
    const steps: any[] = [];
    let guard = 0;
    while (sess.table.currentPlayer !== null && sess.table.currentPlayer !== 0 &&
           sess.table.street !== 'finished' && sess.table.street !== 'showdown' && guard++ < 200) {
      const idx = sess.table.currentPlayer;
      const action = botDecide(sess.table, idx);
      applyAction(sess.table, idx, action);
      steps.push({ player: idx, action: action.type, table: publicView(sess.table) });
    }
    return steps;
  }
  function pokerRecordHand(user: UserRow, sess: PokerSession) {
    if (sess.handRecorded) return null;
    if (sess.table.street !== 'finished' && sess.table.street !== 'showdown') return null;
    sess.handRecorded = true;
    const me = sess.table.players[0];
    const invested = Math.max(0, sess.handStartStack - me.stack + (me.wonLastHand ?? 0));
    const won = me.wonLastHand ?? 0;
    const bet = Math.max(1, invested);
    return recordExternalRound(db, user.id, 'poker', bet, won, { handNumber: sess.table.handNumber, won, invested });
  }
  function loadPoker(user: UserRow, sessionId: any): { row: any; sess: PokerSession } {
    const row = db.prepare('SELECT * FROM poker_sessions WHERE id=? AND user_id=? AND status=?').get(sessionId, user.id, 'active') as any;
    if (!row) throw new ApiError(404, 'Покерная сессия не найдена');
    return { row, sess: JSON.parse(row.state) as PokerSession };
  }
  const savePoker = (row: any, sess: PokerSession) =>
    db.prepare('UPDATE poker_sessions SET state=?, updated_at=? WHERE id=?').run(JSON.stringify(sess), Date.now(), row.id);


  /** Close a solo poker session: finish/fold current hand, cash out stack.
   *  Used by leave and by start (6.0 audit: starting a new session must
   *  never trap the previous session's stack). */
  function closePokerSession(user: UserRow, row: any, sess: PokerSession): number {
    if (sess.table.street !== 'finished' && sess.table.street !== 'showdown') {
      if (sess.table.currentPlayer === 0) { try { applyAction(sess.table, 0, { type: 'fold' }); } catch { /* ignore */ } }
      pokerAdvanceBots(sess);
      let guard = 0;
      while ((sess.table.street as string) !== 'finished' && (sess.table.street as string) !== 'showdown' && guard++ < 50) {
        const idx = sess.table.currentPlayer;
        if (idx === null) break;
        applyAction(sess.table, idx, idx === 0 ? { type: 'fold' } : botDecide(sess.table, idx));
      }
    }
    pokerRecordHand(user, sess);
    const stack = sess.table.players[0].stack;
    try { db.prepare('INSERT INTO poker_hand_history(user_id,summary,net,created_at) VALUES (?,?,?,?)')
      .run(user.id, `Сессия против ботов, бай-ин ${sess.buyIn}`, stack - sess.buyIn, Date.now()); } catch { /* table may not exist in old tests */ }
    if (stack > 0) applyTx(db, user.id, 'chips', stack, 'poker_cashout', `session:${row.id}`);
    db.prepare("UPDATE poker_sessions SET status='closed', state=?, updated_at=? WHERE id=?").run(JSON.stringify(sess), Date.now(), row.id);
    return stack;
  }

  app.post('/api/games/poker/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const botCount = Math.min(6, Math.max(3, Number(body(req).botCount) || 5));
    const difficulty = ['easy', 'normal', 'hard'].includes(body(req).difficulty) ? body(req).difficulty : 'normal';
    const smallBlind = [5, 10, 25, 50].includes(Number(body(req).smallBlind)) ? Number(body(req).smallBlind) : 10;
    const minBuyIn = Math.max(smallBlind * 20, Number(body(req).minBuyIn) || smallBlind * 20);
    const maxBuyIn = Math.max(minBuyIn, Number(body(req).maxBuyIn) || smallBlind * 200);
    // close any previous active session first so its stack is never trapped
    for (const prev of db.prepare('SELECT * FROM poker_sessions WHERE user_id=? AND status=?').all(user.id, 'active') as any[])
      closePokerSession(user, prev, JSON.parse(prev.state) as PokerSession);
    const buyIn = guardBet(user, Math.min(maxBuyIn, Math.max(minBuyIn, Number(body(req).buyIn) || smallBlind * 100)));
    applyTx(db, user.id, 'chips', -buyIn, 'poker_buyin', `bots:${botCount}`);
    const table = createTable({ botCount, difficulty, smallBlind, bigBlind: smallBlind * 2, playerStack: buyIn, botStacks: buyIn, playerName: user.nickname });
    // bots sit with 85–100% of the player's buy-in (natural spread)
    const botNames = Array.isArray(body(req).botNames) ? body(req).botNames : [];
    for (let i = 1; i < table.players.length; i++) {
      table.players[i].stack = Math.round(buyIn * (0.85 + (randInt(16) / 100)));
      const nm = String(botNames[i - 1] ?? '').slice(0, 24).trim();
      if (nm) table.players[i].name = nm;
    }
    const sess: PokerSession = { table, buyIn, handStartStack: buyIn, handRecorded: false };
    startHand(sess.table);
    sess.handStartStack = sess.table.players[0].stack + sess.table.players[0].totalBet;
    const steps = pokerAdvanceBots(sess);
    const fin = pokerRecordHand(user, sess);
    const info = db.prepare('INSERT INTO poker_sessions(user_id,buy_in,state,created_at,updated_at) VALUES (?,?,?,?,?)')
      .run(user.id, buyIn, JSON.stringify(sess), Date.now(), Date.now());
    return pokerView(Number(info.lastInsertRowid), sess, steps, { wallet: wallet(db, user.id), ...(fin ?? {}) });
  }));
  app.post('/api/games/poker/action', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const { row, sess } = loadPoker(user, body(req).sessionId);
    if (sess.table.currentPlayer !== 0) throw new ApiError(409, 'Сейчас не ваш ход');
    const a = body(req).action as PokerAction;
    if (!a || !['fold', 'check', 'call', 'raise', 'bet', 'allin'].includes(a.type)) throw new ApiError(400, 'Некорректное действие');
    try { applyAction(sess.table, 0, a); } catch (e: any) { throw new ApiError(400, e.message || 'Действие недоступно'); }
    const steps = [{ player: 0, action: a.type, table: publicView(sess.table) }, ...pokerAdvanceBots(sess)];
    const fin = pokerRecordHand(user, sess);
    savePoker(row, sess);
    return pokerView(row.id, sess, steps, { wallet: wallet(db, user.id), ...(fin ?? {}) });
  }));
  app.post('/api/games/poker/next', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const { row, sess } = loadPoker(user, body(req).sessionId);
    if (sess.table.street !== 'finished' && sess.table.street !== 'showdown') throw new ApiError(409, 'Раздача ещё не завершена');
    if (sess.table.players[0].stack <= 0) throw new ApiError(409, 'Фишки за столом закончились — покиньте стол');
    sess.handRecorded = false;
    startHand(sess.table);
    sess.handStartStack = sess.table.players[0].stack + sess.table.players[0].totalBet;
    const steps = pokerAdvanceBots(sess);
    const fin = pokerRecordHand(user, sess);
    savePoker(row, sess);
    return pokerView(row.id, sess, steps, { wallet: wallet(db, user.id), ...(fin ?? {}) });
  }));
  app.post('/api/games/poker/leave', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const { row, sess } = loadPoker(user, body(req).sessionId);
    const stack = closePokerSession(user, row, sess);
    checkAchievements(db, user.id);
    return { cashedOut: stack, buyIn: sess.buyIn, net: stack - sess.buyIn, wallet: wallet(db, user.id) };
  }));
  app.post('/api/games/poker/rebuy', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const { row, sess } = loadPoker(user, body(req).sessionId);
    if (sess.table.street !== 'finished' && sess.table.street !== 'showdown')
      throw new ApiError(409, 'Докупка доступна только между раздачами');
    const amount = guardBet(user, Number(body(req).amount) || sess.buyIn);
    applyTx(db, user.id, 'chips', -amount, 'poker_rebuy', `session:${row.id}`);
    sess.table.players[0].stack += amount;
    sess.buyIn += amount;
    savePoker(row, sess);
    return pokerView(row.id, sess, [], { wallet: wallet(db, user.id) });
  }));
  app.get('/api/games/poker/active', async (req) => {
    const row = db.prepare('SELECT * FROM poker_sessions WHERE user_id=? AND status=? ORDER BY id DESC LIMIT 1').get(req.user!.id, 'active') as any;
    if (!row) return { session: null };
    const sess = JSON.parse(row.state) as PokerSession;
    return { session: pokerView(row.id, sess) };
  });

  registerApp3(app, db, { body, idemKey, settings, guardBet, guardRouletteBet, instantRound, mePayload });
  // 8.0: admin panel, promocodes, referrals, support, collections.
  // Creates its own tables idempotently; auth/moderation/game-flag
  // enforcement lives in the preHandler above.
  registerAdmin8(app, db);

  // ---------- 9.0: Durak, Billiard, competitive ratings ----------
  const durakMetrics = (userId: number): Record<string, number> => {
    try {
      const r = db.prepare('SELECT * FROM durak_stats WHERE user_id=?').get(userId) as any;
      return { durak_matches: r?.games ?? 0, durak_wins: r?.wins ?? 0 };
    } catch { return {}; }
  };
  const billiardMetrics = (userId: number): Record<string, number> => {
    try {
      const r = db.prepare(`SELECT COUNT(*) matches,
          SUM(CASE WHEN winner_id=? THEN 1 ELSE 0 END) wins,
          SUM(CASE WHEN winner_id=? AND mode=8 THEN 1 ELSE 0 END) w8,
          SUM(CASE WHEN winner_id=? AND mode=9 THEN 1 ELSE 0 END) w9
        FROM billiard_games WHERE status='finished' AND (host_id=? OR guest_id=?)`)
        .get(userId, userId, userId, userId, userId) as any;
      const legend = db.prepare(`SELECT 1 FROM inventory WHERE user_id=? AND item_id IN (${BILLIARD_ITEMS.filter(i => i.category === 'cue' && (i.rarity === 'legendary' || i.rarity === 'mythic')).map(i => `'${i.id}'`).join(',') || "''"}) LIMIT 1`).get(userId);
      return {
        billiard_matches: r?.matches ?? 0, billiard8_wins: r?.w8 ?? 0, billiard9_wins: r?.w9 ?? 0,
        billiard_legend_cue: legend ? 1 : 0,
      };
    } catch { return {}; }
  };
  registerDurak(app, db, {
    onDurakFinished: ({ gameId, ranked, results }) => {
      if (ranked && results.length >= 2) {
        applyRatedResult(db, {
          matchId: `durak-${gameId}`, game: 'durak',
          draw: results.every(r => r.draw),
          placements: results.map(r => ({ userId: r.userId, place: r.place ?? (r.loser ? results.length : 1) })),
        });
        for (const r of results) releaseActiveRated(db, r.userId);
      }
      // Free the ranked queue rows so both can search again.
      for (const r of results) db.prepare('DELETE FROM ranked_queue WHERE user_id=?').run(r.userId);
      for (const r of results) checkNewAchievements(db, r.userId, durakMetrics(r.userId));
    },
  });
  registerBilliard(app, db, {
    onBilliardFinished: ({ gameId, mode, ranked, winnerId, loserId, draw, hostId, guestId }) => {
      const humans = [hostId, guestId].filter((x): x is number => x !== null);
      if (ranked && winnerId !== null && loserId !== null) {
        applyRatedResult(db, {
          matchId: `billiard-${gameId}`, game: mode === 9 ? 'billiard9' : 'billiard8',
          placements: [{ userId: winnerId, place: 1 }, { userId: loserId, place: 2 }],
        });
        for (const id of humans) releaseActiveRated(db, id);
      } else if (ranked && draw && humans.length === 2) {
        applyRatedResult(db, {
          matchId: `billiard-${gameId}`, game: mode === 9 ? 'billiard9' : 'billiard8', draw: true,
          placements: humans.map(userId => ({ userId, place: 1 })),
        });
        for (const id of humans) releaseActiveRated(db, id);
      }
      for (const id of humans) db.prepare('DELETE FROM ranked_queue WHERE user_id=?').run(id);
      for (const id of humans) checkNewAchievements(db, id, billiardMetrics(id));
    },
  });
  registerRatings(app, db, {
    // Matchmaking pair -> real ranked room, no bet. Returns JSON gameRef
    // string handed to both clients via the queue status.
    createMatch: ({ game, players }) => {
      const now = Date.now();
      const code = randBytes9(4).toString('hex').toUpperCase();
      if (game === 'durak') {
        const cfg = { players: 2, deck: 36 as const, mode: 'podkidnoy' as const };
        const seats = players.map(userId => ({ userId, botName: null, difficulty: 'normal' }));
        const state = newDurakGame(cfg);
        const r = db.prepare(`INSERT INTO durak_games(code,status,host_id,config,seats,state,bet,ranked,private,deadline,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, 'playing', players[0],
          JSON.stringify({ ...cfg, bots: 0, difficulty: 'normal', turnSeconds: 60, tableStyle: 'classic', cardBack: 'classic' }),
          JSON.stringify(seats), JSON.stringify(state), 0, 1, 1, now + 60000, now, now);
        return JSON.stringify({ game: 'durak', gameId: Number(r.lastInsertRowid) });
      }
      const mode = game === 'billiard9' ? 9 : 8;
      const state = newBilliardGame(mode as 8 | 9);
      const r = db.prepare(`INSERT INTO billiard_games(code,mode,opponent,difficulty,bet,ranked,private,host_id,guest_id,status,state,shot_number,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, mode, 'online', 'amateur', 0, 1, 1,
        players[0], players[1], 'active', JSON.stringify(state), 0, now, now);
      return JSON.stringify({ game, gameId: Number(r.lastInsertRowid) });
    },
  });
  registerWorld(app, db);
  // 10.6: account social/privacy settings (own additive table).
  registerSettings(app, db, { body });
  // Client aliases for the ranked queue (Durak.tsx/Billiard.tsx poll these).
  app.get('/api/ranked/status', async (req) => {
    const q = db.prepare('SELECT * FROM ranked_queue WHERE user_id=?').get(req.user!.id) as any;
    if (!q) return { status: 'idle' };
    let gameId: number | null = null;
    try { gameId = JSON.parse(q.game_ref ?? 'null')?.gameId ?? null; } catch { /* legacy ref */ }
    return {
      status: q.status, game: q.game, matchId: q.match_id, gameRef: q.game_ref, gameId,
      waitedSeconds: Math.floor((Date.now() - q.enqueued_at) / 1000),
    };
  });
  app.post('/api/ranked/cancel', async (req) => {
    const q = db.prepare('SELECT status FROM ranked_queue WHERE user_id=?').get(req.user!.id) as any;
    if (q?.status === 'matched') throw new ApiError(409, 'Матч уже найден — выход обрабатывается игрой');
    db.prepare('DELETE FROM ranked_queue WHERE user_id=?').run(req.user!.id);
    return { ok: true, status: 'idle' };
  });

  // ---------- Static client (production) ----------
  const dist = opts.clientDist ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');
  if (existsSync(join(dist, 'index.html'))) {
    const fastifyStatic = (await import('@fastify/static')).default;
    await app.register(fastifyStatic, { root: dist, prefix: '/' });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }

  return { app, db };
}
