import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { audio } from './audio';
import { haptic } from './telegram';

/** Local social chat: player phrases + bot reactions. No real multiplayer. */
export const PHRASE_CATEGORIES: { id: string; name: string; phrases: string[] }[] = [
  { id: 'hello', name: 'Приветствия', phrases: ['Всем привет!', 'Здарова!', 'Удачи всем!', 'Ну что, погнали?', 'Кто тут главный?', 'Красиво живём!', 'Вечер в клубе начинается!', 'Кто-нибудь уже выиграл сегодня?'] },
  { id: 'react', name: 'Реакции', phrases: ['Хорош!', 'Красавчик!', 'Вот это да!', 'Ничего себе!', 'Жесть!', 'Как так?!', 'Да ладно!', 'Легенда!', 'Красиво сыграно!', 'Я в шоке!', 'Так держать!', 'Вот это поворот!'] },
  { id: 'humor', name: 'Юмор', phrases: ['Казино в плюсе.', 'Математика покинула чат.', 'Я вообще-то профессионал.', 'Это всё было по плану.', 'Где мои фишки?', 'Боты что-то знают.', 'Мне просто не повезло.', 'Я зашёл посмотреть.', 'Делаю вид, что понимаю.', 'У меня была стратегия.', 'Мой кошелёк фишек плачет.', 'Это не проигрыш, это инвестиция в опыт.'] },
  { id: 'poker', name: 'Покер', phrases: ['Ты блефуешь!', 'Не верю!', 'У меня хорошие карты.', 'Интересный ход.', 'Хорошая раздача!', 'Читаю тебя как книгу.', 'Показывай карты!', 'Неплохо сыграно.', 'Вот это комбинация!', 'GG!', 'All-in — это характер.', 'Фолд — тоже ход.'] },
  { id: 'luck', name: 'Удача', phrases: ['Сегодня мой день!', 'Фортуна, не подведи!', 'Ещё один спин — и спать.', 'Чувствую выигрыш!', 'Фишки, держитесь!', 'Кто со мной на рулетку?', 'Ставлю на красное!', 'Самолёт, лети выше!', 'Мины меня боятся.', 'Плинко — моя стихия.'] },
  { id: 'bye', name: 'Прощание', phrases: ['Всем пока!', 'Я спать, удачи!', 'До завтра!', 'Хорошей игры всем!', 'Забираю фишки и ухожу красиво.', 'Спасибо за игру!', 'Ещё увидимся за столом!', 'Ухожу в плюсе, всем удачи!'] },
];

const BOT_PERSONAS = [
  { name: 'ChipMaster (бот)', style: ['Ха! Посмотрим.', 'Ставлю на удачу.', 'Красиво сказано!', 'Я тут давно, знаю толк.'] },
  { name: 'LuckyFox (бот)', style: ['Удача любит смелых 🦊', 'Ой, как интересно!', 'Фортуна сегодня добрая.', 'Всем фишек!'] },
  { name: 'NeonCat (бот)', style: ['Мяу. То есть — удачи!', 'Неон и фишки, что ещё нужно?', 'Я просто смотрю 👀', 'Красиво!'] },
  { name: 'Velvet (бот)', style: ['Элегантно.', 'В нашем клубе так принято.', 'Хороший вкус.', 'Бархат и золото — мой стиль.'] },
  { name: 'AceHigh (бот)', style: ['Туз всегда в рукаве.', 'GG!', 'Сильный ход.', 'Уважаю.'] },
];

export const BASE_REACTIONS = ['😎', '🔥', '🍀', '👏', '😂', '😱', '❤️', '👑'];
export const COLLECTIBLE_REACTIONS = ['🦊', '💎', '🚀', '🎩', '🍾', '🏆', '🌙', '⚡', '🦁', '🎰', '💸', '🃏'];

interface ChatMsg { id: number; author: string; text: string; me?: boolean }

let msgId = 1;

export function ChatWidget({ enabled, nickname, level }: { enabled: boolean; nickname: string; level: number }) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState('hello');
  const [tab, setTab] = useState<'phrases' | 'reactions'>('phrases');
  const [feed, setFeed] = useState<ChatMsg[]>([]);
  const [pops, setPops] = useState<{ id: number; emoji: string; x: number }[]>([]);
  const lastBotAt = useRef(0);
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    feedRef.current?.scrollTo({ top: 99999, behavior: 'smooth' });
  }, [feed, open]);

  if (!enabled) return null;

  const push = (author: string, text: string, me = false) =>
    setFeed(f => [...f.slice(-40), { id: msgId++, author, text, me }]);

  const botReply = (chance = 0.55) => {
    const now = Date.now();
    if (now - lastBotAt.current < 6000 || Math.random() > chance) return;
    lastBotAt.current = now;
    const bot = BOT_PERSONAS[Math.floor(Math.random() * BOT_PERSONAS.length)];
    const text = bot.style[Math.floor(Math.random() * bot.style.length)];
    window.setTimeout(() => push(bot.name, text), 900 + Math.random() * 1600);
  };

  const sendPhrase = (phrase: string) => {
    audio.click(); haptic('light');
    push(nickname, phrase, true);
    botReply();
  };

  const sendReaction = (emoji: string) => {
    audio.click(); haptic('light');
    const id = msgId++;
    setPops(p => [...p, { id, emoji, x: 18 + Math.random() * 60 }]);
    window.setTimeout(() => setPops(p => p.filter(x => x.id !== id)), 2200);
    push(nickname, emoji, true);
    botReply(0.35);
  };

  const unlockedCollectible = Math.min(COLLECTIBLE_REACTIONS.length, Math.floor(level / 5));

  return (
    <>
      <button className="chat-fab" aria-label="Игровой чат" onClick={() => { audio.click(); setOpen(o => !o); }}>💬</button>
      <AnimatePresence>
        {pops.map(p => (
          <motion.div key={p.id} className="reaction-pop" style={{ left: `${p.x}%`, bottom: 150 }}
            initial={{ opacity: 0, y: 30, scale: 0.5 }} animate={{ opacity: 1, y: -90, scale: 1.25 }}
            exit={{ opacity: 0 }} transition={{ duration: 1.6, ease: 'easeOut' }}>
            {p.emoji}
          </motion.div>
        ))}
      </AnimatePresence>
      <AnimatePresence>
        {open && (
          <motion.div className="chat-panel" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 320 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <b style={{ fontSize: 16 }}>Игровой чат</b>
              <span className="muted" style={{ marginLeft: 8 }}>соперники — боты</span>
              <button className="icon-btn" style={{ marginLeft: 'auto' }} onClick={() => setOpen(false)}>✕</button>
            </div>
            <div className="chat-feed" ref={feedRef}>
              {feed.length === 0 && <div className="muted">Напишите фразу — боты могут ответить. Чат отключается в профиле.</div>}
              {feed.map(m => (
                <div key={m.id} className={`chat-msg ${m.me ? 'me' : ''}`}>
                  <b>{m.author}:</b> {m.text}
                </div>
              ))}
            </div>
            <div className="cat-row">
              <button className={`cat-chip ${tab === 'phrases' ? 'active' : ''}`} onClick={() => setTab('phrases')}>Фразы</button>
              <button className={`cat-chip ${tab === 'reactions' ? 'active' : ''}`} onClick={() => setTab('reactions')}>Реакции</button>
              {tab === 'phrases' && PHRASE_CATEGORIES.map(c => (
                <button key={c.id} className={`cat-chip ${cat === c.id ? 'active' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>
              ))}
            </div>
            {tab === 'phrases' ? (
              <div className="phrase-grid">
                {PHRASE_CATEGORIES.find(c => c.id === cat)!.phrases.map(p => (
                  <button key={p} className="phrase-chip" onClick={() => sendPhrase(p)}>{p}</button>
                ))}
              </div>
            ) : (
              <div>
                <div className="phrase-grid">
                  {BASE_REACTIONS.map(e => (
                    <button key={e} className="phrase-chip" style={{ fontSize: 24, padding: '6px 12px' }} onClick={() => sendReaction(e)}>{e}</button>
                  ))}
                  {COLLECTIBLE_REACTIONS.map((e, i) => (
                    <button key={e} className="phrase-chip" disabled={i >= unlockedCollectible}
                      style={{ fontSize: 24, padding: '6px 12px', opacity: i >= unlockedCollectible ? 0.3 : 1 }}
                      title={i >= unlockedCollectible ? `Откроется на уровне ${(i + 1) * 5}` : ''}
                      onClick={() => sendReaction(e)}>{i >= unlockedCollectible ? '🔒' : e}</button>
                  ))}
                </div>
                <div className="muted">Коллекционные реакции открываются каждые 5 уровней. Сейчас доступно: {unlockedCollectible} из {COLLECTIBLE_REACTIONS.length}.</div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
