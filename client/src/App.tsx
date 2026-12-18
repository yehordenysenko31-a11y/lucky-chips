import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { Blackjack, Roulette, Slots, Mines, Crash, Dice, Coin, Plinko, type Ctx } from './Games';
import { Poker } from './Poker';
import { Shop, Quests, Profile, Path } from './Screens';
import { ChatWidget } from './chat';
import { GameCardArt, Chip } from './art';
import Character, { type Item } from './Character';

const GAME_LIST = [
  { id: 'poker', name: 'Покер', desc: 'Texas Hold’em · боты', rtp: 0, cat: 'cards' },
  { id: 'blackjack', name: 'Блэкджек', desc: '6 колод · 3:2 · сплит', rtp: 97, cat: 'cards' },
  { id: 'roulette', name: 'Рулетка', desc: 'Европейская · все ставки', rtp: 97.3, cat: 'arcade' },
  { id: 'slots', name: 'Слоты', desc: 'Gold Seven · Лунный свет', rtp: 96.8, cat: 'slots' },
  { id: 'crash', name: 'Краш', desc: 'Самолёт · авто-вывод', rtp: 97, cat: 'arcade' },
  { id: 'mines', name: 'Мины', desc: '5×5 · provably fair', rtp: 97, cat: 'arcade' },
  { id: 'plinko', name: 'Плинко', desc: '8–16 рядов · физика', rtp: 96.5, cat: 'arcade' },
  { id: 'dice', name: 'Кости', desc: 'Выше / ниже', rtp: 97, cat: 'arcade' },
  { id: 'coin', name: 'Орёл и решка', desc: '×1.94', rtp: 97, cat: 'arcade' },
];
const CATS = [
  ['all', 'Все игры'], ['cards', 'Карточные'], ['slots', 'Слоты'], ['arcade', 'Аркадные'], ['fav', '★ Избранное'],
] as const;
type Tab = 'games' | 'shop' | 'profile' | 'quests' | 'path';

export default function App() {
  const [me, setMe] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [tab, setTab] = useState<Tab>('games');
  const [game, setGame] = useState<string | null>(null);
  const [cat, setCat] = useState<string>('all');
  const [toastMsg, setToastMsg] = useState('');
  const [error, setError] = useState('');
  const [breakReminder, setBreakReminder] = useState(false);
  const toastTimer = useRef<number>();

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 3400);
  }, []);

  const refresh = useCallback(async () => {
    const data = await api.get('/api/me');
    setMe(data);
    audio.setVolumes(data.settings.musicEnabled ? data.settings.musicVolume : 0, data.settings.sfxVolume, data.settings.muted);
    audio.setUiVolume(data.settings.uiVolume ?? 0.5);
    audio.setMusicEnabled(!!data.settings.musicEnabled);
    if (data.settings.musicVolume) audio.setMusicVolume(data.settings.musicVolume);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [cfg, shop] = await Promise.all([api.get('/api/config'), api.get('/api/shop')]);
        setConfig(cfg); setItems(shop.items);
        await refresh();
      } catch (e: any) { setError(e.message || 'Не удалось подключиться к серверу'); }
    })();
    const startAudio = () => audio.start();
    window.addEventListener('pointerdown', startAudio, { once: true });
    const breakTimer = window.setInterval(() => setBreakReminder(true), 45 * 60 * 1000);
    return () => { window.removeEventListener('pointerdown', startAudio); window.clearInterval(breakTimer); };
  }, [refresh]);

  useEffect(() => {
    if (!me || !items.length) return;
    const winSoundItem = items.find(i => i.id === me.equipped.win_sound);
    audio.winSound = winSoundItem?.visual.icon ?? 'coins';
  }, [me, items]);

  if (error) return <div className="card" style={{ marginTop: 60, textAlign: 'center' }}>
    <div style={{ fontSize: 44 }}>🎰</div><h1>Lucky Chips</h1>
    <p className="muted">{error}</p>
    <button className="btn btn-gold" onClick={() => location.reload()}>Повторить</button></div>;
  if (!me || !config) return <div style={{ textAlign: 'center', marginTop: 120 }}>
    <motion.div animate={{ rotate: [0, 10, -10, 0] }} transition={{ repeat: Infinity, duration: 1.6 }} style={{ fontSize: 56 }}>🍀</motion.div>
    <div className="muted">Загружаем Lucky Chips…</div></div>;

  const ctx: Ctx = { me, config, refresh, toast, back: () => setGame(null) };
  const xpPct = Math.min(100, (me.user.xp - me.user.xpForLevel) / Math.max(1, me.user.xpForNext - me.user.xpForLevel) * 100);
  const favorites: string[] = me.settings.favorites ?? [];
  const recent: string[] = (me.settings.recentGames ?? []).filter((id: string) => GAME_LIST.some(g => g.id === id));
  const rewardsReady = (me.levelRewards ?? []).filter((r: any) => r.available).length;

  const confirmAge = async () => {
    try {
      await api.post('/api/settings', { ageConfirmed: true });
      try { audio.start(); } catch { /* sound is optional */ }
      await refresh();
    } catch (e: any) { toast(e.message); }
  };
  const openGame = (id: string) => {
    audio.click(); haptic('light');
    setGame(id);
    const nextRecent = [id, ...recent.filter(x => x !== id)].slice(0, 6);
    api.post('/api/settings', { recentGames: nextRecent }).then(() => refresh()).catch(() => {});
  };
  const toggleFav = (id: string) => {
    haptic('light');
    const next = favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites, id];
    api.post('/api/settings', { favorites: next }).then(() => refresh()).catch(() => {});
  };
  const visibleGames = GAME_LIST.filter(g =>
    cat === 'all' ? true : cat === 'fav' ? favorites.includes(g.id) : g.cat === cat);

  return (
    <div>
      <div className="topbar">
        <button className="avatar-chip" onClick={() => { setTab('profile'); setGame(null); }} aria-label="Профиль">
          <Character equipped={me.equipped} items={items} size={46} />
        </button>
        <div style={{ minWidth: 0 }}>
          <div className="logo" style={{ fontSize: 15.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {me.user.nickname}
            {me.settings.title && <span style={{ fontSize: 11.5 }}> · {me.settings.title}</span>}
          </div>
          <div className="muted" style={{ fontSize: 11.5 }}>Уровень {me.user.level} · {fmt(me.user.xp)} XP</div>
          <div className="levelbar" style={{ width: 104 }}>
            <motion.div animate={{ width: `${xpPct}%` }} transition={{ duration: 0.6 }} style={{ height: '100%' }} />
          </div>
        </div>
        <div className="balance">
          <div className="pill gold"><Chip value={100} size={20} /> {fmt(me.wallet.chips)}</div>
          <div className="pill pearl">💎 {fmt(me.wallet.pearls)}</div>
        </div>
        <button className="icon-btn" aria-label="Ежедневный бонус" onClick={() => { setTab('quests'); setGame(null); }}>
          🎁{me.dailyBonus.canClaim && <span className="dot" />}
        </button>
        <button className="icon-btn" aria-label="Настройки" onClick={() => { setTab('profile'); setGame(null); }}>⚙️</button>
      </div>

      <AnimatePresence mode="wait">
        <motion.main key={tab + (game ?? '')} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
          {tab === 'games' && !game && (
            <div>
              {(me.dailyBonus.canClaim || me.rescue.available || rewardsReady > 0) && (
                <button className="card" style={{ width: '100%', textAlign: 'left', marginTop: 10, borderColor: 'rgba(212,175,55,.55)' }}
                  onClick={() => setTab(rewardsReady > 0 && !me.dailyBonus.canClaim ? 'path' : 'quests')}>
                  🎁 {me.dailyBonus.canClaim
                    ? `Ежедневный бонус: +${fmt(me.dailyBonus.nextReward)} фишек — забрать ›`
                    : rewardsReady > 0
                      ? `Наград за уровни готово: ${rewardsReady} — забрать ›`
                      : 'Доступна помощь казино — забрать ›'}
                </button>
              )}
              {recent.length > 0 && cat === 'all' && (
                <>
                  <div className="section-title">Недавние</div>
                  <div className="recent-row">
                    {recent.map(id => {
                      const g = GAME_LIST.find(x => x.id === id)!;
                      return (
                        <button key={id} className="recent-chip" onClick={() => openGame(id)}>
                          <span className="thumb"><GameCardArt game={id === 'slots' ? 'slots' : id as any} /></span>
                          {g.name}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              <div className="cat-row" style={{ marginTop: 8 }}>
                {CATS.map(([id, name]) => (
                  <button key={id} className={`cat-chip ${cat === id ? 'active' : ''}`} onClick={() => setCat(id)}>{name}</button>
                ))}
              </div>
              <div className="games-grid">
                {visibleGames.map((g, i) => (
                  <motion.button key={g.id} className="game-card" onClick={() => openGame(g.id)}
                    initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                    <div className="art"><GameCardArt game={g.id as any} /></div>
                    <div className="shade" />
                    <span className={`fav ${favorites.includes(g.id) ? 'on' : ''}`} role="button" aria-label="В избранное"
                      onClick={e => { e.stopPropagation(); toggleFav(g.id); }}>
                      {favorites.includes(g.id) ? '★' : '☆'}
                    </span>
                    <div className="meta">
                      <div className="name">{g.name}</div>
                      <div className="muted" style={{ color: '#cfc7b2' }}>{g.desc}</div>
                      <div className="rtp">{g.rtp > 0 ? `RTP ≈ ${g.rtp}%` : 'Против ботов'}</div>
                    </div>
                  </motion.button>
                ))}
              </div>
              {visibleGames.length === 0 && (
                <div className="card" style={{ marginTop: 14, textAlign: 'center' }}>
                  Здесь пока пусто. Нажмите ☆ на карточке игры, чтобы добавить её в избранное.
                </div>
              )}
              <div className="responsible">Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+</div>
            </div>
          )}
          {tab === 'games' && game === 'poker' && <Poker ctx={ctx} />}
          {tab === 'games' && game === 'blackjack' && <Blackjack ctx={ctx} />}
          {tab === 'games' && game === 'roulette' && <Roulette ctx={ctx} />}
          {tab === 'games' && game === 'slots' && <Slots ctx={ctx} />}
          {tab === 'games' && game === 'mines' && <Mines ctx={ctx} />}
          {tab === 'games' && game === 'crash' && <Crash ctx={ctx} />}
          {tab === 'games' && game === 'dice' && <Dice ctx={ctx} />}
          {tab === 'games' && game === 'coin' && <Coin ctx={ctx} />}
          {tab === 'games' && game === 'plinko' && <Plinko ctx={ctx} />}
          {tab === 'shop' && <Shop ctx={ctx} items={items} />}
          {tab === 'quests' && <Quests ctx={ctx} />}
          {tab === 'path' && <Path ctx={ctx} items={items} />}
          {tab === 'profile' && <Profile ctx={ctx} items={items} />}
        </motion.main>
      </AnimatePresence>

      {tab !== 'games' && <div className="responsible">Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+</div>}

      <ChatWidget enabled={me.settings.chatEnabled !== false} nickname={me.user.nickname} level={me.user.level} />

      <nav className="bottomnav" style={{ gridTemplateColumns: 'repeat(5,1fr)' }}>
        {([['games', '🎰', 'Игры'], ['shop', '🛍', 'Магазин'], ['path', '⭐', 'Путь'], ['quests', '🎯', 'Квесты'], ['profile', '👤', 'Профиль']] as const).map(([id, icon, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => { audio.click(); haptic('light'); setTab(id); if (id !== 'games') setGame(null); }}>
            <span className="ic">{icon}</span>{label}
            {id === 'path' && rewardsReady > 0 && <span className="muted" style={{ color: 'var(--gold2)', fontWeight: 900 }}>{rewardsReady}</span>}
          </button>
        ))}
      </nav>

      {!me.settings.ageConfirmed && (
        <div className="modal-backdrop">
          <div className="modal">
            <div style={{ fontSize: 52 }}>🍀</div>
            <h1>Lucky Chips</h1>
            <p className="muted" style={{ lineHeight: 1.55 }}>
              Социальное казино на <b>виртуальные фишки</b>. Фишки нельзя купить, вывести или обменять
              на реальные деньги — это просто игра. На старте вы получите 5 000 фишек.
            </p>
            <p style={{ fontWeight: 800 }}>Вам есть 18 лет?</p>
            <button className="btn btn-gold" onClick={confirmAge}>Да, мне есть 18 — играть</button>
            <div className="muted" style={{ marginTop: 10 }}>Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+</div>
          </div>
        </div>
      )}

      {breakReminder && me.settings.ageConfirmed && (
        <div className="modal-backdrop">
          <div className="modal">
            <div style={{ fontSize: 48 }}>☕</div>
            <h1>Небольшой перерыв?</h1>
            <p className="muted">Вы играете уже 45 минут. Встаньте, разомнитесь, выпейте воды — фишки никуда не денутся.</p>
            <button className="btn btn-emerald" onClick={() => setBreakReminder(false)}>Спасибо, продолжу</button>
          </div>
        </div>
      )}

      <AnimatePresence>
        {toastMsg && (
          <motion.div className="toast" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
