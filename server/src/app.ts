import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  openDb, getOrCreateUser, wallet, applyTx, idempotent, ApiError, today, dayOffset, dailyBonusState,
  questView, userStats, finishRound, createRound, updateRoundState, checkAchievements, achievementMetrics, recordExternalRound, type DB, type UserRow,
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
import { KENO_TABLE, KENO_TABLES, KENO_DRAW, KENO_FIELD, KENO_MIN_PICKS, KENO_MAX_PICKS, kenoExactRtp, kenoWinChance, kenoProfitChance } from './games2.js';
import { HALLS } from './config.js';

// Static catalog/config payloads: built once per process, zero DB queries.
const SHOP_PAYLOAD = { items: ITEMS.filter(i => !i.id.startsWith('wheel_')) };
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
        s.invite_policy, s.hall,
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
    const metrics = achievementMetrics(db, user.id, stats);
    return {
      user: { id: fresh.id, gameId: fresh.game_id, nickname: fresh.nickname, country: fresh.country, language: row.u_language, appearance: JSON.parse(fresh.appearance || '{}'), registered: !!fresh.registered, favoriteGame: fresh.favorite_game, xp: fresh.xp, level, createdAt: fresh.created_at, xpForNext: CONFIG.xp.levelXp(level + 1), xpForLevel: CONFIG.xp.levelXp(level), maxMultiplier: fresh.max_multiplier, clientSeed: fresh.client_seed },
      wallet: w,
      settings: { ageConfirmed: !!s.age_confirmed, musicVolume: s.music_volume, musicEnabled: !!s.music_enabled, sfxVolume: s.sfx_volume, uiVolume: s.ui_volume ?? 0.5, muted: !!s.muted, notifications: !!s.notifications, chatEnabled: s.chat_enabled === undefined ? true : !!s.chat_enabled, dailyLossLimit: s.daily_loss_limit, vipUntil: s.vip_until, favorites: JSON.parse(s.favorites || '[]'), recentGames: JSON.parse(s.recent_games || '[]'), title: s.title || '', pinnedAchievements: JSON.parse(s.pinned_achievements || '[]'), outfits: JSON.parse(s.outfits || '[]'), language: s.language || row.u_language || '', botChatEnabled: s.bot_chat_enabled === undefined ? true : !!s.bot_chat_enabled, hideStatus: !!s.hide_status, hideFeed: !!s.hide_feed, invitePolicy: s.invite_policy || 'friends', hall: s.hall || 'bronze' },
      equipped: Object.fromEntries(equippedRows.map(r => [r.k, r.v])),
      inventory,
      // 6.1: once per calendar day (server UTC), consecutive-day streak,
      // reward cycles 1000→5000, cycle day 7 also pays pearls.
      dailyBonus: dailyBonusState(db, user.id, new Date(), { last_claim_day: row.bonus_last_claim_day, streak: row.bonus_streak ?? 0 }),
      rescue: { available: w.chips < CONFIG.limits.minBet && Date.now() - fresh.last_rescue_at > CONFIG.rescueCooldownHours * 3600000, amount: CONFIG.rescueChips },
      quests: questView(db, user.id),
      achievements: ACHIEVEMENTS_V2.map(a => ({ ...a, unlocked: unlocked.has(a.id), progress: Math.min(metrics[a.metric] ?? 0, a.target) })),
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
  app.get('/api/config', async () => CONFIG_PAYLOAD);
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
    applyTx(db, user.id, 'chips', CONFIG.rescueChips, 'rescue', null);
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
  app.get('/api/shop', async () => SHOP_PAYLOAD);
  app.post('/api/shop/buy', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const item = ITEMS.find(i => i.id === body(req).itemId);
    if (!item || item.id.startsWith('wheel_')) throw new ApiError(404, 'Предмет не найден');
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
    const item = ITEMS.find(i => i.id === itemId);
    if (!item) throw new ApiError(404, 'Предмет не найден');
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
  app.get('/api/history', async (req) => ({
    rounds: (db.prepare(`SELECT id,game,bet,payout,multiplier,created_at FROM game_rounds WHERE user_id=? AND status='finished' ORDER BY id DESC LIMIT 30`).all(req.user!.id) as any[])
      .map(r => ({ ...r, multiplier: Math.round(r.multiplier * 100) / 100 })),
  }));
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
    const rows = db.prepare(`SELECT id,game,state FROM game_rounds WHERE user_id=? AND status='active' ORDER BY id DESC LIMIT 10`).all(req.user!.id) as any[];
    return {
      active: rows.map(r => {
        const st = JSON.parse(r.state);
        let view: any = null;
        if (r.game === 'blackjack') view = bjView(r.id, st);
        else if (r.game === 'mines') view = minesView(r.id, st);
        else if (r.game === 'hilo') view = {
          roundId: r.id, game: 'hilo', finished: false, card: st.current,
          history: st.history, streak: st.streak, payout: Math.floor(st.bet * st.mult),
        };
        return { roundId: r.id, game: r.game, view };
      }),
    };
  });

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
