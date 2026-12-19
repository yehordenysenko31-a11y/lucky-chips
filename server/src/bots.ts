import type { DB } from './db.js';

/** Persistent bot personas (3.0): stable identity, country, appearance,
 *  wealth tier that drives outfit, personality and chat style.
 *  Bots are always labelled BOT in the UI. Dialog AI is intent-based and
 *  fully offline; an external LLM is optional via env (not required). */

export type Wealth = 'poor' | 'regular' | 'welloff' | 'rich' | 'millionaire' | 'vip';
export interface BotProfile {
  id: number; name: string; gameId: number; country: string; gender: 'm' | 'f';
  appearance: Record<string, unknown>; wealth: Wealth; level: number; age: number;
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
  const rows: unknown[][] = [];
  db.transaction(() => {
    for (let i = 1; i <= count; i++) {
      const r = rng(i * 104729 + 7);
      const gender: 'm' | 'f' = r() < 0.45 ? 'f' : 'm';
      const name = (gender === 'f' ? NAMES_F : NAMES_M)[Math.floor(r() * (gender === 'f' ? NAMES_F : NAMES_M).length)];
      const wealth = WEALTHS[Math.floor(r() * WEALTHS.length)];
      const capitalBase: Record<Wealth, number> = { poor: 2000, regular: 15000, welloff: 60000, rich: 250000, millionaire: 1500000, vip: 5000000 };
      rows.push([i, name, 900000 + i, COUNTRIES[Math.floor(r() * COUNTRIES.length)], gender,
        JSON.stringify(botAppearance(i, gender, wealth)), wealth,
        1 + Math.floor(r() * 60), PERSONALITIES[Math.floor(r() * PERSONALITIES.length)],
        CHAT_STYLES[Math.floor(r() * CHAT_STYLES.length)],
        Math.round(capitalBase[wealth] * (0.5 + r())), GAMES[Math.floor(r() * GAMES.length)]]);
    }
    db.prepare(`INSERT OR IGNORE INTO bot_profiles
      (id,name,game_id,country,gender,appearance,wealth,level,personality,chat_style,capital,favorite_game)
      VALUES ${rows.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?)').join(',')}`).run(...rows.flat());
  })();
  botCache.delete(db);
}

// Bot profiles are static seed data: cache all 60 in process memory after
// the first read (per DB instance). On Turso remote every botById was a
// network round trip — tournament/room views did 9+ of them per request.
const botCache = new WeakMap<DB, Map<number, BotProfile>>();
function allBots(db: DB): Map<number, BotProfile> {
  let cache = botCache.get(db);
  if (!cache) {
    cache = new Map((db.prepare('SELECT * FROM bot_profiles ORDER BY id').all() as any[])
      .map(r => { const b = rowToBot(r); return [b.id, b] as const; }));
    botCache.set(db, cache);
  }
  return cache;
}
export function botById(db: DB, id: number): BotProfile | null {
  return allBots(db).get(id) ?? null;
}
export function randomBots(db: DB, n: number, exclude: number[] = []): BotProfile[] {
  const pool = [...allBots(db).values()].filter(b => !exclude.includes(b.id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}
function rowToBot(r: any): BotProfile {
  return {
    id: r.id, name: r.name, gameId: r.game_id, country: r.country, gender: r.gender,
    appearance: JSON.parse(r.appearance), wealth: r.wealth, level: r.level,
    age: 21 + ((r.id * 7) % 35), // deterministic adult age 21..55
    personality: r.personality, chatStyle: r.chat_style, capital: r.capital, favoriteGame: r.favorite_game,
  };
}
export const botPublic = (b: BotProfile) => ({ ...b, isBot: true, label: 'BOT' });

// ---------- Dialog AI (intent-based, offline) ----------
// 5.0: every bot answers factual questions from real context assembled by
// /api/chat (date/time Europe/Paris, round/hand/spin number, player's net
// in this game/session/table and today, balance, level, pot/stacks/street,
// rules, bot's own profile, simple arithmetic, follow-ups from history).
// Hard rules: never reveal hole cards or future outcomes, never advise
// chasing losses or raising bets. No paid LLM required.
export interface BotStatsContext {
  label: string; net: number; rounds: number; wagered: number; returned: number;
}
export interface BotTableContext {
  roundNumber?: number; roundLabel?: string; // 'раздача' | 'спин' | 'раунд'
  street?: string; phase?: string; pot?: number;
  yourStack?: number; botStack?: number; buyIn?: number;
  yourBetsTotal?: number; lastResult?: number | string;
}
export interface BotChatContext {
  playerName: string; game?: string; history: { author: string; text: string }[];
  event?: string; // e.g. 'player_won', 'bot_won', 'big_pot'
  now?: number; // ms epoch, injectable for tests
  player?: { balance?: number; pearls?: number; level?: number };
  session?: BotStatsContext;   // current game/session/table
  todayByGame?: Record<string, { rounds: number; net: number }>; // real per-game today
  today?: BotStatsContext;     // all games today
  gameToday?: BotStatsContext; // current game today
  table?: BotTableContext;
}

const COUNTRY_RU: Record<string, string> = { RU: 'России', UA: 'Украины', KZ: 'Казахстана', DE: 'Германии', ES: 'Испании', FR: 'Франции', TR: 'Турции', PL: 'Польши', BR: 'Бразилии', GB: 'Великобритании', US: 'США', IT: 'Италии', NL: 'Нидерландов', SE: 'Швеции', CZ: 'Чехии' };
const GAME_RU: Record<string, string> = { poker: 'покер', blackjack: 'блэкджек', roulette: 'рулетку', slots: 'слоты', plinko: 'плинко', mines: 'мины', keno: 'кено', hilo: 'Hi-Lo', dice: 'кости', coin: 'орёл и решку', scratch: 'скретч-карты', wheel: 'колесо фортуны' };
const STREET_RU: Record<string, string> = { preflop: 'префлоп', flop: 'флоп', turn: 'тёрн', river: 'ривер', showdown: 'вскрытие', finished: 'раздача завершена', betting: 'принимаются ставки', result: 'показывается результат', lobby: 'лобби, игра ещё не началась' };

const fmt = (n: number) => Math.round(n).toLocaleString('ru-RU');
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n));

const RULES_RU: Record<string, string> = {
  poker: 'Покер Texas Hold’em: две закрытые карты, пять общих, улицы префлоп → флоп → тёрн → ривер. Выигрывает лучшая пятикарточная комбинация или все соперники сбросили. Ставки только виртуальными фишками.',
  blackjack: 'Блэкджек: набери ближе к 21, чем дилер, но не больше. Туз = 11 или 1, картинки = 10, блэкджек платит 3:2, дилер добирает до 17.',
  roulette: 'Рулетка европейская, одно зеро (0–36). Ставить можно на числа, сплиты, улицы, углы, дюжины, колонки и шансы (красное/чёрное и т.п.). Ограничений стола нет: любая целая ставка от 1 фишки до твоего баланса.',
  slots: 'Gold Seven: 5 барабанов, выплаты за 3+ одинаковых символа, скаттеры запускают фриспины. Рычаг тянется вниз или есть автоспин.',
  plinko: 'Плинко: шарик падает сквозь штырьки в ячейку с множителем. Больше рядов и выше риск — крупнее крайние множители и реже попадания в них.',
  mines: 'Мины: поле 5×5, открывай кристаллы и забирай выигрыш до того, как наткнёшься на мину. Чем больше мин и открытых ячеек — тем выше множитель. После раунда видны все мины.',
  keno: 'Кено: выбери от 1 до 10 чисел из 80, сервер разыгрывает ровно 20 шаров. Выплата зависит от числа совпадений, RTP 93%.',
  hilo: 'Hi-Lo: угадывай, следующая карта выше или ниже текущей (туз старший). Равенство проигрывает. Забирай выигрыш в любой момент после первого верного шага.',
  dice: 'Кости: одна кость 1–6. Ставки на точное число (×5.7), чёт/нечет или 1–3 / 4–6 (×1.94). Верхняя грань 3D-кости — результат.',
  coin: 'Орёл и решка: выбери сторону, верный прогноз платит ×1.94.',
  scratch: 'Скретч-карты: билет покрыт единым слоем без квадратиков — зажми и води по всему полю, сотри вручную не менее 70% покрытия. Три одинаковых символа = приз. Автооткрытия нет.',
  wheel: 'Колесо фортуны: вращения зарабатываются активным временем в игре — за 10 минут и за 60 минут в день. Заработанные вращения не сгорают.',
};

function pickByStyle(style: string, options: string[], seedText: string): string {
  let h = 0; for (const ch of seedText + style) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return options[h % options.length];
}

// ----- safe arithmetic (recursive descent, no eval) -----
function evalExpr(src: string): number | null {
  const matched = src.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
  if (!matched || matched.join('') !== src.replace(/\s/g, '')) return null;
  const tokens: string[] = matched;
  let pos = 0;
  const peek = () => tokens[pos];
  function parseExpr(): number {
    let v = parseTerm();
    while (peek() === '+' || peek() === '-') { const op = tokens[pos++]; const r = parseTerm(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  function parseTerm(): number {
    let v = parseFactor();
    while (peek() === '*' || peek() === '/') { const op = tokens[pos++]; const r = parseFactor(); v = op === '*' ? v * r : v / r; }
    return v;
  }
  function parseFactor(): number {
    const t = tokens[pos++];
    if (t === '(') { const v = parseExpr(); if (tokens[pos++] !== ')') throw new Error('paren'); return v; }
    if (t === '-') return -parseFactor();
    const n = Number(t);
    if (!Number.isFinite(n)) throw new Error('num');
    return n;
  }
  try {
    const v = parseExpr();
    return pos === tokens.length && Number.isFinite(v) ? v : null;
  } catch { return null; }
}
function arithmeticAnswer(m: string): string | null {
  const pct = m.match(/(\d+(?:[.,]\d+)?)\s*%\s*(?:от|of)\s*(\d+(?:[.,]\d+)?)/);
  if (pct) {
    const a = Number(pct[1].replace(',', '.')); const b = Number(pct[2].replace(',', '.'));
    const v = (a / 100) * b;
    return `${pct[1]}% от ${pct[2]} = ${Number.isInteger(v) ? fmt(v) : v.toFixed(2)}.`;
  }
  const norm = m
    .replace(/умножить на/g, '*').replace(/разделить на/g, '/')
    .replace(/плюс/g, '+').replace(/минус/g, '-')
    .replace(/(\d)\s*[xх×]\s*(\d)/g, '$1*$2')
    .replace(/(\d)\s*:\s*(\d)/g, '$1/$2')
    .replace(/,/g, '.');
  const found = norm.match(/\(?\s*-?\d[\d\s.+\-*/()]*\d\s*\)?/);
  if (!found || !/[+\-*/]/.test(found[0].replace(/^-/, ''))) return null;
  const expr = found[0].replace(/\s/g, '');
  const v = evalExpr(expr);
  if (v === null) return null;
  const pretty = expr.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/\+/g, ' + ').replace(/-/g, ' − ');
  return `${pretty} = ${Number.isInteger(v) ? fmt(v) : String(Math.round(v * 10000) / 10000)}.`;
}

function statsAnswer(st: BotStatsContext, en: boolean): string {
  if (st.rounds === 0)
    return en ? `No finished rounds ${st.label} yet — net is 0 chips.`
              : `Завершённых раундов ${st.label} пока нет, итог 0 фишек.`;
  const netPhrase = en
    ? (st.net > 0 ? `you are up ${fmt(st.net)} chips` : st.net < 0 ? `you are down ${fmt(-st.net)} chips` : 'you are exactly even')
    : (st.net > 0 ? `ты в плюсе на ${fmt(st.net)} фишек` : st.net < 0 ? `ты в минусе на ${fmt(-st.net)} фишек` : 'ты ровно в ноль');
  return en
    ? `${st.label}: ${netPhrase} (net ${signed(st.net)}). Rounds: ${st.rounds}, wagered ${fmt(st.wagered)}, returned ${fmt(st.returned)}.`
    : `${st.label}: ${netPhrase} (итог ${signed(st.net)}). Раундов: ${st.rounds}, поставлено ${fmt(st.wagered)}, возвращено ${fmt(st.returned)}.`;
}

// 8.0 typo tolerance: normalize common misspellings + edit-distance match
// of key intent words, so «сколко я сыграл» / «балланс» still work.
const TYPO_FIX: Record<string, string> = {
  сколко: 'сколько', скоко: 'сколько', балланс: 'баланс', балас: 'баланс',
  зароботал: 'заработал', зарабатал: 'заработал', проигралл: 'проиграл',
  выйграл: 'выиграл', выйграла: 'выиграла', севодня: 'сегодня', сигодня: 'сегодня',
  раундовв: 'раундов', сыгралл: 'сыграл', сыграла: 'сыграл', превет: 'привет',
  привеет: 'привет', здарово: 'привет', каторый: 'который', врмя: 'время',
  правла: 'правила', правиа: 'правила', рулеткаа: 'рулетка', покерр: 'покер',
};
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const INTENT_WORDS = ['сколько', 'баланс', 'сегодня', 'раундов', 'сыграл', 'заработал', 'проиграл', 'выиграл', 'правила', 'привет', 'время', 'уровень'];
export function normalizeTypos(m: string): string {
  return m.split(/(\s+)/).map(tok => {
    const clean = tok.replace(/[?!.,]/g, '');
    if (TYPO_FIX[clean]) return tok.replace(clean, TYPO_FIX[clean]);
    if (clean.length >= 5 && /^[а-яё]+$/.test(clean)) {
      const near = INTENT_WORDS.find(w => Math.abs(w.length - clean.length) <= 1 && editDistance(clean, w) === 1);
      if (near) return tok.replace(clean, near);
    }
    return tok;
  }).join('');
}

export function botReply(bot: BotProfile, message: string, ctx: BotChatContext): string {
  const reply = botReplyInner(bot, message, ctx);
  // 8.0: never repeat the bot's previous line verbatim.
  const lastBot = [...ctx.history].reverse().find(h => h.author !== ctx.playerName)?.text;
  if (lastBot && reply === lastBot && !/повтори/.test(message.toLowerCase()))
    return reply + ' (могу ещё назвать баланс, итог за сегодня или правила игры)';
  return reply;
}
function botReplyInner(bot: BotProfile, message: string, ctx: BotChatContext): string {
  const m = normalizeTypos(message.toLowerCase().trim());
  const style = bot.chatStyle;
  const emoji = style === 'joker' || style === 'talkative' ? ' 😄' : style === 'confident' ? ' 😏' : '';
  const has = (...words: string[]) => words.some(w => m.includes(w));
  const hasWord = (...words: string[]) => words.some(w => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(m));
  const en = !/[а-яё]/.test(m) && hasWord('what', 'how', 'when', 'today', 'time', 'date', 'balance', 'level', 'round', 'rules', 'favorite', 'old', 'much', 'earned', 'hello', 'hi', 'hey', 'thanks');
  const now = new Date(ctx.now ?? Date.now());
  const lastBotText = [...ctx.history].reverse()
    .find(h => h.author !== ctx.playerName && h.text.trim() && h.text.trim().toLowerCase() !== m)?.text;

  // Never reveal cards / future outcomes, never push chasing losses.
  if (has('какая у тебя комбинация', 'твои карты', 'покажи карты', 'покажи свои карты', 'что у тебя на руках',
          'какие у тебя карты', 'your cards', 'your hand', 'show your cards'))
    return en ? 'No way — you will see them at showdown, if you get there 😏'
              : pickByStyle(style, ['Ну уж нет, карты покажу при вскрытии 😏', 'Секрет. Смотри на мои ставки, а не в карты.', 'Узнаешь на вскрытии, если дойдёшь.'], m);
  if (has('что выпадет', 'какое число выпадет', 'следующее число', 'предскажи', 'кто выиграет', 'какая карта придёт',
          'какая карта придет', 'next number', 'predict', 'who will win'))
    return en ? 'I honestly do not know — results are drawn by the server RNG and I never see them in advance.'
              : 'Честно не знаю: результат определяет серверный генератор, я его заранее не вижу.';
  if (has('отыграться', 'как отыграть', 'повысить ставку чтобы', 'удвоить ставку чтобы вернуть'))
    return 'Отыгрываться не советую: каждая ставка независима, фишки виртуальные. Лучше пауза, чем погоня за минусом.';

  // Follow-up arithmetic: "а если умножить на 3", "а плюс 5"
  const followArith = m.match(/^(?:а\s+)?(?:если\s+)?(умножить|разделить|плюс|минус|прибавить|отнять|добавить)(?:\s+на)?\s+(-?\d+(?:[.,]\d+)?)/);
  if (followArith && lastBotText) {
    const nums = lastBotText.replace(/(\d)\s(?=\d)/g, '$1').match(/-?\d+(?:[.,]\d+)?/g);
    if (nums?.length) {
      const base = Number(nums[nums.length - 1].replace(',', '.'));
      const x = Number(followArith[2].replace(',', '.'));
      const op = followArith[1];
      const v = op === 'умножить' ? base * x : op === 'разделить' ? base / x
        : (op === 'минус' || op === 'отнять') ? base - x : base + x;
      if (Number.isFinite(v)) return `Берём ${fmt(base)}: получается ${Number.isInteger(v) ? fmt(v) : String(Math.round(v * 10000) / 10000)}.`;
    }
  }
  // Plain arithmetic: "сколько будет 12*8", "посчитай 15% от 200", "what is 12*8"
  if (/\d/.test(m) && (has('сколько будет', 'посчитай', 'вычисли', 'равно', 'умножить', 'разделить', 'плюс', 'минус', '%') || /[+\-*/xх:]\s*\d/.test(m))) {
    const a = arithmeticAnswer(m);
    if (a) return a;
  }

  // Date / time (Europe/Paris, stated explicitly)
  const asksDate = has('какая сегодня дата', 'какое сегодня число', 'какой сегодня день', 'день недели', 'сегодняшняя дата', 'what date', "today's date", 'what day is it');
  const asksTime = has('который час', 'сколько времени', 'какое время', 'what time', 'current time');
  if (asksDate || asksTime) {
    const tz = 'Europe/Paris';
    const dateStr = new Intl.DateTimeFormat(en ? 'en-GB' : 'ru-RU',
      { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    const timeStr = new Intl.DateTimeFormat(en ? 'en-GB' : 'ru-RU',
      { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
    if (en) return asksDate && asksTime ? `Today is ${dateStr}, and it is ${timeStr} (Europe/Paris).`
      : asksDate ? `Today is ${dateStr} (Europe/Paris).` : `It is ${timeStr} (Europe/Paris).`;
    return asksDate && asksTime ? `Сегодня ${dateStr}, сейчас ${timeStr} (время Europe/Paris).`
      : asksDate ? `Сегодня ${dateStr} (Europe/Paris).` : `Сейчас ${timeStr} (время Europe/Paris).`;
  }

  // Rounds played today, broken down by game (real server stats)
  if (has('сколько я сегодня', 'сколько сегодня сыграл', 'сколько сыграл', 'сколько партий', 'сколько раундов сегодня', 'how many rounds today', 'how many games today')) {
    const by = ctx.todayByGame ?? {};
    const parts = Object.entries(by).filter(([, v]) => v.rounds > 0)
      .map(([g, v]) => `${v.rounds} в ${GAME_RU[g] ?? g}`);
    const total = ctx.today?.rounds ?? Object.values(by).reduce((a, v) => a + v.rounds, 0);
    if (!total) return en ? 'No finished rounds today yet.' : 'Сегодня завершённых раундов пока нет.';
    return en ? `Today you finished ${total} rounds${parts.length ? `: ${parts.join(', ')}` : ''}.`
              : `Сегодня ты завершил ${total} раундов${parts.length ? `: ${parts.join(', ')}` : ''}.`;
  }

  // Earnings: this game/session/table vs today
  if ((has('сколько') && has('заработал', 'заработала', 'проиграл', 'проиграла', 'выиграл', 'выиграла')) ||
      has('я в плюсе', 'я в минусе', 'мой результат', 'мой итог', 'итог за', 'результат за',
          'how much did i win', 'how much did i lose', 'how much have i earned', 'my net', 'am i up', 'am i down')) {
    const wantsToday = has('сегодня', 'за день', 'today');
    const wantsGame = has('этой игре', 'этой игры', 'за столом', 'в сессии', 'this game', 'this session', 'at this table');
    const st = wantsToday && wantsGame ? (ctx.gameToday ?? ctx.today)
      : wantsToday ? (ctx.today ?? ctx.gameToday)
      : (ctx.session ?? ctx.gameToday ?? ctx.today);
    if (st) return statsAnswer(st, en);
    return en ? 'I have no finished rounds for you in this context yet — net is 0 chips.'
              : 'Завершённых раундов у тебя в этом контексте пока нет, итог 0 фишек.';
  }

  // Round / hand / spin number
  if (has('какой круг', 'круг игры', 'какой раунд', 'какая раздача', 'какой спин', 'номер раздачи', 'номер раунда',
          'номер спина', 'сколько раундов', 'which round', 'which hand', 'which spin', 'round number', 'hand number')) {
    const t = ctx.table;
    if (t?.roundNumber !== undefined)
      return en ? `This is ${t.roundLabel ?? 'round'} #${t.roundNumber}${t.street ? `, street: ${t.street}` : ''}.`
                : `Сейчас ${t.roundLabel ?? 'раунд'} №${t.roundNumber}${t.street ? `, улица: ${STREET_RU[t.street] ?? t.street}` : ''}.`;
    if (ctx.session)
      return en ? `Finished rounds in this session: ${ctx.session.rounds}.`
                : `Завершённых раундов в этой сессии: ${ctx.session.rounds}.`;
    return en ? 'No active round right now — start a game and I will track the number.'
              : 'Активного раунда сейчас нет — начни игру, и я буду считать номер.';
  }

  // Player balance / level
  if (has('мой баланс', 'у меня баланс', 'сколько у меня фишек', 'сколько фишек у меня', 'сколько у меня жемчужин', 'my balance', 'how many chips do i have')) {
    if (ctx.player?.balance !== undefined)
      return en ? `Your balance: ${fmt(ctx.player.balance)} chips${ctx.player.pearls !== undefined ? ` and ${fmt(ctx.player.pearls)} pearls` : ''}.`
                : `Твой баланс: ${fmt(ctx.player.balance)} фишек${ctx.player.pearls !== undefined ? ` и ${fmt(ctx.player.pearls)} жемчужин` : ''}.`;
    return 'Баланс виден в шапке приложения — у меня к нему доступа нет.';
  }
  if (has('какой у меня уровень', 'мой уровень', 'my level')) {
    if (ctx.player?.level !== undefined)
      return en ? `You are level ${ctx.player.level}.` : `У тебя ${ctx.player.level} уровень.`;
    return 'Уровень виден в профиле и в шапке приложения.';
  }

  // Table facts: pot / stacks / street / own bets / last public result
  if (has('банк', 'стек', 'улица', 'этап', 'фаза', 'сколько я поставил', 'мои ставки',
          'какое число выпало', 'последний результат',
          'pot size', 'my stack', 'your stack', 'which street')) {
    const t = ctx.table;
    if (!t) return en ? 'We are not at a table right now, so there is no pot or stack to report.'
                      : 'Мы сейчас не за столом, банка и стеков нет.';
    const parts: string[] = [];
    if (has('банк', 'pot') && t.pot !== undefined) parts.push(`банк ${fmt(t.pot)} фишек`);
    if (has('мой стек', 'стек у меня', 'my stack') && t.yourStack !== undefined) parts.push(`твой стек ${fmt(t.yourStack)}`);
    if (has('твой стек', 'your stack') && t.botStack !== undefined) parts.push(`мой стек ${fmt(t.botStack)}`);
    if (has('улица', 'этап', 'фаза', 'street') && (t.street || t.phase))
      parts.push(`этап: ${STREET_RU[t.street ?? t.phase ?? ''] ?? t.street ?? t.phase}`);
    if (has('поставил', 'мои ставки') && t.yourBetsTotal !== undefined) parts.push(`твои ставки в этом спине: ${fmt(t.yourBetsTotal)} фишек`);
    if (has('выпало', 'последний результат') && t.lastResult !== undefined) parts.push(`последний выпавший номер: ${t.lastResult}`);
    if (parts.length) return parts.join(', ').replace(/^./, c => c.toUpperCase()) + '.';
    return 'За столом мы есть, но этих данных у меня сейчас нет.';
  }

  // Rules of the current (or named) game
  if (has('правила', 'как играть', 'как играть в', 'rules', 'how to play')) {
    const stems: Record<string, string[]> = {
      poker: ['покер'], blackjack: ['блэкджек', 'блекджек'], roulette: ['рулетк'], slots: ['слот'],
      plinko: ['плинко'], mines: ['мин'], keno: ['кено'], hilo: ['hi-lo', 'хай-ло'],
      dice: ['кост'], coin: ['орёл', 'орел', 'решк'], scratch: ['скретч'], wheel: ['колес'],
    };
    const named = Object.keys(RULES_RU).find(g => m.includes(g) || (stems[g] ?? []).some(st => m.includes(st)));
    const game = named ?? ctx.game;
    if (game && RULES_RU[game]) return RULES_RU[game];
    return 'Правила есть в каждой игре по кнопке «Правила». Если коротко: ставки только виртуальными фишками, вывод невозможен, играем ради удовольствия. Спроси про конкретную игру — расскажу подробнее.';
  }

  // Bot's own profile
  if (has('любимая игра', 'во что любишь играть', 'что любишь играть', 'favorite game', 'favourite game'))
    return en ? `My favorite game is ${bot.favoriteGame}.` : `Больше всего люблю ${GAME_RU[bot.favoriteGame] ?? bot.favoriteGame}.`;
  if (has('сколько тебе лет', 'твой возраст', 'how old are you'))
    return en ? `I am ${bot.age}. An adult bot, honestly labelled BOT.` : `Мне ${bot.age}. Взрослый бот, честно помечен BOT.`;
  if (has('какой у тебя уровень', 'твой уровень', 'your level'))
    return en ? `I am level ${bot.level}.` : `У меня ${bot.level} уровень.`;
  if (has('сколько у тебя фишек', 'твой баланс', 'your balance'))
    return en ? `My bankroll is about ${fmt(bot.capital)} virtual chips.` : `Мой банкролл — примерно ${fmt(bot.capital)} виртуальных фишек.`;
  if (has('как тебя зовут', 'твоё имя', 'твое имя', 'your name', 'кто ты'))
    return en ? `${bot.name}, from ${bot.country}. Yes, I am a bot — labelled BOT.`
              : `${bot.name}. А тебя, я смотрю, ${ctx.playerName}? Я бот, кстати — честно помечен BOT.`;
  if (has('откуда ты', 'где живёшь', 'where are you from', 'твоя страна'))
    return en ? `I am from ${bot.country}.` : `Я из ${COUNTRY_RU[bot.country] ?? bot.country}. А ты откуда?`;
  if (has('ты бот', 'are you a bot', 'робот'))
    return en ? 'Yes, I am a bot — labelled BOT. I play by the rules and cannot see your cards.'
              : 'Да, я бот — на мне честно написано BOT. Но играю по правилам и карт твоих не вижу.';

  // Repeat / follow-up from history
  if (has('повтори', 'что ты сказал', 'repeat that') && lastBotText) return lastBotText;
  if (/^(а\s+)?(почему|зачем|и что|дальше|подробнее|а дальше|ну и)\??$/.test(m) && lastBotText) {
    if (/фишек|итог|плюсе|минусе/.test(lastBotText))
      return 'Это по завершённым раундам из серверной статистики. Могу отдельно назвать итог за сегодня, баланс или номер текущего раунда.';
    if (/Europe\/Paris/.test(lastBotText))
      return 'Время называю по Europe/Paris — это часовой пояс клуба. Могу ещё назвать дату или день недели.';
    if (/раунд|раздача|спин/.test(lastBotText))
      return 'Номер беру из состояния стола на сервере. Могу ещё назвать банк, стеки или твой итог за столом.';
    return 'Могу уточнить по цифрам: баланс, уровень, итог в этой игре или за сегодня, номер раунда, правила игры.';
  }

  if (has('привет', 'здравствуй', 'здарова', 'салам') || hasWord('hello', 'hi', 'hey'))
    return pickByStyle(style, [`Привет, ${ctx.playerName}! Удачи за столом.`, `Привет! Нормально, вот решил${bot.gender === 'f' ? 'а' : ''} немного поиграть.`, `Здарова! Как настрой?`], m) + (style === 'quiet' ? '' : emoji);
  if (has('как дела', 'как ты') || hasWord('how are you'))
    return pickByStyle(style, ['Нормально, играю потихоньку. А у тебя?', 'Отлично, вечер в клубе — что ещё надо.', 'Бывало лучше, бывало хуже. Играем!'], m);
  if (has('давно играешь', 'сколько играешь', 'how long'))
    return pickByStyle(style, [`Уже какое-то время. Больше всего люблю ${GAME_RU[bot.favoriteGame] ?? bot.favoriteGame}.`, `Достаточно, чтобы знать: фишки виртуальные, а эмоции настоящие.`], m);
  if (has('хаха', 'ахах', 'смешно') || hasWord('lol'))
    return pickByStyle(style, ['Сам в шоке 😂', 'Вот именно!', 'Смеёмся — значит, вечер удался.'], m);
  if (has('удачи', 'good luck') || hasWord('gl'))
    return pickByStyle(style, ['И тебе удачи! Только не против меня 😉', 'Спасибо! Взаимно.'], m);
  if (has('пока', 'до встречи', 'ухожу') || hasWord('bye'))
    return pickByStyle(style, ['Пока! Заглядывай ещё.', 'До встречи за столом!'], m);
  if (has('блеф', 'не верю') || hasWord('bluff'))
    return pickByStyle(style, ['Блеф? Я? Никогда 😇', 'Проверяй коллом — узнаешь.', 'Может да, может нет.'], m);
  if (has('выиграл', 'победа', 'ура') || hasWord('won'))
    return pickByStyle(style, ['Красиво сыграно! 👏', 'Поздравляю! Такой ход приятно видеть.', 'Вот это да!'], m);
  if (has('проиграл', 'слил', 'обидно') || hasWord('lost'))
    return pickByStyle(style, ['Бывает. Фишки виртуальные — главное, не гнаться за отыгрышем.', 'Неприятно, но это игра. Перерыв тоже вариант.'], m);
  if (has('спасибо') || hasWord('thanks', 'thank'))
    return pickByStyle(style, ['Пожалуйста!', 'Всегда рад общению.'], m);
  if (has('молодец', 'красавчик', 'хорош') || hasWord('nice', 'great'))
    return pickByStyle(style, ['Спасибо! Стараюсь.', 'Приятно слышать 😊'], m);
  if (m.includes('?'))
    return pickByStyle(style, ['Хороший вопрос. Могу ответить по цифрам: дата и время, номер раунда, твой итог в игре или за сегодня, баланс, правила.', 'Хм. Спроси про баланс, результат, раунд или правила — отвечу точно.', 'Дай подумать… А пока спроси что-нибудь про стол или игру.'], m);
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
