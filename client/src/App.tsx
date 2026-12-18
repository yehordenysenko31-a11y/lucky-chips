import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic, tg } from './telegram';
import { Blackjack, Roulette, Mines, type Ctx } from './Games';
import { SlotsGold, PlinkoMulti, Dice3D, CoinFlip } from './Mechanics';
import { Hilo, Keno, Scratch, FortuneWheel } from './NewGames';
import { Poker } from './Poker';
import { Shop, Quests, Profile, Path } from './Screens';
import {
  Registration, FriendsScreen, ChatPanel, RoomsLobby, OnlinePoker, OnlineRoulette,
  TournamentsScreen, LeaderboardsScreen, FeedScreen, HallsBar, flagOf,
} from './Social';
import { GameCardArt, Chip } from './art';
import Character, { type Item } from './Character';
import { detectLang, t, type Lang } from './i18n';

const GAME_LIST = [
  { id: 'poker', nameKey: 'game.poker', desc: 'Texas Hold’em · боты и онлайн', rtp: 0, cat: 'cards' },
  { id: 'blackjack', nameKey: 'game.blackjack', desc: '6 колод · 3:2 · сплит', rtp: 97, cat: 'cards' },
  { id: 'hilo', nameKey: 'game.hilo', desc: 'Выше или ниже', rtp: 97, cat: 'cards' },
  { id: 'roulette', nameKey: 'game.roulette', desc: 'Европейская · стол и онлайн', rtp: 97.3, cat: 'arcade' },
  { id: 'slots', nameKey: 'game.slots', desc: 'Gold Seven · рычаг и автоспин', rtp: 96.8, cat: 'slots' },
  { id: 'keno', nameKey: 'game.keno', desc: '5 шаров из 80 · выбор 1–5 чисел · 3 риска', rtp: 96, cat: 'arcade' },
  { id: 'scratch', nameKey: 'game.scratch', desc: '6 билетов · стирайте пальцем', rtp: 95, cat: 'arcade' },
  { id: 'mines', nameKey: 'game.mines', desc: '5×5 · provably fair', rtp: 97, cat: 'arcade' },
  { id: 'plinko', nameKey: 'game.plinko', desc: 'Шарики ×1–×5 без ожидания', rtp: 96.5, cat: 'arcade' },
  { id: 'dice', nameKey: 'game.dice', desc: '3D-кость · точное число', rtp: 95, cat: 'arcade' },
  { id: 'coin', nameKey: 'game.coin', desc: '×1.94', rtp: 97, cat: 'arcade' },
];
const CATS = [
  ['all', 'Все игры'], ['cards', 'Карточные'], ['slots', 'Слоты'], ['arcade', 'Аркадные'], ['fav', '★ Избранное'],
] as const;
type Tab = 'games' | 'shop' | 'character' | 'friends' | 'activities';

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
  const [lang, setLangState] = useState<Lang>(() => detectLang((tg as any)?.initDataUnsafe?.user?.language_code));
  const [onlineRoom, setOnlineRoom] = useState<any>(null);
  const [showRooms, setShowRooms] = useState<string | null>(null);
  const [activityView, setActivityView] = useState<'quests' | 'path' | 'tournaments' | 'leaderboards' | 'wheel'>('quests');
  const [friendsView, setFriendsView] = useState<'friends' | 'feed' | 'chat'>('friends');
  const toastTimer = useRef<number>();
  const gameRef = useRef<string | null>(null);
  gameRef.current = game;

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 3400);
  }, []);

  const refresh = useCallback(async () => {
    const data = await api.get('/api/me');
    setMe(data);
    if (data.settings.language) setLangState(data.settings.language as Lang);
    audio.setVolumes(data.settings.musicEnabled ? data.settings.musicVolume : 0, data.settings.sfxVolume, data.settings.muted);
    audio.setUiVolume(data.settings.uiVolume ?? 0.5);
    audio.setMusicEnabled(!!data.settings.musicEnabled);
    if (data.settings.musicVolume) audio.setMusicVolume(data.settings.musicVolume);
  }, []);

  const setLang = useCallback(async (l: Lang) => {
    setLangState(l);
    try { await api.post('/api/settings', { language: l }); } catch { /* offline */ }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [cfg, shop] = await Promise.all([api.get('/api/config'), api.get('/api/shop')]);
        setConfig(cfg); setItems(shop.items);
        await refresh();
        const startParam = (tg as any)?.initDataUnsafe?.start_param as string | undefined;
        if (startParam?.startsWith('room_')) {
          try {
            const r = await api.post('/api/rooms/join', { code: startParam.slice(5) });
            setOnlineRoom(r.room);
            setGame(r.room.game);
          } catch { /* room gone */ }
        }
      } catch (e: any) { setError(e.message || 'Не удалось подключиться к серверу'); }
    })();
    const startAudio = () => audio.start();
    window.addEventListener('pointerdown', startAudio, { once: true });
    // 6.0: break reminder after 45 minutes of ACTIVE session only
    // (visible+focused), accumulated in the heartbeat below — not wall clock.
    let activeSeconds = 0;
    // 5.0: активное время (колесо фортуны) считается ТОЛЬКО когда окно
    // видимо И в фокусе. Heartbeat каждые 5 с; при сворачивании/потере
    // фокуса один раз шлём active:false, время отсутствия не засчитывается.
    const isActiveNow = () => document.visibilityState === 'visible' && document.hasFocus();
    let wasActive = isActiveNow();
    const sendPresence = (active: boolean) => {
      api.post('/api/presence', { status: 'online', game: gameRef.current, active }).catch(() => {});
    };
    if (wasActive) sendPresence(true);
    const heartbeat = window.setInterval(() => {
      const nowActive = isActiveNow();
      if (nowActive) {
        sendPresence(true);
        activeSeconds += 5;
        if (activeSeconds >= 45 * 60) { activeSeconds = 0; setBreakReminder(true); }
      }
      else if (wasActive) sendPresence(false);
      wasActive = nowActive;
    }, 5000);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (wasActive) sendPresence(false);
        wasActive = false;
      } else if (isActiveNow()) {
        wasActive = true;
        sendPresence(true); // возврат: сервер продолжает с этого момента, пауза не в счёт
      }
    };
    const onBlur = () => {
      if (wasActive) sendPresence(false);
      wasActive = false;
    };
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        wasActive = true;
        sendPresence(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    const bb = (tg as any)?.BackButton;
    const onBack = () => { setGame(null); setOnlineRoom(null); setShowRooms(null); };
    try { bb?.onClick?.(onBack); } catch { /* noop */ }
    return () => {
      window.removeEventListener('pointerdown', startAudio);
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      try { bb?.offClick?.(onBack); } catch { /* noop */ }
    };
  }, [refresh]);

  useEffect(() => {
    const bb = (tg as any)?.BackButton;
    try { if (game || onlineRoom) bb?.show?.(); else bb?.hide?.(); } catch { /* noop */ }
    (audio as any).stopGameSounds?.();
  }, [game, tab]);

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

  const ctx: Ctx = { me, config, refresh, toast, back: () => { setGame(null); setOnlineRoom(null); setShowRooms(null); } };
  const xpPct = Math.min(100, (me.user.xp - me.user.xpForLevel) / Math.max(1, me.user.xpForNext - me.user.xpForLevel) * 100);
  const favorites: string[] = (me.settings.favorites ?? []).filter((id: string) => GAME_LIST.some(g => g.id === id));
  const recent: string[] = (me.settings.recentGames ?? []).filter((id: string) => GAME_LIST.some(g => g.id === id));
  const rewardsReady = (me.levelRewards ?? []).filter((r: any) => r.available).length;

  // 6.0: подтверждение 18+ — только один раз, в регистрации; registered и
  // ageConfirmed хранятся на сервере, поэтому после перезапуска, очистки
  // кэша и смены устройства окно больше не показывается (не localStorage).
  if (!me.user.registered) {
    return (
      <div>
        <Registration ctx={ctx} lang={lang} setLang={setLang} onDone={() => refresh()} />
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

  const openGame = (id: string) => {
    audio.click(); haptic('light');
    setGame(id); setOnlineRoom(null); setShowRooms(null);
    const nextRecent = [id, ...recent.filter(x => x !== id)].slice(0, 6);
    api.post('/api/settings', { recentGames: nextRecent }).then(() => refresh()).catch(() => {});
    api.post('/api/presence', {
      status: 'online', game: id,
      active: document.visibilityState === 'visible' && document.hasFocus(),
    }).catch(() => {});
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
        <button className="avatar-chip" onClick={() => { setTab('character'); setGame(null); }} aria-label="Персонаж">
          <Character appearance={me.user.appearance} equipped={me.equipped} items={items} size={44} variant="bust" bare />
        </button>
        <div style={{ minWidth: 0 }}>
          <div className="logo" style={{ fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {flagOf(me.user.country)} {me.user.nickname}
            {me.settings.title && <span style={{ fontSize: 11.5 }}> · {me.settings.title}</span>}
          </div>
          <div className="muted" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
            {t(lang, 'header.level', { level: me.user.level })} · ID {me.user.gameId}
          </div>
          <div className="levelbar" style={{ width: 104 }}>
            <motion.div animate={{ width: `${xpPct}%` }} transition={{ duration: 0.6 }} style={{ height: '100%' }} />
          </div>
        </div>
        <div className="balance">
          <div className="pill gold"><Chip value={100} size={20} /> {fmt(me.wallet.chips)}</div>
          <div className="pill pearl">💎 {fmt(me.wallet.pearls)}</div>
        </div>
        <button className="icon-btn" aria-label="Колесо фортуны"
          onClick={() => { setTab('activities'); setActivityView('wheel'); setGame(null); }}>🎡</button>
        <button className="icon-btn" aria-label="Ежедневный бонус"
          onClick={() => { setTab('activities'); setActivityView('quests'); setGame(null); }}>
          🎁<span className="dot" />
        </button>
        <button className="icon-btn" aria-label="Настройки" onClick={() => { setTab('character'); setGame(null); }}>⚙️</button>
      </div>

      <AnimatePresence mode="wait">
        <motion.main key={tab + (game ?? '') + (onlineRoom?.id ?? '') + activityView + friendsView}
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
          {tab === 'games' && !game && (
            <div>
              {/* бонус раз в день: баннер показывает состояние с сервера */}
              <button className="card" style={{ width: '100%', textAlign: 'left', marginTop: 10, borderColor: 'rgba(212,175,55,.55)' }}
                onClick={() => { setTab('activities'); setActivityView('quests'); }}>
                {me.dailyBonus?.canClaim === false
                  ? `🎁 Ежедневный бонус уже получен сегодня · серия ${me.dailyBonus?.streak ?? 0} дн. ›`
                  : `🎁 Ежедневный бонус: +${fmt(me.dailyBonus?.nextReward ?? me.dailyBonus?.reward ?? 0)} фишек — забрать ›`}
                {rewardsReady > 0 && <span className="muted"> · наград за уровни готово: {rewardsReady}</span>}
                {me.rescue.available && <span className="muted"> · доступна помощь казино</span>}
              </button>
              <HallsBar ctx={ctx} />
              {recent.length > 0 && cat === 'all' && (
                <>
                  <div className="section-title">Недавние</div>
                  <div className="recent-row">
                    {recent.map(id => {
                      const g = GAME_LIST.find(x => x.id === id)!;
                      return (
                        <button key={id} className="recent-chip" onClick={() => openGame(id)}>
                          <span className="thumb"><GameCardArt game={id as any} /></span>
                          {t(lang, g.nameKey)}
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
                    initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                    <div className="art"><GameCardArt game={g.id as any} /></div>
                    <div className="shade" />
                    <span className={`fav ${favorites.includes(g.id) ? 'on' : ''}`} role="button" aria-label="В избранное"
                      onClick={e => { e.stopPropagation(); toggleFav(g.id); }}>
                      {favorites.includes(g.id) ? '★' : '☆'}
                    </span>
                    <div className="meta">
                      <div className="name">{t(lang, g.nameKey)}</div>
                      <div className="muted" style={{ color: '#cfc7b2' }}>{g.desc}</div>
                      <div className="rtp">{g.rtp > 0 ? `RTP ≈ ${g.rtp}%` : 'Против ботов и игроков'}</div>
                    </div>
                  </motion.button>
                ))}
              </div>
              {visibleGames.length === 0 && (
                <div className="card" style={{ marginTop: 14, textAlign: 'center' }}>
                  Здесь пока пусто. Нажмите ☆ на карточке игры, чтобы добавить её в избранное.
                </div>
              )}
            </div>
          )}

          {tab === 'games' && game === 'poker' && !onlineRoom && (
            <div>
              <div className="cat-row" style={{ marginTop: 10 }}>
                <button className={`cat-chip ${!showRooms ? 'active' : ''}`} onClick={() => setShowRooms(null)}>🤖 С ботами</button>
                <button className={`cat-chip ${showRooms ? 'active' : ''}`} onClick={() => setShowRooms('poker')}>🌐 Онлайн-столы</button>
              </div>
              {showRooms
                ? <RoomsLobby ctx={ctx} game="poker" onEnter={(room) => { setOnlineRoom(room); setShowRooms(null); }} />
                : <Poker ctx={ctx} />}
            </div>
          )}
          {tab === 'games' && game === 'poker' && onlineRoom && (
            <OnlinePoker ctx={ctx} room={onlineRoom} items={items}
              onLeave={() => { setOnlineRoom(null); setGame(null); }} />
          )}
          {tab === 'games' && game === 'roulette' && !onlineRoom && (
            <div>
              <div className="cat-row" style={{ marginTop: 10 }}>
                <button className={`cat-chip ${!showRooms ? 'active' : ''}`} onClick={() => setShowRooms(null)}>🎡 Одиночная</button>
                <button className={`cat-chip ${showRooms ? 'active' : ''}`} onClick={() => setShowRooms('roulette')}>🌐 Онлайн-стол</button>
              </div>
              {showRooms
                ? <RoomsLobby ctx={ctx} game="roulette" onEnter={(room) => { setOnlineRoom(room); setShowRooms(null); }} />
                : <Roulette ctx={ctx} />}
            </div>
          )}
          {tab === 'games' && game === 'roulette' && onlineRoom && (
            <OnlineRoulette ctx={ctx} room={onlineRoom}
              onLeave={() => { setOnlineRoom(null); setGame(null); }} />
          )}
          {tab === 'games' && game === 'blackjack' && <Blackjack ctx={ctx} />}
          {tab === 'games' && game === 'hilo' && <Hilo ctx={ctx} />}
          {tab === 'games' && game === 'slots' && <SlotsGold ctx={ctx} />}
          {tab === 'games' && game === 'keno' && <Keno ctx={ctx} />}
          {tab === 'games' && game === 'scratch' && <Scratch ctx={ctx} />}
          {tab === 'games' && game === 'mines' && <Mines ctx={ctx} />}
          {tab === 'games' && game === 'plinko' && <PlinkoMulti ctx={ctx} />}
          {tab === 'games' && game === 'dice' && <Dice3D ctx={ctx} />}
          {tab === 'games' && game === 'coin' && <CoinFlip ctx={ctx} />}

          {tab === 'shop' && <Shop ctx={ctx} items={items} />}
          {tab === 'character' && <Profile ctx={ctx} items={items} />}

          {tab === 'friends' && (
            <div>
              <div className="cat-row" style={{ marginTop: 10 }}>
                {([['friends', '👥 Друзья'], ['feed', '📰 Лента'], ['chat', '💬 Общий чат']] as const).map(([id, name]) => (
                  <button key={id} className={`cat-chip ${friendsView === id ? 'active' : ''}`}
                    onClick={() => setFriendsView(id)}>{name}</button>
                ))}
              </div>
              {friendsView === 'friends' && (
                <FriendsScreen ctx={ctx} items={items}
                  onInviteRoom={() => { setTab('games'); openGame('poker'); setShowRooms('poker'); }} />
              )}
              {friendsView === 'feed' && <FeedScreen ctx={ctx} items={items} />}
              {friendsView === 'chat' && me.settings.chatEnabled !== false && (
                <ChatPanel ctx={ctx} scope="global" scopeId="main" />
              )}
              {friendsView === 'chat' && me.settings.chatEnabled === false && (
                <div className="card" style={{ marginTop: 12 }}>Чат отключён в настройках персонажа.</div>
              )}
            </div>
          )}

          {tab === 'activities' && (
            <div>
              <div className="cat-row" style={{ marginTop: 10 }}>
                {([['quests', '🎯 Квесты'], ['path', `⭐ Путь${rewardsReady ? ` · ${rewardsReady}` : ''}`],
                  ['tournaments', '🏆 Турниры'], ['leaderboards', '👑 Рейтинги'], ['wheel', '🎡 Колесо']] as const).map(([id, name]) => (
                  <button key={id} className={`cat-chip ${activityView === id ? 'active' : ''}`}
                    onClick={() => setActivityView(id)}>{name}</button>
                ))}
              </div>
              {activityView === 'quests' && <Quests ctx={ctx} />}
              {activityView === 'path' && <Path ctx={ctx} items={items} />}
              {activityView === 'tournaments' && <TournamentsScreen ctx={ctx} />}
              {activityView === 'leaderboards' && <LeaderboardsScreen ctx={ctx} items={items} />}
              {activityView === 'wheel' && <FortuneWheel ctx={ctx} />}
            </div>
          )}
        </motion.main>
      </AnimatePresence>

      {/* 6.0: постоянная плашка на всех экранах, включая игры */}
      <div className="responsible">{t(lang, 'responsible.disclaimer')}</div>

      <nav className="bottomnav" style={{ gridTemplateColumns: 'repeat(5,1fr)' }}>
        {([['games', '🎰', t(lang, 'nav.games')], ['shop', '🛍', t(lang, 'nav.shop')],
          ['character', '👤', t(lang, 'nav.character')], ['friends', '👥', t(lang, 'nav.friends')],
          ['activities', '🏆', t(lang, 'nav.activities')]] as const).map(([id, icon, label]) => (
          <button key={id} className={tab === id ? 'active' : ''}
            onClick={() => { audio.click(); haptic('light'); setTab(id); if (id !== 'games') { setGame(null); setOnlineRoom(null); } if (id !== 'activities') setActivityView('quests'); }}>
            <span className="ic">{icon}</span>{label}
            {id === 'activities' && rewardsReady > 0 && (
              <span className="muted" style={{ color: 'var(--gold2)', fontWeight: 900 }}>{rewardsReady}</span>
            )}
          </button>
        ))}
      </nav>

      {breakReminder && (
        <div className="modal-backdrop">
          <div className="modal">
            <div style={{ fontSize: 48 }}>☕</div>
            <h1>Небольшой перерыв?</h1>
            <p className="muted">{t(lang, 'responsible.breakReminder')}</p>
            <div className="btn-row">
              <button className="btn btn-emerald" onClick={() => setBreakReminder(false)}>
                {t(lang, 'responsible.continue')}
              </button>
              <button className="btn btn-ghost" onClick={() => { setBreakReminder(false); setGame(null); setOnlineRoom(null); setTab('games'); }}>
                {t(lang, 'responsible.mainMenu')}
              </button>
            </div>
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
