import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic, tg } from './telegram';
import { Blackjack, Roulette, Mines, type Ctx } from './Games';
import { SlotsGold, PlinkoMulti, Dice3D, CoinFlip } from './Mechanics';
import { Hilo, Keno, Scratch, FortuneWheel } from './NewGames';
import { Poker } from './Poker';
import { DurakGame } from './Durak';
import { BilliardGame } from './Billiard';
import { Shop, Quests, Profile, Path } from './Screens';
import { ProfileHub, type ProfileSection } from './Profile8';
import {
  Registration, FriendsScreen, ChatPanel, RoomsLobby, OnlinePoker, OnlineRoulette,
  TournamentsScreen, LeaderboardsScreen, FeedScreen, HallsBar, flagOf,
} from './Social';
import { GameCardArt, Chip } from './art';
import Character, { type Item } from './Character';
import { detectLang, t, type Lang } from './i18n';

const GAME_LIST = [
  { id: 'poker', nameKey: 'game.poker', desc: 'Texas Hold’em · боты и онлайн', rtp: 0, cats: ['cards', 'online'] },
  { id: 'blackjack', nameKey: 'game.blackjack', desc: '6 колод · 3:2 · сплит', rtp: 97, cats: ['cards'] },
  { id: 'hilo', nameKey: 'game.hilo', desc: 'Выше или ниже', rtp: 97, cats: ['cards'] },
  { id: 'roulette', nameKey: 'game.roulette', desc: 'Европейская · стол и онлайн', rtp: 97.3, cats: ['table', 'online'] },
  { id: 'slots', nameKey: 'game.slots', desc: 'Gold Seven · рычаг и автоспин', rtp: 96.8, cats: ['arcade'] },
  { id: 'keno', nameKey: 'game.keno', desc: '20 шаров из 80 · выбор 1–10 чисел', rtp: 93, cats: ['lottery'] },
  { id: 'scratch', nameKey: 'game.scratch', desc: 'Билеты · стирайте пальцем', rtp: 96, cats: ['lottery'] },
  { id: 'mines', nameKey: 'game.mines', desc: '5×5 · provably fair', rtp: 97, cats: ['arcade'] },
  { id: 'plinko', nameKey: 'game.plinko', desc: '8/12/16 рядов · шарики ×1–×25', rtp: 96.5, cats: ['arcade'] },
  { id: 'dice', nameKey: 'game.dice', desc: 'Два 3D-кубика · точное число', rtp: 95, cats: ['table'] },
  { id: 'coin', nameKey: 'game.coin', desc: 'Орёл и решка · ×1.94', rtp: 97, cats: ['arcade'] },
  { id: 'durak', nameKey: 'game.durak', name: 'Дурак', desc: 'Подкидной и переводной · боты и онлайн · рейтинг', rtp: 0, cats: ['cards', 'table', 'online'] },
  { id: 'billiard', nameKey: 'game.billiard', name: 'Бильярд', desc: '8 Ball и 9 Ball · физика, боты и онлайн · рейтинг', rtp: 0, cats: ['table', 'online'] },
];
const CATS = [
  ['all', 'Все игры'], ['fav', '★ Избранное'], ['recent', 'Недавние'],
  ['cards', 'Карточные'], ['table', 'Настольные'], ['arcade', 'Аркадные'],
  ['lottery', 'Лотереи'], ['online', 'Онлайн'],
] as const;
type Tab = 'games' | 'shop' | 'character' | 'friends' | 'activities';
// 10.0: world engine is a separate lazy chunk — the quick menu never loads it.
const CasinoWorld = lazy(() => import('./world/World'));
const World3DBeta = lazy(() => import('./world3d/World3D'));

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
  const [characterView, setCharacterView] = useState<'card' | 'character'>('card');
  const [profileSection, setProfileSection] = useState<ProfileSection>('card');
  const [publicProfileId, setPublicProfileId] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [inWorld, setInWorld] = useState(false);
  const [in3D, setIn3D] = useState(false);
  const [fromWorld, setFromWorld] = useState(false);
  const [shopCat, setShopCat] = useState<string | undefined>(undefined);
  const [menuSection, setMenuSection] = useState<string | null>(null);
  const [worldKey, setWorldKey] = useState(0);
  const [channels, setChannels] = useState<any[]>([]);
  const [unfinished, setUnfinished] = useState<any[]>([]);
  const [unfinishedBusy, setUnfinishedBusy] = useState(false);
  const unfinishedCheckedFor = useRef<string>('');
  const [bootAttempt, setBootAttempt] = useState(0);
  const [localFavOrder, setLocalFavOrder] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('lc-fav-order') ?? '[]'); } catch { return []; }
  });
  const toastTimer = useRef<number>();
  const gameRef = useRef<string | null>(null);
  gameRef.current = game;
  const fromWorldRef = useRef(false);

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
    return data;
  }, []);

  const setLang = useCallback(async (l: Lang) => {
    setLangState(l);
    try { await api.post('/api/settings', { language: l }); } catch { /* offline */ }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setError('');
        // 8.0: без бесконечного «Загружаем» — 12 секунд и понятная ошибка с повтором
        const boot = (async () => {
          const [cfg, shop] = await Promise.all([api.get('/api/config'), api.get('/api/shop')]);
          setConfig(cfg); setItems(shop.items);
          const meData = await refresh();
          // 10.0: start mode — open the virtual world right away if chosen
          // (server setting wins, localStorage is the instant fallback).
          const startParam0 = (tg as any)?.initDataUnsafe?.start_param as string | undefined;
          // 10.2 One World: the virtual world IS the home screen. Deep links
          // to a room/profile still win; a disabled world falls back to menu.
          const worldOff = (cfg?.disabledGames ?? []).includes('world');
          if (!worldOff && meData?.user?.registered && !startParam0?.startsWith('room_') && !startParam0?.startsWith('profile_')) setInWorld(true);
        })();
        await Promise.race([boot, new Promise((_, reject) =>
          window.setTimeout(() => reject(new Error('Сервер отвечает дольше обычного. Проверьте соединение и нажмите «Повторить».')), 12000))]);
        const startParam = (tg as any)?.initDataUnsafe?.start_param as string | undefined;
        if (startParam?.startsWith('room_')) {
          try {
            const r = await api.post('/api/rooms/join', { code: startParam.slice(5) });
            setOnlineRoom(r.room);
            setGame(r.room.game);
          } catch { /* room gone */ }
        } else if (startParam?.startsWith('profile_')) {
          setPublicProfileId(startParam.slice(8));
          setTab('character'); setCharacterView('card'); setProfileSection('card');
        } else if (startParam?.startsWith('ref_')) {
          try { localStorage.setItem('lc-ref-code', startParam.slice(4)); } catch { /* noop */ }
          api.post('/api/referral/claim', { code: startParam.slice(4) }).catch(() => {});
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
        refresh().catch(() => {}); // переподключение: подтягиваем актуальное состояние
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
    const onBack = () => {
      setGame(null); setOnlineRoom(null); setShowRooms(null);
      if (fromWorldRef.current) { fromWorldRef.current = false; setFromWorld(false); setInWorld(true); }
    };
    try { bb?.onClick?.(onBack); } catch { /* noop */ }
    return () => {
      window.removeEventListener('pointerdown', startAudio);
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      try { bb?.offClick?.(onBack); } catch { /* noop */ }
    };
  }, [refresh, bootAttempt]);

  useEffect(() => {
    const bb = (tg as any)?.BackButton;
    try { if (game || onlineRoom) bb?.show?.(); else bb?.hide?.(); } catch { /* noop */ }
    (audio as any).stopGameSounds?.();
  }, [game, tab]);

  useEffect(() => {
    if (!me?.user?.registered) return;
    let alive = true;
    const loadUnread = async () => {
      if (document.hidden) return;
      try {
        const r = await api.get('/api/notifications?unread=1&limit=1');
        const n = r.unread ?? r.unreadCount ?? r.count;
        if (alive && typeof n === 'number') setUnread(n);
      } catch { if (alive && typeof me.notificationsUnread === 'number') setUnread(me.notificationsUnread); }
    };
    loadUnread();
    const iv = window.setInterval(loadUnread, 30000);
    return () => { alive = false; window.clearInterval(iv); };
  }, [me?.user?.registered]); // eslint-disable-line react-hooks/exhaustive-deps

  // Audit: on entry, surface own unfinished rounds explicitly instead of
  // silently restoring them inside a game. Server scopes by user, so a
  // foreign round can never appear here; the bet was already deducted at
  // round start and continuing never charges it again.
  useEffect(() => {
    if (!me?.user?.registered) return;
    const key = String(me.user.gameId ?? me.user.id ?? '');
    if (!key || unfinishedCheckedFor.current === key) return;
    unfinishedCheckedFor.current = key;
    api.get('/api/games/active')
      .then(r => setUnfinished((r.active ?? []).filter((a: any) => a.resumable !== false)))
      .catch(() => {});
  }, [me?.user?.registered, me?.user?.gameId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!me || !items.length) return;
    const winSoundItem = items.find(i => i.id === me.equipped.win_sound);
    audio.winSound = winSoundItem?.visual.icon ?? 'coins';
  }, [me, items]);

  if (error) return <div className="card" style={{ marginTop: 60, textAlign: 'center' }}>
    <div style={{ fontSize: 44 }}>🎰</div><h1>Lucky Chips</h1>
    <p className="muted">{error}</p>
    <button className="btn btn-gold" onClick={() => setBootAttempt(a => a + 1)}>Повторить</button></div>;
  if (!me || !config) return <div style={{ textAlign: 'center', marginTop: 120 }}>
    <motion.div animate={{ rotate: [0, 10, -10, 0] }} transition={{ repeat: Infinity, duration: 1.6 }} style={{ fontSize: 56 }}>🍀</motion.div>
    <div className="muted">Загружаем Lucky Chips…</div></div>;

  const backToWorld = () => { setGame(null); setOnlineRoom(null); setShowRooms(null); setFromWorld(false); fromWorldRef.current = false; setInWorld(true); };
  const ctx: Ctx = { me, config, refresh, toast, back: () => {
    if (fromWorld) { backToWorld(); return; }
    setGame(null); setOnlineRoom(null); setShowRooms(null);
  } };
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
        <Registration ctx={ctx} lang={lang} setLang={setLang} onDone={async () => { await refresh(); if (!(config?.disabledGames ?? []).includes('world')) setInWorld(true); }} />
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
  // 10.0: virtual world entry / exits. Games and shops opened from the
  // world return to the same spot (World keeps position in sessionStorage).
  const enterWorld = () => {
    if ((config?.disabledGames ?? []).includes('world')) { toast('Виртуальный мир временно на обслуживании'); return; }
    audio.click(); haptic('light'); setFromWorld(false); setInWorld(true);
  };
  const worldOpenGame = (id: string) => {
    setInWorld(false); setFromWorld(true); fromWorldRef.current = true;
    if (id === 'wheel') { setTab('activities'); setActivityView('wheel'); setGame(null); return; }
    setTab('games'); openGame(id);
  };
  const worldOpenShop = (category: string) => {
    const map: Record<string, string> = {
      clothing: 'clothing', accessory: 'accessory', jewelry: 'jewelry',
      barber: 'hat', tattoo: 'aura', cue: 'cue',
    };
    setInWorld(false); setFromWorld(true); fromWorldRef.current = true;
    setShopCat(map[category] ?? 'all'); setTab('shop'); setGame(null);
  };
  const worldDisabled = (config?.disabledGames ?? []).includes('world');
  // 10.2: game menu over the world — world stays mounted underneath,
  // closing returns to the exact same spot.
  const openMenu = (section: string = 'menu') => {
    audio.click(); haptic('light');
    setMenuSection(section === 'profile' ? 'character' : section);
    if (section === 'server') api.get('/api/world/channels').then(r => setChannels(r.channels ?? [])).catch(() => {});
  };
  const closeMenu = () => { setMenuSection(null); refresh().catch(() => {}); };
  const chooseChannel = (id: number) => {
    try { localStorage.setItem('lc-world-channel', String(id)); } catch { /* noop */ }
    setMenuSection(null); setWorldKey(k => k + 1); toast(`Сервер Casino #${id}`);
  };
  const favOrder = [...localFavOrder.filter(id => favorites.includes(id)),
    ...favorites.filter(id => !localFavOrder.includes(id))];
  const saveFavOrder = (next: string[]) => {
    setLocalFavOrder(next);
    try { localStorage.setItem('lc-fav-order', JSON.stringify(next)); } catch { /* noop */ }
    api.post('/api/settings', { favorites: next }).then(() => refresh()).catch(() => {});
  };
  const toggleFav = (id: string) => {
    haptic('light');
    saveFavOrder(favorites.includes(id) ? favOrder.filter(x => x !== id) : [...favOrder, id]);
  };
  const moveFav = (id: string, dir: -1 | 1) => {
    const i = favOrder.indexOf(id); const j = i + dir;
    if (i < 0 || j < 0 || j >= favOrder.length) return;
    const next = [...favOrder]; [next[i], next[j]] = [next[j], next[i]];
    haptic('light'); saveFavOrder(next);
  };
  const byOrder = (order: string[]) => (a: typeof GAME_LIST[number], b: typeof GAME_LIST[number]) =>
    order.indexOf(a.id) - order.indexOf(b.id);
  const visibleGames = (cat === 'all' ? GAME_LIST
    : cat === 'fav' ? GAME_LIST.filter(g => favorites.includes(g.id)).sort(byOrder(favOrder))
    : cat === 'recent' ? GAME_LIST.filter(g => recent.includes(g.id)).sort(byOrder(recent))
    : GAME_LIST.filter(g => g.cats.includes(cat)))
    .filter(g => !(config?.disabledGames ?? []).includes(g.id));

  return (
    <div>
      <div className="topbar">
        <button className="avatar-chip" onClick={() => { if (!worldDisabled && !game) openMenu('character'); else { setTab('character'); setCharacterView('card'); setProfileSection('card'); setGame(null); } }} aria-label="Профиль"
          style={{ border: `2px solid ${items.find(i => i.id === me.equipped.frame)?.visual.c2 ?? 'rgba(212,175,55,.6)'}`, borderRadius: '50%' }}>
          <Character appearance={me.user.appearance} equipped={me.equipped} items={items} size={44} variant="bust" bare />
        </button>
        <div style={{ minWidth: 0 }}>
          <div className="logo" style={{ fontSize: 14.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {flagOf(me.user.country)} {me.user.nickname}
            {me.pinnedRank && <span title={`${me.pinnedRank.label ?? me.pinnedRank.rank?.name ?? ''} · ${me.pinnedRank.rating}`} style={{ fontSize: 13 }}> {me.pinnedRank.rank?.icon ?? '🏅'}</span>}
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
          onClick={() => { if (!worldDisabled && !game) worldOpenGame('wheel'); else { setTab('activities'); setActivityView('wheel'); setGame(null); } }}>🎡</button>
        <button className="icon-btn" aria-label="Ежедневный бонус"
          onClick={() => { if (!worldDisabled && !game) openMenu('rewards'); else { setTab('activities'); setActivityView('quests'); setGame(null); } }}>
          🎁<span className="dot" />
        </button>
        <button className="icon-btn" aria-label="Уведомления" style={{ position: 'relative' }}
          onClick={() => { if (!worldDisabled && !game) openMenu('notifications'); else { setTab('character'); setCharacterView('card'); setProfileSection('notifications'); setGame(null); } }}>
          🔔{unread > 0 && (
            <span style={{
              position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, padding: '0 4px',
              borderRadius: 9, background: '#c0392b', color: '#fff', fontSize: 11, fontWeight: 900,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>{unread > 99 ? '99+' : unread}</span>
          )}
        </button>
        <button className="icon-btn" aria-label="Настройки" onClick={() => { if (!worldDisabled && !game) openMenu('settings'); else { setTab('character'); setCharacterView('character'); setGame(null); } }}>⚙️</button>
      </div>
      {me.banned && (
        <div className="card" style={{ marginTop: 10, borderColor: '#c0392b', textAlign: 'center' }}>
          <b>Аккаунт заблокирован{me.banReason ? `: ${me.banReason}` : ''}</b>
          <div className="muted">Игры, чат и покупки недоступны. Если это ошибка — напишите в поддержку в профиле.</div>
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.main key={tab + (game ?? '') + (onlineRoom?.id ?? '') + activityView + friendsView}
          initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
          {tab === 'games' && !game && worldDisabled && (
            <div>
              <button onClick={enterWorld} style={{
                width: '100%', textAlign: 'left', marginTop: 10, padding: '18px 16px', borderRadius: 18,
                border: '1px solid rgba(212,175,55,.75)', cursor: 'pointer', color: '#f5e7c1',
                background: 'linear-gradient(120deg,#1a0f2e 0%,#3d0a1e 45%,#0d2b1f 100%)',
                boxShadow: '0 10px 30px rgba(0,0,0,.45)',
              }}>
                <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: .3 }}>🏛 Виртуальный мир · Grand Casino</div>
                <div style={{ fontSize: 13, opacity: .85, marginTop: 4 }}>
                  Ходите по казино своим персонажем: столы, автоматы, бильярдная, бар, магазины, NPC и другие игроки ›
                </div>
              </button>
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
                          {(g as any).name ?? t(lang, g.nameKey)}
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
                    {cat === 'fav' && (
                      <span style={{ position: 'absolute', top: 6, left: 8, display: 'flex', gap: 4, zIndex: 3 }}>
                        <span role="button" aria-label="Выше" onClick={e => { e.stopPropagation(); moveFav(g.id, -1); }}
                          style={{ background: 'rgba(0,0,0,.55)', borderRadius: 8, padding: '2px 8px', color: '#ffe9b0' }}>↑</span>
                        <span role="button" aria-label="Ниже" onClick={e => { e.stopPropagation(); moveFav(g.id, 1); }}
                          style={{ background: 'rgba(0,0,0,.55)', borderRadius: 8, padding: '2px 8px', color: '#ffe9b0' }}>↓</span>
                      </span>
                    )}
                    <div className="meta">
                      <div className="name">{(g as any).name ?? t(lang, g.nameKey)}</div>
                      <div className="muted" style={{ color: '#cfc7b2' }}>{g.desc}</div>
                      <div className="rtp">{g.rtp > 0 ? `RTP ≈ ${g.rtp}%` : 'Против ботов и игроков'}</div>
                    </div>
                  </motion.button>
                ))}
              </div>
              {visibleGames.length === 0 && (
                <div className="card" style={{ marginTop: 14, textAlign: 'center' }}>
                  {cat === 'recent' ? 'Вы ещё не играли — недавние игры появятся здесь.' : 'Здесь пока пусто. Нажмите ☆ на карточке игры, чтобы добавить её в избранное.'}
                </div>
              )}
            </div>
          )}

          {tab === 'games' && !game && !worldDisabled && (
            <div className="card" style={{ marginTop: 16, textAlign: 'center' }}>
              <div style={{ fontSize: 40 }}>🏛</div>
              <h2>Grand Casino</h2>
              <p className="muted">Все игры находятся внутри виртуального мира — подойдите к столу или автомату.</p>
              <button className="btn btn-gold" onClick={enterWorld}>Вернуться в казино</button>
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
          {tab === 'games' && game === 'durak' && <DurakGame ctx={ctx} />}
          {tab === 'games' && game === 'billiard' && <BilliardGame ctx={ctx} />}

          {tab === 'shop' && <Shop ctx={ctx} items={items} initialCat={shopCat} />}
          {tab === 'character' && (
            <div>
              <div className="cat-row" style={{ marginTop: 10 }}>
                <button className={`cat-chip ${characterView === 'card' ? 'active' : ''}`}
                  onClick={() => setCharacterView('card')}>👤 Профиль</button>
                <button className={`cat-chip ${characterView === 'character' ? 'active' : ''}`}
                  onClick={() => setCharacterView('character')}>🎭 Персонаж и настройки</button>
              </div>
              {characterView === 'card'
                ? <ProfileHub ctx={ctx} items={items} section={profileSection} setSection={setProfileSection}
                    publicId={publicProfileId}
                    onNavigate={(target) => {
                      if (target === 'friends' || target === 'messages') { setTab('friends'); setFriendsView(target === 'messages' ? 'chat' : 'friends'); }
                      else if (target === 'tournaments') { setTab('activities'); setActivityView('tournaments'); }
                      else if (target === 'support') setProfileSection('support');
                      else if (target === 'games') setTab('games');
                      else setProfileSection('card');
                    }} />
                : <Profile ctx={ctx} items={items} />}
            </div>
          )}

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

      {fromWorld && !inWorld && (
        <button onClick={backToWorld} style={{
          position: 'fixed', left: 12, bottom: 118, zIndex: 60, padding: '10px 14px', borderRadius: 14,
          border: '1px solid rgba(212,175,55,.8)', background: 'rgba(16,13,24,.92)', color: '#f5e7c1',
          fontWeight: 900, fontSize: 13.5, cursor: 'pointer', boxShadow: '0 8px 24px rgba(0,0,0,.5)',
        }}>🏛 Вернуться в Grand Casino</button>
      )}
      {inWorld && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, background: '#0a0812' }}>
          <Suspense fallback={<div style={{ textAlign: 'center', marginTop: '40vh', color: '#f5e7c1' }}>
            <div style={{ fontSize: 44 }}>🏛</div>Открываем Grand Casino…</div>}>
            <CasinoWorld key={worldKey} ctx={ctx} me={me}
              onExit={() => openMenu('menu')}
              onOpenGame={worldOpenGame} onOpenShop={worldOpenShop}
              {...({ onOpenMenu: openMenu } as any)} />
          </Suspense>
        </div>
      )}


      {in3D && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 80, background: '#0a0d18' }}>
          <Suspense fallback={<div style={{ textAlign: 'center', marginTop: '40vh', color: '#f5e7c1' }}>
            <div style={{ fontSize: 44 }}>🧊</div>Загружаем 3D World Beta…</div>}>
            <World3DBeta ctx={ctx} me={me}
              onExit={() => { setIn3D(false); if (!worldDisabled) setInWorld(true); }}
              onOpenGame={(id: string) => { setIn3D(false); worldOpenGame(id); }} />
          </Suspense>
        </div>
      )}

      {menuSection && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(6,5,12,.72)', backdropFilter: 'blur(6px)', overflowY: 'auto' }}>
          <div style={{ maxWidth: 720, margin: '0 auto', padding: '14px 14px 90px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              {menuSection !== 'menu' && (
                <button className="icon-btn" aria-label="Назад в меню" onClick={() => setMenuSection('menu')}>‹</button>
              )}
              <div style={{ fontSize: 20, fontWeight: 900, flex: 1 }}>
                {{ menu: 'Меню', character: 'Персонаж', inventory: 'Инвентарь и магазин', achievements: 'Достижения',
                   quests: 'Задания', friends: 'Друзья', rating: 'Рейтинг', rewards: 'Ежедневные награды',
                   operations: 'История операций', settings: 'Настройки', server: 'Выбор сервера',
                   help: 'Помощь', rules: 'Правила игры', notifications: 'Уведомления', tournaments: 'Турниры' }[menuSection] ?? 'Меню'}
              </div>
              <button className="icon-btn" aria-label="Закрыть меню" onClick={closeMenu}>✕</button>
            </div>
            {menuSection === 'menu' && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 10 }}>
                {([['character', '👤', 'Персонаж'], ['inventory', '🎒', 'Инвентарь'], ['achievements', '🏅', 'Достижения'],
                   ['quests', '🎯', 'Задания'], ['friends', '👥', 'Друзья'], ['rating', '👑', 'Рейтинг'],
                   ['rewards', '🎁', 'Награды'], ['operations', '🧾', 'Операции'], ['settings', '⚙️', 'Настройки'],
                   ['server', '🌐', 'Сервер'], ['help', '🛟', 'Помощь'], ['rules', '📖', 'Правила']] as const).map(([id, icon, name]) => (
                  <button key={id} className="card" style={{ textAlign: 'left', cursor: 'pointer', padding: 16 }}
                    onClick={() => openMenu(id)}>
                    <div style={{ fontSize: 26 }}>{icon}</div>
                    <div style={{ fontWeight: 900, marginTop: 6 }}>{name}</div>
                  </button>
                ))}
                <button className="card" style={{ textAlign: 'left', cursor: 'pointer', padding: 16, borderColor: 'rgba(212,175,55,.7)' }}
                  onClick={closeMenu}>
                  <div style={{ fontSize: 26 }}>🏛</div>
                  <div style={{ fontWeight: 900, marginTop: 6 }}>Вернуться в казино</div>
                </button>
                <button className="card" style={{ textAlign: 'left', cursor: 'pointer', padding: 16, borderColor: 'rgba(120,190,255,.7)' }}
                  onClick={() => { setMenuSection(null); setIn3D(true); }}>
                  <div style={{ fontSize: 26 }}>🧊</div>
                  <div style={{ fontWeight: 900, marginTop: 6 }}>3D World Beta</div>
                  <div className="muted" style={{ fontSize: 12.5 }}>Экспериментальный 3D-мир: вход, холл, покер</div>
                </button>
              </div>
            )}
            {menuSection === 'character' && (
              <ProfileHub ctx={ctx} items={items} section="card" setSection={() => {}}
                onNavigate={(target) => {
                  if (target === 'friends' || target === 'messages') openMenu('friends');
                  else if (target === 'tournaments') openMenu('rating');
                  else if (target === 'support') openMenu('help');
                  else if (target === 'games') closeMenu();
                }} />
            )}
            {menuSection === 'inventory' && <Shop ctx={ctx} items={items} initialCat={shopCat} />}
            {menuSection === 'settings' && (
              <button className="btn btn-gold" style={{ width: '100%', marginBottom: 12 }}
                onClick={() => { setMenuSection(null); setIn3D(true); }}>🧊 Открыть 3D World Beta</button>
            )}
            {(menuSection === 'achievements' || menuSection === 'settings') && <Profile ctx={ctx} items={items} />}
            {menuSection === 'quests' && <Quests ctx={ctx} />}
            {menuSection === 'rewards' && (<><Quests ctx={ctx} /><Path ctx={ctx} items={items} /></>)}
            {menuSection === 'friends' && (
              <div>
                <div className="cat-row">
                  {([['friends', '👥 Друзья'], ['feed', '📰 Лента'], ['chat', '💬 Общий чат']] as const).map(([id, name]) => (
                    <button key={id} className={`cat-chip ${friendsView === id ? 'active' : ''}`}
                      onClick={() => setFriendsView(id)}>{name}</button>
                  ))}
                </div>
                {friendsView === 'friends' && (
                  <FriendsScreen ctx={ctx} items={items}
                    onInviteRoom={() => { setMenuSection(null); worldOpenGame('poker'); setShowRooms('poker'); }} />
                )}
                {friendsView === 'feed' && <FeedScreen ctx={ctx} items={items} />}
                {friendsView === 'chat' && (me.settings.chatEnabled !== false
                  ? <ChatPanel ctx={ctx} scope="global" scopeId="main" />
                  : <div className="card" style={{ marginTop: 12 }}>Чат отключён в настройках персонажа.</div>)}
              </div>
            )}
            {menuSection === 'rating' && (<><LeaderboardsScreen ctx={ctx} items={items} /><TournamentsScreen ctx={ctx} /></>)}
            {menuSection === 'tournaments' && <TournamentsScreen ctx={ctx} />}
            {menuSection === 'operations' && (
              <ProfileHub ctx={ctx} items={items} section="operations" setSection={() => {}} />
            )}
            {menuSection === 'notifications' && (
              <ProfileHub ctx={ctx} items={items} section="notifications" setSection={() => {}}
                onNavigate={() => openMenu('friends')} />
            )}
            {menuSection === 'help' && (
              <ProfileHub ctx={ctx} items={items} section="support" setSection={() => {}} />
            )}
            {menuSection === 'server' && (
              <div className="card">
                <p className="muted">Каналы Grand Casino. Друзья могут подключиться на тот же сервер.</p>
                {(channels.length ? channels : [1, 2, 3, 4].map(id => ({ id, name: `Casino #${id}`, players: 0, capacity: 30 }))).map((c: any) => (
                  <button key={c.id} className="btn btn-ghost" style={{ width: '100%', marginTop: 8, textAlign: 'left' }}
                    onClick={() => chooseChannel(c.id)}>
                    🌐 {c.name ?? `Casino #${c.id}`} · игроков {c.players ?? 0}/{c.capacity ?? 30}
                  </button>
                ))}
              </div>
            )}
            {menuSection === 'rules' && (
              <div className="card">
                <h3 style={{ marginTop: 0 }}>Lucky Chips — виртуальное казино 18+</h3>
                <p>Все игры находятся внутри Grand Casino: подойдите к столу или автомату и нажмите E или кнопку взаимодействия. После игры вы вернётесь к тому же столу.</p>
                <p>Фишки и жемчужины виртуальны: их нельзя купить, вывести или обменять на деньги. Шансы не зависят от баланса, помещения и одежды.</p>
                <p>Боты всегда помечены BOT. Рейтинг начисляется только за реальные рейтинговые матчи.</p>
                <p className="muted">Играйте ответственно: в настройках доступны лимиты и напоминание о перерыве каждые 45 минут.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6.0: постоянная плашка на всех экранах, включая игры */}
      <div className="responsible">{t(lang, 'responsible.disclaimer')}</div>

      {worldDisabled && (<nav className="bottomnav" style={{ gridTemplateColumns: 'repeat(5,1fr)' }}>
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
      </nav>)}

      {unfinished.length > 0 && !game && (
        <div className="modal-backdrop" style={{ zIndex: 130 }}>
          <div className="modal" role="dialog" aria-label="Обнаружена незавершённая игра" style={{ maxWidth: 460, width: 'calc(100vw - 32px)' }}>
            <div style={{ fontSize: 40 }}>⏸️</div>
            <h1 style={{ fontSize: 21 }}>Обнаружена незавершённая игра</h1>
            <p className="muted">Ставка уже была списана при начале раунда — повторно она не спишется.</p>
            {unfinished.map((a: any) => {
              const names: Record<string, string> = { blackjack: 'Блэкджек', mines: 'Мины', hilo: 'Hi-Lo', scratch: 'Скретч-карты' };
              const stateText = a.game === 'scratch'
                ? `Билет ${a.ticketName ?? ''} · стёрто ${Math.round((a.view?.totalProgress ?? 0) * 100)}%`
                : a.game === 'mines'
                  ? `Открыто ячеек: ${a.view?.revealed?.length ?? a.view?.revealedCount ?? 0}`
                  : a.game === 'hilo'
                    ? `Серия: ${a.view?.streak ?? 0} · к выплате ${fmt(a.view?.payout ?? a.bet ?? 0)}`
                    : 'Раздача ждёт вашего хода';
              return (
                <div key={`${a.game}-${a.roundId}`} className="card" style={{ marginTop: 10, textAlign: 'left' }}>
                  <b>{names[a.game] ?? a.game}</b>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                    Ставка {a.bet != null ? `${fmt(a.bet)} фишек` : '—'} · начало {a.createdAt ? new Date(a.createdAt).toLocaleString('ru-RU') : '—'}
                    <br />{stateText}
                  </div>
                  <div className="btn-row" style={{ marginTop: 10 }}>
                    <button className="btn btn-gold" disabled={unfinishedBusy} onClick={() => {
                      setUnfinished(prev => prev.filter(x => x !== a));
                      worldOpenGame(a.game);
                    }}>Продолжить</button>
                    <button className="btn btn-ghost" disabled={unfinishedBusy} onClick={async () => {
                      setUnfinishedBusy(true);
                      try {
                        const r = await api.post('/api/games/active/finish', { roundId: a.roundId, game: a.game });
                        setUnfinished(prev => prev.filter(x => x !== a));
                        await refresh();
                        toast(r.forfeited ? 'Раунд завершён без выплаты по правилам игры' : `Раунд завершён · выплата ${fmt(r.payout ?? 0)} фишек`);
                      } catch (e: any) { toast(e.message); }
                      finally { setUnfinishedBusy(false); }
                    }}>Завершить по правилам</button>
                  </div>
                </div>
              );
            })}
            <button className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => setUnfinished([])}>Позже</button>
          </div>
        </div>
      )}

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
              <button className="btn btn-ghost" onClick={() => { setBreakReminder(false); setGame(null); setOnlineRoom(null); if (!worldDisabled) setInWorld(true); else setTab('games'); }}>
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
