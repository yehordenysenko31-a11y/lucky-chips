import type { DB } from './db.js';

/** Persistent bot personas (3.0): stable identity, country, appearance,
 *  wealth tier that drives outfit, personality and chat style.
 *  Bots are always labelled BOT in the UI. Dialog AI is intent-based and
 *  fully offline; an external LLM is optional via env (not required). */

export type Wealth = 'poor' | 'regular' | 'welloff' | 'rich' | 'millionaire' | 'vip';
export interface BotProfile {
  id: number; name: string; gameId: number; country: string; gender: 'm' | 'f';
  appearance: Record<string, unknown>; wealth: Wealth; level: number;
  personality: string; chatStyle: string; capital: number; favoriteGame: string;
}

const NAMES_M = ['Артём', 'Никита', 'Максим', 'Виктор', 'Алексей', 'Дмитрий', 'Игорь', 'Сергей', 'Тимур', 'Даниил', 'Кирилл', 'Андрей', 'Олег', 'Руслан', 'Эмир', 'Лукас', 'Марко', 'Ханс', 'Пьер', 'Карлос', 'Ахмет', 'Ян', 'Томас', 'Леон', 'Феликс'];
const NAMES_F = ['Анна', 'Мария', 'София', 'Елена', 'Ольга', 'Дарья', 'Алина', 'Виктория', 'Камила', 'Айгерим', 'Лейла', 'Эмма', 'Мия', 'Ханна', 'Клэр', 'Лючия', 'Зейнеп', 'Агата', 'Нина', 'Вера'];
const COUNTRIES = ['RU', 'UA', 'KZ', 'DE', 'ES', 'FR', 'TR', 'PL', 'BR', 'GB', 'US', 'IT', 'NL', 'SE', 'CZ'];
const WEALTHS: Wealth[] = ['poor', 'regular', 'regular', 'welloff', 'welloff', 'rich', 'rich', 'millionaire', 'vip'];
const PERSONALITIES = ['cautious', 'aggressive', 'pro', 'novice', 'bluffer', 'unpredictable'];
const CHAT_STYLES = ['calm', 'talkative', 'serious', 'joker', 'sarcastic', 'shy', 'confident', 'friendly', 'quiet'];
const GAMES = ['poker', 'blackjack', 'roulette', 'slots', 'plinko', 'mines', 'keno', 'hilo'];
const HAIR = ['#1a120b', '#3b2314', '#6b4423', '#a9743f', '#d9b380', '#e8e3d9', '#8a8d91', '#b33a2b', '#2b4a8f', '#7c3aed'];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296; };
}

export function botAppearance(seed: number, gender: 'm' | 'f', wealth: Wealth): Record<string, unknown> {
  const r = rng(seed * 7919 + 13);
  const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length)];
  const outfitByWealth: Record<Wealth, string[]> = {
    poor: ['hoodie_worn', 'tee_plain', 'jacket_old'],
    regular: ['tee', 'hoodie', 'shirt_casual'],
    welloff: ['shirt', 'blazer', 'dress_casual'],
    rich: ['suit', 'dress_elegant', 'tuxedo'],
    millionaire: ['tuxedo_gold', 'dress_couture', 'suit_white'],
    vip: ['vip_royal', 'vip_black_gold'],
  };
  return {
    gender,
    skin: Math.floor(r() * 8),
    faceShape: Math.floor(r() * 3),
    hairStyle: Math.floor(r() * (gender === 'f' ? 6 : 5)) + (gender === 'f' ? 5 : 0),
    hairColor: pick(HAIR),
    eyeColor: pick(['#3b2314', '#5b3a1e', '#2e5e4e', '#2b4a8f', '#6b7280', '#1a1a1a']),
    eyeShape: Math.floor(r() * 3),
    brows: Math.floor(r() * 3),
    nose: Math.floor(r() * 3),
    lips: Math.floor(r() * 3),
    beard: gender === 'm' ? Math.floor(r() * 4) : 0,
    mustache: gender === 'm' && r() < 0.25,
    body: Math.floor(r() * 3),
    tattoo: r() < 0.3 ? 1 + Math.floor(r() * 3) : 0,
    outfit: pick(outfitByWealth[wealth]),
    accessory: wealth === 'poor' ? 'none' : pick(['watch', 'chain', 'glasses', 'earrings', 'none']),
  };
}

export function seedBots(db: DB, count = 60): void {
  const have = db.prepare('SELECT COUNT(*) c FROM bot_profiles').get() as { c: number };
  if (have.c >= count) return;
  const ins = db.prepare(`INSERT OR IGNORE INTO bot_profiles
    (id,name,game_id,country,gender,appearance,wealth,level,personality,chat_style,capital,favorite_game)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  db.transaction(() => {
    for (let i = 1; i <= count; i++) {
      const r = rng(i * 104729 + 7);
      const gender: 'm' | 'f' = r() < 0.45 ? 'f' : 'm';
      const name = (gender === 'f' ? NAMES_F : NAMES_M)[Math.floor(r() * (gender === 'f' ? NAMES_F : NAMES_M).length)];
      const wealth = WEALTHS[Math.floor(r() * WEALTHS.length)];
      const capitalBase: Record<Wealth, number> = { poor: 2000, regular: 15000, welloff: 60000, rich: 250000, millionaire: 1500000, vip: 5000000 };
      ins.run(i, name, 900000 + i, COUNTRIES[Math.floor(r() * COUNTRIES.length)], gender,
        JSON.stringify(botAppearance(i, gender, wealth)), wealth,
        1 + Math.floor(r() * 60), PERSONALITIES[Math.floor(r() * PERSONALITIES.length)],
        CHAT_STYLES[Math.floor(r() * CHAT_STYLES.length)],
        Math.round(capitalBase[wealth] * (0.5 + r())), GAMES[Math.floor(r() * GAMES.length)]);
    }
  })();
}

export function botById(db: DB, id: number): BotProfile | null {
  const r = db.prepare('SELECT * FROM bot_profiles WHERE id=?').get(id) as any;
  return r ? rowToBot(r) : null;
}
export function randomBots(db: DB, n: number, exclude: number[] = []): BotProfile[] {
  const rows = db.prepare('SELECT * FROM bot_profiles ORDER BY RANDOM() LIMIT ?').all(n + exclude.length) as any[];
  return rows.map(rowToBot).filter(b => !exclude.includes(b.id)).slice(0, n);
}
function rowToBot(r: any): BotProfile {
  return {
    id: r.id, name: r.name, gameId: r.game_id, country: r.country, gender: r.gender,
    appearance: JSON.parse(r.appearance), wealth: r.wealth, level: r.level,
    personality: r.personality, chatStyle: r.chat_style, capital: r.capital, favoriteGame: r.favorite_game,
  };
}
export const botPublic = (b: BotProfile) => ({ ...b, isBot: true, label: 'BOT' });

// ---------- Dialog AI (intent-based, offline) ----------
export interface BotChatContext {
  playerName: string; game?: string; history: { author: string; text: string }[];
  event?: string; // e.g. 'player_won', 'bot_won', 'big_pot'
}

const COUNTRY_RU: Record<string, string> = { RU: 'России', UA: 'Украины', KZ: 'Казахстана', DE: 'Германии', ES: 'Испании', FR: 'Франции', TR: 'Турции', PL: 'Польши', BR: 'Бразилии', GB: 'Великобритании', US: 'США', IT: 'Италии', NL: 'Нидерландов', SE: 'Швеции', CZ: 'Чехии' };
const GAME_RU: Record<string, string> = { poker: 'покер', blackjack: 'блэкджек', roulette: 'рулетку', slots: 'слоты', plinko: 'плинко', mines: 'мины', keno: 'кено', hilo: 'Hi-Lo' };

function pickByStyle(style: string, options: string[], seedText: string): string {
  let h = 0; for (const ch of seedText + style) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length];
}

export function botReply(bot: BotProfile, message: string, ctx: BotChatContext): string {
  const m = message.toLowerCase();
  const style = bot.chatStyle;
  const emoji = style === 'joker' || style === 'talkative' ? ' 😄' : style === 'confident' ? ' 😏' : '';
  const has = (...words: string[]) => words.some(w => m.includes(w));

  // Never reveal cards / future outcomes, never push chasing losses.
  if (has('какая у тебя комбинация', 'твои карты', 'покажи карты', 'что у тебя', 'your cards', 'your hand'))
    return pickByStyle(style, ['Ну уж нет, карты покажу при вскрытии 😏', 'Секрет. Смотри на мои ставки, а не в карты.', 'Узнаешь на вскрытии, если дойдёшь.'], m);
  if (has('привет', 'здравствуй', 'здарова', 'hello', 'hi', 'hey', 'салам'))
    return pickByStyle(style, [`Привет, ${ctx.playerName}! Удачи за столом.`, `Привет! Нормально, вот решил${bot.gender === 'f' ? 'а' : ''} немного поиграть.`, `Здарова! Как настрой?`], m) + (style === 'quiet' ? '' : emoji);
  if (has('как дела', 'как ты', 'how are you'))
    return pickByStyle(style, ['Нормально, играю потихоньку. А у тебя?', 'Отлично, вечер в клубе — что ещё надо.', 'Бывало лучше, бывало хуже. Играем!'], m);
  if (has('как тебя зовут', 'твоё имя', 'твое имя', 'your name', 'кто ты'))
    return `${bot.name}. А тебя, я смотрю, ${ctx.playerName}? Я бот, кстати — честно помечен BOT.`;
  if (has('откуда ты', 'где живёшь', 'where are you from', 'страна'))
    return `Я из ${COUNTRY_RU[bot.country] ?? bot.country}. А ты откуда?`;
  if (has('давно играешь', 'сколько играешь', 'how long'))
    return pickByStyle(style, [`Уже какое-то время. Больше всего люблю ${GAME_RU[bot.favoriteGame] ?? bot.favoriteGame}.`, `Достаточно, чтобы знать: фишки виртуальные, а эмоции настоящие.`], m);
  if (has('хаха', 'ахах', 'lol', '😂', '🤣', 'смешно'))
    return pickByStyle(style, ['Сам в шоке 😂', 'Вот именно!', 'Смеёмся — значит, вечер удался.'], m);
  if (has('удачи', 'good luck', 'gl'))
    return pickByStyle(style, ['И тебе удачи! Только не против меня 😉', 'Спасибо! Взаимно.'], m);
  if (has('пока', 'до встречи', 'bye', 'ухожу'))
    return pickByStyle(style, ['Пока! Заглядывай ещё.', 'До встречи за столом!'], m);
  if (has('блеф', 'bluff', 'не верю'))
    return pickByStyle(style, ['Блеф? Я? Никогда 😇', 'Проверяй коллом — узнаешь.', 'Может да, может нет.'], m);
  if (has('правила', 'как играть', 'rules', 'how to play'))
    return 'Правила есть в каждой игре по кнопке «Правила». Если коротко: ставки только виртуальными фишками, вывод невозможен, играем ради удовольствия.';
  if (has('выиграл', 'победа', 'ура', 'win', 'won'))
    return pickByStyle(style, ['Красиво сыграно! 👏', 'Поздравляю! Такой ход приятно видеть.', 'Вот это да!'], m);
  if (has('проиграл', 'слил', 'lose', 'lost', 'обидно'))
    return pickByStyle(style, ['Бывает. Фишки виртуальные — главное, не гнаться за отыгрышем.', 'Неприятно, но это игра. Перерыв тоже вариант.'], m);
  if (has('ты бот', 'are you a bot', 'робот'))
    return 'Да, я бот — на мне честно написано BOT. Но играю по правилам и карт твоих не вижу.';
  if (has('спасибо', 'thanks', 'thank'))
    return pickByStyle(style, ['Пожалуйста!', 'Всегда рад общению.'], m);
  if (has('молодец', 'красавчик', 'хорош', 'nice', 'great'))
    return pickByStyle(style, ['Спасибо! Стараюсь.', 'Приятно слышать 😊'], m);
  if (m.includes('?'))
    return pickByStyle(style, ['Хороший вопрос. Думаю, ответ за столом найдётся.', 'Хм, дай подумать… Игра покажет.', 'Спроси после раздачи 😉'], m);
  // contextual small talk by style
  const generic: Record<string, string[]> = {
    calm: ['Понял тебя.', 'Согласен, вечер спокойный.', 'Играем дальше.'],
    talkative: ['О, кстати, я сегодня уже третий стол меняю!', 'Расскажи лучше, как у тебя дела в игре?', 'Люблю такие вечера — фишки, разговоры, азарт.'],
    serious: ['Сосредоточимся на игре.', 'Принято. Ход за тобой.', 'Без лишних слов.'],
    joker: ['Математика покинула чат 😄', 'Это всё было по плану. Моему. Наверное.', 'Где мои фишки? А, вот они.'],
    sarcastic: ['Конечно-конечно, верю каждому слову.', 'О, какая неожиданность.', 'Записал. В блокнотик.'],
    shy: ['Эм… да, наверное.', 'Соглашусь, пожалуй.', 'Тихо играю, никого не трогаю.'],
    confident: ['Я тут главный за столом, если что.', 'Смотри и учись.', 'Фишки сами ко мне идут.'],
    friendly: ['Рад общению!', 'Хорошая компания собралась.', 'Удачи всем за столом!'],
    quiet: ['👍', 'Угу.', 'Играем.'],
  };
  return pickByStyle(style, generic[style] ?? generic.friendly, m + ctx.history.length);
}

export function botEventLine(bot: BotProfile, event: string): string | null {
  const lines: Record<string, string[]> = {
    bot_won: ['Забираю банк, спасибо за игру!', 'Вот так. Красивая раздача.'],
    player_won: ['Красиво сыграно! 👏', 'Поздравляю, сильный ход.'],
    big_pot: ['Вот это банк!', 'Серьёзные фишки на кону.'],
    allin: ['All-in! Сердце стучит.', 'Всё или ничего.'],
  };
  const arr = lines[event];
  if (!arr) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}
