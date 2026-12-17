export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export interface ItemDef {
  id: string; name: string; category: string; rarity: Rarity;
  priceChips: number; pricePearls: number; levelReq: number;
  visual: { icon: string; c1: string; c2: string };
}
const it = (id: string, name: string, category: string, rarity: Rarity, priceChips: number, pricePearls: number, levelReq: number, icon: string, c1: string, c2: string): ItemDef =>
  ({ id, name, category, rarity, priceChips, pricePearls, levelReq, visual: { icon, c1, c2 } });

/** 48 items. Direct purchase at a visible price — no loot boxes, no randomness. */
export const ITEMS: ItemDef[] = [
  // Одежда
  it('cloth_suit_black', 'Чёрный смокинг', 'clothing', 'rare', 8000, 0, 2, 'suit', '#1a1a22', '#d4af37'),
  it('cloth_suit_emerald', 'Изумрудный костюм', 'clothing', 'epic', 40000, 0, 4, 'suit', '#0b3d2e', '#2ee6a8'),
  it('cloth_dress_gold', 'Золотое платье', 'clothing', 'legendary', 0, 60, 6, 'dress', '#8a6d1f', '#ffd700'),
  it('cloth_hoodie', 'Неоновое худи', 'clothing', 'common', 2500, 0, 1, 'hoodie', '#23232e', '#7c5cff'),
  it('cloth_velvet', 'Бархатный пиджак', 'clothing', 'epic', 36000, 0, 4, 'suit', '#3d0b2e', '#ff5ca8'),
  it('cloth_white', 'Белый фрак', 'clothing', 'rare', 9000, 0, 3, 'suit', '#e8e6df', '#1a1a22'),
  // Очки
  it('glass_aviator', 'Авиаторы', 'glasses', 'common', 1500, 0, 1, 'aviator', '#d4af37', '#101018'),
  it('glass_neon', 'Неоновые очки', 'glasses', 'rare', 4000, 0, 2, 'neon', '#2ee6a8', '#0b3d2e'),
  it('glass_diamond', 'Бриллиантовые очки', 'glasses', 'legendary', 0, 45, 5, 'diamond', '#bfe9ff', '#ffffff'),
  it('glass_round', 'Круглые ретро', 'glasses', 'common', 1200, 0, 1, 'round', '#c0c0c8', '#101018'),
  it('glass_heart', 'Очки-сердечки', 'glasses', 'rare', 3500, 0, 2, 'heart', '#ff5ca8', '#3d0b2e'),
  // Шляпы
  it('hat_fedora', 'Федора', 'hat', 'common', 1800, 0, 1, 'fedora', '#2a2a35', '#d4af37'),
  it('hat_crown', 'Золотая корона', 'hat', 'legendary', 0, 80, 7, 'crown', '#ffd700', '#fff3b0'),
  it('hat_cap', 'Кепка Lucky', 'hat', 'common', 1000, 0, 1, 'cap', '#0b3d2e', '#2ee6a8'),
  it('hat_top', 'Цилиндр', 'hat', 'epic', 24000, 0, 3, 'top', '#14141c', '#d4af37'),
  it('hat_halo', 'Нимб', 'hat', 'epic', 0, 25, 4, 'halo', '#ffe98a', '#ffffff'),
  // Украшения
  it('jewel_chain_gold', 'Золотая цепь', 'jewelry', 'rare', 6000, 0, 2, 'chain', '#ffd700', '#b8860b'),
  it('jewel_pearl', 'Жемчужное ожерелье', 'jewelry', 'epic', 0, 30, 4, 'pearls', '#f5f0e6', '#d8cfc0'),
  it('jewel_emerald', 'Изумрудный кулон', 'jewelry', 'epic', 30000, 0, 4, 'pendant', '#2ee6a8', '#0b3d2e'),
  it('jewel_watch', 'Часы Chrono', 'jewelry', 'legendary', 0, 55, 6, 'watch', '#d4af37', '#14141c'),
  // Аксессуары
  it('acc_cane', 'Трость с набалдашником', 'accessory', 'rare', 5000, 0, 2, 'cane', '#3a2a1a', '#ffd700'),
  it('acc_fan', 'Веер', 'accessory', 'common', 2000, 0, 1, 'fan', '#ff5ca8', '#ffd700'),
  it('acc_chips', 'Стопка фишек', 'accessory', 'rare', 4500, 0, 2, 'chips', '#2ee6a8', '#ffd700'),
  it('acc_gloves', 'Белые перчатки', 'accessory', 'common', 1600, 0, 1, 'gloves', '#f5f0e6', '#c0c0c8'),
  // Эмодзи / реакции
  it('emoji_fire', 'Реакция «Огонь»', 'emoji', 'common', 800, 0, 1, '🔥', '#ff7a18', '#ffd700'),
  it('emoji_gem', 'Реакция «Алмаз»', 'emoji', 'rare', 3000, 0, 2, '💎', '#7cd4ff', '#ffffff'),
  it('emoji_crown', 'Реакция «Король»', 'emoji', 'epic', 18000, 0, 3, '👑', '#ffd700', '#fff3b0'),
  it('emoji_joker', 'Реакция «Джокер»', 'emoji', 'epic', 0, 20, 4, '🃏', '#7c5cff', '#ff5ca8'),
  it('emoji_clover', 'Реакция «Клевер»', 'emoji', 'common', 800, 0, 1, '🍀', '#2ee6a8', '#0b3d2e'),
  // Анимированные аватарки
  it('avatar_pulse', 'Аватар «Пульс золота»', 'avatar', 'rare', 5000, 0, 2, 'pulse', '#ffd700', '#8a6d1f'),
  it('avatar_orbit', 'Аватар «Орбита»', 'avatar', 'epic', 28000, 0, 4, 'orbit', '#2ee6a8', '#0b3d2e'),
  it('avatar_aurora', 'Аватар «Аврора»', 'avatar', 'legendary', 0, 50, 6, 'aurora', '#7c5cff', '#2ee6a8'),
  it('avatar_spark', 'Аватар «Искры»', 'avatar', 'common', 2200, 0, 1, 'spark', '#ffd700', '#ff7a18'),
  // Фоны профиля и столов
  it('bg_club', 'Фон «Ночной клуб»', 'background', 'common', 2000, 0, 1, 'club', '#14141c', '#d4af37'),
  it('bg_emerald', 'Фон «Изумрудный зал»', 'background', 'rare', 6000, 0, 2, 'emerald', '#0b3d2e', '#2ee6a8'),
  it('bg_vegas', 'Фон «Неоновый город»', 'background', 'epic', 32000, 0, 4, 'neoncity', '#1a0b2e', '#ff5ca8'),
  it('bg_royal', 'Фон «Королевский»', 'background', 'legendary', 0, 65, 7, 'royal', '#2e240b', '#ffd700'),
  it('bg_felt', 'Сукно «Классика»', 'background', 'common', 1800, 0, 1, 'felt', '#0e4d2e', '#d4af37'),
  // Рамки
  it('frame_gold', 'Золотая рамка', 'frame', 'rare', 5500, 0, 2, 'gold', '#ffd700', '#b8860b'),
  it('frame_emerald', 'Изумрудная рамка', 'frame', 'epic', 26000, 0, 4, 'emerald', '#2ee6a8', '#0b3d2e'),
  it('frame_diamond', 'Бриллиантовая рамка', 'frame', 'legendary', 0, 70, 7, 'diamond', '#bfe9ff', '#ffffff'),
  it('frame_silver', 'Серебряная рамка', 'frame', 'common', 2000, 0, 1, 'silver', '#c0c0c8', '#8a8a95'),
  // Звуки выигрыша
  it('sound_coins', 'Звук «Дождь монет»', 'win_sound', 'common', 1500, 0, 1, 'coins', '#ffd700', '#b8860b'),
  it('sound_fanfare', 'Звук «Фанфары»', 'win_sound', 'rare', 5000, 0, 2, 'fanfare', '#ffd700', '#ff7a18'),
  it('sound_jazz', 'Звук «Джаз-рифф»', 'win_sound', 'epic', 22000, 0, 3, 'jazz', '#7c5cff', '#2ee6a8'),
  it('sound_royal', 'Звук «Королевский»', 'win_sound', 'legendary', 0, 40, 5, 'royal', '#ffd700', '#ffffff'),
  // VIP-столы (открывают повышенные лимиты визуально + статус)
  it('vip_table_gold', 'VIP-стол «Золотой»', 'background', 'epic', 50000, 0, 5, 'viptable', '#2e240b', '#ffd700'),
  it('vip_table_black', 'VIP-стол «Чёрный»', 'background', 'legendary', 0, 90, 8, 'viptable', '#0a0a0f', '#c0c0c8'),
];

export interface AchievementDef { id: string; name: string; desc: string; pearls: number; metric: string; target: number }
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_round', name: 'Первый раунд', desc: 'Сыграть 1 раунд', pearls: 1, metric: 'rounds', target: 1 },
  { id: 'rounds_100', name: 'Завсегдатай', desc: 'Сыграть 100 раундов', pearls: 5, metric: 'rounds', target: 100 },
  { id: 'rounds_1000', name: 'Легенда зала', desc: 'Сыграть 1000 раундов', pearls: 20, metric: 'rounds', target: 1000 },
  { id: 'wins_50', name: 'Везунчик', desc: 'Выиграть 50 раундов', pearls: 5, metric: 'wins', target: 50 },
  { id: 'mult_10', name: 'Десятикратный', desc: 'Множитель ×10 в одном раунде', pearls: 5, metric: 'max_multiplier', target: 10 },
  { id: 'mult_50', name: 'Джекпот-охотник', desc: 'Множитель ×50 в одном раунде', pearls: 15, metric: 'max_multiplier', target: 50 },
  { id: 'level_5', name: 'VIP-статус', desc: 'Достичь 5 уровня', pearls: 10, metric: 'level', target: 5 },
  { id: 'level_10', name: 'Высшая лига', desc: 'Достичь 10 уровня', pearls: 30, metric: 'level', target: 10 },
  { id: 'collector_10', name: 'Коллекционер', desc: 'Владеть 10 предметами', pearls: 8, metric: 'items', target: 10 },
  { id: 'streak_7', name: 'Неделя удачи', desc: 'Серия ежедневных бонусов 7 дней', pearls: 10, metric: 'streak', target: 7 },
];

export interface QuestDef { id: string; name: string; metric: string; target: number; rewardChips: number; rewardPearls: number }
export const QUEST_POOL: QuestDef[] = [
  { id: 'q_rounds_10', name: 'Сыграть 10 раундов', metric: 'rounds', target: 10, rewardChips: 250, rewardPearls: 0 },
  { id: 'q_rounds_25', name: 'Сыграть 25 раундов', metric: 'rounds', target: 25, rewardChips: 600, rewardPearls: 1 },
  { id: 'q_wins_5', name: 'Выиграть 5 раундов', metric: 'wins', target: 5, rewardChips: 300, rewardPearls: 0 },
  { id: 'q_wager_2000', name: 'Поставить суммарно 2 000 фишек', metric: 'wager', target: 2000, rewardChips: 350, rewardPearls: 0 },
  { id: 'q_wager_10000', name: 'Поставить суммарно 10 000 фишек', metric: 'wager', target: 10000, rewardChips: 1200, rewardPearls: 2 },
  { id: 'q_games_3', name: 'Сыграть в 3 разные игры', metric: 'distinct_games', target: 3, rewardChips: 400, rewardPearls: 1 },
  { id: 'q_blackjack_5', name: '5 раундов в блэкджек', metric: 'game:blackjack', target: 5, rewardChips: 250, rewardPearls: 0 },
  { id: 'q_roulette_5', name: '5 раундов в рулетку', metric: 'game:roulette', target: 5, rewardChips: 250, rewardPearls: 0 },
  { id: 'q_slots_10', name: '10 спинов в слотах', metric: 'game:slots', target: 10, rewardChips: 300, rewardPearls: 0 },
  { id: 'q_mult_3', name: 'Выигрыш с множителем ×3+', metric: 'mult3', target: 1, rewardChips: 450, rewardPearls: 1 },
];
