import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, fmt } from './api';
import { haptic, tg } from './telegram';
import Character, { type Item } from './Character';
import { flagOf } from './Social';
import type { Ctx } from './Games';
import { formatRewardLabel, humanLabel, isTechnicalLabel, Profile } from './Screens';

/**
 * 8.0: профиль-визитка, статистика, история, операции, уведомления,
 * промокоды, рефералы, поддержка, коллекции и админка.
 * Серверные ответы читаются защитно: поля могут отличаться, при отсутствии
 * эндпоинта показываем данные из /api/me или честное «пока недоступно».
 */

// api.ts умеет только GET/POST — для PUT/DELETE локальный помощник
// с теми же заголовками авторизации и идемпотентностью.
async function req(method: string, path: string, payload?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const initData = (tg as any)?.initData;
  if (initData) headers['x-init-data'] = initData;
  else {
    let id = 'player-guest';
    try { id = localStorage.getItem('lc-dev-user') || id; } catch { /* noop */ }
    headers['x-dev-user'] = id; headers['x-dev-name'] = 'Guest';
  }
  if (method !== 'GET') headers['x-idempotency-key'] = crypto.randomUUID();
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(path, {
      method, headers, signal: ctrl.signal,
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
    return data;
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('Соединение зависло — попробуйте ещё раз');
    throw e;
  } finally { window.clearTimeout(timer); }
}
const put = (p: string, b: unknown) => req('PUT', p, b);
const del = (p: string) => req('DELETE', p);

const arr = (x: any, ...keys: string[]): any[] => {
  if (Array.isArray(x)) return x;
  for (const k of keys) if (Array.isArray(x?.[k])) return x[k];
  return [];
};
const num = (x: any, d = 0) => (Number.isFinite(Number(x)) ? Number(x) : d);
const dt = (x: any) => {
  if (!x) return '—';
  const d = new Date(typeof x === 'number' && x < 1e12 ? x * 1000 : x);
  return Number.isNaN(d.getTime()) ? String(x) : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const dOnly = (x: any) => {
  if (!x) return '—';
  const d = new Date(typeof x === 'number' && x < 1e12 ? x * 1000 : x);
  return Number.isNaN(d.getTime()) ? String(x) : d.toLocaleDateString('ru-RU');
};
export const GAME_NAMES8: Record<string, string> = {
  poker: 'Покер', blackjack: 'Блэкджек', hilo: 'Hi-Lo', roulette: 'Рулетка',
  slots: 'Gold Seven', keno: 'Кено', scratch: 'Скретч', mines: 'Мины',
  plinko: 'Плинко', dice: 'Кости', coin: 'Орёл и решка', wheel: 'Колесо фортуны',
  durak: 'Дурак', billiard: 'Бильярд', billiard8: 'Бильярд 8 Ball', billiard9: 'Бильярд 9 Ball',
};
const gold = '#d4af37';
const chipBtn = (active: boolean): React.CSSProperties => ({
  padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 800, cursor: 'pointer',
  border: `1px solid ${active ? gold : 'rgba(212,175,55,.35)'}`,
  background: active ? 'rgba(212,175,55,.18)' : 'transparent', color: active ? '#ffe9b0' : '#cfc7b2',
});
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '10px 12px', borderRadius: 12, boxSizing: 'border-box',
  background: 'rgba(255,255,255,.05)', border: '1px solid rgba(212,175,55,.3)', color: 'inherit',
};

function shareTelegram(url: string, text: string) {
  const share = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  try { (tg as any)?.openTelegramLink?.(share) ?? window.open(share, '_blank'); }
  catch { window.open(share, '_blank'); }
}
async function copyText(ctx: Ctx, text: string) {
  try { await navigator.clipboard.writeText(text); ctx.toast('Скопировано'); }
  catch { ctx.toast(text); }
}


const SLOT_SYMBOL_NAMES: Record<string,string> = { cherry:'Вишня', wild:'Wild', bell:'Колокол', bar:'BAR', diamond:'Бриллиант', seven_gold:'Золотая семёрка', scatter:'Scatter', star:'Звезда', gem_purple:'Аметист', moon:'Луна', crown:'Корона', horseshoe:'Подкова', lemon:'Лимон' };
const spinLabel = (spin:any): string => {
  if (spin == null) return '';
  if (typeof spin !== 'object') return String(spin);
  const reels = Array.isArray(spin.reels) ? spin.reels.map((x:any)=>SLOT_SYMBOL_NAMES[typeof x==='string'?x:x?.id] ?? String(typeof x==='string'?x:x?.id ?? 'символ')).join(' · ') : '';
  const win = spin.winSymbol ? ` · линия: ${SLOT_SYMBOL_NAMES[typeof spin.winSymbol==='string'?spin.winSymbol:spin.winSymbol.id] ?? spin.winSymbol}${spin.winCount?` ×${spin.winCount}`:''}` : '';
  return reels ? `${reels}${win}` : 'комбинация барабанов';
};

/* ---------------- Коллекции ---------------- */

export function CollectionsBlock({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [cols, setCols] = useState<any[] | null>(null);
  const [claiming, setClaiming] = useState('');
  const load = useCallback(() => {
    api.get('/api/collections').then(r => setCols(arr(r, 'collections'))).catch(() => {});
  }, []);
  useEffect(() => {
    let alive = true;
    api.get('/api/collections')
      .then(r => { if (alive) setCols(arr(r, 'collections')); })
      .catch(() => {
        // fallback: группируем каталог по полю collection, если сервер его отдаёт
        const owned = new Set<string>(ctx.me.inventory ?? []);
        const by = new Map<string, any>();
        for (const i of items as any[]) {
          if (!i.collection) continue;
          const c = by.get(i.collection) ?? { id: i.collection, name: i.collection, total: 0, owned: 0, items: [] };
          c.total++; if (owned.has(i.id)) c.owned++;
          c.items.push(i); by.set(i.collection, c);
        }
        if (alive) setCols([...by.values()]);
      });
    return () => { alive = false; };
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cols || cols.length === 0) return null;
  const owned = new Set<string>(ctx.me.inventory ?? []);
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>Коллекции</h3>
      {cols.map((c: any) => {
        const list = arr(c, 'items', 'itemIds');
        const total = num(c.total ?? c.count ?? list.length);
        const have = num(c.owned ?? c.have ?? list.filter((i: any) => owned.has(i.id ?? i)).length);
        const done = total > 0 && have >= total;
        return (
          <div key={c.id ?? c.name} style={{ padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <b>{c.name ?? c.id}</b>
              <span style={{ color: done ? '#ffe9b0' : undefined, fontWeight: 900 }}>{have}/{total}</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,.08)', marginTop: 6, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${total ? Math.min(100, have / total * 100) : 0}%`, background: gold }} />
            </div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>
              {done
                ? `Коллекция собрана${c.bonus ? ` · бонус: ${formatRewardLabel(c.bonus, items)}` : ''}`
                : (c.bonus ? `Бонус за полную коллекцию: ${formatRewardLabel(c.bonus, items)}` : 'Соберите все предметы коллекции — получите косметический бонус')}
            </div>
            {done && !c.bonusClaimed && (
              <button className="btn btn-gold" style={{ marginTop: 8, padding: '8px 14px' }} disabled={claiming === c.id}
                onClick={async () => {
                  setClaiming(c.id);
                  try { await api.post(`/api/collections/${c.id}/claim`); ctx.toast('Бонус коллекции получен'); load(); await ctx.refresh(); }
                  catch (e: any) { ctx.toast(e.message); }
                  finally { setClaiming(''); }
                }}>Забрать бонус коллекции</button>
            )}
            {done && c.bonusClaimed && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Бонус уже получен ✓</div>}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- Уведомления ---------------- */

const NOTIF_ICONS: Record<string, string> = {
  friend_request: '👥', friend_accepted: '🤝', table_invite: '🃏', room_invite: '🃏',
  achievement: '🏅', level_up: '⭐', reward: '🎁', tournament: '🏆',
  message: '💬', system: '📣', update: '✨', promo: '🎟', support: '🛟', referral: '👥',
};
const NOTIF_CATS: [string, string][] = [
  ['friends', 'Друзья и приглашения'], ['rewards', 'Награды и уровни'],
  ['tournaments', 'Турниры'], ['messages', 'Сообщения'], ['system', 'Системные'],
];
/* Категории фильтра центра уведомлений */
const NOTIF_FILTERS: [string, string][] = [
  ['all', 'Все'], ['rewards', '🎁 Награды'], ['friends', '👥 Друзья'],
  ['games', '🃏 Игровые события'], ['system', '📣 Системные'],
];
function notifCategory(n: any): string {
  const t = String(n.type ?? '');
  if (/friend|message|referral/.test(t)) return 'friends';
  if (/reward|level|achievement|bonus|promo|quest|wheel/.test(t)) return 'rewards';
  if (/table|room|tournament|game|match|invite/.test(t)) return 'games';
  return 'system';
}
const NOTIF_ACTION: Record<string, string> = {
  friends: 'Открыть друзей', messages: 'Открыть сообщения', tournaments: 'Открыть турниры',
  games: 'Перейти к игре', support: 'Открыть поддержку', profile: 'Открыть профиль',
  rewards: 'Забрать награду', wheel: 'К колесу фортуны',
};

/** Центр доступных наград: бонус, уровни, задания, колесо.
 *  «Забрать доступные» — последовательно, с защитой от повтора (busy +
 *  серверная идемпотентность/409 на уже полученное). */
export function RewardsCenter({ ctx, claimingAll, setClaimingAll, onNavigate }: {
  ctx: Ctx; claimingAll?: boolean; setClaimingAll?: (v: boolean) => void;
  onNavigate?: (target: string) => void;
}) {
  const [localBusy, setLocalBusy] = useState(false);
  const busy = claimingAll ?? localBusy;
  const setBusy = setClaimingAll ?? setLocalBusy;
  const me = ctx.me ?? {};
  const bonusReady = me.dailyBonus?.canClaim === true;
  const bonusAmount = num(me.dailyBonus?.nextReward ?? me.dailyBonus?.reward);
  const levelRewards = (me.levelRewards ?? []).filter((r: any) => r.available);
  const questRewards = (me.quests ?? []).filter((q: any) => q.done && !q.claimed);
  const wheelReady = me.wheel?.available === true || me.fortuneWheel?.available === true;
  const claimable = (bonusReady ? 1 : 0) + levelRewards.length + questRewards.length;
  const claimAll = async () => {
    if (busy || claimable === 0) return;
    setBusy(true);
    let got = 0;
    try {
      if (bonusReady) { await api.post('/api/daily-bonus/claim'); got++; }
    } catch { /* уже получен — не ошибка для остальных */ }
    try {
      if (levelRewards.length) { await api.post('/api/levels/claim-all'); got += levelRewards.length; }
    } catch { /* noop */ }
    for (const q of questRewards) {
      try { await api.post('/api/quests/claim', { questId: q.id }); got++; } catch { /* noop */ }
    }
    setBusy(false);
    await ctx.refresh().catch(() => {});
    ctx.toast(got > 0 ? `Награды получены: ${got}` : 'Доступных наград больше нет');
  };
  const rows: [string, string, boolean][] = [
    ['🎁 Ежедневный бонус', bonusReady ? `+${fmt(bonusAmount)} фишек` : 'уже получен сегодня', bonusReady],
    ['⭐ Награды за уровни', levelRewards.length ? `доступно: ${levelRewards.length}` : 'нет доступных', levelRewards.length > 0],
    ['📋 Награды за задания', questRewards.length ? `доступно: ${questRewards.length}` : 'нет доступных', questRewards.length > 0],
    ['🎡 Колесо фортуны', wheelReady ? 'доступно' : 'по таймеру активной игры', wheelReady],
  ];
  return (
    <div className="card" style={{ marginTop: 10, borderColor: 'rgba(212,175,55,.55)' }}>
      <h3 style={{ marginTop: 0 }}>Доступно к получению</h3>
      {rows.map(([name, note, ready]) => (
        <div key={name} className="lb-row">
          <span>{name}</span>
          <span style={{ fontWeight: 800, color: ready ? '#ffe9b0' : undefined }}>{note}</span>
        </div>
      ))}
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn btn-gold" disabled={busy || claimable === 0} onClick={claimAll}>
          {busy ? 'Начисляем…' : `Забрать доступные награды${claimable ? ` (${claimable})` : ''}`}
        </button>
        {wheelReady && onNavigate && (
          <button className="btn btn-ghost" onClick={() => onNavigate('wheel')}>К колесу фортуны</button>
        )}
      </div>
    </div>
  );
}

export function NotificationsCenter({ ctx, onNavigate }: { ctx: Ctx; onNavigate?: (target: string) => void }) {
  const [list, setList] = useState<any[] | null>(null);
  const [filter, setFilter] = useState('all');
  const [claimingAll, setClaimingAll] = useState(false);
  const [prefs, setPrefs] = useState<Record<string, boolean>>(
    () => ctx.me.settings?.notificationPrefs ?? ctx.me.settings?.notifications ?? {});
  const load = useCallback(async () => {
    try { setList(arr(await api.get('/api/notifications'), 'notifications', 'items')); }
    catch { setList(arr(ctx.me.notifications)); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<any>) => {
    try { await fn(); await load(); await ctx.refresh().catch(() => {}); }
    catch (e: any) { ctx.toast(e.message); }
  };
  const open = (n: any) => {
    if (!n.read && !n.readAt) act(() => api.post('/api/notifications/read', { id: n.id }));
    const target = n.data?.link ?? n.target ?? n.link ?? n.section ?? (
      /friend|message/.test(n.type ?? '') ? 'friends' :
      /tournament/.test(n.type ?? '') ? 'tournaments' :
      /table|room/.test(n.type ?? '') ? 'games' :
      /support/.test(n.type ?? '') ? 'support' : 'profile');
    onNavigate?.(String(target));
  };
  const savePrefs = async (next: Record<string, boolean>) => {
    setPrefs(next);
    try { await api.post('/api/settings', { notificationPrefs: next }); } catch { /* noop */ }
  };

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h2 style={{ flex: 1, margin: '8px 0' }}>Уведомления</h2>
        <button className="btn btn-ghost" style={{ padding: '8px 12px' }}
          onClick={() => act(() => api.post('/api/notifications/read-all'))}>Прочитать все</button>
      </div>
      <RewardsCenter ctx={ctx} claimingAll={claimingAll} setClaimingAll={setClaimingAll} onNavigate={onNavigate} />
      <div className="cat-row" style={{ marginTop: 10 }}>
        {NOTIF_FILTERS.map(([id, name]) => {
          const count = id === 'all' ? (list ?? []).length
            : (list ?? []).filter((n: any) => notifCategory(n) === id).length;
          return (
            <button key={id} className={`cat-chip ${filter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>
              {name}{count ? ` · ${count}` : ''}
            </button>
          );
        })}
      </div>
      {list === null && <div className="card">Загружаем…</div>}
      {list !== null && list.length === 0 && <div className="card" style={{ textAlign: 'center' }}>Пока пусто. Здесь появятся заявки в друзья, приглашения за стол, награды и новости игры.</div>}
      {list !== null && list.length > 0 && (list ?? []).filter((n: any) => filter === 'all' || notifCategory(n) === filter).length === 0 &&
        <div className="card" style={{ marginTop: 8, textAlign: 'center' }}>В этой категории уведомлений нет.</div>}
      {(list ?? []).filter((n: any) => filter === 'all' || notifCategory(n) === filter).map((n: any) => {
        const unread = !n.read && !n.readAt;
        return (
          <div key={n.id} className="card" style={{ marginTop: 8, opacity: unread ? 1 : 0.72, borderColor: unread ? 'rgba(212,175,55,.55)' : undefined }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{ fontSize: 22 }}>{NOTIF_ICONS[n.type] ?? '🔔'}</div>
              <button onClick={() => open(n)} style={{ flex: 1, textAlign: 'left', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}>
                <div style={{ fontWeight: 900 }}>{isTechnicalLabel(n.title ?? n.text) ? humanLabel(n.type, undefined, 'Уведомление') : (n.title ?? n.text)}</div>
                {n.body && !isTechnicalLabel(n.body) && <div className="muted">{n.body}</div>}
                <div className="muted" style={{ fontSize: 12 }}>{dt(n.createdAt ?? n.ts)}</div>
              </button>
              {(() => {
                const target = String(n.data?.link ?? n.target ?? n.link ?? n.section ?? '');
                const label = NOTIF_ACTION[target] ?? (notifCategory(n) === 'rewards' ? 'Забрать награду' : '');
                return label ? (
                  <button className="btn btn-ghost" style={{ padding: '6px 10px', flex: 'none', fontSize: 12.5 }}
                    onClick={() => open(n)}>{label}</button>
                ) : null;
              })()}
              {unread && <span style={{ width: 9, height: 9, borderRadius: '50%', background: gold, flex: 'none', marginTop: 6 }} />}
              <button aria-label="Закрыть уведомление" className="btn btn-ghost"
                style={{ width: 32, height: 32, padding: 0, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10 }}
                onClick={() => act(() => del(`/api/notifications/${n.id}`))}>✕</button>
            </div>
          </div>
        );
      })}
      <div className="card" style={{ marginTop: 14 }}>
        <h3 style={{ marginTop: 0 }}>Категории уведомлений</h3>
        {NOTIF_CATS.map(([id, name]) => (
          <label key={id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', cursor: 'pointer' }}>
            <span>{name}</span>
            <input type="checkbox" checked={prefs[id] !== false}
              onChange={e => savePrefs({ ...prefs, [id]: e.target.checked })} />
          </label>
        ))}
        <div className="muted" style={{ fontSize: 12.5 }}>Сообщения в Telegram отправляются только с вашего согласия и без навязчивых напоминаний.</div>
      </div>
    </div>
  );
}

/* ---------------- Статистика и витрина ---------------- */

const PERIODS: [string, string][] = [['today', 'Сегодня'], ['week', 'Неделя'], ['month', 'Месяц'], ['all', 'Всё время']];

function StatGrid({ s }: { s: any }) {
  const rounds = num(s.rounds), wins = num(s.wins), losses = num(s.losses ?? Math.max(0, rounds - wins));
  const cells: [string, string][] = [
    [fmt(rounds), 'раундов'], [fmt(wins), 'побед'], [fmt(losses), 'поражений'],
    [`${s.winRate != null ? num(s.winRate).toFixed(1) : rounds ? (wins / rounds * 100).toFixed(1) : '0'}%`, 'процент побед'],
    [fmt(num(s.biggestWin)), 'самый большой выигрыш'],
    [`×${num(s.maxMultiplier).toFixed(2)}`, 'макс. множитель'],
    [GAME_NAMES8[s.favoriteGame] ?? s.favoriteGame ?? '—', 'любимая игра'],
    [s.timeInAppSeconds != null ? `${Math.floor(num(s.timeInAppSeconds) / 3600)} ч ${Math.floor(num(s.timeInAppSeconds) % 3600 / 60)} мин` : '—', 'время в приложении'],
    [fmt(num(s.tournamentsCompleted ?? s.tournaments)), 'турниров завершено'],
    [fmt(num(s.achievements)), 'достижений'],
    [fmt(num(s.items)), 'предметов'],
    [fmt(num(s.friends)), 'друзей'],
  ];
  return (
    <div className="stat-grid">
      {cells.map(([v, label]) => <div key={label} className="stat-box"><b>{v}</b><span>{label}</span></div>)}
    </div>
  );
}

function StatsBlock({ ctx }: { ctx: Ctx }) {
  const [period, setPeriod] = useState('all');
  const [stats, setStats] = useState<any>(null);
  useEffect(() => {
    let alive = true;
    api.get(`/api/stats?period=${period}`)
      .then(r => { if (alive) setStats(r.stats ?? r); })
      .catch(() => { if (alive) setStats(ctx.me.stats ?? {}); });
    return () => { alive = false; };
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = stats ?? ctx.me.stats ?? {};
  const perGame = s.perGame ?? ctx.me.stats?.perGame ?? {};
  return (
    <div>
      <div className="cat-row" style={{ marginTop: 10 }}>
        {PERIODS.map(([id, name]) => (
          <button key={id} className={`cat-chip ${period === id ? 'active' : ''}`} onClick={() => setPeriod(id)}>{name}</button>
        ))}
      </div>
      <StatGrid s={s} />
      {Object.keys(perGame).length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>По играм</h3>
          {Object.entries(perGame).map(([game, g]: any) => (
            <div key={game} className="lb-row">
              <span>{GAME_NAMES8[game] ?? game}</span>
              <span className="muted">
                {fmt(num(g.rounds))} раундов · {fmt(num(g.wins))} побед
                {g.net != null ? ` · ${num(g.net) >= 0 ? '+' : ''}${fmt(num(g.net))}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ShowcaseEditor({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const me = ctx.me;
  const initial = me.showcase ?? me.settings?.showcase ?? {};
  const [ach, setAch] = useState<string[]>(initial.achievements ?? me.settings?.pinnedAchievements ?? []);
  const [its, setIts] = useState<string[]>(initial.items ?? []);
  const [title, setTitle] = useState<string>(initial.title ?? me.settings?.title ?? '');
  const [bg, setBg] = useState<string>(initial.background ?? me.equipped?.background ?? '');
  const [outfit, setOutfit] = useState<string>(initial.outfit ?? '');
  const [busy, setBusy] = useState(false);
  const owned = items.filter(i => (me.inventory ?? []).includes(i.id));
  const unlocked = (me.achievements ?? []).filter((a: any) => a.unlocked);
  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter(x => x !== id) : [...list.slice(-2), id]);
  const save = async () => {
    setBusy(true);
    const body = { achievements: ach.slice(0, 3), items: its.slice(0, 3), title, background: bg, outfit };
    try {
      await put('/api/profile/showcase', body);
      ctx.toast('Витрина сохранена'); await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  const pickRow = (label: string, options: { id: string; name: string }[], selected: string[], onPick: (id: string) => void) => (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontWeight: 900, marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {options.length === 0 && <span className="muted">Пока нечего выбрать</span>}
        {options.map(o => (
          <button key={o.id} style={chipBtn(selected.includes(o.id))} onClick={() => onPick(o.id)}>{o.name}</button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>Витрина профиля</h3>
      <div className="muted">Три любимых достижения, три редких предмета, титул, фон и любимый образ — это видят другие игроки.</div>
      {pickRow(`Достижения (${ach.length}/3)`, unlocked.map((a: any) => ({ id: a.id, name: `${a.icon ?? '🏅'} ${a.name}` })), ach, id => toggle(ach, setAch, id))}
      {pickRow(`Предметы (${its.length}/3)`, owned.slice(0, 40).map(i => ({ id: i.id, name: i.name })), its, id => toggle(its, setIts, id))}
      {pickRow('Титул', owned.filter(i => i.category === 'title').map(i => ({ id: i.name, name: i.name })), [title], id => setTitle(title === id ? '' : id))}
      {pickRow('Фон профиля', owned.filter(i => i.category === 'background').map(i => ({ id: i.id, name: i.name })), [bg], id => setBg(bg === id ? '' : id))}
      {pickRow('Любимый образ', arr(me.settings?.outfits, 'outfits').map((o: any) => ({ id: o.name ?? o.id, name: o.name ?? o.id })), [outfit], id => setOutfit(outfit === id ? '' : id))}
      <button className="btn btn-gold" style={{ marginTop: 14, width: '100%' }} disabled={busy} onClick={save}>Сохранить витрину</button>
    </div>
  );
}

/* ---------------- История игр и операции ---------------- */

function HistoryBlock({ ctx }: { ctx: Ctx }) {
  const [rows, setRows] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [game, setGame] = useState('all');
  const [result, setResult] = useState('all');
  const [minBet, setMinBet] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [openId, setOpenId] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [fairMsg, setFairMsg] = useState<Record<string, string>>({});

  const load = useCallback(async (pg: number, replace: boolean) => {
    setBusy(true);
    try {
      const q = new URLSearchParams({ page: String(pg) });
      if (game !== 'all') q.set('game', game);
      if (result !== 'all') q.set('result', result);
      if (minBet) q.set('minBet', minBet);
      if (dateFrom) q.set('from', dateFrom);
      if (dateTo) q.set('to', dateTo);
      const r = await api.get(`/api/history?${q}`);
      const list = arr(r, 'rounds');
      setRows(prev => replace ? list : [...prev, ...list]);
      setHasMore(pg < num(r.pages, 1));
      setPage(pg);
    } catch (e: any) { ctx.toast(e.message); setHasMore(false); }
    finally { setBusy(false); }
  }, [game, result, minBet, dateFrom, dateTo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(1, true); }, [game, result]); // eslint-disable-line react-hooks/exhaustive-deps

  const verify = async (r: any) => {
    const f = r.provablyFair ?? {};
    try {
      const res = await api.post('/api/fair/verify', {
        game: r.game, serverSeed: f.serverSeed, clientSeed: f.clientSeed,
        nonce: f.nonce, rows: f.rows, mines: f.mines,
      });
      setFairMsg(m => ({ ...m, [r.id]: `Проверка: ${JSON.stringify(res).slice(0, 160)}` }));
    } catch (e: any) { setFairMsg(m => ({ ...m, [r.id]: e.message })); }
  };

  return (
    <div>
      <h2 style={{ margin: '8px 0' }}>История игр</h2>
      <div className="cat-row">
        <button className={`cat-chip ${game === 'all' ? 'active' : ''}`} onClick={() => setGame('all')}>Все игры</button>
        {Object.entries(GAME_NAMES8).map(([id, name]) => (
          <button key={id} className={`cat-chip ${game === id ? 'active' : ''}`} onClick={() => setGame(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        {[['all', 'Все'], ['win', 'Выигрыши'], ['loss', 'Проигрыши']].map(([id, name]) => (
          <button key={id} className={`cat-chip ${result === id ? 'active' : ''}`} onClick={() => setResult(id)}>{name}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <input style={inputStyle} type="number" inputMode="numeric" placeholder="Ставка от"
          value={minBet} onChange={e => setMinBet(e.target.value)} />
        <button className="btn btn-ghost" onClick={() => load(1, true)}>Применить</button>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
        <input style={inputStyle} type="date" aria-label="Дата с" value={dateFrom}
          onChange={e => setDateFrom(e.target.value)} />
        <span className="muted">—</span>
        <input style={inputStyle} type="date" aria-label="Дата по" value={dateTo}
          onChange={e => setDateTo(e.target.value)} />
        {(dateFrom || dateTo) && (
          <button className="btn btn-ghost" onClick={() => { setDateFrom(''); setDateTo(''); }}>Сбросить</button>
        )}
      </div>
      {rows.length === 0 && !busy && <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>Раундов по этим фильтрам нет.</div>}
      {rows.filter((r: any) => {
        const t = new Date(r.createdAt ?? r.ts).getTime();
        if (dateFrom && t < new Date(`${dateFrom}T00:00:00`).getTime()) return false;
        if (dateTo && t > new Date(`${dateTo}T23:59:59`).getTime()) return false;
        return true;
      }).map((r: any) => {
        const bet = num(r.bet ?? r.stake), payout = num(r.payout);
        const net = r.net != null ? num(r.net) : payout - bet;
        const fair = r.provablyFair ?? null;
        return (
          <div key={r.id} className="card" style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <b>{humanLabel(`${r.game}:${r.id}`)}</b>
              <span style={{ fontWeight: 900, color: net >= 0 ? '#7be3a8' : '#ff9d9d' }}>{net >= 0 ? '+' : ''}{fmt(net)}</span>
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              {dt(r.createdAt ?? r.ts)} · ставка {fmt(bet)} · выплата {fmt(payout)}
              {r.multiplier != null ? ` · ×${num(r.multiplier).toFixed(2)}` : ''}
              {r.result?.spin != null ? ` · выпало ${spinLabel(r.result.spin)}` : r.result?.roll != null ? ` · выпало ${r.result.roll}` : r.result?.matches != null ? ` · совпадений ${r.result.matches}` : r.result?.cell != null ? ` · ячейка ×${r.result.multiplier}` : ''}
              {r.balanceBefore != null && r.balanceAfter != null
                ? ` · баланс ${fmt(num(r.balanceBefore))} → ${fmt(num(r.balanceAfter))}` : ''}
            </div>
            <button className="btn btn-ghost" style={{ marginTop: 8, padding: '7px 12px' }}
              onClick={() => setOpenId(openId === r.id ? null : r.id)}>
              {openId === r.id ? 'Скрыть подробности' : 'Подробности раунда'}
            </button>
            {openId === r.id && (
              <div className="muted" style={{ fontSize: 13, marginTop: 8, lineHeight: 1.6 }}>
                Игра: {GAME_NAMES8[r.game] ?? humanLabel(r.game)}<br />
                Дата: {dt(r.createdAt ?? r.ts)}<br />
                Ставка: {fmt(bet)} · Выплата: {fmt(payout)} · Чистый результат: {net >= 0 ? '+' : ''}{fmt(net)}
                {r.multiplier != null && <><br />Множитель: ×{num(r.multiplier).toFixed(2)}</>}
                {r.balanceBefore != null && r.balanceAfter != null &&
                  <><br />Баланс: {fmt(num(r.balanceBefore))} → {fmt(num(r.balanceAfter))}</>}
                {r.status && <><br />Статус: {humanLabel(r.status, undefined, 'завершён')}</>}
              </div>
            )}
            {fair?.serverSeed && (
              <button className="btn btn-ghost" style={{ marginTop: 8, padding: '7px 12px' }} onClick={() => verify(r)}>
                Проверить provably fair
              </button>
            )}
            {fairMsg[r.id] && <div className="muted" style={{ fontSize: 12, marginTop: 6, wordBreak: 'break-all' }}>{fairMsg[r.id]}</div>}
          </div>
        );
      })}
      {hasMore && (
        <button className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} disabled={busy}
          onClick={() => load(page + 1, false)}>{busy ? 'Загружаем…' : 'Ещё'}</button>
      )}
    </div>
  );
}

const OP_ICONS: [RegExp, string][] = [
  [/bet|stake|game/i, '🎲'], [/payout|win/i, '🏆'], [/shop|buy|purchase/i, '🛍'],
  [/bonus|daily/i, '🎁'], [/achievement/i, '🏅'], [/level/i, '⭐'], [/tournament/i, '🏆'],
  [/pearl/i, '💎'], [/compens/i, '🛟'], [/refund/i, '↩️'], [/promo/i, '🎟'], [/referral/i, '👥'],
];


function OperationsBlock({ ctx }: { ctx: Ctx }) {
  const [filter, setFilter] = useState('all');
  const [rows, setRows] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (pg: number, replace: boolean) => {
    setBusy(true);
    try {
      const r = await api.get(`/api/operations?page=${pg}`);
      const list = arr(r, 'operations');
      setRows(prev => replace ? list : [...prev, ...list]);
      setHasMore(pg < num(r.pages, 1));
      setPage(pg);
    } catch (e: any) { ctx.toast(e.message); setHasMore(false); }
    finally { setBusy(false); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(1, true); }, [load]);
  return (
    <div>
      <h2 style={{ margin: '8px 0' }}>Мои операции</h2>
      <div className="muted">Баланс: {fmt(ctx.me.wallet.chips)} фишек · {fmt(ctx.me.wallet.pearls)} жемчужин. Каждая операция записана в историю операций сервера.</div>
      <div className="cat-row" style={{ marginTop: 8 }}>
        {[['all', 'Все'], ['in', 'Начисления'], ['out', 'Списания'], ['rewards', 'Награды'], ['purchases', 'Покупки']].map(([id, name]) => (
          <button key={id} className={`cat-chip ${filter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>{name}</button>
        ))}
      </div>
      {rows.length === 0 && !busy && <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>Операций пока нет.</div>}
      {rows.filter((o: any) => {
        const amount = num(o.amount); const t = String(o.type ?? '');
        if (filter === 'in') return amount > 0;
        if (filter === 'out') return amount < 0;
        if (filter === 'rewards') return /bonus|reward|achievement|quest|level|wheel|promo|referral|collection|rescue/.test(t);
        if (filter === 'purchases') return /shop|buy|vip|nickname|scratch_buy|entry/.test(t);
        return true;
      }).map((o: any) => {
        const delta = o.currency === 'pearls' ? 0 : num(o.amount);
        const pearls = o.currency === 'pearls' ? num(o.amount) : 0;
        const icon = OP_ICONS.find(([re]) => re.test(`${o.type ?? ''} ${o.description ?? ''}`))?.[1] ?? '•';
        return (
          <div key={o.id} className="card" style={{ marginTop: 8, display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ fontSize: 20 }}>{icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800 }}>{o.source && !isTechnicalLabel(o.source) ? o.source : humanLabel(o.type, undefined, 'Операция')}{o.ref ? ` · ${humanLabel(o.ref, undefined, '')}` : ''}</div>
              <div className="muted" style={{ fontSize: 12 }}>№{o.id} · {dt(o.createdAt ?? o.ts)}
                {o.balanceBefore != null && o.balanceAfter != null
                  ? ` · баланс ${fmt(num(o.balanceBefore))} → ${fmt(num(o.balanceAfter))}`
                  : o.balanceAfter != null ? ` · баланс ${fmt(num(o.balanceAfter))}` : ''}</div>
            </div>
            <div style={{ textAlign: 'right', fontWeight: 900 }}>
              {delta !== 0 && <div style={{ color: delta > 0 ? '#7be3a8' : '#ff9d9d' }}>{delta > 0 ? '+' : ''}{fmt(delta)}</div>}
              {pearls !== 0 && <div style={{ color: '#9fd8ff' }}>{pearls > 0 ? '+' : ''}{fmt(pearls)} 💎</div>}
            </div>
          </div>
        );
      })}
      {hasMore && (
        <button className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} disabled={busy}
          onClick={() => load(page + 1, false)}>{busy ? 'Загружаем…' : 'Ещё'}</button>
      )}
    </div>
  );
}

/* ---------------- Промокод, рефералы, поддержка ---------------- */

function PromoBlock({ ctx }: { ctx: Ctx }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const activate = async () => {
    if (!code.trim()) return;
    setBusy(true); setResult('');
    try {
      const r = await api.post('/api/promocode/activate', { code: code.trim() });
      const reward = r.granted ?? r.reward ?? r;
      const parts = [
        reward.chips ? `+${fmt(num(reward.chips))} фишек` : '',
        reward.pearls ? `+${fmt(num(reward.pearls))} жемчужин` : '',
        reward.itemId ? `предмет ${reward.itemId}` : '',
        reward.frame ? `рамка ${reward.frame}` : '',
        reward.background ? `фон ${reward.background}` : '',
        reward.title ? `титул «${reward.title}»` : '',
      ].filter(Boolean);
      setResult(`Промокод применён${parts.length ? `: ${parts.join(', ')}` : ''}`);
      haptic('success'); setCode('');
      await ctx.refresh();
    } catch (e: any) { setResult(e.message); haptic('error'); }
    finally { setBusy(false); }
  };
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>🎟 Активировать промокод</h3>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={inputStyle} placeholder="Введите код" value={code} maxLength={64}
          onChange={e => setCode(e.target.value.toUpperCase())}
          onKeyDown={e => { if (e.key === 'Enter') activate(); }} />
        <button className="btn btn-gold" disabled={busy || !code.trim()} onClick={activate}>
          {busy ? '…' : 'Применить'}
        </button>
      </div>
      {result && <div style={{ marginTop: 10, fontWeight: 800 }}>{result}</div>}
    </div>
  );
}

function ReferralBlock({ ctx }: { ctx: Ctx }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => { api.get('/api/referral').then(setData).catch(() => setData({})); }, []);
  const code = data?.code ?? ctx.me.referral?.code ?? `LC${ctx.me.user.gameId}`;
  const link = data?.link ?? ctx.me.referral?.link ?? `https://t.me/meta_instaaa_bot?start=ref_${code}`;
  const invited = arr(data, 'invited', 'friends', 'list');
  const rewards: any[] = [];
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>👥 Пригласить друзей</h3>
      <div className="muted">Награда — за регистрацию приглашённого друга и знакомство с игрой. Без привязки к его ставкам и проигрышам.</div>
      <div style={{ marginTop: 10, fontWeight: 900 }}>Ваш код: {code}</div>
      <div className="muted" style={{ wordBreak: 'break-all', fontSize: 13 }}>{link}</div>
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn btn-ghost" onClick={() => copyText(ctx, link)}>Копировать ссылку</button>
        <button className="btn btn-gold" onClick={() => shareTelegram(link, 'Заходи в Lucky Chips — клуб виртуальных фишек 🎰')}>
          Отправить в Telegram
        </button>
      </div>
      <div style={{ marginTop: 12, fontWeight: 900 }}>
        Приглашено: {fmt(num(data?.invitedCount ?? invited.length))}
        {data?.earnedChips != null ? ` · заработано: +${fmt(num(data.earnedChips))} фишек` : ''}
        {data?.rewards ? ` · награда: +${fmt(num(data.rewards.inviterChips))} вам, +${fmt(num(data.rewards.inviteeChips))} другу` : ''}
      </div>
      {invited.map((u: any, i: number) => (
        <div key={u.id ?? i} className="lb-row">
          <span>{flagOf(u.country)} {u.nickname ?? `ID ${u.game_id ?? u.invitee_id}`}</span>
          <span className="muted">+{fmt(num(u.inviter_reward))} · {dOnly(u.created_at)}</span>
        </div>
      ))}
      {rewards.length > 0 && (
        <>
          <div style={{ fontWeight: 900, marginTop: 10 }}>История наград</div>
          {rewards.map((r: any, i: number) => (
            <div key={r.id ?? i} className="lb-row">
              <span>{r.description ?? 'Реферальная награда'}</span>
              <span style={{ color: '#7be3a8', fontWeight: 900 }}>
                +{fmt(num(r.chips ?? r.amount))}{r.pearls ? ` · +${fmt(num(r.pearls))} 💎` : ''}
              </span>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

const SUPPORT_CATS: [string, string][] = [
  ['game_error', 'Ошибка игры'], ['balance', 'Проблема с балансом'], ['missing_item', 'Пропавший предмет'],
  ['profile', 'Ошибка профиля'], ['complaint', 'Жалоба на пользователя'],
  ['suggestion', 'Предложение'], ['other', 'Другое'],
];
const SUPPORT_STATUS: Record<string, string> = {
  new: 'Новое', open: 'Новое', in_progress: 'В обработке', waiting: 'Ожидается ответ',
  answered: 'Ожидается ответ', resolved: 'Решено', closed: 'Закрыто',
};

function SupportBlock({ ctx }: { ctx: Ctx }) {
  const [tickets, setTickets] = useState<any[]>([]);
  const [openId, setOpenId] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [category, setCategory] = useState('game_error');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setTickets(arr(await api.get('/api/support'), 'tickets')); }
    catch { setTickets([]); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const openTicket = async (id: any) => {
    setOpenId(id); setMessages([]);
    try {
      const r = await api.get(`/api/support/${id}`);
      setMessages(arr(r, 'messages'));
    } catch { /* переписка может прийти в списке */ }
  };
  const create = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await api.post('/api/support', {
        category, subject: subject.trim() || SUPPORT_CATS.find(([id]) => id === category)?.[1],
        message: text.trim(),
        tech: {
          appVersion: '8.0', platform: (tg as any)?.platform ?? navigator.platform,
          language: ctx.me.settings?.language ?? navigator.language,
          viewport: `${window.innerWidth}×${window.innerHeight}`,
        },
      });
      ctx.toast(`Обращение ${r.ticket?.number ?? ''} создано`);
      setSubject(''); setText(''); await load();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <h2 style={{ margin: '8px 0' }}>Поддержка</h2>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Новое обращение</h3>
        <div className="cat-row">
          {SUPPORT_CATS.map(([id, name]) => (
            <button key={id} className={`cat-chip ${category === id ? 'active' : ''}`} onClick={() => setCategory(id)}>{name}</button>
          ))}
        </div>
        <input style={{ ...inputStyle, marginTop: 10 }} placeholder="Тема" value={subject} maxLength={120}
          onChange={e => setSubject(e.target.value)} />
        <textarea style={{ ...inputStyle, marginTop: 8, minHeight: 90 }} placeholder="Опишите проблему"
          value={text} maxLength={2000} onChange={e => setText(e.target.value)} />
        <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
          К обращению приложим только версию приложения, платформу и язык — без токенов и данных авторизации.
        </div>
        <button className="btn btn-gold" style={{ width: '100%', marginTop: 10 }} disabled={busy || !text.trim()} onClick={create}>
          Отправить обращение
        </button>
      </div>
      {tickets.map((t: any) => (
        <div key={t.id} className="card" style={{ marginTop: 8 }}>
          <button onClick={() => openTicket(t.id)}
            style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}>
            <b>{t.number ?? `№${t.id}`} · {t.subject ?? SUPPORT_CATS.find(([id]) => id === t.category)?.[1] ?? t.category}</b>
            <div className="muted" style={{ fontSize: 13 }}>
              {SUPPORT_STATUS[t.status] ?? t.status} · {dt(t.createdAt)}
            </div>
          </button>
          {openId === t.id && (
            <div style={{ marginTop: 10 }}>
              {(messages.length ? messages : arr(t, 'messages')).map((m: any, i: number) => (
                <div key={m.id ?? i} style={{
                  marginTop: 6, padding: '8px 10px', borderRadius: 12,
                  background: m.author === 'admin' ? 'rgba(212,175,55,.14)' : 'rgba(255,255,255,.05)',
                }}>
                  <div style={{ fontSize: 12, fontWeight: 900 }}>{m.author === 'admin' ? 'Поддержка' : 'Вы'} · {dt(m.created_at ?? m.createdAt)}</div>
                  <div>{m.text ?? m.body}</div>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input style={inputStyle} placeholder="Ваш ответ" value={reply} onChange={e => setReply(e.target.value)} />
                <button className="btn btn-gold" disabled={!reply.trim()} onClick={async () => {
                  try {
                    await api.post(`/api/support/${t.id}/reply`, { message: reply.trim() });
                    setReply(''); await openTicket(t.id); await load();
                  } catch (e: any) { ctx.toast(e.message); }
                }}>Отправить</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ---------------- Админка ---------------- */

function AdminBlock({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [dash, setDash] = useState<any>(null);
  const [denied, setDenied] = useState(false);
  const [view, setView] = useState<'dash' | 'users' | 'shop' | 'games' | 'promo' | 'support' | 'log'>('dash');
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<any[]>([]);
  const [user, setUser] = useState<any>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('1000');
  const [giftItem, setGiftItem] = useState('');
  const [promos, setPromos] = useState<any[]>([]);
  const [promoForm, setPromoForm] = useState({ code: '', chips: '1000', pearls: '0', maxActivations: '100', perUser: '1', startsAt: '', endsAt: '' });
  const [tickets, setTickets] = useState<any[]>([]);
  const [ticketReply, setTicketReply] = useState<Record<string, string>>({});
  const [log, setLog] = useState<any[]>([]);
  const [shopEdits, setShopEdits] = useState<Record<string, any>>({});
  const [shopItems, setShopItems] = useState<any[]>([]);
  const [adminReason, setAdminReason] = useState('');
  const [gameState, setGameState] = useState<Record<string, boolean>>({});
  const [ticketMsgs, setTicketMsgs] = useState<Record<string, any[]>>({});

  useEffect(() => {
    api.get('/api/admin/dashboard')
      .then(r => setDash(r.dashboard ?? r))
      .catch(() => setDenied(true));
  }, []);
  useEffect(() => {
    if (view === 'promo') api.get('/api/admin/promocodes').then(r => setPromos(arr(r, 'promocodes', 'items'))).catch(() => {});
    if (view === 'support') api.get('/api/admin/support').then(r => setTickets(arr(r, 'tickets', 'items'))).catch(() => {});
    if (view === 'log') api.get('/api/admin/log').then(r => setLog(arr(r, 'log', 'entries', 'items'))).catch(() => {});
    if (view === 'games') api.get('/api/admin/games').then(r => {
      const m: Record<string, boolean> = {};
      for (const g of arr(r, 'flags')) m[g.game] = g.enabled !== 0 && g.enabled !== false;
      setGameState(m);
    }).catch(() => {});
    if (view === 'shop') api.get('/api/admin/shop').then(r => setShopItems(arr(r, 'items'))).catch(() => {});
  }, [view]);

  if (denied) return <div className="card" style={{ marginTop: 12 }}>Админ-панель доступна только владельцу проекта. Доступ проверяется на сервере по OWNER_TELEGRAM_ID.</div>;
  if (!dash) return <div className="card" style={{ marginTop: 12 }}>Проверяем доступ…</div>;

  const search = async () => {
    try { setUsers(arr(await api.get(`/api/admin/users?q=${encodeURIComponent(q)}`), 'users', 'items')); }
    catch (e: any) { ctx.toast(e.message); }
  };
  const openUser = async (id: any) => {
    try { const r = await api.get(`/api/admin/users/${id}`); setUser(r); }
    catch (e: any) { ctx.toast(e.message); }
  };
  // Server contract: separate POST per action, reason is mandatory.
  const userAction = async (action: string, extra: any = {}) => {
    if (!reason.trim()) { ctx.toast('Укажите причину действия'); return; }
    try {
      await api.post(`/api/admin/users/${user.user.id}/${action}`, { reason: reason.trim(), ...extra });
      ctx.toast('Выполнено'); await openUser(user.user.id);
    } catch (e: any) { ctx.toast(e.message); }
  };
  const dashCells: [string, any][] = [
    ['Игроков всего', dash.totalUsers], ['Онлайн сейчас', dash.onlineNow],
    ['Новых сегодня', dash.registeredToday], ['Активных за сутки', dash.dau],
    ['Активных за неделю', dash.wau], ['Активных за месяц', dash.mau],
    ['Раундов сыграно', dash.totalRounds], ['Фишек выдано', dash.chipsIssued],
    ['Фишек потрачено', dash.chipsSpent], ['Фишек в экономике', dash.chipsInEconomy],
    ['Жемчужин в экономике', dash.pearlsInEconomy],
    ['Ошибок сервера', arr(dash, 'recentErrors').length],
  ];

  return (
    <div>
      <h2 style={{ margin: '8px 0' }}>Админ-панель</h2>
      <div className="cat-row">
        {([['dash', 'Дашборд'], ['users', 'Пользователи'], ['shop', 'Магазин'], ['games', 'Игры'],
          ['promo', 'Промокоды'], ['support', 'Поддержка'], ['log', 'Журнал']] as const).map(([id, name]) => (
          <button key={id} className={`cat-chip ${view === id ? 'active' : ''}`} onClick={() => setView(id)}>{name}</button>
        ))}
      </div>

      {view === 'dash' && (
        <>
          <div className="stat-grid">
            {dashCells.filter(([, v]) => v != null).map(([label, v]) => (
              <div key={label} className="stat-box"><b>{fmt(num(v))}</b><span>{label}</span></div>
            ))}
          </div>
          {arr(dash, 'topGames').length > 0 && (
            <div className="card"><h3 style={{ marginTop: 0 }}>Популярные игры</h3>
              {arr(dash, 'topGames').map((g: any, i: number) => (
                <div key={i} className="lb-row"><span>{GAME_NAMES8[g.game] ?? g.game}</span><span>{fmt(num(g.rounds))} раундов</span></div>
              ))}
            </div>
          )}
        </>
      )}

      {view === 'users' && (
        <div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <input style={inputStyle} placeholder="Игровой ID, Telegram ID или ник" value={q}
              onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') search(); }} />
            <button className="btn btn-gold" onClick={search}>Найти</button>
          </div>
          {users.map((u: any) => (
            <button key={u.id} className="card" onClick={() => openUser(u.id)}
              style={{ width: '100%', textAlign: 'left', marginTop: 8, cursor: 'pointer', color: 'inherit' }}>
              <b>{flagOf(u.country)} {u.nickname}</b> · ID {u.game_id ?? u.id}
              <span className="muted"> · {fmt(num(u.chips))} фишек · 💎 {fmt(num(u.pearls))}
                {u.banned_until > Date.now() ? ' · заблокирован' : ''}{u.muted_until > Date.now() ? ' · мут' : ''}
                {u.warnings ? ` · предупреждений: ${u.warnings}` : ''}</span>
            </button>
          ))}
          {user && (
            <div className="card" style={{ marginTop: 12 }}>
              <h3 style={{ marginTop: 0 }}>{user.user.nickname} · ID {user.user.gameId ?? user.user.id}</h3>
              <div className="muted">
                Telegram ID: {user.user.telegramId ?? '—'} · баланс {fmt(num(user.wallet?.chips))} фишек,
                {' '}{fmt(num(user.wallet?.pearls))} жемчужин · предметов {fmt(num(user.inventory?.length))}
                <br />Регистрация: {dOnly(user.user.createdAt)} · последняя активность: {dt(user.presence?.last_seen)}
                {user.moderation?.banned ? ' · ЗАБЛОКИРОВАН' : ''}{user.moderation?.muted ? ' · чат ограничен' : ''}
                {user.moderation?.warnings ? ` · предупреждений: ${user.moderation.warnings}` : ''}
                <br />Раундов: {fmt(num(user.stats?.rounds))} · побед: {fmt(num(user.stats?.wins))}
              </div>
              <input style={{ ...inputStyle, marginTop: 10 }} placeholder="Причина действия (обязательно)"
                value={reason} onChange={e => setReason(e.target.value)} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input style={inputStyle} type="number" value={amount} onChange={e => setAmount(e.target.value)} />
                <select style={inputStyle} value={giftItem} onChange={e => setGiftItem(e.target.value)}>
                  <option value="">Предмет для выдачи…</option>
                  {items.slice(0, 220).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </div>
              <div className="btn-row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-ghost" onClick={() => userAction('warn')}>Предупреждение</button>
                <button className="btn btn-ghost" onClick={() => userAction(user.moderation?.muted ? 'unmute' : 'mute', { hours: 24 })}>
                  {user.moderation?.muted ? 'Снять ограничение чата' : 'Ограничить чат на 24 ч'}</button>
                <button className="btn btn-ghost" onClick={() => userAction(user.moderation?.banned ? 'unban' : 'ban', { days: 7 })}>
                  {user.moderation?.banned ? 'Разблокировать' : 'Заблокировать на 7 дней'}</button>
                <button className="btn btn-gold" onClick={() => userAction('grant', { chips: num(amount) })}>Выдать фишки</button>
                <button className="btn btn-gold" onClick={() => userAction('grant', { pearls: num(amount) })}>Выдать жемчужины</button>
                <button className="btn btn-emerald" disabled={!giftItem}
                  onClick={() => userAction('grant', { itemId: giftItem })}>Выдать предмет</button>
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                Изменения баланса идут через историю операций и записываются в журнал. Скрытого изменения исходов игр в панели нет и не будет.
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'shop' && (
        <div>
          <div className="muted" style={{ marginTop: 8 }}>Цены, доступность, редкость и уровень. Сохранение — по кнопке у предмета.</div>
          <input style={{ ...inputStyle, marginTop: 8 }} placeholder="Причина изменения (обязательно)"
            value={adminReason} onChange={e => setAdminReason(e.target.value)} />
          {(shopItems.length ? shopItems : items).slice(0, 60).map((i: any) => {
            const e = shopEdits[i.id] ?? {};
            const set = (patch: any) => setShopEdits(m => ({ ...m, [i.id]: { ...m[i.id], ...patch } }));
            return (
              <div key={i.id} className="card" style={{ marginTop: 8 }}>
                <b>{i.name}</b> <span className="muted">· {i.category} · {i.rarity}
                  {i.purchases != null ? ` · покупок: ${fmt(num(i.purchases))}` : ''}{i.overridden ? ' · изменён' : ''}</span>
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <input style={{ ...inputStyle, width: 110 }} type="number" placeholder="Фишки"
                    value={e.priceChips ?? i.priceChips} onChange={ev => set({ priceChips: num(ev.target.value) })} />
                  <input style={{ ...inputStyle, width: 110 }} type="number" placeholder="Жемчужины"
                    value={e.pricePearls ?? i.pricePearls} onChange={ev => set({ pricePearls: num(ev.target.value) })} />
                  <input style={{ ...inputStyle, width: 90 }} type="number" placeholder="Уровень"
                    value={e.levelReq ?? i.levelReq} onChange={ev => set({ levelReq: num(ev.target.value) })} />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={e.enabled ?? (i as any).enabled !== false}
                      onChange={ev => set({ enabled: ev.target.checked })} /> включён
                  </label>
                  <button className="btn btn-gold" style={{ padding: '8px 12px' }} onClick={async () => {
                    if (!adminReason.trim()) { ctx.toast('Укажите причину изменения'); return; }
                    try {
                      await api.post(`/api/admin/shop/${i.id}`, {
                        reason: adminReason.trim(),
                        priceChips: e.priceChips ?? i.priceChips, pricePearls: e.pricePearls ?? i.pricePearls,
                        levelReq: e.levelReq ?? i.levelReq, enabled: e.enabled ?? i.enabled !== false,
                      });
                      ctx.toast(`Сохранено: ${i.name}`);
                      setShopItems(arr(await api.get('/api/admin/shop'), 'items'));
                    } catch (err: any) { ctx.toast(err.message); }
                  }}>Сохранить</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === 'games' && (
        <div className="card" style={{ marginTop: 10 }}>
          <h3 style={{ marginTop: 0 }}>Доступность игр (техобслуживание)</h3>
          <input style={{ ...inputStyle, marginBottom: 8 }} placeholder="Причина (обязательно)"
            value={adminReason} onChange={e => setAdminReason(e.target.value)} />
          {Object.entries(GAME_NAMES8).map(([id, name]) => (
            <label key={id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', cursor: 'pointer' }}>
              <span>{name}</span>
              <input type="checkbox" checked={gameState[id] !== false} onChange={async e => {
                const enabled = e.target.checked;
                if (!adminReason.trim()) { ctx.toast('Укажите причину'); return; }
                setGameState(m => ({ ...m, [id]: enabled }));
                try { await api.post(`/api/admin/games/${id}`, { enabled, reason: adminReason.trim() }); }
                catch (err: any) { ctx.toast(err.message); setGameState(m => ({ ...m, [id]: !enabled })); }
              }} />
            </label>
          ))}
        </div>
      )}

      {view === 'promo' && (
        <div>
          <div className="card" style={{ marginTop: 10 }}>
            <h3 style={{ marginTop: 0 }}>Новый промокод</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input style={inputStyle} placeholder="Код" value={promoForm.code}
                onChange={e => setPromoForm(f => ({ ...f, code: e.target.value.toUpperCase() }))} />
              <input style={inputStyle} type="number" placeholder="Фишки" value={promoForm.chips}
                onChange={e => setPromoForm(f => ({ ...f, chips: e.target.value }))} />
              <input style={inputStyle} type="number" placeholder="Жемчужины" value={promoForm.pearls}
                onChange={e => setPromoForm(f => ({ ...f, pearls: e.target.value }))} />
              <input style={inputStyle} type="number" placeholder="Всего активаций" value={promoForm.maxActivations}
                onChange={e => setPromoForm(f => ({ ...f, maxActivations: e.target.value }))} />
              <input style={inputStyle} type="number" placeholder="На аккаунт" value={promoForm.perUser}
                onChange={e => setPromoForm(f => ({ ...f, perUser: e.target.value }))} />
              <input style={inputStyle} type="date" value={promoForm.endsAt}
                onChange={e => setPromoForm(f => ({ ...f, endsAt: e.target.value }))} />
            </div>
            <input style={{ ...inputStyle, marginTop: 8 }} placeholder="Причина создания (обязательно)"
              value={adminReason} onChange={e => setAdminReason(e.target.value)} />
            <button className="btn btn-gold" style={{ width: '100%', marginTop: 10 }} disabled={!promoForm.code.trim()}
              onClick={async () => {
                if (!adminReason.trim()) { ctx.toast('Укажите причину'); return; }
                try {
                  await api.post('/api/admin/promocodes', {
                    code: promoForm.code.trim(), reason: adminReason.trim(),
                    reward: { chips: num(promoForm.chips), pearls: num(promoForm.pearls) },
                    maxActivations: num(promoForm.maxActivations), perAccountLimit: num(promoForm.perUser),
                    endsAt: promoForm.endsAt ? Date.parse(promoForm.endsAt) : 0,
                  });
                  ctx.toast('Промокод создан');
                  setPromos(arr(await api.get('/api/admin/promocodes'), 'promocodes', 'items'));
                } catch (e: any) { ctx.toast(e.message); }
              }}>Создать промокод</button>
          </div>
          {promos.map((p: any) => {
            const reward = (() => { try { return typeof p.reward === 'string' ? JSON.parse(p.reward || '{}') : p.reward ?? {}; } catch { return {}; } })();
            const off = p.enabled === 0 || p.enabled === false;
            return (
            <div key={p.code} className="card" style={{ marginTop: 8 }}>
              <b>{p.code}</b>{p.name ? <span className="muted"> · {p.name}</span> : null}
              <span className="muted"> · +{fmt(num(reward.chips))} фишек · +{fmt(num(reward.pearls))} 💎 ·
                активаций {fmt(num(p.activations))}/{p.max_activations ? fmt(num(p.max_activations)) : '∞'}
                {off ? ' · отключён' : ''}{p.ends_at ? ` · до ${dOnly(p.ends_at)}` : ''}</span>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button className="btn btn-ghost" onClick={async () => {
                  if (!adminReason.trim()) { ctx.toast('Укажите причину выше'); return; }
                  try {
                    await api.post('/api/admin/promocodes', {
                      code: p.code, name: p.name ?? '', reason: adminReason.trim(), reward,
                      startsAt: p.starts_at ?? 0, endsAt: p.ends_at ?? 0,
                      maxActivations: p.max_activations ?? 0, perAccountLimit: p.per_account_limit ?? 1,
                      enabled: off,
                    });
                    setPromos(arr(await api.get('/api/admin/promocodes'), 'promocodes'));
                  } catch (e: any) { ctx.toast(e.message); }
                }}>{off ? 'Включить' : 'Отключить'}</button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {view === 'support' && (
        <div>
          {tickets.length === 0 && <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>Обращений нет.</div>}
          {tickets.map((t: any) => (
            <div key={t.id} className="card" style={{ marginTop: 8 }}>
              <b>{t.number ?? `№${t.id}`} · {t.subject ?? t.category}</b>
              <div className="muted" style={{ fontSize: 13 }}>
                {t.nickname ?? `ID ${t.gameId ?? t.userId}`} · {SUPPORT_STATUS[t.status] ?? t.status} · {dt(t.createdAt)}
              </div>
              {(ticketMsgs[t.id] ?? []).slice(-5).map((m: any, i: number) => (
                <div key={i} style={{ marginTop: 6 }}><b>{m.author === 'admin' ? 'Поддержка' : 'Игрок'}:</b> {m.text}</div>
              ))}
              {!ticketMsgs[t.id] && (
                <button className="btn btn-ghost" style={{ marginTop: 8, padding: '6px 12px' }} onClick={async () => {
                  try { const r = await api.get(`/api/support/${t.id}`); setTicketMsgs(m => ({ ...m, [t.id]: arr(r, 'messages') })); }
                  catch (e: any) { ctx.toast(e.message); }
                }}>Показать переписку</button>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input style={inputStyle} placeholder="Ответ игроку" value={ticketReply[t.id] ?? ''}
                  onChange={e => setTicketReply(m => ({ ...m, [t.id]: e.target.value }))} />
                <button className="btn btn-gold" disabled={!(ticketReply[t.id] ?? '').trim()} onClick={async () => {
                  try {
                    await api.post(`/api/admin/support/${t.id}/reply`, { message: ticketReply[t.id].trim() });
                    setTicketReply(m => ({ ...m, [t.id]: '' }));
                    setTickets(arr(await api.get('/api/admin/support'), 'tickets', 'items'));
                  } catch (e: any) { ctx.toast(e.message); }
                }}>Ответить</button>
                <select style={{ ...inputStyle, width: 150 }} value={t.status}
                  onChange={async e => {
                    try {
                      await api.post(`/api/admin/support/${t.id}/status`, { status: e.target.value });
                      setTickets(arr(await api.get('/api/admin/support'), 'tickets', 'items'));
                    } catch (err: any) { ctx.toast(err.message); }
                  }}>
                  {Object.entries(SUPPORT_STATUS).filter(([id]) => ['new', 'in_progress', 'waiting', 'resolved', 'closed'].includes(id))
                    .map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
      )}

      {view === 'log' && (
        <div>
          {log.length === 0 && <div className="card" style={{ marginTop: 10, textAlign: 'center' }}>Журнал пуст.</div>}
          {log.map((e: any, i: number) => (
            <div key={e.id ?? i} className="card" style={{ marginTop: 8 }}>
              <b>{e.action}</b> <span className="muted">· {dt(e.created_at)} · админ {e.admin_telegram_id ?? '—'}
                {e.target_user_id ? ` · игрок ${e.target_user_id}` : ''}</span>
              {e.reason && <div className="muted">Причина: {e.reason}</div>}
              {(e.before_value != null || e.after_value != null) && (
                <div className="muted" style={{ fontSize: 12, wordBreak: 'break-all' }}>
                  {e.before_value != null ? `было: ${e.before_value} ` : ''}
                  {e.after_value != null ? `стало: ${e.after_value}` : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Профиль-визитка и хаб разделов ---------------- */

export type ProfileSection =
  | 'overview' | 'character' | 'achievements' | 'stats' | 'history'
  | 'operations' | 'competitions'
  | 'card' | 'notifications' | 'support' | 'admin';
/** Алиасы старых разделов и внешних переходов -> вкладка профиля. */
export const PROFILE_SECTION_ALIASES: Record<string, ProfileSection> = {
  card: 'overview', profile: 'overview', overview: 'overview',
  wardrobe: 'character', character: 'character', editor: 'character',
  achievements: 'achievements', stats: 'stats', statistics: 'stats',
  history: 'history', operations: 'operations', ledger: 'operations',
  competitions: 'competitions', tournaments: 'competitions', rating: 'competitions',
  notifications: 'notifications', support: 'support', admin: 'admin',
};
export function resolveProfileSection(target: string): ProfileSection {
  return PROFILE_SECTION_ALIASES[target] ?? 'overview';
}

function ProfileCard({ ctx, items, user, isMe }: { ctx: Ctx; items: Item[]; user?: any; isMe?: boolean }) {
  const me = ctx.me;
  const u = user ?? me.user;
  const showcase = u.showcase ?? me.showcase ?? me.settings?.showcase ?? {};
  const xpPct = isMe
    ? Math.min(100, (me.user.xp - me.user.xpForLevel) / Math.max(1, me.user.xpForNext - me.user.xpForLevel) * 100)
    : num(u.xpProgress ?? u.xpPct);
  const frameItem = items.find(i => i.id === (u.equipped?.frame ?? me.equipped?.frame));
  const bgItem = items.find(i => i.id === (showcase.background ?? u.equipped?.background ?? me.equipped?.background));
  const achIds: string[] = showcase.achievements ?? me.settings?.pinnedAchievements ?? [];
  const itemIds: string[] = showcase.items ?? [];
  const profileLink = `https://t.me/meta_instaaa_bot?startapp=profile_${u.gameId ?? u.id}`;
  return (
    <div className="card" style={{
      marginTop: 10, textAlign: 'center', position: 'relative', overflow: 'hidden',
      background: bgItem ? `linear-gradient(160deg, ${bgItem.visual.c1}, ${bgItem.visual.c2})` : undefined,
    }}>
      <div style={{
        display: 'inline-block', borderRadius: '50%', padding: 4,
        border: `3px solid ${frameItem?.visual.c2 ?? gold}`,
        boxShadow: frameItem ? `0 0 22px ${frameItem.visual.c2}` : '0 0 18px rgba(212,175,55,.35)',
      }}>
        <Character appearance={u.appearance} equipped={u.equipped ?? me.equipped} items={items} size={168} />
      </div>
      <div style={{ fontWeight: 900, fontSize: 22, marginTop: 8 }}>
        {flagOf(u.country)} {u.nickname}
      </div>
      {(showcase.title || u.title || me.settings?.title) && (
        <div style={{ color: '#ffe9b0', fontWeight: 800 }}>👑 {showcase.title || u.title || me.settings?.title}</div>
      )}
      <div className="muted">
        ID {u.gameId ?? u.id} · уровень {u.level ?? '—'}
        {u.country ? ` · ${flagOf(u.country)} ${u.country}` : ''}
        {u.createdAt ? ` · с нами с ${dOnly(u.createdAt)}` : ''}
        {' · '}{u.online === false || u.status === 'offline' ? 'не в сети' : 'в сети'}
      </div>
      {isMe && (
        <div className="muted" style={{ marginTop: 4 }}>
          {me.rankLabel ?? me.user.rankLabel ? `Ранг: ${me.rankLabel ?? me.user.rankLabel} · ` : ''}
          Любимая игра: {GAME_NAMES8[me.stats?.favoriteGame] ?? humanLabel(me.stats?.favoriteGame, undefined, 'пока нет')}
          {' · '}{fmt(num(me.user.xp))} XP
        </div>
      )}
      <div className="levelbar" style={{ maxWidth: 260, margin: '10px auto 0' }}>
        <div style={{ height: '100%', width: `${xpPct}%` }} />
      </div>
      {achIds.length > 0 && (
        <div style={{ marginTop: 10, fontSize: 22 }}>
          {achIds.map(id => me.achievements?.find((a: any) => a.id === id)?.icon ?? '🏅').join(' ')}
        </div>
      )}
      {itemIds.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {itemIds.map(id => {
            const it = items.find(i => i.id === id);
            return it ? <span key={id} style={chipBtn(false)}>{it.name}</span> : null;
          })}
        </div>
      )}
      {isMe && (
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn btn-gold" onClick={() => shareTelegram(profileLink, `Мой профиль в Lucky Chips: ${u.nickname}, уровень ${u.level}`)}>
            Поделиться профилем
          </button>
          <button className="btn btn-ghost" onClick={() => copyText(ctx, profileLink)}>Копировать ссылку</button>
        </div>
      )}
    </div>
  );
}


/* ---------------- 9.0: Соревнования (рейтинги) ---------------- */

const RATED_LABELS: Record<string, string> = {
  durak: '🃏 Дурак', billiard8: '🎱 Бильярд 8 Ball', billiard9: '🎱 Бильярд 9 Ball',
};
const RANK_COLORS: Record<string, [string, string]> = {
  novice: ['#8a8a95', '#5a5a66'], bronze: ['#cd7f32', '#8a5220'], silver: ['#d8d8e2', '#9a9aa8'],
  gold: ['#ffd700', '#b8860b'], platinum: ['#7cd4ff', '#3a8ab5'], diamond: ['#bfe9ff', '#5ca8e8'],
  master: ['#c9a7ff', '#7c5cff'], grandmaster: ['#ff8ab5', '#c22e5c'], legend: ['#ffe9a3', '#ff7a18'],
};
export function RankEmblem({ rank, icon, size = 54 }: { rank?: string; icon?: string; size?: number }) {
  const [c1, c2] = RANK_COLORS[rank ?? ''] ?? RANK_COLORS.novice;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={rank ?? 'rank'}>
      <defs>
        <linearGradient id={`rk-${rank}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c2} />
        </linearGradient>
      </defs>
      <path d="M32 3 L56 12 V30 C56 45 46 55 32 61 C18 55 8 45 8 30 V12 Z"
        fill={`url(#rk-${rank})`} stroke="rgba(255,255,255,.55)" strokeWidth="2" />
      <path d="M32 9 L50 16 V30 C50 41 43 49 32 54 C21 49 14 41 14 30 V16 Z" fill="rgba(0,0,0,.22)" />
      <text x="32" y="40" textAnchor="middle" fontSize="20">{icon ?? '🏅'}</text>
    </svg>
  );
}

function TournamentsLists({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  useEffect(() => {
    api.get('/api/tournaments').then(r => {
      setList(arr(r, 'tournaments'));
      if (Array.isArray(r.history)) setHistory(r.history);
    }).catch(() => {});
    api.get('/api/tournaments/history')
      .then(r => setHistory(arr(r, 'history', 'tournaments'))).catch(() => {});
  }, []);
  const now = Date.now();
  const active = list.filter(t => num(t.startsAt, 0) <= now && num(t.endsAt, Infinity) > now && t.status !== 'finished');
  const upcoming = list.filter(t => num(t.startsAt, 0) > now);
  const finished = [...list.filter(t => num(t.endsAt, Infinity) <= now || t.status === 'finished'), ...history];
  const names: Record<string, string> = { poker: 'Покерный турнир', blackjack: 'Турнир по блэкджеку', roulette: 'Турнир по рулетке', mixed: 'Турнир по нескольким играм', private: 'Приватный турнир' };
  const block = (title: string, tours: any[], empty: string) => (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>{title}</h3>
      {tours.length === 0 && <div className="muted">{empty}</div>}
      {tours.map((t: any, i: number) => (
        <div key={t.id ?? i} className="lb-row">
          <span>{t.name && !isTechnicalLabel(t.name) ? t.name : (names[t.kind] ?? humanLabel(t.kind ?? t.game, undefined, 'Турнир'))}</span>
          <span className="muted">
            {t.entry != null ? `вход ${fmt(num(t.entry))} · ` : ''}
            {t.participants != null ? `участников: ${t.participants} · ` : ''}
            {t.endsAt ? `до ${dt(t.endsAt)}` : t.startsAt ? `старт ${dt(t.startsAt)}` : ''}
            {t.place != null ? ` · ваше место: ${t.place}` : ''}
          </span>
        </div>
      ))}
    </div>
  );
  return (
    <div>
      {block('Активные турниры', active, 'Сейчас активных турниров нет.')}
      {block('Предстоящие турниры', upcoming, 'Предстоящих турниров пока нет.')}
      {block('Завершённые турниры', finished.slice(0, 10), 'Завершённых турниров пока нет.')}
    </div>
  );
}

function CompetitionsBlock({ ctx }: { ctx: Ctx }) {
  const [data, setData] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [leaders, setLeaders] = useState<any[]>([]);
  const [boardGame, setBoardGame] = useState('durak');
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    api.get('/api/ratings/me').then(setData).catch((e: any) => setErr(e.message));
    api.get('/api/ratings/history').then(r => setHistory(r.history ?? [])).catch(() => {});
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    api.get(`/api/ratings/leaderboard?game=${boardGame}`).then(r => setLeaders(r.leaders ?? [])).catch(() => setLeaders([]));
  }, [boardGame]);
  const pin = async (game: string | null) => {
    try {
      await api.post('/api/ratings/pin', { game });
      haptic('light'); load(); ctx.refresh?.();
    } catch (e: any) { ctx.toast(e.message); }
  };
  if (err) return <><div className="card" style={{ marginTop: 12 }}>Рейтинги пока недоступны.</div><TournamentsLists ctx={ctx} /></>;
  if (!data) return <div className="card" style={{ marginTop: 12 }}>Загружаем рейтинги…</div>;
  const ratings: any[] = data.ratings ?? [];
  return (
    <div>
      {ratings.map(r => (
        <div key={r.game} className="card" style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
            <RankEmblem rank={r.rank} icon={r.rankIcon} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 900, fontSize: 17 }}>{RATED_LABELS[r.game] ?? r.game}</div>
              <div style={{ color: '#ffe9b0', fontWeight: 800 }}>
                {r.rankLabel} · рейтинг {fmt(r.rating)}
                {r.nextRankAt ? <span className="muted"> · до следующего ранга {fmt(r.nextRankAt - r.rating)}</span> : null}
              </div>
              <div className="muted" style={{ fontSize: 13 }}>
                Лучший: {fmt(r.best)} · матчей: {r.matches} · побед: {r.wins} · поражений: {r.losses}
                {r.draws ? ` · ничьих: ${r.draws}` : ''} · побед {r.winRate}%
              </div>
              <div className="muted" style={{ fontSize: 13 }}>
                Серия: {r.streak > 0 ? `🔥 ${r.streak}` : r.streak} · лучшая серия: {r.bestStreak}
                {r.calibrationLeft > 0 ? ` · калибровка: осталось ${r.calibrationLeft} матч.` : ' · калибровка завершена'}
              </div>
            </div>
          </div>
          <button className="btn btn-ghost" style={{ marginTop: 10 }}
            onClick={() => pin(data.pinnedGame === r.game ? null : r.game)}>
            {data.pinnedGame === r.game ? '📌 Эмблема закреплена возле ника — убрать' : 'Закрепить эмблему возле ника'}
          </button>
        </div>
      ))}

      <TournamentsLists ctx={ctx} />
      <div className="card" style={{ marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>🏆 Лидерборд рейтингов</h3>
        <div className="cat-row">
          {Object.entries(RATED_LABELS).map(([g, name]) => (
            <button key={g} className={`cat-chip ${boardGame === g ? 'active' : ''}`} onClick={() => setBoardGame(g)}>{name}</button>
          ))}
        </div>
        {leaders.length === 0 && <div className="muted" style={{ marginTop: 8 }}>Пока никто не сыграл рейтинговых матчей в этой игре.</div>}
        {leaders.map((l: any) => (
          <div key={l.userId ?? l.place} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
            <b style={{ width: 28 }}>{l.place}.</b>
            <RankEmblem rank={l.rank} icon={l.rankIcon} size={30} />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {flagOf(l.country)} {l.nickname}
            </span>
            <span className="muted">{l.rankLabel}</span>
            <b>{fmt(l.rating)}</b>
          </div>
        ))}
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>История рейтинга и последние матчи</h3>
        {history.length === 0 && <div className="muted">Рейтинговых матчей пока не было. Найдите игру в Дураке или Бильярде — первые 5 матчей калибровочные.</div>}
        {history.map((h: any) => (
          <div key={h.id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,.06)', fontSize: 13.5 }}>
            <span>{h.result === 'win' ? '✅' : h.result === 'loss' ? '❌' : '🤝'}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              {RATED_LABELS[h.game] ?? h.game}
              {h.opponents?.length ? ` · против ${h.opponents.map((o: any) => o.nickname ?? o.userId).join(', ')}` : ''}
              {h.flagged ? ' · ⚠️ без изменения рейтинга (лимит пар)' : ''}
            </span>
            <span className="muted">{fmt(h.before)} → {fmt(h.after)}</span>
            <b style={{ color: h.delta > 0 ? '#2ee6a8' : h.delta < 0 ? '#ff7a7a' : undefined }}>
              {h.delta > 0 ? `+${h.delta}` : h.delta}
            </b>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProfileHub({ ctx, items, section, setSection, onNavigate, publicId }: {
  ctx: Ctx; items: Item[];
  section: ProfileSection; setSection: (s: ProfileSection) => void;
  onNavigate?: (target: string) => void;
  publicId?: string | null;
}) {
  const [publicUser, setPublicUser] = useState<any>(null);
  const [lookupId, setLookupId] = useState('');
  const isAdmin = !!ctx.me.isAdmin; // сервер отдаёт флаг в /api/me; права всё равно проверяются на каждом /api/admin/*
  const tab = resolveProfileSection(section);
  const loadPublic = useCallback(async (id: string) => {
    if (!id.trim()) return;
    try {
      const r = await api.get(`/api/profile/${encodeURIComponent(id.trim())}`);
      setPublicUser(r.user ?? r.profile ?? r);
    } catch (e: any) { ctx.toast(e.message); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (publicId) loadPublic(publicId); }, [publicId, loadPublic]);

  const tabs: [ProfileSection, string][] = [
    ['overview', 'Обзор'], ['character', 'Персонаж'], ['achievements', 'Достижения'],
    ['stats', 'Статистика'], ['history', 'История игр'], ['operations', 'Операции'],
    ['competitions', 'Соревнования'],
    ['notifications', 'Уведомления'], ['support', 'Поддержка'],
    ...(isAdmin ? [['admin', 'Админка'] as [ProfileSection, string]] : []),
  ];
  return (
    <div>
      {/* Вкладки: горизонтальная прокрутка на мобильных, виден только
          выбранный раздел — никакой огромной общей страницы. */}
      <div className="cat-row" role="tablist" aria-label="Разделы профиля"
        style={{ marginTop: 10, flexWrap: 'nowrap', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {tabs.map(([id, name]) => (
          <button key={id} role="tab" aria-selected={tab === id}
            className={`cat-chip ${tab === id ? 'active' : ''}`}
            style={{ flex: 'none', whiteSpace: 'nowrap' }}
            onClick={() => setSection(id)}>{name}</button>
        ))}
      </div>
      {tab === 'overview' && (
        <>
          <ProfileCard ctx={ctx} items={items} isMe />
          <StatGrid s={ctx.me.stats ?? {}} />
          <ShowcaseEditor ctx={ctx} items={items} />
          <PromoBlock ctx={ctx} />
          <ReferralBlock ctx={ctx} />
          <CollectionsBlock ctx={ctx} items={items} />
          <div className="card" style={{ marginTop: 12 }}>
            <h3 style={{ marginTop: 0 }}>Профиль игрока по ID</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input style={inputStyle} placeholder="Игровой ID" inputMode="numeric" value={lookupId}
                onChange={e => setLookupId(e.target.value)} />
              <button className="btn btn-gold" onClick={() => loadPublic(lookupId)}>Открыть</button>
            </div>
            {publicUser && <ProfileCard ctx={ctx} items={items} user={publicUser} />}
          </div>
        </>
      )}
      {tab === 'character' && <Profile ctx={ctx} items={items} view="character" />}
      {tab === 'achievements' && <Profile ctx={ctx} items={items} view="achievements" />}
      {tab === 'stats' && <StatsBlock ctx={ctx} />}
      {tab === 'competitions' && <CompetitionsBlock ctx={ctx} />}
      {tab === 'history' && <HistoryBlock ctx={ctx} />}
      {tab === 'operations' && <OperationsBlock ctx={ctx} />}
      {tab === 'notifications' && <NotificationsCenter ctx={ctx} onNavigate={onNavigate} />}
      {tab === 'support' && <SupportBlock ctx={ctx} />}
      {tab === 'admin' && <AdminBlock ctx={ctx} items={items} />}
    </div>
  );
}
