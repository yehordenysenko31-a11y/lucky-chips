import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createHash, randomBytes } from 'node:crypto';
import {
  wallet, applyTx, idempotent, ApiError, today, notify, checkAchievements, recordExternalRound,
  createRound, finishRound, updateRoundState, type DB, type UserRow,
} from './db.js';
import { CONFIG, HALLS, levelFromXp } from './config.js';
import { ITEMS } from './catalog.js';
import { roulettePayout, rouletteBetsError, randInt, type RouletteBet } from './games.js';
import {
  hiloProbabilities, hiloStep, KENO_TABLES, KENO_DRAW, kenoPayout, drawKeno,
  SCRATCH_TICKETS, generateScratch, WHEEL_SEGMENTS, spinWheel, type KenoRisk,
} from './games2.js';
import { createTable, startHand, applyAction, botDecide, viewerView, type PokerTable, type PokerAction } from './poker.js';
import { seedBots, botById, randomBots, botPublic, botReply, botEventLine, type BotProfile, type BotChatContext, type BotStatsContext } from './bots.js';
import { randFloat } from './rng.js';
import { canView } from './settings.js';
import { sanitizeAppearance } from './appearance.js';

export interface App3Ctx {
  body: (req: FastifyRequest) => Record<string, any>;
  idemKey: (req: FastifyRequest) => string | undefined;
  settings: (userId: number) => any;
  guardBet: (user: UserRow, bet: unknown) => number;
  guardRouletteBet: (user: UserRow, bet: unknown) => number;
  instantRound: (user: UserRow, game: string, bet: number, outcome: { payout: number; state: any }) => any;
  mePayload: (user: UserRow) => any;
}

const COUNTRIES = ['RU','UA','KZ','DE','ES','FR','TR','PL','BR','GB','US','IT','NL','SE','CZ','BY','UZ','GE','AM','AZ','MD','LV','LT','EE','FI','NO','DK','AT','CH','BE','PT','GR','RO','BG','HR','RS','SK','HU','IE','CA','AU','JP','KR','CN','IN','AE','IL','EG','MX','AR'];
export const flagOf = (cc: string) => cc && cc.length === 2
  ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '🌐';

export function registerApp3(app: FastifyInstance, db: DB, ctx: App3Ctx) {
  seedBots(db);
  const { body, idemKey, settings, guardBet, guardRouletteBet, instantRound } = ctx;
  const fresh = (id: number) => db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow;
  const level = (id: number) => levelFromXp(fresh(id).xp);

  // Batched public profiles: 3 queries for ANY number of users (was 3 per
  // user — leaderboards/friends/rooms did 30-90 round trips on Turso).
  function publicUsers(users: UserRow[]) {
    if (!users.length) return new Map<number, any>();
    const ids = users.map(u => u.id);
    const ph = ids.map(() => '?').join(',');
    const settingsBy = new Map((db.prepare(`SELECT user_id, title, hide_status FROM settings WHERE user_id IN (${ph})`).all(...ids) as any[]).map(r => [r.user_id, r]));
    const presBy = new Map((db.prepare(`SELECT * FROM presence WHERE user_id IN (${ph})`).all(...ids) as any[]).map(r => [r.user_id, r]));
    const equippedBy = new Map<number, Record<string, string>>();
    for (const r of db.prepare(`SELECT user_id, slot, item_id FROM equipped WHERE user_id IN (${ph})`).all(...ids) as any[]) {
      if (!equippedBy.has(r.user_id)) equippedBy.set(r.user_id, {});
      equippedBy.get(r.user_id)![r.slot] = r.item_id;
    }
    const out = new Map<number, any>();
    for (const u of users) {
      const st = settingsBy.get(u.id);
      const pres = presBy.get(u.id);
      const recent = pres && Date.now() - pres.last_seen < 45000;
      const away = recent && (pres.status === 'away' || pres.active === 0);
      out.set(u.id, {
        id: u.id, gameId: u.game_id, nickname: u.nickname, country: u.country, flag: flagOf(u.country),
        level: levelFromXp(u.xp), xp: u.xp, appearance: JSON.parse(u.appearance || '{}'),
        equipped: equippedBy.get(u.id) ?? {},
        title: st?.title || '', favoriteGame: u.favorite_game, createdAt: u.created_at,
        maxMultiplier: u.max_multiplier,
        status: st?.hide_status ? 'offline' : (!recent ? 'offline' : away ? 'away' : (pres.status || 'online')),
        isBot: false,
      });
    }
    return out;
  }
  function publicUser(u: UserRow) {
    return publicUsers([u]).get(u.id);
  }
  function feed(userId: number, type: string, text: string) {
    const s = settings(userId);
    if (s?.hide_feed) return;
    db.prepare('INSERT INTO feed_events(user_id,type,text,created_at) VALUES (?,?,?,?)').run(userId, type, text, Date.now());
  }
  function touchPresence(userId: number, status = 'online', roomId: number | null = null, game: string | null = null) {
    // A user-initiated action implies the window is active right now.
    // Credit the gap since the last active ping first so no seconds are lost.
    const now = Date.now();
    const prev = db.prepare('SELECT * FROM presence WHERE user_id=?').get(userId) as any;
    if (prev?.active === 1 && prev.last_active_at) {
      const gap = now - prev.last_active_at;
      if (gap > 0 && gap <= 12000) creditActivity(userId, gap);
    }
    db.prepare(`INSERT INTO presence(user_id,last_seen,status,room_id,game,active,last_active_at) VALUES (?,?,?,?,?,1,?)
      ON CONFLICT(user_id) DO UPDATE SET last_seen=excluded.last_seen, status=excluded.status,
      room_id=excluded.room_id, game=excluded.game, active=1, last_active_at=excluded.last_active_at`)
      .run(userId, now, status, roomId, game, now);
  }
  /** Credit server-measured active milliseconds to today; earns wheel spins
   *  at 600s and 3600s. Earned spins never expire (summed over all days). */
  function creditActivity(userId: number, ms: number) {
    if (ms <= 0) return;
    // One upsert (was insert+select+update = 3 round trips per presence ping).
    db.prepare(`INSERT INTO activity(user_id,day,active_ms,active_seconds,spins_earned) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id,day) DO UPDATE SET
        active_ms=active_ms+excluded.active_ms,
        active_seconds=(active_ms+excluded.active_ms)/1000,
        spins_earned=MAX(spins_earned, CASE
          WHEN active_ms+excluded.active_ms>=3600000 THEN 2
          WHEN active_ms+excluded.active_ms>=600000 THEN 1 ELSE 0 END)`)
      .run(userId, today(), ms, Math.floor(ms / 1000), ms >= 3600000 ? 2 : ms >= 600000 ? 1 : 0);
  }

  // ---------- Registration / profile ----------
  app.post('/api/register', async (req) => {
    const user = req.user!; const b = body(req);
    const nickname = String(b.nickname ?? '').trim();
    if (!/^[\p{L}\p{N}_ .-]{2,24}$/u.test(nickname)) throw new ApiError(400, 'Ник: 2–24 символа, буквы, цифры, _ . -');
    const taken = db.prepare('SELECT id FROM users WHERE lower(nickname)=lower(?) AND id<>?').get(nickname, user.id);
    if (taken) throw new ApiError(409, 'Этот никнейм уже занят');
    const country = COUNTRIES.includes(String(b.country).toUpperCase()) ? String(b.country).toUpperCase() : '';
    const language = ['ru','en','uk','de','es','fr','tr','kk','pl','pt'].includes(b.language) ? b.language : 'ru';
    const appearance = sanitizeAppearance(b.appearance);
    db.transaction(() => {
      db.prepare('UPDATE users SET nickname=?, country=?, language=?, appearance=?, registered=1 WHERE id=?')
        .run(nickname, country, language, JSON.stringify(appearance), user.id);
      db.prepare('UPDATE settings SET age_confirmed=1, language=? WHERE user_id=?').run(language, user.id);
      // starter clothing once
      const has = db.prepare('SELECT 1 FROM inventory WHERE user_id=?').get(user.id);
      if (!has) {
        for (const itemId of ['cloth_hoodie_street', 'hat_cap_neon']) {
          if (ITEMS.some(i => i.id === itemId))
            db.prepare('INSERT OR IGNORE INTO inventory VALUES (?,?,?)').run(user.id, itemId, Date.now());
        }
      }
    })();
    return ctx.mePayload(user);
  });
  app.post('/api/profile/appearance', async (req) => {
    const user = req.user!; const b = body(req);
    if (b.appearance && typeof b.appearance === 'object')
      db.prepare('UPDATE users SET appearance=? WHERE id=?')
        .run(JSON.stringify(sanitizeAppearance(b.appearance)), user.id);
    if (typeof b.favoriteGame === 'string')
      db.prepare('UPDATE users SET favorite_game=? WHERE id=?').run(b.favoriteGame.slice(0, 24), user.id);
    if (typeof b.country === 'string' && COUNTRIES.includes(b.country.toUpperCase()))
      db.prepare('UPDATE users SET country=? WHERE id=?').run(b.country.toUpperCase(), user.id);
    return { ok: true };
  });
  app.get('/api/profile/:gameId', async (req) => {
    const gid = Number((req.params as any).gameId);
    const u = db.prepare('SELECT * FROM users WHERE game_id=?').get(gid) as UserRow | undefined;
    if (u) {
      // 10.6 privacy, enforced server-side.
      const viewerId = req.user!.id;
      const isFriend = !!db.prepare(`SELECT 1 FROM friends WHERE status='accepted' AND
        ((user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?))`).get(viewerId, u.id, u.id, viewerId);
      if (!canView(db, u.id, viewerId, 'profile', isFriend))
        return { profile: { gameId: u.game_id, nickname: u.nickname, private: true } };
      const showStats = canView(db, u.id, viewerId, 'statistics', isFriend);
      const showAch = canView(db, u.id, viewerId, 'achievements', isFriend);
      const stats = db.prepare(`SELECT
        (SELECT COUNT(*) FROM game_rounds WHERE user_id=? AND status='finished') rounds,
        (SELECT SUM(CASE WHEN payout>bet THEN 1 ELSE 0 END) FROM game_rounds WHERE user_id=? AND status='finished') wins,
        (SELECT COUNT(*) FROM user_achievements WHERE user_id=?) ach`).get(u.id, u.id, u.id) as any;
      const sc = db.prepare('SELECT title, showcase_achievements, showcase_items, showcase_background, showcase_outfit FROM settings WHERE user_id=?').get(u.id) as any;
      return { profile: { ...publicUser(u), rounds: showStats ? stats.rounds : null, wins: showStats ? (stats.wins ?? 0) : null,
        losses: showStats ? Math.max(0, stats.rounds - (stats.wins ?? 0)) : null,
        winRate: showStats && stats.rounds ? Math.round(((stats.wins ?? 0) / stats.rounds) * 1000) / 10 : null,
        achievements: showAch ? stats.ach : null,
        showcase: { achievements: JSON.parse(sc?.showcase_achievements || '[]'), items: JSON.parse(sc?.showcase_items || '[]'),
          background: sc?.showcase_background || '', outfit: sc?.showcase_outfit || '', title: sc?.title || '' } } };
    }
    const botRow = db.prepare('SELECT id FROM bot_profiles WHERE game_id=?').get(gid) as any;
    if (botRow) return { profile: botPublic(botById(db, botRow.id)!) };
    throw new ApiError(404, 'Игрок не найден');
  });
  app.get('/api/countries', async () => ({ countries: COUNTRIES.map(cc => ({ code: cc, flag: flagOf(cc) })) }));

  // ---------- Presence / online ----------
  // 5.0 contract: client pings every 5s ONLY while visible+focused with
  // {status, game, active:true}; on hide/blur it sends one {active:false}.
  // Active time is measured by the SERVER between active pings — the
  // client's activeSeconds is ignored. First ping after a pause/away adds
  // nothing; a gap >12s (missed pings / sleep) is not credited; a normal
  // gap is credited in full (ms precision, no rounding loss). Minimizing
  // never resets the accumulated total.
  const ACTIVE_GAP_MAX_MS = 12000;
  const ONLINE_WINDOW_MS = 45000;
  app.post('/api/presence', async (req) => {
    const user = req.user!; const b = body(req);
    const now = Date.now();
    const prev = db.prepare('SELECT * FROM presence WHERE user_id=?').get(user.id) as any;
    const isActive = b.active !== false; // legacy clients without the flag count as active pings
    if (isActive) {
      const status = ['online','table','tournament','dnd'].includes(b.status) ? b.status : 'online';
      if (prev?.active === 1 && prev.last_active_at) {
        const gap = now - prev.last_active_at;
        if (gap > 0 && gap <= ACTIVE_GAP_MAX_MS) creditActivity(user.id, gap);
      }
      db.prepare(`INSERT INTO presence(user_id,last_seen,status,room_id,game,active,last_active_at) VALUES (?,?,?,?,?,1,?)
        ON CONFLICT(user_id) DO UPDATE SET last_seen=excluded.last_seen, status=excluded.status,
        room_id=excluded.room_id, game=excluded.game, active=1, last_active_at=excluded.last_active_at`)
        .run(user.id, now, status, b.roomId ? Number(b.roomId) : (prev?.room_id ?? null), b.game ?? prev?.game ?? null, now);
    } else {
      // Away: not online, no time credited; accumulated activity is kept.
      db.prepare(`INSERT INTO presence(user_id,last_seen,status,room_id,game,active,last_active_at) VALUES (?,?, 'away',?,?,0,NULL)
        ON CONFLICT(user_id) DO UPDATE SET last_seen=excluded.last_seen, status='away', active=0, last_active_at=NULL`)
        .run(user.id, now, b.roomId ? Number(b.roomId) : (prev?.room_id ?? null), b.game ?? prev?.game ?? null);
    }
    // One combined SELECT for online count + wheel state (presence is the
    // most frequent request in the app — every 5s per player).
    const agg = db.prepare(`SELECT
      (SELECT COUNT(*) FROM presence WHERE last_seen>? AND status<>'away' AND active=1) online,
      (SELECT active_seconds FROM activity WHERE user_id=? AND day=?) active_seconds,
      (SELECT COALESCE(SUM(spins_earned),0)-COALESCE(SUM(spins_used),0) FROM activity WHERE user_id=?) spins`)
      .get(now - ONLINE_WINDOW_MS, user.id, today(), user.id) as any;
    const activeSecondsToday = agg.active_seconds ?? 0;
    return {
      online: agg.online, active: isActive,
      activeSecondsToday,
      nextSpinInSeconds: activeSecondsToday < 600 ? 600 - activeSecondsToday
        : activeSecondsToday < 3600 ? 3600 - activeSecondsToday : null,
      spinsAvailable: Math.max(0, agg.spins ?? 0),
    };
  });
  app.get('/api/online', async () => {
    const since = Date.now() - ONLINE_WINDOW_MS;
    const rows = db.prepare(`SELECT 'game' kind, game, COUNT(*) c FROM presence
        WHERE last_seen>? AND status<>'away' AND active=1 AND game IS NOT NULL GROUP BY game
      UNION ALL SELECT 'total', NULL, COUNT(*) FROM presence WHERE last_seen>? AND status<>'away' AND active=1
      UNION ALL SELECT 'rooms', NULL, COUNT(*) FROM rooms WHERE status='open'`).all(since, since) as any[];
    return {
      online: rows.find(r => r.kind === 'total')?.c ?? 0,
      byGame: Object.fromEntries(rows.filter(r => r.kind === 'game').map(r => [r.game, r.c])),
      openRooms: rows.find(r => r.kind === 'rooms')?.c ?? 0,
    };
  });

  // ---------- Friends ----------
  const friendState = (me: number, other: number) => {
    const r = db.prepare('SELECT status FROM friends WHERE user_id=? AND friend_id=?').get(me, other) as any;
    const r2 = db.prepare('SELECT status FROM friends WHERE user_id=? AND friend_id=?').get(other, me) as any;
    if (r?.status === 'accepted' || r2?.status === 'accepted') return 'friends';
    if (r?.status === 'pending') return 'outgoing';
    if (r2?.status === 'pending') return 'incoming';
    return 'none';
  };
  app.get('/api/friends', async (req) => {
    const me = req.user!.id;
    const rows = db.prepare(`SELECT * FROM friends WHERE (user_id=? OR friend_id=?)`).all(me, me) as any[];
    const blockedIds = (db.prepare('SELECT blocked_id FROM blocks WHERE user_id=?').all(me) as any[]).map(r => r.blocked_id);
    const otherIds = [...new Set([...rows.map(r => r.user_id === me ? r.friend_id : r.user_id), ...blockedIds])];
    // One users query + batched publicUsers (3) regardless of friend count;
    // relation derived from the rows already loaded (was 2 queries per friend).
    const users = otherIds.length
      ? db.prepare(`SELECT * FROM users WHERE id IN (${otherIds.map(() => '?').join(',')})`).all(...otherIds) as UserRow[]
      : [];
    const pub = publicUsers(users);
    const relationOf = (otherId: number) => {
      const out = rows.find(r => r.user_id === me && r.friend_id === otherId);
      const inc = rows.find(r => r.user_id === otherId && r.friend_id === me);
      if (out?.status === 'accepted' || inc?.status === 'accepted') return 'friends';
      if (out?.status === 'pending') return 'outgoing';
      if (inc?.status === 'pending') return 'incoming';
      return 'none';
    };
    const friends: any[] = []; const incoming: any[] = []; const outgoing: any[] = [];
    for (const r of rows) {
      const otherId = r.user_id === me ? r.friend_id : r.user_id;
      const entry0 = pub.get(otherId); if (!entry0) continue;
      const entry = { ...entry0, relation: relationOf(otherId) };
      if (r.status === 'accepted') { if (!friends.some(f => f.id === otherId)) friends.push(entry); }
      else if (r.friend_id === me) incoming.push(entry);
      else outgoing.push(entry);
    }
    const blocked = blockedIds.map(id => pub.get(id)).filter(Boolean);
    return { friends, incoming, outgoing, blocked };
  });
  app.get('/api/users/search', async (req) => {
    const q = String((req.query as any).q ?? '').trim();
    if (!q) return { users: [] };
    let rows: UserRow[] = [];
    if (/^\d+$/.test(q)) rows = db.prepare('SELECT * FROM users WHERE game_id=?').all(Number(q)) as UserRow[];
    else rows = db.prepare('SELECT * FROM users WHERE lower(nickname) LIKE lower(?) LIMIT 20').all(`%${q}%`) as UserRow[];
    const found = rows.filter(u => u.id !== req.user!.id);
    const pub = publicUsers(found);
    const relRows = found.length ? db.prepare(`SELECT * FROM friends WHERE (user_id=? AND friend_id IN (${found.map(() => '?').join(',')}))
      OR (friend_id=? AND user_id IN (${found.map(() => '?').join(',')}))`)
      .all(req.user!.id, ...found.map(u => u.id), req.user!.id, ...found.map(u => u.id)) as any[] : [];
    const relationOf = (otherId: number) => {
      const out = relRows.find(r => r.user_id === req.user!.id && r.friend_id === otherId);
      const inc = relRows.find(r => r.user_id === otherId && r.friend_id === req.user!.id);
      if (out?.status === 'accepted' || inc?.status === 'accepted') return 'friends';
      if (out?.status === 'pending') return 'outgoing';
      if (inc?.status === 'pending') return 'incoming';
      return 'none';
    };
    return { users: found.map(u => ({ ...pub.get(u.id), relation: relationOf(u.id) })) };
  });
  app.post('/api/friends/request', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId);
    if (!fresh(other) || other === me) throw new ApiError(400, 'Некорректный пользователь');
    if (db.prepare('SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=?').get(other, me))
      throw new ApiError(403, 'Пользователь ограничил заявки');
    const existing = friendState(me, other);
    if (existing === 'friends') throw new ApiError(409, 'Вы уже друзья');
    if (existing === 'incoming') { // accept mutual
      db.prepare("UPDATE friends SET status='accepted' WHERE user_id=? AND friend_id=?").run(other, me);
      notify(db, other, 'friend_accepted', 'Заявка принята', `${fresh(me).nickname} теперь ваш друг`, { userId: me, link: 'friends' });
      return { relation: 'friends' };
    }
    const ins = db.prepare('INSERT OR IGNORE INTO friends VALUES (?,?,?,?)').run(me, other, 'pending', Date.now());
    if (ins.changes) notify(db, other, 'friend_request', 'Заявка в друзья', `${fresh(me).nickname} хочет добавить вас в друзья`, { userId: me, link: 'friends' });
    return { relation: 'outgoing' };
  });
  app.post('/api/friends/respond', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId); const accept = !!body(req).accept;
    if (accept) {
      const upd = db.prepare("UPDATE friends SET status='accepted' WHERE user_id=? AND friend_id=? AND status='pending'").run(other, me);
      if (upd.changes) notify(db, other, 'friend_accepted', 'Заявка принята', `${fresh(me).nickname} теперь ваш друг`, { userId: me, link: 'friends' });
    }
    else db.prepare('DELETE FROM friends WHERE user_id=? AND friend_id=?').run(other, me);
    return { ok: true };
  });
  app.post('/api/friends/remove', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId);
    db.prepare('DELETE FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)').run(me, other, other, me);
    return { ok: true };
  });
  app.post('/api/friends/block', async (req) => {
    const me = req.user!.id; const other = Number(body(req).userId); const block = body(req).block !== false;
    if (block) {
      db.prepare('INSERT OR IGNORE INTO blocks VALUES (?,?,?)').run(me, other, Date.now());
      db.prepare('DELETE FROM friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)').run(me, other, other, me);
    } else db.prepare('DELETE FROM blocks WHERE user_id=? AND blocked_id=?').run(me, other);
    return { ok: true };
  });

  // ---------- Chat (global / room / DM / bot) ----------
  const REACTIONS = ['😂','🤯','😡','👏','😉','😱','😭','💃','❤️','👑','🤦','🪙','😎','🎉','🔥','💎','🍀','🎰','🃏','🏆','😴','🤔','👍','👎','🙏','💪','🎩','🥂','🌟','💥','🦁','🐉','🎡','🛎️','🧲','🍒','7️⃣','♠️','♥️','♦️','♣️','🎲','🪩','🍾','💰','🧿','🎭','🕶️','👒','🚀','🌙','☀️'];
  function chatList(scope: string, scopeId: string, afterId = 0) {
    return (db.prepare('SELECT * FROM chat_messages WHERE scope=? AND scope_id=? AND id>? ORDER BY id DESC LIMIT 60')
      .all(scope, scopeId, afterId) as any[]).reverse().map(m => ({
        id: m.id, authorId: m.author_id, authorName: m.author_name, text: m.text,
        kind: m.kind, replyTo: m.reply_to, at: m.created_at,
      }));
  }
  function postChat(scope: string, scopeId: string, authorId: number, authorName: string, text: string, kind = 'text', replyTo: number | null = null) {
    const info = db.prepare('INSERT INTO chat_messages(scope,scope_id,author_id,author_name,text,kind,reply_to,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(scope, scopeId, authorId, authorName, text.slice(0, 500), kind, replyTo, Date.now());
    return Number(info.lastInsertRowid);
  }
  app.get('/api/chat', async (req) => {
    const q = req.query as any;
    const scope = ['global', 'room', 'dm'].includes(q.scope) ? q.scope : 'global';
    let scopeId = String(q.scopeId ?? 'main');
    if (scope === 'dm') {
      const other = Number(scopeId);
      scopeId = [Math.min(req.user!.id, other), Math.max(req.user!.id, other)].join(':');
    }
    return { messages: chatList(scope, scopeId, Number(q.after) || 0), reactions: REACTIONS };
  });
  // 5.0 bot AI context: real server data only — never hole cards of others
  // or future results. Aggregates come from game_rounds; table facts from
  // the room/solo poker state the player is actually in.
  function roundStats(userId: number, label: string, where: string, args: any[]): BotStatsContext {
    const r = db.prepare(`SELECT COUNT(*) rounds, COALESCE(SUM(bet),0) wagered,
      COALESCE(SUM(payout),0) returned FROM game_rounds
      WHERE user_id=? AND status='finished' ${where}`).get(userId, ...args) as any;
    return { label, net: r.returned - r.wagered, rounds: r.rounds, wagered: r.wagered, returned: r.returned };
  }
  function buildBotContext(user: UserRow, bot: BotProfile, scope: string, scopeId: string, b: any,
                           history: { author: string; text: string }[]): BotChatContext {
    const w = wallet(db, user.id);
    const ctx: BotChatContext = {
      playerName: fresh(user.id).nickname, history, now: Date.now(),
      player: { balance: w.chips, pearls: w.pearls, level: level(user.id) },
      today: roundStats(user.id, 'за сегодня во всех играх',
        "AND date(created_at/1000,'unixepoch')=?", [today()]),
      todayByGame: Object.fromEntries((db.prepare(`SELECT game, COUNT(*) rounds, COALESCE(SUM(payout-bet),0) net
        FROM game_rounds WHERE user_id=? AND status='finished' AND date(created_at/1000,'unixepoch')=?
        GROUP BY game`).all(user.id, today()) as any[]).map(r => [r.game, { rounds: r.rounds, net: r.net }])),
    };
    let game: string | undefined = typeof b.game === 'string' ? b.game : undefined;
    const rawScopeId = String(b.scopeId ?? scopeId ?? '');
    // Solo poker: scopeId poker-solo-<sessionId>
    const soloMatch = rawScopeId.match(/^poker-solo-(\d+)$/);
    if (soloMatch) {
      game = 'poker';
      const row = db.prepare('SELECT * FROM poker_sessions WHERE id=? AND user_id=?')
        .get(Number(soloMatch[1]), user.id) as any;
      if (row) {
        const sess = JSON.parse(row.state);
        const table = sess.table as PokerTable;
        const me = table.players[0];
        const botPlayer = table.players.find((pl: any) => pl.isBot && String(pl.name).startsWith(bot.name));
        ctx.table = {
          roundNumber: table.handNumber, roundLabel: 'раздача', street: table.street,
          pot: table.pot, yourStack: me.stack, botStack: botPlayer?.stack, buyIn: sess.buyIn,
        };
        // Net at this table = stack vs total buy-in (chips already in the
        // pot are not counted until the hand settles — label says so).
        const inPot = me.totalBet ?? 0;
        ctx.session = {
          label: inPot > 0
            ? `за этим покерным столом (стек минус бай-ин ${sess.buyIn}, без фишек в банке)`
            : `за этим покерным столом (стек минус бай-ин ${sess.buyIn})`,
          net: me.stack - sess.buyIn, rounds: table.handNumber,
          wagered: sess.buyIn, returned: me.stack,
        };
      }
    }
    // Room scope: online poker / roulette table facts
    if (scope === 'room') {
      const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(Number(scopeId)) as any;
      if (room) {
        game = room.game;
        const state = JSON.parse(room.state);
        if (room.game === 'poker' && state.table) {
          const table = state.table as PokerTable;
          const seats = (state.seats ?? []) as any[];
          const myIdx = seats.findIndex(x => x.userId === user.id);
          const botIdx = seats.findIndex(x => x.botId === bot.id);
          ctx.table = {
            roundNumber: table.handNumber, roundLabel: 'раздача', street: table.street,
            pot: table.pot, buyIn: state.buyIn,
            yourStack: myIdx >= 0 ? table.players[myIdx]?.stack : undefined,
            botStack: botIdx >= 0 ? table.players[botIdx]?.stack : undefined,
          };
          if (myIdx >= 0 && state.buyIn) {
            const stack = table.players[myIdx]?.stack ?? 0;
            ctx.session = {
              label: `за этим онлайн-столом (стек минус бай-ин ${state.buyIn})`,
              net: stack - state.buyIn, rounds: table.handNumber,
              wagered: state.buyIn, returned: stack,
            };
          }
        } else if (room.game === 'roulette') {
          const r = state.roulette ?? { phase: 'betting', bets: {}, history: [] };
          const yourBets = (r.bets?.[user.id] ?? []) as RouletteBet[];
          ctx.table = {
            roundNumber: (r.history?.length ?? 0) + (r.phase === 'betting' ? 1 : 0),
            roundLabel: 'спин', phase: r.phase,
            yourBetsTotal: yourBets.reduce((a, x) => a + x.amount, 0),
            lastResult: r.history?.[0],
          };
          ctx.session = roundStats(user.id, 'за этим столом рулетки',
            "AND game='roulette' AND (state LIKE ? OR state LIKE ?)",
            [`%"room":${room.id},%`, `%"room":${room.id}}%`]);
        }
      }
    }
    if (game) {
      ctx.game = game;
      ctx.gameToday = roundStats(user.id, `сегодня в игре «${CONFIG.games[game]?.name ?? game}»`,
        "AND game=? AND date(created_at/1000,'unixepoch')=?", [game, today()]);
      if (!ctx.session) {
        // No live table: "this session" = last hour in this game, honestly labelled.
        const hour = roundStats(user.id, `за последний час в игре «${CONFIG.games[game]?.name ?? game}»`,
          'AND game=? AND created_at>?', [game, Date.now() - 3600000]);
        ctx.session = hour.rounds > 0 ? hour : ctx.gameToday;
      }
      if (!ctx.table && ctx.session) {
        const last = db.prepare(`SELECT state FROM game_rounds WHERE user_id=? AND game=? AND status='finished'
          ORDER BY id DESC LIMIT 1`).get(user.id, game) as any;
        let lastResult: number | undefined;
        try { const st = JSON.parse(last?.state ?? '{}'); if (typeof st.spin === 'number') lastResult = st.spin; } catch { /* ignore */ }
        ctx.table = { roundNumber: ctx.session.rounds + 1, roundLabel: game === 'roulette' ? 'спин' : 'раунд', lastResult };
      }
    }
    return ctx;
  }
  app.post('/api/chat', async (req) => {
    const user = req.user!; const b = body(req);
    const s = settings(user.id);
    if (!s.chat_enabled) throw new ApiError(403, 'Чат отключён в настройках');
    const scope = ['global', 'room', 'dm'].includes(b.scope) ? b.scope : 'global';
    let scopeId = String(b.scopeId ?? 'main');
    const text = String(b.text ?? '').trim();
    if (!text) throw new ApiError(400, 'Пустое сообщение');
    // anti-spam: max 8 messages / 10s
    const recent = db.prepare('SELECT COUNT(*) c FROM chat_messages WHERE author_id=? AND created_at>?')
      .get(user.id, Date.now() - 10000) as any;
    if (recent.c >= 8) throw new ApiError(429, 'Слишком быстро — подождите пару секунд');
    if (scope === 'dm') {
      const other = Number(scopeId);
      if (db.prepare('SELECT 1 FROM blocks WHERE user_id=? AND blocked_id=?').get(other, user.id))
        throw new ApiError(403, 'Пользователь заблокировал сообщения');
      scopeId = [Math.min(user.id, other), Math.max(user.id, other)].join(':');
    }
    if (scope === 'room') {
      const member = db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(Number(scopeId), user.id);
      if (!member) throw new ApiError(403, 'Вы не в этой комнате');
    }
    const id = postChat(scope, scopeId, user.id, fresh(user.id).nickname, text, b.kind === 'reaction' ? 'reaction' : 'text', b.replyTo ?? null);
    if (scope === 'dm') notify(db, Number(b.scopeId), 'message', `Сообщение от ${fresh(user.id).nickname}`, text.slice(0, 120), { userId: user.id, link: 'friends' });
    // Bot reply: ONLY bots present in this room/table (4.0 bugfix), or addressed bot in solo chat
    let botMessage: any = null;
    if (s.bot_chat_enabled !== 0 && b.kind !== 'reaction') {
      let candidates: BotProfile[] = [];
      if (scope === 'room') {
        const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(Number(scopeId)) as any;
        const state = room ? JSON.parse(room.state) : {};
        const botIds: number[] = state.botIds ?? [];
        candidates = botIds.map(id2 => botById(db, id2)).filter(Boolean) as BotProfile[];
      } else if (Array.isArray(b.botIds) && b.botIds.length) {
        candidates = b.botIds.map((id: number) => botById(db, Number(id))).filter(Boolean) as BotProfile[];
      } else if (b.botId) {
        const bot = botById(db, Number(b.botId));
        if (bot) candidates = [bot];
      } else if (scope === 'global' && scopeId === 'main' &&
        /[?？]|какая|какой|который|сколько|когда|привет|здравствуй|hello|what|how much/i.test(text)) {
        // 5.0: in the global chat a question gets an answer from one of the
        // bots (always marked BOT) so the bot AI is reachable everywhere.
        candidates = randomBots(db, 1);
      }
      // addressed by name wins
      const addressed = candidates.find(c => text.toLowerCase().includes(c.name.toLowerCase()));
      const bot = addressed ?? (candidates.length && (scope === 'room' || candidates.length > 1 ? Math.random() < 0.85 : true)
        ? candidates[Math.floor(Math.random() * candidates.length)] : null);
      if (bot) {
        const clearedAt = settings(user.id)?.bot_memory_cleared_at ?? 0;
        const history = chatList(scope, scopeId).filter(m => m.at > clearedAt).slice(-16).map(m => ({ author: m.authorName, text: m.text }));
        const reply = botReply(bot, text, buildBotContext(user, bot, scope, scopeId, b, history));
        const bid = postChat(scope, scopeId, -bot.id, `${bot.name} · BOT`, reply);
        botMessage = { id: bid, authorId: -bot.id, authorName: `${bot.name} · BOT`, text: reply, kind: 'text', at: Date.now(), bot: botPublic(bot) };
      }
    }
    return { id, botMessage };
  });
  app.post('/api/chat/clear-memory', async (req) => {
    db.prepare('UPDATE settings SET bot_memory_cleared_at=? WHERE user_id=?').run(Date.now(), req.user!.id);
    return { ok: true };
  });
  app.get('/api/bots', async (req) => {
    const n = Math.min(12, Math.max(1, Number((req.query as any).n) || 6));
    return { bots: randomBots(db, n).map(botPublic) };
  });

  // ---------- New games: Hi-Lo / Keno ----------
  const SUITS = ['s', 'h', 'd', 'c'];
  app.post('/api/games/hilo/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const bet = guardBet(user, body(req).bet);
    applyTx(db, user.id, 'chips', -bet, 'bet', 'hilo');
    const deck = Array.from({ length: 52 }, (_, i) => ({ rank: 2 + (i % 13), suit: SUITS[Math.floor(i / 13)] }));
    for (let i = deck.length - 1; i > 0; i--) { const j = randInt(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const card = deck.pop()!;
    const st = { bet, deck, current: card, history: [card], mult: 1, streak: 0, finished: false };
    const roundId = createRound(db, user.id, 'hilo', bet, st);
    const p = hiloProbabilities(card.rank, [card.rank]);
    return { roundId, card, payout: bet, streak: 0, ...p, wallet: wallet(db, user.id) };
  }));
  app.post('/api/games/hilo/guess', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const round = db.prepare("SELECT * FROM game_rounds WHERE id=? AND user_id=? AND game='hilo' AND status='active'")
      .get(body(req).roundId, user.id) as any;
    if (!round) throw new ApiError(409, 'Раунд не активен');
    const st = JSON.parse(round.state);
    if (!st.deck?.length) { // deck exhausted: settle at current multiplier
      const payout = Math.floor(st.bet * st.mult);
      st.finished = true;
      const fin = finishRound(db, round.id, payout, { ...st, deck: [] });
      return { card: st.current, win: true, finished: true, payout, streak: st.streak, history: st.history, wallet: wallet(db, user.id), ...fin };
    }
    if (!['higher', 'lower'].includes(body(req).choice)) throw new ApiError(400, 'choice: higher или lower');
    const choice = body(req).choice as 'higher' | 'lower';
    const p = hiloProbabilities(st.current.rank, st.history.map((c: any) => c.rank));
    const next = st.deck.pop();
    const win = hiloStep(st.current.rank, next.rank, choice);
    st.history.push(next);
    if (!win) {
      st.finished = true;
      const fin = finishRound(db, round.id, 0, { ...st, deck: [] });
      return { card: next, win: false, finished: true, payout: 0, streak: st.streak, history: st.history, wallet: wallet(db, user.id), ...fin };
    }
    st.mult *= choice === 'higher' ? p.multHigher : p.multLower;
    st.streak += 1; st.current = next;
    updateRoundState(db, round.id, st);
    const p2 = hiloProbabilities(next.rank, st.history.map((c: any) => c.rank));
    return { card: next, win: true, finished: false, payout: Math.floor(st.bet * st.mult), streak: st.streak, history: st.history, ...p2, wallet: wallet(db, user.id) };
  }));
  app.post('/api/games/hilo/cashout', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const round = db.prepare("SELECT * FROM game_rounds WHERE id=? AND user_id=? AND game='hilo' AND status='active'")
      .get(body(req).roundId, user.id) as any;
    if (!round) throw new ApiError(409, 'Раунд не активен');
    const st = JSON.parse(round.state);
    if (st.streak < 1) throw new ApiError(400, 'Сначала угадайте хотя бы одну карту');
    const payout = Math.floor(st.bet * st.mult);
    st.finished = true;
    const fin = finishRound(db, round.id, payout, { ...st, deck: [] });
    return { payout, streak: st.streak, history: st.history, wallet: wallet(db, user.id), ...fin };
  }));
  app.post('/api/games/keno', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const bet = guardBet(user, body(req).bet);
    // 7.0: pick 1..10 numbers of 80; server draws exactly 20 balls.
    // One paytable for all picks (config.ts); legacy risk is accepted
    // (validated if present) but no longer changes payouts.
    const rawPicks = body(req).picks;
    if (!Array.isArray(rawPicks)) throw new ApiError(400, 'Выберите от 1 до 10 чисел');
    const picks = [...new Set(rawPicks.map(Number))];
    if (picks.length !== rawPicks.length || picks.length < 1 || picks.length > 10 ||
        picks.some(n => !Number.isInteger(n) || n < 1 || n > 80))
      throw new ApiError(400, 'Выберите от 1 до 10 разных чисел от 1 до 80');
    if (body(req).risk !== undefined && !['low', 'med', 'high'].includes(body(req).risk)) throw new ApiError(400, 'risk: low, med или high');
    const risk = (body(req).risk ?? 'med') as KenoRisk;
    const drawn = drawKeno();
    const matches = picks.filter(n => drawn.includes(n)).length;
    const multiplier = kenoPayout(picks.length, matches);
    const payout = Math.floor(bet * multiplier);
    return instantRound(user, 'keno', bet, {
      payout,
      state: { picks, drawn, matches, risk, multiplier, draw: KENO_DRAW, picksCount: picks.length },
    });
  }));

  // ---------- Scratch cards ----------
  // 5.0: one continuous coating. Progress is stored in the existing
  // `scratched` JSON column as {cells:[8 legacy fractions], totalProgress}.
  // Legacy rows hold a bare array of 8 cell fractions and stay readable.
  function parseScratchProgress(raw: string): { cells: number[]; totalProgress: number } {
    try {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) {
        const cells = Array.from({ length: 8 }, (_, i) => Math.min(1, Math.max(0, Number(v[i]) || 0)));
        return { cells, totalProgress: cells.reduce((a, x) => a + x, 0) / 8 };
      }
      const cells = Array.from({ length: 8 }, (_, i) => Math.min(1, Math.max(0, Number(v?.cells?.[i]) || 0)));
      return { cells, totalProgress: Math.min(1, Math.max(0, Number(v?.totalProgress) || 0)) };
    } catch { return { cells: [0,0,0,0,0,0,0,0], totalProgress: 0 }; }
  }
  app.get('/api/scratch/tickets', async (req) => {
    const active = (db.prepare('SELECT * FROM scratch_tickets WHERE user_id=? ORDER BY id DESC LIMIT 20').all(req.user!.id) as any[])
      .map(r => {
        const prog = parseScratchProgress(r.scratched);
        return {
          id: r.id, ticketId: r.ticket_id, cells: JSON.parse(r.cells),
          payoutChips: r.payout_chips, payoutPearls: r.payout_pearls, payoutXp: r.payout_xp,
          scratched: prog.cells, totalProgress: prog.totalProgress,
          claimed: !!r.claimed, createdAt: r.created_at,
        };
      });
    return { tickets: SCRATCH_TICKETS.map(t => ({ id: t.id, name: t.name, price: t.price, rulesRu: t.rulesRu, prizes: t.prizes })), active };
  });
  app.post('/api/scratch/buy', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const ticket = SCRATCH_TICKETS.find(t => t.id === body(req).ticketId);
    if (!ticket) throw new ApiError(404, 'Билет не найден');
    const s = settings(user.id);
    if (!s.age_confirmed) throw new ApiError(403, 'Сначала подтвердите, что вам есть 18 лет');
    applyTx(db, user.id, 'chips', -ticket.price, 'scratch_buy', ticket.id);
    const gen = generateScratch(ticket.id);
    const info = db.prepare(`INSERT INTO scratch_tickets(user_id,ticket_id,cells,payout_chips,payout_pearls,payout_xp,scratched,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(user.id, ticket.id, JSON.stringify(gen.cells), gen.payoutChips, gen.payoutPearls, gen.payoutXp,
      JSON.stringify({ cells: [0, 0, 0, 0, 0, 0, 0, 0], totalProgress: 0 }), Date.now());
    recordExternalRound(db, user.id, 'scratch', ticket.price, gen.payoutChips, { ticketId: ticket.id });
    return {
      ticket: { id: Number(info.lastInsertRowid), ticketId: ticket.id, cells: gen.cells, scratched: [0,0,0,0,0,0,0,0], totalProgress: 0, claimed: false },
      wallet: wallet(db, user.id),
    };
  }));
  app.post('/api/scratch/progress', async (req) => {
    const user = req.user!; const b = body(req);
    const row = db.prepare('SELECT * FROM scratch_tickets WHERE id=? AND user_id=?').get(b.id, user.id) as any;
    if (!row) throw new ApiError(404, 'Билет не найден');
    const prev = parseScratchProgress(row.scratched);
    // Client sends {id, scratched:[...], totalProgress:0..1} for the single
    // coating; progress only ever grows (monotonic), clamped to 0..1.
    const incomingCells = Array.isArray(b.scratched) ? b.scratched : [];
    const cells = prev.cells.map((v, i) => Math.max(v, Math.min(1, Number(incomingCells[i]) || 0)));
    const totalProgress = Math.max(prev.totalProgress, Math.min(1, Math.max(0, Number(b.totalProgress) || 0)));
    db.prepare('UPDATE scratch_tickets SET scratched=? WHERE id=?')
      .run(JSON.stringify({ cells, totalProgress }), row.id);
    return { scratched: cells, totalProgress };
  });
  app.post('/api/scratch/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const row = db.prepare('SELECT * FROM scratch_tickets WHERE id=? AND user_id=?').get(body(req).id, user.id) as any;
    if (!row) throw new ApiError(404, 'Билет не найден');
    if (row.claimed) throw new ApiError(409, 'Выплата уже начислена');
    const prog = parseScratchProgress(row.scratched);
    // 5.0 gate: >=70% of the single coating erased by hand. Legacy tickets
    // scratched cell-by-cell (all 8 cells >=55%) remain claimable.
    const legacyDone = prog.cells.filter(v => v >= 0.55).length >= 8;
    if (prog.totalProgress < 0.70 && !legacyDone)
      throw new ApiError(409, 'Сначала сотрите вручную не менее 70% покрытия билета');
    db.prepare('UPDATE scratch_tickets SET claimed=1 WHERE id=?').run(row.id);
    if (row.payout_chips > 0) applyTx(db, user.id, 'chips', row.payout_chips, 'scratch_payout', row.ticket_id);
    if (row.payout_pearls > 0) applyTx(db, user.id, 'pearls', row.payout_pearls, 'scratch_payout', row.ticket_id);
    if (row.payout_xp > 0) db.prepare('UPDATE users SET xp=xp+? WHERE id=?').run(row.payout_xp, user.id);
    checkAchievements(db, user.id);
    return { payoutChips: row.payout_chips, payoutPearls: row.payout_pearls, payoutXp: row.payout_xp, wallet: wallet(db, user.id) };
  }));

  // ---------- Wheel of fortune ----------
  function wheelState(userId: number) {
    const day = today();
    // One query for today + all-time spin totals (was 2), plus history.
    const agg = db.prepare(`SELECT
      (SELECT active_seconds FROM activity WHERE user_id=? AND day=?) active_seconds,
      (SELECT COALESCE(SUM(spins_earned),0) FROM activity WHERE user_id=?) earned,
      (SELECT COALESCE(SUM(spins_used),0) FROM activity WHERE user_id=?) used`)
      .get(userId, day, userId, userId) as any;
    const activeSeconds = agg.active_seconds ?? 0;
    const available = Math.max(0, agg.earned - agg.used);
    let nextSpinInSeconds: number | null = null;
    if (activeSeconds < 600) nextSpinInSeconds = 600 - activeSeconds;
    else if (activeSeconds < 3600) nextSpinInSeconds = 3600 - activeSeconds;
    const history = (db.prepare('SELECT label, reward, created_at FROM wheel_history WHERE user_id=? ORDER BY id DESC LIMIT 10')
      .all(userId) as any[]).map(h => ({ labelRu: h.label, reward: JSON.parse(h.reward), at: h.created_at }));
    return {
      spinsAvailable: available, activeSecondsToday: activeSeconds, nextSpinInSeconds,
      segments: WHEEL_SEGMENTS, history,
    };
  }
  app.get('/api/wheel', async (req) => wheelState(req.user!.id));
  app.post('/api/wheel/spin', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const state = wheelState(user.id);
    if (state.spinsAvailable < 1) throw new ApiError(409, 'Нет доступных вращений — играйте активно 10 минут');
    const day = today();
    db.prepare(`INSERT INTO activity(user_id,day,spins_used) VALUES (?,?,1)
      ON CONFLICT(user_id,day) DO UPDATE SET spins_used=spins_used+1`).run(user.id, day);
    const idx = spinWheel();
    const seg = WHEEL_SEGMENTS[idx];
    let reward: any = { kind: seg.kind, amount: seg.amount ?? 0 };
    if (seg.kind === 'chips' && seg.amount) applyTx(db, user.id, 'chips', seg.amount, 'wheel', seg.id);
    if (seg.kind === 'pearls' && seg.amount) applyTx(db, user.id, 'pearls', seg.amount, 'wheel', seg.id);
    if (seg.kind === 'item' || seg.kind === 'emoji') {
      const pool = ITEMS.filter(i => i.id.startsWith('wheel_') && (seg.rarity ? i.rarity === seg.rarity : true));
      const fallback = ITEMS.filter(i => i.rarity === seg.rarity && !i.id.startsWith('wheel_'));
      const candidates = pool.length ? pool : fallback;
      const item = candidates[randInt(candidates.length)];
      const owned = db.prepare('SELECT 1 FROM inventory WHERE user_id=? AND item_id=?').get(user.id, item.id);
      if (owned) {
        const compensation = 500;
        applyTx(db, user.id, 'chips', compensation, 'wheel_compensation', item.id);
        reward = { kind: 'compensation', amount: compensation, itemId: item.id, itemName: item.name };
      } else {
        db.prepare('INSERT INTO inventory VALUES (?,?,?)').run(user.id, item.id, Date.now());
        reward = { kind: 'item', itemId: item.id, itemName: item.name, rarity: item.rarity };
        if (item.rarity === 'legendary' || item.rarity === 'mythic')
          feed(user.id, 'wheel', `${fresh(user.id).nickname} получил предмет «${item.name}» в колесе фортуны`);
      }
    }
    db.prepare('INSERT INTO wheel_history(user_id,segment_id,label,reward,created_at) VALUES (?,?,?,?,?)')
      .run(user.id, seg.id, seg.labelRu, JSON.stringify(reward), Date.now());
    checkAchievements(db, user.id);
    return { segmentIndex: idx, labelRu: seg.labelRu, reward, wallet: wallet(db, user.id), ...wheelState(user.id) };
  }));

  // ---------- Rooms / online multiplayer ----------
  const roomCode = () => randomBytes(4).toString('hex').toUpperCase();
  function roomView(room: any, viewerId: number, pre?: { members: any[] }) {
    let members: any[];
    if (pre) members = pre.members;
    else {
      const rows = db.prepare('SELECT * FROM room_members WHERE room_id=? ORDER BY seat').all(room.id) as any[];
      const users = rows.length
        ? db.prepare(`SELECT * FROM users WHERE id IN (${rows.map(() => '?').join(',')})`).all(...rows.map(m => m.user_id)) as UserRow[]
        : [];
      const pub = publicUsers(users);
      members = rows.map(m => ({ ...pub.get(m.user_id), seat: m.seat, stack: m.stack }));
    }
    const state = JSON.parse(room.state);
    const bots = (state.botIds ?? []).map((id: number) => botById(db, id)).filter(Boolean).map((b: BotProfile) => botPublic(b));
    return {
      id: room.id, code: room.code, name: room.name, game: room.game, hostId: room.host_id,
      isPrivate: !!room.is_private, maxPlayers: room.max_players, minBet: room.min_bet, maxBet: room.max_bet,
      hall: room.hall, allowBots: !!room.allow_bots, status: room.status,
      members, bots, freeSeats: room.max_players - members.length - bots.length,
      inviteLink: `https://t.me/meta_instaaa_bot?startapp=room_${room.code}`,
      phase: state.phase ?? 'lobby', version: room.updated_at,
    };
  }
  app.get('/api/rooms', async (req) => {
    const game = (req.query as any).game;
    const rows = (game
      ? db.prepare("SELECT * FROM rooms WHERE status='open' AND is_private=0 AND game=? ORDER BY id DESC LIMIT 30").all(game)
      : db.prepare("SELECT * FROM rooms WHERE status='open' AND is_private=0 ORDER BY id DESC LIMIT 30").all()) as any[];
    if (!rows.length) return { rooms: [] };
    // Members for ALL rooms + their public profiles in 5 queries total
    // (was 1 + 4-per-member per room).
    const memberRows = db.prepare(`SELECT * FROM room_members WHERE room_id IN (${rows.map(() => '?').join(',')}) ORDER BY seat`)
      .all(...rows.map(r => r.id)) as any[];
    const memberIds = [...new Set(memberRows.map(m => m.user_id))];
    const users = memberIds.length
      ? db.prepare(`SELECT * FROM users WHERE id IN (${memberIds.map(() => '?').join(',')})`).all(...memberIds) as UserRow[]
      : [];
    const pub = publicUsers(users);
    const byRoom = new Map<number, any[]>();
    for (const m of memberRows) {
      if (!byRoom.has(m.room_id)) byRoom.set(m.room_id, []);
      byRoom.get(m.room_id)!.push({ ...pub.get(m.user_id), seat: m.seat, stack: m.stack });
    }
    return { rooms: rows.map(r => roomView(r, req.user!.id, { members: byRoom.get(r.id) ?? [] })) };
  });
  app.post('/api/rooms', async (req) => {
    const user = req.user!; const b = body(req);
    const game = ['poker', 'roulette', 'blackjack', 'slots', 'plinko', 'mines', 'keno', 'hilo'].includes(b.game) ? b.game : 'poker';
    const hall = HALLS.find(h => h.id === b.hall) ?? HALLS[0];
    // 5.0: roulette rooms have no hall level gate and no min/max bet range.
    if (game !== 'roulette' && level(user.id) < hall.level)
      throw new ApiError(403, `Зал ${hall.name} открывается на уровне ${hall.level}`);
    const maxPlayers = Math.min(7, Math.max(2, Number(b.maxPlayers) || 6));
    const allowBots = b.allowBots !== false;
    const botCount = allowBots ? Math.min(maxPlayers - 1, Math.max(0, Number(b.botCount) || 0)) : 0;
    const bots = randomBots(db, botCount);
    const state: any = { phase: 'lobby', botIds: bots.map(x => x.id) };
    const info = db.prepare(`INSERT INTO rooms(code,name,game,host_id,is_private,password,max_players,min_bet,max_bet,hall,allow_bots,state,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(roomCode(), String(b.name || 'Стол').slice(0, 40), game, user.id,
      b.isPrivate ? 1 : 0, b.password ? createHash('sha256').update(String(b.password)).digest('hex') : null,
      maxPlayers,
      game === 'roulette' ? 1 : Math.max(hall.minBet, Number(b.minBet) || hall.minBet),
      game === 'roulette' ? Number.MAX_SAFE_INTEGER : Math.min(hall.maxBet, Number(b.maxBet) || hall.maxBet),
      hall.id, allowBots ? 1 : 0,
      JSON.stringify(state), Date.now(), Date.now());
    const roomId = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO room_members VALUES (?,?,?,?,?)').run(roomId, user.id, 0, 0, Date.now());
    touchPresence(user.id, 'table', roomId, game);
    const room = db.prepare('SELECT * FROM rooms WHERE id=?').get(roomId) as any;
    return { room: roomView(room, user.id) };
  });
  function loadRoom(idOrCode: any) {
    const room = (typeof idOrCode === 'string' && /[A-Z]/.test(idOrCode)
      ? db.prepare('SELECT * FROM rooms WHERE code=?').get(idOrCode.toUpperCase())
      : db.prepare('SELECT * FROM rooms WHERE id=?').get(Number(idOrCode))) as any;
    if (!room || room.status !== 'open') throw new ApiError(404, 'Комната не найдена');
    return room;
  }
  app.post('/api/rooms/join', async (req) => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId ?? b.code);
    if (room.password && createHash('sha256').update(String(b.password ?? '')).digest('hex') !== room.password)
      throw new ApiError(403, 'Неверный пароль комнаты');
    const hall = HALLS.find(h => h.id === room.hall)!;
    if (room.game !== 'roulette' && level(user.id) < hall.level)
      throw new ApiError(403, `Нужен уровень ${hall.level} для зала ${hall.name}`);
    const members = db.prepare('SELECT COUNT(*) c FROM room_members WHERE room_id=?').get(room.id) as any;
    const state = JSON.parse(room.state);
    const taken = members.c + (state.botIds?.length ?? 0);
    const already = db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(room.id, user.id);
    if (!already) {
      if (taken >= room.max_players) throw new ApiError(409, 'За столом нет свободных мест');
      db.prepare('INSERT INTO room_members VALUES (?,?,?,?,?)').run(room.id, user.id, taken, 0, Date.now());
    }
    touchPresence(user.id, 'table', room.id, room.game);
    return { room: roomView(room, user.id) };
  });
  app.post('/api/rooms/leave', async (req) => {
    const user = req.user!;
    const room = loadRoom(body(req).roomId);
    leaveRoom(room, user.id);
    touchPresence(user.id, 'online', null, null);
    return { ok: true };
  });
  function leaveRoom(room: any, userId: number) {
    const state = JSON.parse(room.state);
    // poker: fold + cash out stack
    if (room.game === 'poker' && state.table) {
      const idx = (state.seats as any[]).findIndex(s => s.userId === userId);
      if (idx >= 0) {
        const table = state.table as PokerTable;
        if (table.currentPlayer === idx && table.street !== 'finished' && table.street !== 'showdown') {
          try { applyAction(table, idx, { type: 'fold' }); } catch { /* ignore */ }
        }
        state.seats[idx] = { ...state.seats[idx], left: true };
        table.players[idx].folded = true;
        advanceRoomBots(state);
        if (table.street === 'finished' || table.street === 'showdown') recordRoomHand(room, state);
        const stack = table.players[idx].stack;
        if (stack > 0) applyTx(db, userId, 'chips', stack, 'poker_room_cashout', `room:${room.id}`);
        table.players[idx].stack = 0;
        saveRoom(room, state);
      }
    }
    db.prepare('DELETE FROM room_members WHERE room_id=? AND user_id=?').run(room.id, userId);
    const left = db.prepare('SELECT COUNT(*) c FROM room_members WHERE room_id=?').get(room.id) as any;
    if (left.c === 0) db.prepare("UPDATE rooms SET status='closed' WHERE id=?").run(room.id);
  }
  const saveRoom = (room: any, state: any) =>
    db.prepare('UPDATE rooms SET state=?, updated_at=? WHERE id=?').run(JSON.stringify(state), Date.now(), room.id);

  // Online poker in a room (humans + bots, server-authoritative)
  function advanceRoomBots(state: any): any[] {
    const steps: any[] = [];
    const table = state.table as PokerTable;
    let guard = 0;
    while (table.currentPlayer !== null && table.street !== 'finished' && table.street !== 'showdown' && guard++ < 200) {
      const idx = table.currentPlayer;
      const seat = state.seats[idx];
      if (!seat?.isBot && seat?.left) { // 6.0: departed player auto-folds, table never sticks
        try { applyAction(table, idx, { type: 'fold' }); } catch { break; }
        steps.push({ player: idx, action: 'fold' });
        continue;
      }
      if (!seat?.isBot) break; // wait for human
      const action = botDecide(table, idx);
      applyAction(table, idx, action);
      steps.push({ player: idx, action: action.type });
    }
    return steps;
  }
  function roomPokerView(room: any, state: any, viewerId: number) {
    const idx = ((state.seats ?? []) as any[]).findIndex(s => s.userId === viewerId);
    return {
      room: roomView(room, viewerId),
      seats: state.seats ?? [],
      table: state.table ? viewerView(state.table, Math.max(0, idx)) : null,
      yourSeat: idx,
      turnDeadline: state.turnDeadline ?? null,
    };
  }
  app.post('/api/rooms/poker/start', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId);
    if (room.host_id !== user.id) throw new ApiError(403, 'Начать игру может только хозяин комнаты');
    const state = JSON.parse(room.state);
    // 6.0 audit: starting again mid-game charged buy-ins twice and lost stacks
    if (state.phase === 'playing' && state.table &&
        state.table.street !== 'finished' && state.table.street !== 'showdown')
      throw new ApiError(409, 'Игра уже идёт');
    if (state.phase === 'playing' && state.table) {
      // previous game finished: cash out remaining human stacks before restart
      (state.seats ?? []).forEach((seat: any, i: number) => {
        if (!seat.isBot && seat.userId && !seat.left && state.table.players[i]?.stack > 0)
          applyTx(db, seat.userId, 'chips', state.table.players[i].stack, 'poker_room_cashout', `room:${room.id}`);
      });
    }
    const members = db.prepare('SELECT * FROM room_members WHERE room_id=? ORDER BY seat').all(room.id) as any[];
    const smallBlind = [5, 10, 25, 50, 100].includes(Number(b.smallBlind)) ? Number(b.smallBlind) : 10;
    if (b.buyIn !== undefined && !Number.isInteger(b.buyIn)) throw new ApiError(400, 'Бай-ин должен быть целым числом');
    const buyIn = Math.max(smallBlind * 20, Number(b.buyIn) || smallBlind * 100);
    for (const m of members)
      if (!settings(m.user_id)?.age_confirmed) throw new ApiError(403, 'Все игроки должны подтвердить возраст 18+');
    const bots: BotProfile[] = (state.botIds ?? []).map((id: number) => botById(db, id)).filter(Boolean);
    const total = members.length + bots.length;
    if (total < 2) throw new ApiError(400, 'Нужно минимум 2 участника (добавьте ботов или друзей)');
    // charge buy-ins
    for (const m of members) {
      if (wallet(db, m.user_id).chips < buyIn) throw new ApiError(400, `У игрока ${fresh(m.user_id).nickname} не хватает фишек на бай-ин ${buyIn}`);
    }
    for (const m of members) applyTx(db, m.user_id, 'chips', -buyIn, 'poker_room_buyin', `room:${room.id}`);
    const table = createTable({
      botCount: Math.max(1, total - 1), difficulty: b.difficulty ?? 'normal',
      smallBlind, bigBlind: smallBlind * 2, playerStack: buyIn, botStacks: buyIn,
      playerName: fresh(members[0].user_id).nickname,
    });
    // map seats: humans first in join order, then bots; bot stacks 85–100% of buy-in
    const seats: any[] = [];
    members.forEach((m, i) => {
      table.players[i].isBot = false;
      table.players[i].name = fresh(m.user_id).nickname;
      table.players[i].stack = buyIn;
      seats.push({ userId: m.user_id, isBot: false, name: table.players[i].name });
    });
    bots.forEach((bot, j) => {
      const i = members.length + j;
      table.players[i].isBot = true;
      table.players[i].name = `${bot.name} · BOT`;
      table.players[i].personality = bot.personality as any;
      table.players[i].stack = Math.round(buyIn * (0.85 + randFloat() * 0.15));
      seats.push({ botId: bot.id, isBot: true, name: table.players[i].name, bot: botPublic(bot) });
    });
    state.table = table; state.seats = seats; state.phase = 'playing';
    state.buyIn = buyIn; state.handStartStacks = table.players.map(p => p.stack);
    startHand(table);
    advanceRoomBots(state);
    state.turnDeadline = Date.now() + 45000;
    saveRoom(room, state);
    return roomPokerView(room, state, user.id);
  }));
  app.post('/api/rooms/invite', async (req) => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId ?? b.code);
    if (!db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(room.id, user.id))
      throw new ApiError(403, 'Приглашать могут только участники комнаты');
    const friendId = Number(b.userId);
    const isFriend = db.prepare(`SELECT 1 FROM friends WHERE status='accepted' AND
      ((user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?))`).get(user.id, friendId, friendId, user.id);
    if (!isFriend) throw new ApiError(403, 'Пригласить можно только друга');
    notify(db, friendId, 'room_invite', 'Приглашение за стол',
      `${fresh(user.id).nickname} приглашает в комнату «${room.name}» (${room.game})`,
      { roomId: room.id, code: room.code, game: room.game, link: 'rooms' });
    return { ok: true, code: room.code, inviteLink: `https://t.me/meta_instaaa_bot?startapp=room_${room.code}` };
  });
  app.post('/api/rooms/bots', async (req) => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId ?? b.code);
    if (room.host_id !== user.id) throw new ApiError(403, 'Ботов добавляет хозяин комнаты');
    if (!room.allow_bots) throw new ApiError(403, 'В этой комнате боты запрещены');
    const state = JSON.parse(room.state);
    const members = (db.prepare('SELECT COUNT(*) c FROM room_members WHERE room_id=?').get(room.id) as any).c;
    const free = room.max_players - members - (state.botIds?.length ?? 0);
    const add = Math.min(free, Math.max(0, Math.floor(Number(b.count) || 1)));
    if (add > 0) {
      const bots = randomBots(db, add, state.botIds ?? []);
      state.botIds = [...(state.botIds ?? []), ...bots.map(x => x.id)];
      saveRoom(room, state);
      room.state = JSON.stringify(state); room.updated_at = Date.now();
    }
    return { room: roomView(room, user.id), added: add };
  });
  app.get('/api/rooms/state', async (req) => {
    const room = loadRoom((req.query as any).roomId);
    const since = Number((req.query as any).since) || 0;
    if (since && room.updated_at <= since && room.game !== 'roulette')
      return { unchanged: true, version: room.updated_at };
    const state = JSON.parse(room.state);
    // turn timeout: auto-fold idle human
    if (room.game === 'poker' && state.table && state.turnDeadline && Date.now() > state.turnDeadline) {
      const table = state.table as PokerTable;
      const idx = table.currentPlayer;
      if (idx !== null && !state.seats[idx]?.isBot && table.street !== 'finished' && table.street !== 'showdown') {
        try { applyAction(table, idx, { type: 'fold' }); } catch { /* ignore */ }
        advanceRoomBots(state);
        state.turnDeadline = Date.now() + 45000;
        saveRoom(room, state);
      }
    }
    if (room.game === 'roulette') settleRouletteRoom(room, state);
    return room.game === 'poker' ? roomPokerView(room, state, req.user!.id)
      : { room: roomView(room, req.user!.id), roulette: rouletteRoomView(state, req.user!.id) };
  });
  app.post('/api/rooms/poker/action', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId);
    const state = JSON.parse(room.state);
    const table = state.table as PokerTable;
    if (!table) throw new ApiError(409, 'Игра ещё не началась');
    const idx = (state.seats as any[]).findIndex(s => s.userId === user.id);
    if (idx < 0) throw new ApiError(403, 'Вы не за этим столом');
    if (table.currentPlayer !== idx) throw new ApiError(409, 'Сейчас не ваш ход');
    const a = b.action as PokerAction;
    try { applyAction(table, idx, a); } catch (e: any) { throw new ApiError(400, e.message || 'Действие недоступно'); }
    advanceRoomBots(state);
    state.turnDeadline = Date.now() + 45000;
    if (table.street === 'finished' || table.street === 'showdown') recordRoomHand(room, state);
    saveRoom(room, state);
    return roomPokerView(room, state, user.id);
  }));
  app.post('/api/rooms/poker/next', async (req) => {
    const user = req.user!;
    const room = loadRoom(body(req).roomId);
    const state = JSON.parse(room.state);
    const table = state.table as PokerTable;
    if (!table || (table.street !== 'finished' && table.street !== 'showdown'))
      throw new ApiError(409, 'Раздача ещё не завершена');
    // remove broke humans (cash out 0), bots rebuy
    state.handStartStacks = table.players.map(p => p.stack);
    startHand(table);
    advanceRoomBots(state);
    state.turnDeadline = Date.now() + 45000;
    saveRoom(room, state);
    return roomPokerView(room, state, user.id);
  });
  function recordRoomHand(room: any, state: any) {
    const table = state.table as PokerTable;
    (state.seats as any[]).forEach((seat, i) => {
      if (seat.isBot || !seat.userId || seat.recordedHand === table.handNumber) return;
      seat.recordedHand = table.handNumber;
      const start = state.handStartStacks?.[i] ?? table.players[i].stack;
      const invested = Math.max(1, start - table.players[i].stack + (table.players[i].wonLastHand ?? 0));
      recordExternalRound(db, seat.userId, 'poker', invested, table.players[i].wonLastHand ?? 0,
        { room: room.id, handNumber: table.handNumber });
      db.prepare('INSERT INTO poker_hand_history(user_id,summary,net,created_at) VALUES (?,?,?,?)')
        .run(seat.userId, `Раздача #${table.handNumber} в комнате «${room.name}»`,
          (table.players[i].wonLastHand ?? 0) - invested, Date.now());
    });
  }

  // Online roulette room: shared spin every 30s when bets exist
  function rouletteRoomView(state: any, viewerId: number) {
    const r = state.roulette ?? { phase: 'betting', bets: {}, history: [], spinAt: null, result: null };
    return {
      phase: r.phase, spinAt: r.spinAt, result: r.result, history: r.history ?? [],
      bets: Object.entries(r.bets ?? {}).map(([uid, bets]) => ({ userId: Number(uid), bets })),
      yourBets: r.bets?.[viewerId] ?? [],
    };
  }
  function settleRouletteRoom(room: any, state: any) {
    const r = state.roulette;
    if (!r) return;
    // 6.0 audit: reopen betting synchronously after the result window, so a
    // server restart during 'result' cannot stick the room forever.
    if (r.phase === 'result' && Date.now() - (r.resultAt ?? 0) > 12000) {
      r.phase = 'betting'; r.result = null; saveRoom(room, state); return;
    }
    if (r.phase !== 'betting' || !r.spinAt || Date.now() < r.spinAt) return;
    const result = randInt(37);
    r.result = result; r.phase = 'result'; r.history = [result, ...(r.history ?? [])].slice(0, 30);
    for (const [uid, bets] of Object.entries(r.bets ?? {})) {
      const total = (bets as RouletteBet[]).reduce((a, x) => a + x.amount, 0);
      const payout = roulettePayout(bets as RouletteBet[], result);
      recordExternalRound(db, Number(uid), 'roulette', total, payout, { room: room.id, spin: result });
      if (payout > 0) applyTx(db, Number(uid), 'chips', payout, 'payout', `roulette_room:${room.id}`);
    }
    r.bets = {}; r.spinAt = null; r.resultAt = Date.now();
    saveRoom(room, state);
    // reopen betting after result shown
    setTimeout(() => {
      try {
        const freshRoom = db.prepare('SELECT * FROM rooms WHERE id=?').get(room.id) as any;
        if (!freshRoom) return;
        const st = JSON.parse(freshRoom.state);
        if (st.roulette?.phase === 'result') { st.roulette.phase = 'betting'; st.roulette.result = null; saveRoom(freshRoom, st); }
      } catch { /* room gone */ }
    }, 12000);
  }
  app.post('/api/rooms/roulette/bet', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!; const b = body(req);
    const room = loadRoom(b.roomId);
    if (room.game !== 'roulette') throw new ApiError(400, 'Это не рулеточная комната');
    if (!db.prepare('SELECT 1 FROM room_members WHERE room_id=? AND user_id=?').get(room.id, user.id))
      throw new ApiError(403, 'Вы не в этой комнате');
    const state = JSON.parse(room.state);
    state.roulette = state.roulette ?? { phase: 'betting', bets: {}, history: [], spinAt: null, result: null };
    settleRouletteRoom(room, state);
    if (state.roulette.phase !== 'betting') throw new ApiError(409, 'Колесо уже крутится');
    const bets = b.bets as RouletteBet[];
    const err = rouletteBetsError(bets); // same strict field validation as solo
    if (err) throw new ApiError(400, err);
    // 5.0: any total from 1 chip to balance — no room/hall/level limits.
    const total = guardRouletteBet(user, bets.reduce((a, x) => a + x.amount, 0));
    applyTx(db, user.id, 'chips', -total, 'bet', `roulette_room:${room.id}`);
    state.roulette.bets[user.id] = [...(state.roulette.bets[user.id] ?? []), ...bets];
    if (!state.roulette.spinAt) state.roulette.spinAt = Date.now() + 30000;
    saveRoom(room, state);
    return { roulette: rouletteRoomView(state, user.id), wallet: wallet(db, user.id) };
  }));

  // ---------- Tournaments ----------
  // 7.0 lazy tournaments: ensure() is called ONLY from tournament
  // endpoints (GET /api/tournaments = opening the tab, join). Nothing at
  // app start, /api/me or other tabs creates tournaments; there is no
  // background process — state derives from starts_at/ends_at timestamps.
  // One public tournament per kind per aligned 15-minute period:
  // period_key has a partial UNIQUE index, INSERT OR IGNORE makes
  // concurrent/repeat tab opens create exactly one tournament per period.
  const TOURNAMENT_PERIOD_MS = 15 * 60000;
  function ensureTournaments() {
    const now = Date.now();
    const period = Math.floor(now / TOURNAMENT_PERIOD_MS);
    const startsAt = period * TOURNAMENT_PERIOD_MS;
    const endsAt = startsAt + TOURNAMENT_PERIOD_MS;
    const kinds = [
      { kind: 'poker', game: 'poker', entry: 500 },
      { kind: 'blackjack', game: 'blackjack', entry: 300 },
      { kind: 'roulette', game: 'roulette', entry: 300 },
      { kind: 'mixed', game: 'mixed', entry: 1000 },
    ];
    // Skip kinds that already have a live tournament (incl. legacy rows
    // without period_key from before 7.0, until they expire).
    const open = db.prepare("SELECT kind FROM tournaments WHERE status='open' AND ends_at>? AND code IS NULL").all(now) as any[];
    const have = new Set(open.map(r => r.kind));
    const missing = kinds.filter(k => !have.has(k.kind));
    if (missing.length)
      db.prepare(`INSERT OR IGNORE INTO tournaments(kind,game,entry,starts_at,ends_at,created_at,period_key) VALUES ${missing.map(() => '(?,?,?,?,?,?,?)').join(',')}`)
        .run(...missing.flatMap(k => [k.kind, k.game, k.entry, startsAt, endsAt, now, `${k.kind}:${period}`]));
  }
  function tournamentView(t: any, viewerId: number) {
    const entries = db.prepare(`SELECT e.*, u.nickname FROM tournament_entries e LEFT JOIN users u ON u.id=e.user_id WHERE e.tournament_id=? ORDER BY e.chips DESC`).all(t.id) as any[];
    // 6.0 audit: deterministic bot table per tournament (place must not
    // change between view and claim because of random bot selection)
    // Seeded bot ids are contiguous 1..60; deterministic slice from cache
    // (was a SELECT per tournament view).
    const botOffset = (t.id * 7) % 50;
    const botIds = Array.from({ length: 9 }, (_, i) => botOffset + 1 + i).filter(id => botById(db, id));
    const bots = botIds.map((id: number) => botById(db, id)!).filter(Boolean).map((b, i) => ({
      name: `${b.name} · BOT`, chips: 10000 + Math.round(Math.sin(t.id * 10 + i) * 4000 + i * 137 % 3000), isBot: true, bot: botPublic(b),
    }));
    const table = [
      ...entries.map(e => ({ name: e.nickname, userId: e.user_id, chips: e.chips, isBot: false })),
      ...bots,
    ].sort((a, b) => b.chips - a.chips);
    const mine = entries.find(e => e.user_id === viewerId);
    return {
      id: t.id, kind: t.kind, game: t.game, entry: t.entry, startsAt: t.starts_at, endsAt: t.ends_at,
      status: Date.now() > t.ends_at ? 'finished' : t.status, code: t.code,
      participants: table.length, table, podium: table.slice(0, 3), yourChips: mine?.chips ?? null, joined: !!mine, claimed: !!mine?.claimed,
    };
  }
  app.get('/api/tournaments/history', async (req) => {
    // Finished tournaments the player entered; does NOT ensure/create any.
    const rows = db.prepare(`SELECT t.*, e.chips AS your_chips, e.claimed AS your_claimed
      FROM tournaments t JOIN tournament_entries e ON e.tournament_id=t.id AND e.user_id=?
      WHERE t.ends_at<=? ORDER BY t.ends_at DESC LIMIT 20`).all(req.user!.id, Date.now()) as any[];
    return { tournaments: rows.map(t => ({ ...tournamentView(t, req.user!.id), yourChips: t.your_chips, claimed: !!t.your_claimed })) };
  });
  app.get('/api/tournaments', async (req) => {
    ensureTournaments();
    const rows = db.prepare("SELECT * FROM tournaments WHERE status='open' ORDER BY ends_at LIMIT 10").all() as any[];
    return { tournaments: rows.map(t => tournamentView(t, req.user!.id)) };
  });
  app.post('/api/tournaments/join', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    ensureTournaments();
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(body(req).tournamentId) as any;
    if (!t || Date.now() > t.ends_at) throw new ApiError(409, 'Турнир недоступен');
    if (!settings(user.id)?.age_confirmed) throw new ApiError(403, 'Сначала подтвердите, что вам есть 18 лет');
    if (db.prepare('SELECT 1 FROM tournament_entries WHERE tournament_id=? AND user_id=?').get(t.id, user.id))
      throw new ApiError(409, 'Вы уже участвуете');
    applyTx(db, user.id, 'chips', -t.entry, 'tournament_entry', t.kind);
    db.prepare('INSERT INTO tournament_entries VALUES (?,?,10000,0,?)').run(t.id, user.id, Date.now());
    touchPresence(user.id, 'tournament', null, t.game);
    return { tournament: tournamentView(t, user.id), wallet: wallet(db, user.id) };
  }));
  app.post('/api/tournaments/create-private', async (req) => {
    const user = req.user!; const b = body(req);
    const game = ['poker', 'blackjack', 'roulette', 'mixed'].includes(b.game) ? b.game : 'poker';
    const entry = Math.max(0, Math.min(10000, Math.floor(Number(b.entry) || 500)));
    const now = Date.now();
    const info = db.prepare('INSERT INTO tournaments(kind,game,entry,starts_at,ends_at,code,host_id,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run('private', game, entry, now, now + 15 * 60000, roomCode(), user.id, now);
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(Number(info.lastInsertRowid)) as any;
    return { tournament: tournamentView(t, user.id) };
  });
  app.post('/api/tournaments/score', async (req) => {
    // 6.0 audit: score is derived server-side from finished rounds since
    // joining (client-reported delta was farmable for 1st-place pearls).
    const user = req.user!; const b = body(req);
    const entry = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id=? AND user_id=?')
      .get(b.tournamentId, user.id) as any;
    if (!entry) throw new ApiError(404, 'Вы не в турнире');
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(b.tournamentId) as any;
    if (!t) throw new ApiError(404, 'Турнир не найден');
    const gameFilter = t.game && t.game !== 'mixed' ? 'AND game=?' : '';
    const args: any[] = [user.id, entry.joined_at];
    if (gameFilter) args.push(t.game);
    const net = db.prepare(`SELECT COALESCE(SUM(payout-bet),0) net FROM game_rounds
      WHERE user_id=? AND status='finished' AND created_at>=? ${gameFilter}`).get(...args) as any;
    const chips = Math.max(0, 10000 + net.net);
    db.prepare('UPDATE tournament_entries SET chips=? WHERE tournament_id=? AND user_id=?').run(chips, b.tournamentId, user.id);
    return { tournament: tournamentView(t, user.id) };
  });
  app.post('/api/tournaments/claim', async (req) => idempotent(db, req.user!.id, idemKey(req), () => {
    const user = req.user!;
    const t = db.prepare('SELECT * FROM tournaments WHERE id=?').get(body(req).tournamentId) as any;
    if (!t || Date.now() <= t.ends_at) throw new ApiError(409, 'Турнир ещё идёт');
    const entry = db.prepare('SELECT * FROM tournament_entries WHERE tournament_id=? AND user_id=?').get(t.id, user.id) as any;
    if (!entry || entry.claimed) throw new ApiError(409, 'Награда недоступна');
    const view = tournamentView(t, user.id);
    const place = view.table.findIndex((r: any) => r.userId === user.id) + 1;
    const claimUpd = db.prepare('UPDATE tournament_entries SET claimed=1 WHERE tournament_id=? AND user_id=? AND claimed=0').run(t.id, user.id);
    if (!claimUpd.changes) throw new ApiError(409, 'Награда недоступна');
    const prizes: Record<number, { pearls: number; title?: string }> = {
      1: { pearls: 50, title: 'Чемпион недели' }, 2: { pearls: 25 }, 3: { pearls: 15 },
    };
    const prize = prizes[place] ?? { pearls: 2 };
    applyTx(db, user.id, 'pearls', prize.pearls, 'tournament_prize', `${t.kind}:place${place}`);
    notify(db, user.id, 'tournament', `Турнир завершён: место ${place}`, `Награда: ${prize.pearls} жемчужин`, { tournamentId: t.id, place, link: 'tournaments' });
    if (place === 1) feed(user.id, 'tournament', `${fresh(user.id).nickname} выиграл турнир (${t.kind})`);
    return { place, prize, wallet: wallet(db, user.id) };
  }));

  // ---------- Leaderboards / hall of fame / feed ----------
  app.get('/api/leaderboards', async (req) => {
    const q = req.query as any;
    const period = ['today', 'week', 'month', 'all'].includes(q.period) ? q.period : 'all';
    const since = period === 'today' ? Date.now() - 86400000 : period === 'week' ? Date.now() - 7 * 86400000
      : period === 'month' ? Date.now() - 30 * 86400000 : 0;
    const category = q.category ?? 'level';
    let rows: any[] = [];
    const withPublic = (us: any[], value: (u: any) => any, extra?: (u: any) => any) => {
      const pub = publicUsers(us as UserRow[]);
      return us.map(u => ({ ...pub.get(u.id), value: value(u), ...(extra ? extra(u) : {}) }));
    };
    if (category === 'level' || category === 'xp')
      rows = withPublic(db.prepare('SELECT * FROM users ORDER BY xp DESC LIMIT 30').all() as UserRow[], u => u.xp);
    else if (category === 'multiplier')
      rows = withPublic(db.prepare('SELECT * FROM users WHERE max_multiplier>0 ORDER BY max_multiplier DESC LIMIT 30').all() as UserRow[],
        u => Math.round(u.max_multiplier * 100) / 100);
    else if (category === 'achievements')
      rows = withPublic(db.prepare(`SELECT u.*, COUNT(a.achievement_id) c FROM users u LEFT JOIN user_achievements a ON a.user_id=u.id
        GROUP BY u.id ORDER BY c DESC LIMIT 30`).all() as any[], u => u.c);
    else if (category === 'friends') {
      const me = req.user!.id;
      const ids = [me, ...(db.prepare(`SELECT CASE WHEN user_id=? THEN friend_id ELSE user_id END id FROM friends
        WHERE (user_id=? OR friend_id=?) AND status='accepted'`).all(me, me, me) as any[]).map(r => r.id)];
      const us = (db.prepare(`SELECT * FROM users WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) as UserRow[])
        .sort((a, b) => b.xp - a.xp);
      rows = withPublic(us, u => u.xp);
    } else if (category === 'country') {
      const me = fresh(req.user!.id);
      rows = withPublic(db.prepare('SELECT * FROM users WHERE country=? ORDER BY xp DESC LIMIT 30').all(me.country) as UserRow[], u => u.xp);
    } else if (String(category).startsWith('game:')) {
      const game = String(category).slice(5);
      rows = withPublic(db.prepare(`SELECT u.*, COUNT(r.id) c, SUM(CASE WHEN r.payout>r.bet THEN 1 ELSE 0 END) wins
        FROM users u JOIN game_rounds r ON r.user_id=u.id AND r.game=? AND r.status='finished' AND r.created_at>=?
        GROUP BY u.id ORDER BY wins DESC LIMIT 30`).all(game, since) as any[], u => u.wins ?? 0, u => ({ rounds: u.c }));
    } else if (category === 'tournaments') {
      rows = withPublic(db.prepare(`SELECT u.*, COUNT(e.tournament_id) c FROM users u JOIN tournament_entries e ON e.user_id=u.id AND e.claimed=1
        GROUP BY u.id ORDER BY c DESC LIMIT 30`).all() as any[], u => u.c);
    }
    return { category, period, rows, podium: rows.slice(0, 3) };
  });
  app.get('/api/feed', async (req) => {
    const me = req.user!.id;
    const rows = db.prepare(`SELECT * FROM feed_events
      WHERE user_id=? OR user_id IN (
        SELECT CASE WHEN user_id=? THEN friend_id ELSE user_id END FROM friends
        WHERE (user_id=? OR friend_id=?) AND status='accepted')
      ORDER BY id DESC LIMIT 40`).all(me, me, me, me) as any[];
    if (!rows.length) return { events: [] };
    const authorIds = [...new Set(rows.map(e => e.user_id))];
    const authors = db.prepare(`SELECT * FROM users WHERE id IN (${authorIds.map(() => '?').join(',')})`).all(...authorIds) as UserRow[];
    const pub = publicUsers(authors);
    const reactionsBy = new Map<number, { reaction: string; count: number }[]>();
    for (const r of db.prepare(`SELECT event_id, reaction, COUNT(*) c FROM feed_reactions
      WHERE event_id IN (${rows.map(() => '?').join(',')}) GROUP BY event_id, reaction`).all(...rows.map(e => e.id)) as any[]) {
      if (!reactionsBy.has(r.event_id)) reactionsBy.set(r.event_id, []);
      reactionsBy.get(r.event_id)!.push({ reaction: r.reaction, count: r.c });
    }
    return {
      events: rows.map(e => ({
        id: e.id, type: e.type, text: e.text, at: e.created_at,
        author: pub.get(e.user_id),
        reactions: reactionsBy.get(e.id) ?? [],
      })),
    };
  });
  app.post('/api/feed/react', async (req) => {
    const user = req.user!; const b = body(req);
    db.prepare('INSERT INTO feed_reactions VALUES (?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET reaction=excluded.reaction')
      .run(Number(b.eventId), user.id, String(b.reaction).slice(0, 8));
    return { ok: true };
  });
  app.get('/api/poker/history', async (req) => ({
    history: (db.prepare('SELECT summary, net, created_at FROM poker_hand_history WHERE user_id=? ORDER BY id DESC LIMIT 20')
      .all(req.user!.id) as any[]).map(h => ({ summary: h.summary, net: h.net, at: h.created_at })),
  }));
  app.get('/api/halls', async (req) => ({
    halls: HALLS.map(h => ({ ...h, unlocked: level(req.user!.id) >= h.level })),
  }));
}
