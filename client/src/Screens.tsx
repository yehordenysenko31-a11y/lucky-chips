import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio, MUSIC_TRACKS } from './audio';
import { haptic } from './telegram';
import Character, { ARCHETYPES, DEFAULT_APPEARANCE, PRESETS, type Appearance, type Item } from './Character';
import CharacterEditor from './CharacterEditor';
import { LanguagePicker, PlayerCard, flagOf } from './Social';
import { detectLang, type Lang } from './i18n';
import type { Ctx } from './Games';
import { CollectionsBlock } from './Profile8';

export const CATEGORIES: [string, string][] = [
  ['all', 'Всё'], ['clothing', '👔 Костюмы'], ['shoes', '👟 Обувь'], ['glasses', '🕶 Очки'], ['hat', '🎩 Шляпы'],
  ['mask', '🎭 Маски'], ['jewelry', '💎 Цепочки'], ['watch', '⌚ Часы'], ['bag', '👜 Сумки'],
  ['gloves', '🧤 Перчатки'], ['accessory', '🎩 Аксессуары'], ['aura', '✨ Ауры'],
  ['emoji', '😀 Реакции'], ['avatar', '✨ Аватары'], ['background', '🖼 Фоны и столы'], ['frame', '🖼 Рамки'],
  ['card_back', '🂠 Рубашки карт'], ['chip_style', '🪙 Стили фишек'], ['victory_anim', '🎉 Победы'],
  ['win_sound', '🔊 Звуки'], ['title', '👑 Титулы'],
  ['cue', '🎱 Кии'], ['table', '🎱 Столы бильярда'], ['balls', '🎱 Шары'],
  ['case', '💼 Чехлы для киев'], ['aim', '🎯 Прицел'], ['effect', '✨ Эффекты бильярда'],
];
export const RARITY: Record<string, string> = {
  common: 'Обычный', uncommon: 'Необычный', rare: 'Редкий',
  epic: 'Эпический', legendary: 'Легендарный', mythic: 'Мифический',
};
const RARITY_ORDER: Record<string, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5 };
export const CATEGORY_NAMES: Record<string, string> = Object.fromEntries(CATEGORIES);

/* ---------- Человеческие названия вместо технических id ----------
 * Сервер/коллекции могут отдавать бонус как "frame:black_diamond",
 * "title:Casino Legend", "background:midnight", "item:<id>", объект или
 * мусор вроде "[object Object]"/"undefined". Пользователь этого видеть
 * не должен — всё проходит через formatRewardLabel/itemDisplayName. */
const CATEGORY_SINGULAR: Record<string, string> = {
  frame: 'Рамка', title: 'Титул', background: 'Фон', avatar: 'Аватар',
  card_back: 'Рубашка карт', chip_style: 'Стиль фишек', victory_anim: 'Анимация победы',
  win_sound: 'Звук победы', clothing: 'Костюм', shoes: 'Обувь', glasses: 'Очки',
  hat: 'Шляпа', mask: 'Маска', jewelry: 'Цепочка', watch: 'Часы', bag: 'Сумка',
  gloves: 'Перчатки', accessory: 'Аксессуар', aura: 'Аура', emoji: 'Реакция',
  cue: 'Кий', table: 'Стол бильярда', balls: 'Шары', case: 'Чехол для кия',
  aim: 'Прицел', effect: 'Эффект бильярда', item: 'Предмет',
};
const TECHNICAL_RE = /^(\[object [^\]]*\]|undefined|null|nan)$/i;
export function prettifyId(raw: string): string {
  return raw.replace(/[_-]+/g, ' ').trim().split(/\s+/)
    .map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(' ');
}
/** "frame:black_diamond" -> "Рамка Black Diamond"; объект/мусор -> fallback. */
export function formatRewardLabel(raw: unknown, items?: Item[], fallback = 'Косметический бонус'): string {
  if (raw == null) return fallback;
  if (typeof raw === 'object') {
    const o: any = raw;
    const inner = o.name ?? o.title ?? o.label ?? o.id ?? o.itemId ?? o.bonus;
    return inner == null || inner === raw ? fallback : formatRewardLabel(inner, items, fallback);
  }
  const str = String(raw).trim();
  if (!str || TECHNICAL_RE.test(str)) return fallback;
  const m = str.match(/^([a-z][a-z0-9_]*):(.+)$/i);
  if (m) {
    const [, kind, rest] = m;
    if (kind === 'item') {
      const found = items?.find(i => i.id === rest);
      return found ? itemDisplayName(found) : prettifyId(rest);
    }
    const label = CATEGORY_SINGULAR[kind] ?? prettifyId(kind);
    const found = items?.find(i => i.id === rest);
    const name = found ? itemDisplayName(found).replace(new RegExp(`^${label}\\s+`, 'i'), '') : prettifyId(rest);
    return `${label} ${name}`;
  }
  // голый snake_case id без пробелов — тоже технический
  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(str)) return prettifyId(str);
  return str;
}
export function itemDisplayName(item: Item): string {
  const name = String(item?.name ?? '').trim();
  if (name && !TECHNICAL_RE.test(name) && !/^[a-z][a-z0-9_]*:/.test(name)
      && !/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(name)) return name;
  if (name.includes(':')) return formatRewardLabel(name, undefined, '');
  const label = CATEGORY_SINGULAR[item?.category] ?? 'Предмет';
  const base = prettifyId(String(item?.id ?? '').replace(new RegExp(`^${item?.category}[_-]`, 'i'), ''));
  return base ? `${label} ${base}` : label;
}
const CATEGORY_DESC: Record<string, string> = {
  frame: 'Рамка вокруг аватара в профиле и за столами.',
  title: 'Титул под ником — виден друзьям и соперникам.',
  background: 'Фон профиля и стола.',
  card_back: 'Рубашка карт в карточных играх.',
  chip_style: 'Стиль ваших фишек на столах.',
  victory_anim: 'Анимация при выигрыше.',
  win_sound: 'Звук при выигрыше.',
  cue: 'Кий для бильярда — только внешний вид.',
  table: 'Сукно и оформление бильярдного стола.',
  balls: 'Дизайн шаров для бильярда.',
  case: 'Чехол для кия в профиле.',
  aim: 'Стиль линии прицела в бильярде.',
  effect: 'Эффект ударов в бильярде.',
  aura: 'Свечение вокруг персонажа.',
  avatar: 'Аватар персонажа.',
};
export function itemDescription(item: Item): string {
  const own = String((item as any)?.description ?? (item as any)?.desc ?? '').trim();
  if (own && !TECHNICAL_RE.test(own) && !/^[a-z][a-z0-9_]*:/.test(own)) return own;
  const base = CATEGORY_DESC[item.category]
    ?? `${(CATEGORY_NAMES[item.category] ?? 'Предмет').replace(/^\S+\s/, '')} для персонажа.`;
  return `${base} Косметика: на шансы и выплаты не влияет.`;
}
export function safeText(raw: unknown, fallback = ''): string {
  if (raw == null || typeof raw === 'object') return fallback;
  const str = String(raw).trim();
  return !str || TECHNICAL_RE.test(str) ? fallback : str;
}

/* ---------- Централизованные человеческие названия ----------
 * Любой внутренний ключ (world_visits_50, hilo:303, ledger, daily_bonus…)
 * проходит через humanLabel и никогда не показывается игроку сырым. */
export const HUMAN_LABELS: Record<string, string> = {
  ledger: 'История операций', daily_bonus: 'Ежедневный бонус',
  level_reward: 'Награда за уровень', achievement: 'Достижение',
  quest: 'Награда за задание', rescue: 'Помощь казино', wheel: 'Колесо фортуны',
  start_bonus: 'Стартовый бонус', shop: 'Покупка в магазине', bet: 'Ставка',
  payout: 'Выплата', tournament_prize: 'Приз турнира', tournament_entry: 'Взнос в турнир',
  promocode: 'Промокод', referral: 'Реферальная награда', referral_bonus: 'Реферальная награда',
  admin_grant: 'Компенсация администрации', collection_bonus: 'Бонус коллекции',
  scratch_buy: 'Покупка скретч-билета', scratch_payout: 'Выигрыш скретч-билета',
  poker_buyin: 'Бай-ин покера', poker_cashout: 'Возврат стека покера',
  durak_bet: 'Ставка в дураке', durak_win: 'Выигрыш в дураке',
  billiard_bet: 'Ставка в бильярде', billiard_payout: 'Выигрыш в бильярде',
  world_drink: 'Напиток в баре', vip_pass: 'VIP-пропуск', nickname: 'Смена никнейма',
};
const HUMAN_GAMES: Record<string, string> = {
  poker: 'Покер', blackjack: 'Блэкджек', hilo: 'Hi-Lo', roulette: 'Рулетка',
  slots: 'Gold Seven', keno: 'Кено', scratch: 'Скретч', mines: 'Мины',
  plinko: 'Плинко', dice: 'Кости', coin: 'Орёл и решка', wheel: 'Колесо фортуны',
  durak: 'Дурак', billiard: 'Бильярд', billiard8: 'Бильярд 8 Ball', billiard9: 'Бильярд 9 Ball',
};
const ACH_PATTERNS: [RegExp, (n: string) => string][] = [
  [/^world_visits_(\d+)$/, n => `Достижение «${n} посещений казино»`],
  [/^(?:wins|win)_(\d+)$/, n => `Достижение «${n} побед»`],
  [/^(?:rounds|games|played)_(\d+)$/, n => `Достижение «${n} раундов»`],
  [/^level_(\d+)$/, n => `Достижение «Уровень ${n}»`],
  [/^(?:friends)_(\d+)$/, n => `Достижение «${n} друзей»`],
  [/^(?:items|collection)_(\d+)$/, n => `Достижение «${n} предметов»`],
  [/^(?:streak)_(\d+)$/, n => `Достижение «Серия из ${n}»`],
];
/** Внутренний ключ -> человеческий текст. Никогда не возвращает
 *  undefined/null/[object Object]/snake_case. */
export function humanLabel(raw: unknown, items?: Item[], fallback = 'Событие'): string {
  if (raw == null) return fallback;
  if (typeof raw === 'object') {
    const o: any = raw;
    const inner = o.name ?? o.title ?? o.label ?? o.id ?? o.type ?? o.bonus;
    return inner == null || inner === raw ? fallback : humanLabel(inner, items, fallback);
  }
  const str = String(raw).trim();
  if (!str || TECHNICAL_RE.test(str)) return fallback;
  if (HUMAN_LABELS[str]) return HUMAN_LABELS[str];
  if (HUMAN_GAMES[str]) return HUMAN_GAMES[str];
  for (const [re, make] of ACH_PATTERNS) { const m = str.match(re); if (m) return make(m[1]); }
  const round = str.match(/^([a-z][a-z0-9_]*)[:#](\d+)$/i); // hilo:303
  if (round) return `${HUMAN_GAMES[round[1].toLowerCase()] ?? humanLabel(round[1], items, 'Игра')} · Раунд №${round[2]}`;
  if (str.includes(':')) return formatRewardLabel(str, items, fallback);
  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(str)) {
    const tail = str.match(/^(.*)_(\d+)$/);
    return tail ? `${prettifyId(tail[1])} · ${tail[2]}` : prettifyId(str);
  }
  return str;
}
/** true, если строка выглядит как внутренний ключ, а не текст для игрока. */
export function isTechnicalLabel(raw: unknown): boolean {
  if (raw == null || typeof raw === 'object') return true;
  const str = String(raw).trim();
  return !str || TECHNICAL_RE.test(str)
    || /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(str)
    || /^[a-z][a-z0-9_]*:\S+$/.test(str);
}

/* ---------- Предпочтения ставок (localStorage) ----------
 * Формат (игры читают именно это):
 *   lc-bet-prefs = JSON {defaultBet, rememberLast, alwaysMin,
 *                        confirmLarge, confirmThreshold}
 *   lc-bet-<game> = последняя ставка игры, число строкой ("250"),
 *                   пишется recordBet() при rememberLast.
 * Серверный /api/settings произвольных полей не хранит (фиксированные
 * колонки), поэтому источник правды — localStorage. */
export interface BetPrefs {
  defaultBet: number; rememberLast: boolean; alwaysMin: boolean;
  confirmLarge: boolean; confirmThreshold: number;
}
export const BET_PREFS_KEY = 'lc-bet-prefs';
export const DEFAULT_BET_PREFS: BetPrefs = {
  defaultBet: 10, rememberLast: true, alwaysMin: false,
  confirmLarge: false, confirmThreshold: 1000,
};
export function loadBetPrefs(): BetPrefs {
  try {
    const raw = localStorage.getItem(BET_PREFS_KEY);
    if (!raw) return { ...DEFAULT_BET_PREFS };
    const o = JSON.parse(raw);
    const num = (v: any, d: number) => Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : d;
    return {
      defaultBet: num(o.defaultBet, DEFAULT_BET_PREFS.defaultBet),
      rememberLast: o.rememberLast !== false,
      alwaysMin: !!o.alwaysMin,
      confirmLarge: !!o.confirmLarge,
      confirmThreshold: num(o.confirmThreshold, DEFAULT_BET_PREFS.confirmThreshold),
    };
  } catch { return { ...DEFAULT_BET_PREFS }; }
}
export function saveBetPrefs(prefs: BetPrefs): BetPrefs {
  const clean = { ...loadBetPrefs(), ...prefs };
  try { localStorage.setItem(BET_PREFS_KEY, JSON.stringify(clean)); } catch { /* ignore */ }
  return clean;
}
/** Стартовая ставка игры: alwaysMin > последняя (lc-bet-<game>) > defaultBet. */
export function resolveInitialBet(game: string, min: number, max?: number): number {
  const prefs = loadBetPrefs();
  let bet = prefs.defaultBet;
  if (prefs.alwaysMin) bet = min;
  else if (prefs.rememberLast) {
    try {
      const last = Number(localStorage.getItem(`lc-bet-${game}`));
      if (Number.isFinite(last) && last > 0) bet = last;
    } catch { /* ignore */ }
  }
  bet = Math.max(min, Math.floor(bet) || min);
  if (max !== undefined && max >= min) bet = Math.min(max, bet);
  return bet;
}
export function recordBet(game: string, amount: number): void {
  if (!loadBetPrefs().rememberLast || !(amount > 0)) return;
  try { localStorage.setItem(`lc-bet-${game}`, String(Math.floor(amount))); } catch { /* ignore */ }
}
export function shouldConfirmBet(amount: number): boolean {
  const prefs = loadBetPrefs();
  return prefs.confirmLarge && amount >= prefs.confirmThreshold;
}

export function ItemPreview({ item, size = 64 }: { item: Item; size?: number }) {
  const v = item.visual ?? ({} as Item['visual']);
  const hue = v.hue ?? 45;
  const gradId = `ip-${String(item.id).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const icon = safeText(v.icon, '✦');
  const showIconText = icon.length > 2 && !/^[a-z0-9_:\s-]+$/i.test(icon);
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={itemDisplayName(item)}>
      <defs>
        <radialGradient id={gradId} cx="42%" cy="34%" r="80%">
          <stop offset="0%" stopColor={v.c2 ?? '#d4af37'} stopOpacity="0.55" />
          <stop offset="60%" stopColor={v.c1 ?? '#1c1c26'} />
          <stop offset="100%" stopColor="#0a0a10" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" rx="16" fill={`url(#${gradId})`} />
      <circle cx="50" cy="46" r="27" fill="none" stroke={`hsl(${hue} 85% 68%)`} strokeOpacity="0.5" strokeWidth="1.6" />
      <text x="50" y="60" textAnchor="middle" fontSize="34">{icon.length <= 2 ? icon : '✦'}</text>
      {showIconText && (
        <text x="50" y="88" textAnchor="middle" fontSize="10.5" fill="#f4ecd9" fontWeight="700">
          {icon.slice(0, 12)}
        </text>
      )}
    </svg>
  );
}

export function Shop({ ctx, items, initialCat }: { ctx: Ctx; items: Item[]; initialCat?: string }) {
  const [cat, setCat] = useState(initialCat ?? 'all');
  useEffect(() => { if (initialCat) setCat(initialCat); }, [initialCat]);
  const [preview, setPreview] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('available');
  const [filter, setFilter] = useState('all');
  const [rarityFilter, setRarityFilter] = useState('all');
  const [priceMax, setPriceMax] = useState(0);
  const me = ctx.me;
  const equippedPreview = preview ? { ...me.equipped, [preview.category]: preview.id } : me.equipped;
  const owned = new Set<string>(me.inventory);
  const level = me.user.level;

  const priceOf = (i: Item) => i.priceChips > 0 ? i.priceChips : i.pricePearls * 800;
  const visible = useMemo(() => {
    let list = items.filter(i =>
      (cat === 'all' || i.category === cat) &&
      (rarityFilter === 'all' || i.rarity === rarityFilter) &&
      itemDisplayName(i).toLowerCase().includes(search.trim().toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'chips' && i.priceChips > 0) ||
        (filter === 'pearls' && i.pricePearls > 0) ||
        (filter === 'owned' && owned.has(i.id)) ||
        (filter === 'notowned' && !owned.has(i.id)) ||
        (filter === 'available' && !owned.has(i.id) && level >= i.levelReq &&
          (i.priceChips === 0 || me.wallet.chips >= i.priceChips) &&
          (i.pricePearls === 0 || me.wallet.pearls >= i.pricePearls))) &&
      (priceMax === 0 || priceOf(i) <= priceMax));
    const by: Record<string, (a: Item, b: Item) => number> = {
      cheap: (a, b) => priceOf(a) - priceOf(b),
      expensive: (a, b) => priceOf(b) - priceOf(a),
      rarity: (a, b) => RARITY_ORDER[b.rarity] - RARITY_ORDER[a.rarity],
      level: (a, b) => a.levelReq - b.levelReq,
      new: (a, b) => items.indexOf(b) - items.indexOf(a),
      name: (a, b) => itemDisplayName(a).localeCompare(itemDisplayName(b), 'ru'),
      available: (a, b) => {
        const score = (i: Item) => owned.has(i.id) ? 2 : level < i.levelReq ? 1 : 0;
        return score(a) - score(b) || priceOf(a) - priceOf(b);
      },
    };
    return [...list].sort(by[sort] ?? by.available);
  }, [items, cat, search, sort, filter, rarityFilter, priceMax, me]);

  const buy = async (item: Item) => {
    setBusy(true);
    try {
      await api.post('/api/shop/buy', { itemId: item.id });
      audio.purchase(); haptic('success');
      await api.post('/api/shop/equip', { itemId: item.id }).catch(() => {});
      ctx.toast(`Куплено: ${itemDisplayName(item)}`);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  const equip = async (item: Item) => {
    const isOn = me.equipped[item.category] === item.id;
    try {
      await api.post('/api/shop/equip', isOn ? { slot: item.category } : { itemId: item.id });
      audio.click(); haptic('light');
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
  };

  return (
    <div>
      <h1>Магазин</h1>
      <div className="muted">{items.length} предметов · прямая покупка по видимой цене, без лутбоксов. Предметы не дают преимущества в шансах.</div>
      <CollectionsBlock ctx={ctx} items={items} />
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 12 }}>
        <div style={preview && (preview.rarity === 'legendary' || preview.rarity === 'mythic')
          ? { filter: 'drop-shadow(0 0 18px rgba(255,215,0,.75))', borderRadius: 18 } : undefined}>
          <Character appearance={me.user.appearance} equipped={equippedPreview} items={items} size={118} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          {preview ? (
            <>
              <div style={{ fontWeight: 900 }}>{itemDisplayName(preview)}</div>
              <div className={`rarity-${preview.rarity}`} style={{ fontWeight: 800 }}>{RARITY[preview.rarity] ?? 'Обычный'}</div>
              <div className="muted">{itemDescription(preview)}</div>
              <div className="muted">{CATEGORY_NAMES[preview.category] ?? CATEGORY_SINGULAR[preview.category] ?? 'Предмет'} · нужен уровень {preview.levelReq}</div>
              <div style={{ fontWeight: 800, margin: '4px 0' }}>
                {preview.priceChips > 0 ? `🪙 ${fmt(preview.priceChips)}` : `💎 ${fmt(preview.pricePearls)}`}
              </div>
              {owned.has(preview.id)
                ? <button className="btn btn-emerald" disabled={busy} onClick={() => equip(preview)}>
                    {me.equipped[preview.category] === preview.id ? 'Снять' : 'Надеть'}
                  </button>
                : <button className="btn btn-gold" disabled={busy || level < preview.levelReq} onClick={() => buy(preview)}>
                    {level < preview.levelReq ? `Нужен уровень ${preview.levelReq}` : 'Купить и надеть'}
                  </button>}
            </>
          ) : (
            <div className="muted">Нажмите на предмет, чтобы примерить его на персонажа перед покупкой.</div>
          )}
        </div>
      </div>

      <div className="shop-toolbar">
        <input placeholder="🔎 Поиск по названию" value={search} onChange={e => setSearch(e.target.value)} />
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Сортировка">
          <option value="available">Сначала доступные</option>
          <option value="cheap">Сначала дешёвые</option>
          <option value="expensive">Сначала дорогие</option>
          <option value="rarity">По редкости</option>
          <option value="level">По уровню</option>
          <option value="new">Сначала новые</option>
          <option value="name">По названию</option>
        </select>
      </div>
      <div className="cat-row">
        {CATEGORIES.map(([id, name]) => (
          <button key={id} className={`cat-chip ${cat === id ? 'active' : ''}`} onClick={() => setCat(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        {[['all', 'Все'], ['chips', 'За фишки'], ['pearls', 'За жемчужины'], ['available', 'Доступные'],
          ['owned', 'Приобретённые'], ['notowned', 'Неприобретённые']].map(([id, name]) => (
          <button key={id} className={`cat-chip ${filter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        <button className={`cat-chip ${rarityFilter === 'all' ? 'active' : ''}`} onClick={() => setRarityFilter('all')}>Любая редкость</button>
        {Object.entries(RARITY).map(([id, name]) => (
          <button key={id} className={`cat-chip ${rarityFilter === id ? 'active' : ''}`} onClick={() => setRarityFilter(id)}>{name}</button>
        ))}
        {[0, 5000, 25000, 100000].map(v => (
          <button key={v} className={`cat-chip ${priceMax === v ? 'active' : ''}`} onClick={() => setPriceMax(v)}>
            {v === 0 ? 'Любая цена' : `До ${fmt(v)}`}
          </button>
        ))}
      </div>

      <div className="muted" style={{ marginTop: 8 }}>Показано: {visible.length}</div>
      <div className="shop-grid">
        {visible.map(item => {
          const isOwned = owned.has(item.id);
          const isOn = me.equipped[item.category] === item.id;
          return (
            <button key={item.id}
              className={`shop-item ${preview?.id === item.id ? 'selected' : ''} glow-${item.rarity}`}
              onClick={() => { audio.click(); setPreview(item); }}>
              <div className={`preview ${item.rarity === 'mythic' ? 'mythic-shine' : ''}`}>
                <ItemPreview item={item} size={78} />
              </div>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{itemDisplayName(item)}</div>
              <div className={`rarity-${item.rarity}`} style={{ fontSize: 12.5, fontWeight: 800 }}>{RARITY[item.rarity] ?? 'Обычный'}</div>
              <div className="muted" style={{
                fontSize: 11.5, lineHeight: 1.35, display: '-webkit-box',
                WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              }}>{itemDescription(item)}</div>
              <div className="muted" style={{ fontSize: 12 }}>
                {CATEGORY_NAMES[item.category] ?? CATEGORY_SINGULAR[item.category] ?? 'Предмет'} · ур. {item.levelReq}
              </div>
              <div style={{ fontWeight: 900, marginTop: 4 }}>
                {isOwned ? (isOn ? '✓ Надето' : '✓ У вас есть')
                  : item.priceChips > 0 ? `🪙 ${fmt(item.priceChips)}` : `💎 ${fmt(item.pricePearls)}`}
              </div>
            </button>
          );
        })}
      </div>
      {visible.length === 0 && <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>Ничего не нашлось. Попробуйте изменить фильтры.</div>}

      <div className="card" style={{ marginTop: 16 }}>
        <h3 style={{ marginTop: 0 }}>👑 VIP-стол</h3>
        <div className="muted">
          Лимит ставки 25 000 на 7 дней за {fmt(ctx.config.vipPass.costChips)} фишек.
          {me.settings.vipUntil > Date.now() && ` Активен до ${new Date(me.settings.vipUntil).toLocaleDateString('ru-RU')}.`}
          {' '}С 5 уровня лимит открыт и без пропуска.
        </div>
        <button className="btn btn-gold" style={{ marginTop: 10 }} disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            await api.post('/api/vip/buy');
            audio.purchase(); ctx.toast('VIP-стол активирован на 7 дней');
            await ctx.refresh();
          } catch (e: any) { ctx.toast(e.message); }
          finally { setBusy(false); }
        }}>Купить VIP на 7 дней</button>
      </div>
    </div>
  );
}

// ---------------- Quests ----------------
export function Quests({ ctx }: { ctx: Ctx }) {
  const [busy, setBusy] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const me = ctx.me;
  // Бонус раз в день: читаем поля защитно (имена могут отличаться),
  // старый сервер с canClaim=true всегда UI не ломает.
  const bonus = me.dailyBonus ?? {};
  const bonusCanClaim = bonus.canClaim !== false && bonus.available !== false;
  const bonusStreak = Number(bonus.streak ?? bonus.streakDays ?? bonus.day ?? 0) || 0;
  const bonusNextReward = Number(bonus.nextReward ?? bonus.reward ?? bonus.amount ?? 0) || 0;
  const nextAtRaw = bonus.nextClaimAt ?? bonus.nextAt ?? bonus.availableAt ?? bonus.claimAt;
  const nextAtMs = nextAtRaw != null
    ? (typeof nextAtRaw === 'number' ? (nextAtRaw < 1e12 ? nextAtRaw * 1000 : nextAtRaw) : Date.parse(String(nextAtRaw)))
    : NaN;
  const secondsLeftRaw = Number(bonus.secondsUntilNext ?? bonus.secondsLeft ?? bonus.cooldownSeconds ?? bonus.retryAfterSeconds);
  const bonusSecondsLeft = bonusCanClaim ? 0
    : Number.isFinite(nextAtMs) ? Math.max(0, Math.ceil((nextAtMs - nowTick) / 1000))
    : Number.isFinite(secondsLeftRaw) ? Math.max(0, Math.ceil(secondsLeftRaw)) : 0;
  const bonusCountdown = bonusSecondsLeft > 0
    ? `${Math.floor(bonusSecondsLeft / 3600)}:${String(Math.floor((bonusSecondsLeft % 3600) / 60)).padStart(2, '0')}:${String(bonusSecondsLeft % 60).padStart(2, '0')}`
    : '';
  useEffect(() => {
    if (!bonusCanClaim && bonusSecondsLeft === 0 && (Number.isFinite(nextAtMs) || Number.isFinite(secondsLeftRaw))) {
      void ctx.refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bonusCanClaim, bonusSecondsLeft === 0]);
  const daily = me.quests.filter((q: any) => q.period !== 'weekly');
  const weekly = me.quests.filter((q: any) => q.period === 'weekly');
  const claimBonus = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/daily-bonus/claim');
      audio.win(false); haptic('success');
      ctx.toast(`Бонус дня ${r.streak}: +${fmt(r.reward)} фишек${r.pearls ? ` и +${r.pearls} 💎` : ''}`);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  const claimQuest = async (q: any) => {
    setBusy(true);
    try {
      await api.post('/api/quests/claim', { questId: q.id });
      audio.purchase(); haptic('success');
      ctx.toast('Награда за квест получена');
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  const questRow = (q: any) => (
    <div className="quest-row" key={q.id}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700 }}>{safeText(q.name, 'Задание')}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5 }}>
          <div className="progress"><div style={{ width: `${Math.min(100, q.progress / q.target * 100)}%` }} /></div>
          <span className="muted">{fmt(q.progress)}/{fmt(q.target)}</span>
        </div>
        <div className="muted">Награда: 🪙 {fmt(q.rewardChips)}{q.rewardPearls ? ` · 💎 ${q.rewardPearls}` : ''}</div>
      </div>
      <button className="btn btn-gold" style={{ width: 104, padding: 10 }} disabled={busy || !q.done || q.claimed}
        onClick={() => claimQuest(q)}>
        {q.claimed ? 'Получено' : q.done ? 'Забрать' : 'В процессе'}
      </button>
    </div>
  );
  return (
    <div>
      <h1>Квесты и бонусы</h1>
      <div className="card" style={{ borderColor: 'rgba(212,175,55,.55)' }}>
        <div style={{ fontSize: 34 }}>🎁</div>
        <h2 style={{ margin: '4px 0' }}>Ежедневный бонус</h2>
        <div className="muted">
          Бонус можно забрать один раз в день. Серия: {bonusStreak} дн. ·
          награда растёт по циклу 1 000 → 5 000 фишек за 7 дней, в 7-й день ещё +5 💎, затем цикл начинается заново.
          {!bonusCanClaim && bonusCountdown ? ` Следующий бонус через ${bonusCountdown}.` : ''}
        </div>
        <div style={{ display: 'flex', gap: 5, margin: '10px 0' }}>
          {ctx.config.dailyBonus.map((v: number, i: number) => (
            <div key={i} style={{
              flex: 1, textAlign: 'center', padding: '7px 0', borderRadius: 10, fontSize: 11.5, fontWeight: 800,
              background: i < bonusStreak % 7 || (bonusStreak > 0 && bonusStreak % 7 === 0 && !bonusCanClaim) ? 'rgba(46,230,168,.25)' : 'rgba(255,255,255,.06)',
              border: '1px solid rgba(212,175,55,.3)',
            }}>{fmt(v)}</div>
          ))}
        </div>
        <button className="btn btn-gold" disabled={busy || !bonusCanClaim} onClick={claimBonus}>
          {busy ? 'Начисляем…'
            : !bonusCanClaim ? `Уже получен сегодня${bonusCountdown ? ` · следующий через ${bonusCountdown}` : ''}`
            : `Забрать +${fmt(bonusNextReward)} фишек`}
        </button>
        {me.rescue.available && (
          <button className="btn btn-emerald" style={{ marginTop: 10 }} disabled={busy} onClick={async () => {
            try {
              const r = await api.post('/api/rescue');
              ctx.toast(`Помощь казино: +${fmt(r.amount)} фишек`);
              await ctx.refresh();
            } catch (e: any) { ctx.toast(e.message); }
          }}>Помощь казино +{fmt(me.rescue.amount)} фишек</button>
        )}
      </div>
      <div className="section-title">Ежедневные задания</div>
      <div className="card">{daily.map(questRow)}</div>
      <div className="section-title">Еженедельные задания</div>
      <div className="card">{weekly.length ? weekly.map(questRow) : <div className="muted">Новые задания появятся в понедельник.</div>}</div>
    </div>
  );
}

// ---------------- Path of the player ----------------
export function Path({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [busy, setBusy] = useState(false);
  const [celebration, setCelebration] = useState<any>(null);
  const me = ctx.me;
  const rewards = me.levelRewards as any[];
  const available = rewards.filter(r => r.available);
  const describe = (r: any) => [
    r.chips ? `🪙 ${fmt(r.chips)}` : '',
    r.pearls ? `💎 ${r.pearls}` : '',
    r.itemId ? `🎁 ${formatRewardLabel(`item:${r.itemId}`, items)}` : '',
    r.title ? `👑 ${formatRewardLabel(String(r.title).includes(':') ? r.title : `title:${r.title}`, items)}` : '',
    r.bonus ? `🎁 ${formatRewardLabel(r.bonus, items)}` : '',
  ].filter(Boolean).join(' · ');

  const claim = async (level: number) => {
    setBusy(true);
    try {
      const r = await api.post('/api/levels/claim', { level });
      audio.levelUp(); haptic('success');
      setCelebration(r.reward);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  const claimAll = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/levels/claim-all');
      audio.levelUp(); haptic('success');
      ctx.toast(`Получено наград: ${r.claimed.length}`);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };

  const xpPct = Math.min(100, (me.user.xp - me.user.xpForLevel) / Math.max(1, me.user.xpForNext - me.user.xpForLevel) * 100);
  return (
    <div>
      <h1>Путь игрока</h1>
      <div className="card" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 40, fontWeight: 900, color: 'var(--gold2)' }}>Уровень {me.user.level}</div>
        <div className="levelbar" style={{ height: 12 }}>
          <motion.div animate={{ width: `${xpPct}%` }} transition={{ duration: 0.7 }} style={{ height: '100%' }} />
        </div>
        <div className="muted" style={{ marginTop: 6 }}>
          {fmt(me.user.xp)} XP · до уровня {me.user.level + 1}: {fmt(Math.max(0, me.user.xpForNext - me.user.xp))} XP
        </div>
        {available.length > 0 && (
          <button className="btn btn-gold" style={{ marginTop: 12 }} disabled={busy} onClick={claimAll}>
            Забрать все награды ({available.length})
          </button>
        )}
      </div>
      <div style={{ marginTop: 18 }}>
        {rewards.map(r => {
          const done = r.claimed;
          const current = me.user.level === r.level;
          const locked = me.user.level < r.level;
          return (
            <div className="path-row" key={r.level}>
              <div className="path-rail">
                <div className={`path-dot ${done ? 'done' : current ? 'current' : ''}`}>
                  {done ? '✓' : r.level}
                </div>
                <div className="path-line" />
              </div>
              <div className="card path-card" style={{
                opacity: locked ? 0.55 : 1,
                borderColor: r.available ? 'rgba(255,215,106,.75)' : undefined,
                boxShadow: r.available ? '0 0 22px rgba(212,175,55,.35)' : undefined,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 900 }}>Уровень {r.level}</div>
                    <div className="muted">{describe(r)}</div>
                  </div>
                  {r.itemId && items.find(i => i.id === r.itemId) && (
                    <ItemPreview item={items.find(i => i.id === r.itemId)!} size={46} />
                  )}
                  {r.available
                    ? <button className="btn btn-gold" style={{ width: 104, padding: 10 }} disabled={busy} onClick={() => claim(r.level)}>Забрать</button>
                    : <span className="muted" style={{ fontWeight: 800 }}>{done ? 'Получено' : '🔒'}</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <AnimatePresence>
        {celebration && (
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="modal" initial={{ scale: 0.8, y: 30 }} animate={{ scale: 1, y: 0 }}>
              <div style={{ fontSize: 56 }}>⭐</div>
              <h1>Уровень {celebration.level}</h1>
              <p style={{ fontWeight: 800 }}>{describe(celebration)}</p>
              <button className="btn btn-gold" onClick={() => setCelebration(null)}>Отлично!</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------- Profile ----------------
const GAME_NAMES: Record<string, string> = {
  blackjack: 'Блэкджек', roulette: 'Рулетка', slots: 'Слоты', mines: 'Мины',
  hilo: 'Hi-Lo', keno: 'Кено', scratch: 'Скретч', dice: 'Кости', coin: 'Орёл и решка', plinko: 'Плинко', poker: 'Покер',
};

// ---------- Ready-made archetypes: Чады / Модели / Мем-образы ----------
// Built from Character ARCHETYPES/PRESETS; applying one only changes
// appearance (free, reversible
// in the editor below). Meme looks are jokes, not ratings of people.
type Archetype = { name: string; note: string; appearance: Appearance };
function archetypeGroups(): { title: string; note: string; list: Archetype[] }[] {
  const toA = (p: { name: string; appearance: Appearance }): Archetype =>
    ({ name: p.name, note: 'готовый образ', appearance: p.appearance });
  const chads = [
    ...ARCHETYPES.filter(p => p.group === 'Чады'),
    ...PRESETS.filter(p => p.appearance.gender === 'm'),
  ].map(toA);
  const models = ARCHETYPES.filter(p => p.group === 'Модели').map(toA);
  const memes = ARCHETYPES.filter(p => p.group === 'Мем-образы')
    .map(p => ({ name: p.name, note: 'мем-образ ради фана', appearance: p.appearance }));
  return [
    { title: '💪 Чады', note: 'Готовые мужские образы: люкс, спорт, вечер и улица.', list: chads },
    { title: '✨ Модели', note: 'Готовые женские и мужские образы для красной дорожки.', list: models },
    { title: '😂 Мем-образы', note: 'Шутливые образы в духе мемов — просто ради фана, без оценок внешности.', list: memes },
  ];
}

export function ArchetypeGallery({ ctx }: { ctx: Ctx }) {
  const [group, setGroup] = useState(0);
  const [busy, setBusy] = useState(false);
  const groups = archetypeGroups();
  const apply = async (a: Archetype) => {
    setBusy(true);
    try {
      await api.post('/api/profile/appearance', { appearance: a.appearance });
      audio.click(); haptic('success');
      await ctx.refresh();
      ctx.toast(`Образ «${a.name}» применён — доработать можно в редакторе ниже`);
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <div className="section-title">Готовые образы</div>
      <div className="card">
        <div className="cat-row" style={{ marginTop: 0 }}>
          {groups.map((g, i) => (
            <button key={g.title} className={`cat-chip ${group === i ? 'active' : ''}`} onClick={() => setGroup(i)}>{g.title}</button>
          ))}
        </div>
        <div className="muted" style={{ marginBottom: 10 }}>{groups[group].note} Применение бесплатное, внешность потом можно изменить в редакторе.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(96px,1fr))', gap: 10 }}>
          {groups[group].list.map(a => (
            <button key={a.name} className="shop-item" disabled={busy} onClick={() => apply(a)}
              title={`Применить образ «${a.name}»`}>
              <Character appearance={a.appearance} size={72} variant="avatar" animate={false} bare />
              <div style={{ fontWeight: 800, fontSize: 13 }}>{a.name}</div>
              <div className="muted" style={{ fontSize: 11.5 }}>{a.note}</div>
              <div style={{ fontWeight: 900, marginTop: 3, fontSize: 12.5 }}>Применить</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export type ProfileView = 'character' | 'achievements' | 'settings' | 'all';
export function Profile({ ctx, items, view = 'all' }: { ctx: Ctx; items: Item[]; view?: ProfileView }) {
  const show = (v: ProfileView) => view === 'all' || view === v;
  const me = ctx.me;
  const s = me.settings;
  const [nickname, setNickname] = useState('');
  const [leaderboard, setLeaderboard] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [fair, setFair] = useState({ game: 'mines', serverSeed: '', clientSeed: me.user.clientSeed, nonce: '', mines: 3 });
  const [fairResult, setFairResult] = useState<any>(null);
  const [outfitName, setOutfitName] = useState('');
  const [betPrefs, setBetPrefs] = useState<BetPrefs>(loadBetPrefs);
  const updateBetPrefs = (patch: Partial<BetPrefs>) => setBetPrefs(saveBetPrefs({ ...betPrefs, ...patch }));
  const ownedItems = items.filter(i => me.inventory.includes(i.id));
  const titles = ownedItems.filter(i => i.category === 'title');

  useEffect(() => {
    api.get('/api/leaderboard').then(setLeaderboard).catch(() => {});
    api.get('/api/history').then(r => setHistory(r.rounds)).catch(() => {});
  }, []);

  const saveSettings = async (patch: any) => {
    try {
      await api.post('/api/settings', patch);
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
  };
  const equip = async (item: Item) => {
    const isOn = me.equipped[item.category] === item.id;
    try {
      await api.post('/api/shop/equip', isOn ? { slot: item.category } : { itemId: item.id });
      audio.click();
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
  };
  const togglePin = (id: string) => {
    const pinned: string[] = s.pinnedAchievements ?? [];
    const next = pinned.includes(id) ? pinned.filter(x => x !== id) : [...pinned.slice(-4), id];
    saveSettings({ pinnedAchievements: next });
  };

  const stats = me.stats;
  const unlockedCount = me.achievements.filter((a: any) => a.unlocked).length;
  const sortedAch = [...me.achievements].sort((a: any, b: any) =>
    Number((s.pinnedAchievements ?? []).includes(b.id)) - Number((s.pinnedAchievements ?? []).includes(a.id)) ||
    Number(b.unlocked) - Number(a.unlocked));

  return (
    <div>
      {view === 'all' && <h1>Профиль</h1>}
      {show('character') && (<>
      <div className="card" style={{ textAlign: 'center' }}>
        <Character appearance={me.user.appearance} equipped={me.equipped} items={items} size={196} />
        <div style={{ fontWeight: 900, fontSize: 20, marginTop: 10 }}>{me.user.nickname}</div>
        {safeText(s.title) && <div style={{ color: 'var(--gold2)', fontWeight: 800 }}>👑 {formatRewardLabel(String(s.title).includes(':') ? s.title : `title:${s.title}`, items).replace(/^Титул\s+/, '')}</div>}
        <div className="muted">
          Уровень {me.user.level} · {fmt(me.user.xp)} XP
          {me.user.createdAt ? ` · с нами с ${new Date(me.user.createdAt).toLocaleDateString('ru-RU')}` : ''}
        </div>
        {(s.pinnedAchievements ?? []).length > 0 && (
          <div style={{ marginTop: 8, fontSize: 22 }}>
            {(s.pinnedAchievements as string[]).map(id => me.achievements.find((a: any) => a.id === id)?.icon ?? '🏅').join(' ')}
          </div>
        )}
        <div className="betbox" style={{ marginTop: 14 }}>
          <input placeholder={`Новый ник (${fmt(ctx.config.nicknameChangeCost)} фишек)`} value={nickname}
            maxLength={24} onChange={e => setNickname(e.target.value)} />
          <button className="btn btn-gold" style={{ width: 120 }} disabled={nickname.trim().length < 2} onClick={async () => {
            try {
              await api.post('/api/profile/nickname', { nickname: nickname.trim() });
              ctx.toast('Ник изменён'); setNickname('');
              await ctx.refresh();
            } catch (e: any) { ctx.toast(e.message); }
          }}>Сменить</button>
        </div>
        {titles.length > 0 && (
          <div className="cat-row" style={{ justifyContent: 'center' }}>
            <button className={`cat-chip ${!s.title ? 'active' : ''}`} onClick={() => saveSettings({ title: '' })}>Без титула</button>
            {titles.map(t => (
              <button key={t.id} className={`cat-chip ${s.title === itemDisplayName(t) ? 'active' : ''}`}
                onClick={() => saveSettings({ title: itemDisplayName(t) })}>👑 {itemDisplayName(t)}</button>
            ))}
          </div>
        )}
      </div>

      <div className="section-title">Статистика</div>
      <div className="stat-grid">
        <div className="stat-box"><b>{fmt(stats.rounds)}</b><span>раундов</span></div>
        <div className="stat-box"><b>{fmt(stats.wins)}</b><span>побед</span></div>
        <div className="stat-box"><b>{fmt(stats.losses ?? 0)}</b><span>поражений</span></div>
        <div className="stat-box"><b>{stats.winRate ?? 0}%</b><span>процент побед</span></div>
        <div className="stat-box"><b>×{Number(stats.maxMultiplier).toFixed(2)}</b><span>макс. множитель</span></div>
        <div className="stat-box"><b>{fmt(stats.biggestWin)}</b><span>крупнейший выигрыш</span></div>
        <div className="stat-box"><b>{fmt(stats.items)}</b><span>предметов</span></div>
        <div className="stat-box"><b>{unlockedCount}/{me.achievements.length}</b><span>достижений</span></div>
        <div className="stat-box"><b>{fmt(stats.wagered)}</b><span>поставлено фишек</span></div>
      </div>
      {stats.perGame && Object.keys(stats.perGame).length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>По играм</h3>
          {Object.entries(stats.perGame).map(([game, g]: any) => (
            <div key={game} className="lb-row">
              <span>{GAME_NAMES[game] ?? prettifyId(String(game))}</span>
              <span className="muted">{fmt(g.rounds)} раундов · {fmt(g.wins)} побед</span>
            </div>
          ))}
        </div>
      )}

      <div className="section-title">Гардероб и комплекты</div>
      <div className="card">
        {ownedItems.length === 0 && <div className="muted">Пока пусто — загляните в магазин.</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {ownedItems.map(item => (
            <button key={item.id} className={`cat-chip ${me.equipped[item.category] === item.id ? 'active' : ''}`}
              onClick={() => equip(item)} title={`${itemDisplayName(item)} · ${itemDescription(item)}`}>
              {safeText(item.visual?.icon, '✦').length <= 2 ? safeText(item.visual?.icon, '✦') : '✦'} {itemDisplayName(item)}
            </button>
          ))}
        </div>
        <div style={{ fontWeight: 900, marginTop: 16 }}>Мои образы · 5 слотов</div>
        <div className="muted" style={{ marginBottom: 8 }}>
          Сохраните текущий набор одежды и предметов в слот, чтобы надевать его в один клик.
        </div>
        <div className="betbox">
          <input placeholder="Название образа (необязательно)" value={outfitName} maxLength={24}
            onChange={e => setOutfitName(e.target.value)} />
        </div>
        {[0, 1, 2, 3, 4].map(i => {
          const o = (s.outfits ?? [])[i];
          const saveToSlot = () => {
            const outfits = [...(s.outfits ?? [])].slice(0, 5);
            outfits[i] = { name: outfitName.trim() || `Образ ${i + 1}`, equipped: me.equipped };
            saveSettings({ outfits });
            setOutfitName('');
            ctx.toast(`Образ сохранён в слот ${i + 1}`);
          };
          return (
            <div key={i} className="lb-row">
              <span>{o ? `👔 ${safeText(o.name, `Образ ${i + 1}`)}` : <span className="muted">Слот {i + 1} · пусто</span>}</span>
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="cat-chip" onClick={saveToSlot}>{o ? 'Перезаписать' : 'Сохранить сюда'}</button>
                {o && (
                  <>
                    <button className="cat-chip" onClick={async () => {
                      // снять слоты, которых нет в образе, затем надеть образ
                      for (const slot of Object.keys(me.equipped ?? {})) {
                        if (!(slot in (o.equipped ?? {})))
                          await api.post('/api/shop/equip', { slot }).catch(() => {});
                      }
                      for (const itemId of Object.values(o.equipped ?? {})) {
                        await api.post('/api/shop/equip', { itemId }).catch(() => {});
                      }
                      await ctx.refresh();
                      ctx.toast(`Образ «${o.name}» применён`);
                    }}>Надеть</button>
                    <button className="cat-chip" onClick={() => {
                      const outfits = [...(s.outfits ?? [])];
                      outfits.splice(i, 1);
                      saveSettings({ outfits });
                    }}>Удалить</button>
                  </>
                )}
              </span>
            </div>
          );
        })}
      </div>

      </>)}
      {show('achievements') && (<>
      <div className="section-title">Достижения · {unlockedCount} из {me.achievements.length}</div>
      <div className="muted" style={{ marginBottom: 8 }}>Нажмите на достижение, чтобы закрепить его в профиле (до 5).</div>
      <div className="ach-grid">
        {sortedAch.map((a: any) => {
          const pinned = (s.pinnedAchievements ?? []).includes(a.id);
          // оттенок медальона — детерминированно по id, чтобы карточки не сливались
          const hue = [...String(a.id)].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 360, 7);
          return (
          <button key={a.id} className={`ach ${a.unlocked ? 'unlocked' : ''} ${pinned ? 'ach-pinned' : ''}`}
            style={{ textAlign: 'left', position: 'relative' }}
            onClick={() => togglePin(a.id)} aria-pressed={pinned}>
            {pinned && <span className="ach-pin-badge" aria-label="Закреплено">📌</span>}
            <div className="ach-icon" style={{
              background: `radial-gradient(circle at 35% 30%, hsl(${hue} 70% 42% / .85), hsl(${hue} 65% 20% / .9))`,
              borderColor: `hsl(${hue} 80% 62% / .65)`,
              filter: a.unlocked ? undefined : 'grayscale(.75)',
            }}>{a.icon ?? '🏅'}</div>
            <div style={{ fontWeight: 800, fontSize: 13.5 }}>{isTechnicalLabel(a.name) ? humanLabel(a.id ?? a.name) : safeText(a.name, 'Достижение')}</div>
            <div className="muted" style={{ fontSize: 12 }}>{safeText(a.desc)}</div>
            <div className="progress" style={{ margin: '7px 0 4px' }}>
              <div style={{ width: `${Math.min(100, (a.progress ?? 0) / a.target * 100)}%` }} />
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              {fmt(Math.floor(a.progress ?? 0))}/{fmt(a.target)} · награда 💎 {a.pearls}{a.chips ? ` + 🪙 ${fmt(a.chips)}` : ''}
            </div>
          </button>
          );
        })}
      </div>

      {leaderboard && (
        <>
          <div className="section-title">Лидерборды</div>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>По уровню</h3>
            {leaderboard.byLevel.slice(0, 10).map((r: any, i: number) => (
              <div key={i} className="lb-row"><span>{i + 1}. {safeText(r.nickname, 'Игрок')}</span><span>ур. {r.level} · {fmt(r.xp)} XP</span></div>
            ))}
            <h3>По максимальному множителю</h3>
            {leaderboard.byMultiplier.slice(0, 10).map((r: any, i: number) => (
              <div key={i} className="lb-row"><span>{i + 1}. {safeText(r.nickname, 'Игрок')}</span><span>×{r.maxMultiplier}</span></div>
            ))}
            <div className="muted">Лидерборда по балансу нет специально: фишки не имеют ценности.</div>
          </div>
        </>
      )}

      </>)}
      {show('settings') && (<>
      <div className="section-title">Ставки</div>
      <div className="card">
        <div className="muted" style={{ marginBottom: 8 }}>
          Как игры подставляют ставку при открытии. Хранится на этом устройстве.
        </div>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>Ставка по умолчанию</div>
        <div className="cat-row" style={{ marginTop: 0 }}>
          {[10, 25, 50, 100, 250, 500, 1000].map(v => (
            <button key={v} className={`cat-chip ${betPrefs.defaultBet === v ? 'active' : ''}`}
              onClick={() => updateBetPrefs({ defaultBet: v })}>{fmt(v)}</button>
          ))}
          <input type="number" min={1} value={betPrefs.defaultBet} aria-label="Ставка по умолчанию"
            style={{ width: 96, padding: '8px 10px', borderRadius: 12 }}
            onChange={e => updateBetPrefs({ defaultBet: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />
        </div>
        <div className="setting-row">
          <label>Запоминать последнюю ставку каждой игры</label>
          <button className={`switch ${betPrefs.rememberLast ? 'on' : ''}`} aria-label="Запоминать последнюю ставку"
            onClick={() => updateBetPrefs({ rememberLast: !betPrefs.rememberLast })} />
        </div>
        <div className="setting-row">
          <label>Всегда начинать с минимальной ставки</label>
          <button className={`switch ${betPrefs.alwaysMin ? 'on' : ''}`} aria-label="Всегда минимальная ставка"
            onClick={() => updateBetPrefs({ alwaysMin: !betPrefs.alwaysMin })} />
        </div>
        <div className="setting-row">
          <label>Подтверждать крупные ставки</label>
          <button className={`switch ${betPrefs.confirmLarge ? 'on' : ''}`} aria-label="Подтверждать крупные ставки"
            onClick={() => updateBetPrefs({ confirmLarge: !betPrefs.confirmLarge })} />
        </div>
        {betPrefs.confirmLarge && (
          <div className="setting-row">
            <label>Крупная ставка — от, фишек</label>
            <input type="number" min={1} value={betPrefs.confirmThreshold} aria-label="Порог крупной ставки"
              style={{ width: 110, padding: '8px 10px', borderRadius: 12 }}
              onChange={e => updateBetPrefs({ confirmThreshold: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />
          </div>
        )}
        <div className="muted" style={{ fontSize: 12 }}>
          Порядок: «всегда минимальная» важнее запомненной, запомненная — важнее ставки по умолчанию.
        </div>
      </div>

      <div className="section-title">Звук и музыка</div>
      <div className="card">
        <div className="setting-row">
          <label>🎷 Фоновая музыка (джаз-лаунж)</label>
          <button className={`switch ${s.musicEnabled ? 'on' : ''}`} aria-label="Музыка"
            onClick={() => {
              const on = !s.musicEnabled;
              audio.setMusicEnabled(on);
              saveSettings({ musicEnabled: on, musicVolume: s.musicVolume || 0.15 });
            }} />
        </div>
        <div className="muted">Треки: {MUSIC_TRACKS.join(' · ')} — плавные переходы каждые ~85 секунд.</div>
        <div className="setting-row">
          <label>Громкость музыки</label>
          <input type="range" min={0} max={100} value={Math.round(s.musicVolume * 100)} style={{ flex: 1.2 }}
            onChange={e => { const v = Number(e.target.value) / 100; audio.setMusicVolume(v); }}
            onMouseUp={e => saveSettings({ musicVolume: Number((e.target as HTMLInputElement).value) / 100 })}
            onTouchEnd={e => saveSettings({ musicVolume: Number((e.target as HTMLInputElement).value) / 100 })} />
        </div>
        <div className="setting-row">
          <label>Громкость эффектов</label>
          <input type="range" min={0} max={100} value={Math.round(s.sfxVolume * 100)} style={{ flex: 1.2 }}
            onChange={e => audio.setSfxVolume(Number(e.target.value) / 100)}
            onMouseUp={e => saveSettings({ sfxVolume: Number((e.target as HTMLInputElement).value) / 100 })}
            onTouchEnd={e => saveSettings({ sfxVolume: Number((e.target as HTMLInputElement).value) / 100 })} />
        </div>
        <div className="setting-row">
          <label>Громкость интерфейса</label>
          <input type="range" min={0} max={100} value={Math.round((s.uiVolume ?? 0.5) * 100)} style={{ flex: 1.2 }}
            onChange={e => audio.setUiVolume(Number(e.target.value) / 100)}
            onMouseUp={e => saveSettings({ uiVolume: Number((e.target as HTMLInputElement).value) / 100 })}
            onTouchEnd={e => saveSettings({ uiVolume: Number((e.target as HTMLInputElement).value) / 100 })} />
        </div>
        <div className="setting-row">
          <label>Без звука</label>
          <button className={`switch ${s.muted ? 'on' : ''}`} aria-label="Без звука"
            onClick={() => { audio.setMuted(!s.muted); saveSettings({ muted: !s.muted }); }} />
        </div>
        <div className="setting-row">
          <label>💬 Игровой чат и реакции</label>
          <button className={`switch ${s.chatEnabled ? 'on' : ''}`} aria-label="Чат"
            onClick={() => saveSettings({ chatEnabled: !s.chatEnabled })} />
        </div>
        <div className="setting-row">
          <label>Уведомления бота (макс. 1 в день)</label>
          <button className={`switch ${s.notifications ? 'on' : ''}`} aria-label="Уведомления"
            onClick={() => saveSettings({ notifications: !s.notifications })} />
        </div>
      </div>

      <div className="section-title">Виртуальный мир</div>
      <div className="card">
        <div className="muted">Grand Casino — главный экран Lucky Chips: приложение открывается в мире, а все игры находятся за столами и автоматами внутри казино.</div>
      </div>

      <div className="section-title">Язык / Language</div>
      <div className="card">
        <LanguagePicker lang={(s.language || detectLang()) as Lang}
          setLang={async (l) => { await saveSettings({ language: l }); }} />
      </div>

      </>)}
      {show('character') && (<>
      <ArchetypeGallery ctx={ctx} />

      <div className="section-title">Персонаж</div>
      <div className="card">
        <CharacterEditor
          value={{ ...DEFAULT_APPEARANCE, ...(me.user.appearance ?? {}) } as Appearance}
          equipped={me.equipped} items={items}
          onChange={async (appearance) => {
            await api.post('/api/profile/appearance', { appearance }).catch(() => {});
            await ctx.refresh();
          }} />
      </div>

      <PlayerCard ctx={ctx} items={items} />
      </>)}
      {show('settings') && (<>
      <div className="section-title">Приватность и общение</div>
      <div className="card">
        <div className="setting-row">
          <label>🤖 Общение с ботами в чате</label>
          <button className={`switch ${s.botChatEnabled !== false ? 'on' : ''}`} aria-label="Боты в чате"
            onClick={() => saveSettings({ botChatEnabled: s.botChatEnabled === false })} />
        </div>
        <div className="setting-row">
          <label>Скрывать мой онлайн-статус</label>
          <button className={`switch ${s.hideStatus ? 'on' : ''}`} aria-label="Скрыть статус"
            onClick={() => saveSettings({ hideStatus: !s.hideStatus })} />
        </div>
        <div className="setting-row">
          <label>Скрывать мои события из ленты друзей</label>
          <button className={`switch ${s.hideFeed ? 'on' : ''}`} aria-label="Скрыть ленту"
            onClick={() => saveSettings({ hideFeed: !s.hideFeed })} />
        </div>
        <div className="setting-row">
          <label>Кто может приглашать за стол</label>
          <div className="cat-row" style={{ margin: 0 }}>
            {[['all', 'Все'], ['friends', 'Друзья'], ['none', 'Никто']].map(([id, name]) => (
              <button key={id} className={`cat-chip ${(s.invitePolicy || 'friends') === id ? 'active' : ''}`}
                onClick={() => saveSettings({ invitePolicy: id })}>{name}</button>
            ))}
          </div>
        </div>
        <div className="muted">Ваш игровой ID: <b>{me.user.gameId}</b> {flagOf(me.user.country)} — по нему вас находят друзья.</div>
      </div>

      <div className="section-title">Проверка звуков</div>
      <div className="card">
        <div className="btn-row">
          {([['card', '🃏 Карты'], ['chip', '🪙 Фишки'], ['wheel', '🎡 Колесо'], ['ui', '🔔 Интерфейс'], ['sfx', '🎲 Эффекты'], ['music', '🎷 Музыка']] as const).map(([kind, name]) => (
            <button key={kind} className="btn btn-ghost" onClick={() => { audio.start(); (audio as any).previewSound?.(kind); }}>{name}</button>
          ))}
        </div>
      </div>

      <div className="section-title">Ответственная игра</div>
      <div className="card">
        <div className="muted" style={{ lineHeight: 1.55 }}>
          Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+
          Напоминание о перерыве — каждые 45 минут, закрывается одной кнопкой.
        </div>
        <div className="setting-row">
          <label>Дневной лимит проигрыша (0 = выкл)</label>
          <input type="number" min={0} defaultValue={s.dailyLossLimit} style={{ width: 110 }}
            onBlur={e => saveSettings({ dailyLossLimit: Number(e.target.value) || 0 })} />
        </div>
      </div>

      <div className="section-title">Provably fair</div>
      <div className="card">
        <div className="muted">Ваш client seed: <b>{me.user.clientSeed}</b></div>
        <div className="cat-row">
          {['mines'].map(g => (
            <button key={g} className={`cat-chip ${fair.game === g ? 'active' : ''}`}
              onClick={() => setFair({ ...fair, game: g })}>Мины</button>
          ))}
        </div>
        <input placeholder="Server seed (раскрыт после раунда)" style={{ width: '100%', marginBottom: 8 }}
          value={fair.serverSeed} onChange={e => setFair({ ...fair, serverSeed: e.target.value })} />
        <div className="betbox">
          <input placeholder="Client seed" value={fair.clientSeed}
            onChange={e => setFair({ ...fair, clientSeed: e.target.value })} />
          <input placeholder="Nonce" type="number" style={{ maxWidth: 100 }} value={fair.nonce}
            onChange={e => setFair({ ...fair, nonce: e.target.value })} />
          {fair.game === 'mines' && (
            <input placeholder="Мин" type="number" style={{ maxWidth: 80 }} value={fair.mines}
              onChange={e => setFair({ ...fair, mines: Number(e.target.value) })} />
          )}
        </div>
        <button className="btn btn-ghost" onClick={async () => {
          try {
            const r = await api.post('/api/fair/verify', { ...fair, nonce: Number(fair.nonce) });
            setFairResult(r);
          } catch (e: any) { ctx.toast(e.message); }
        }}>Проверить</button>
        {fairResult && (
          <div className="fair-box" style={{ marginTop: 10 }}>
            SHA-256(server seed) = {fairResult.hash}<br />
            {fairResult.minePositions && `Позиции мин: ${fairResult.minePositions.join(', ')}`}
          </div>
        )}
      </div>

      </>)}
      {view === 'all' && history.length > 0 && (
        <>
          <div className="section-title">История раундов</div>
          <div className="card">
            {history.slice(0, 15).map((r: any) => (
              <div key={r.id} className="lb-row">
                <span>{GAME_NAMES[r.game] ?? prettifyId(String(r.game ?? 'игра'))}</span>
                <span className="muted">ставка {fmt(r.bet)} · ×{r.multiplier}</span>
                <span style={{ color: r.payout > r.bet ? 'var(--emerald)' : '#ff8a8e', fontWeight: 800 }}>
                  {r.payout - r.bet >= 0 ? '+' : ''}{fmt(r.payout - r.bet)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Отдельный экран настроек (вне профиля) ---------- */
export function SettingsScreen({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  return (
    <div>
      <h1 style={{ margin: '8px 0' }}>Настройки</h1>
      <Profile ctx={ctx} items={items} view="settings" />
    </div>
  );
}

/* ---------- Компактное главное меню по категориям ----------
 * onNavigate(target): profile|wardrobe|inventory|achievements|rewards|
 * quests|wheel|tournaments|friends|rating|messages|history|operations|
 * settings|help|rules|notifications. Индикаторы — из ctx.me. */
export type MenuTarget = 'profile' | 'wardrobe' | 'inventory' | 'achievements'
  | 'rewards' | 'quests' | 'wheel' | 'tournaments' | 'friends' | 'rating'
  | 'messages' | 'history' | 'operations' | 'settings' | 'help' | 'rules'
  | 'notifications';
export function MainMenu({ ctx, onNavigate }: { ctx: Ctx; onNavigate: (t: MenuTarget) => void }) {
  const me = ctx.me ?? {};
  const bonusReady = me.dailyBonus?.canClaim === true;
  const questsReady = (me.quests ?? []).filter((q: any) => q.done && !q.claimed).length;
  const levelsReady = (me.levelRewards ?? []).filter((r: any) => r.available).length;
  const unread = Number(me.notificationsUnread ?? 0) || 0;
  const groups: [string, [MenuTarget, string, string, number][]][] = [
    ['Персонаж', [
      ['profile', '👤', 'Профиль', 0], ['wardrobe', '👔', 'Гардероб', 0],
      ['inventory', '🎒', 'Инвентарь', 0], ['achievements', '🏅', 'Достижения', 0],
    ]],
    ['Активность', [
      ['rewards', '🎁', 'Ежедневные награды', (bonusReady ? 1 : 0) + levelsReady],
      ['quests', '📋', 'Задания', questsReady], ['wheel', '🎡', 'Колесо фортуны', 0],
      ['tournaments', '🏆', 'Турниры', 0],
    ]],
    ['Сообщество', [
      ['friends', '👥', 'Друзья', 0], ['rating', '👑', 'Рейтинг', 0],
      ['messages', '💬', 'Сообщения', 0], ['notifications', '🔔', 'Уведомления', unread],
    ]],
    ['Дополнительно', [
      ['history', '🃏', 'История игр', 0], ['operations', '🧾', 'Мои операции', 0],
      ['settings', '⚙️', 'Настройки', 0], ['help', '🛟', 'Помощь', 0],
      ['rules', '📖', 'Правила', 0],
    ]],
  ];
  return (
    <div>
      {groups.map(([title, rows]) => (
        <div key={title}>
          <div className="section-title" style={{ margin: '14px 0 6px' }}>{title}</div>
          <div className="card" style={{ padding: '4px 12px' }}>
            {rows.map(([target, icon, name, badge]) => (
              <button key={target} onClick={() => onNavigate(target)} style={{
                display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 48,
                background: 'none', border: 'none', borderBottom: '1px solid rgba(255,255,255,.06)',
                color: 'inherit', cursor: 'pointer', padding: '8px 2px', textAlign: 'left', fontSize: 15,
              }}>
                <span style={{ fontSize: 20, width: 28, textAlign: 'center', flex: 'none' }}>{icon}</span>
                <span style={{ flex: 1, minWidth: 0, fontWeight: 700 }}>{name}</span>
                {badge > 0 && (
                  <span style={{
                    minWidth: 22, height: 22, padding: '0 6px', borderRadius: 999, flex: 'none',
                    background: '#d4af37', color: '#1a1405', fontWeight: 900, fontSize: 12.5,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  }}>{badge}</span>
                )}
                <span className="muted" style={{ flex: 'none' }}>›</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
