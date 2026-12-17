import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { Blackjack, Roulette, Slots, Mines, Crash, Dice, Coin, Plinko, type Ctx } from './Games';
import { Shop, Quests, Profile } from './Screens';
import type { Item } from './Character';

const GAME_LIST = [
  { id: 'blackjack', icon: '🃏', name: 'Блэкджек', desc: '6 колод · 3:2 · сплит', rtp: 97 },
  { id: 'roulette', icon: '🎡', name: 'Рулетка', desc: 'Европейская · ×36 за число', rtp: 97.3 },
  { id: 'slots', icon: '🎰', name: 'Слоты', desc: '2 автомата · фриспины', rtp: 96.8 },
  { id: 'mines', icon: '💣', name: 'Мины', desc: '5×5 · provably fair', rtp: 97 },
  { id: 'crash', icon: '✈️', name: 'Краш', desc: 'Самолёт · авто-вывод', rtp: 97 },
  { id: 'dice', icon: '🎲', name: 'Кости', desc: 'Выше / ниже', rtp: 97 },
  { id: 'coin', icon: '🪙', name: 'Орёл и решка', desc: '×1.94', rtp: 97 },
  { id: 'plinko', icon: '🔵', name: 'Плинко', desc: '3 уровня риска', rtp: 96.5 },
];

export default function App() {
  const [me, setMe] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [tab, setTab] = useState<'games' | 'shop' | 'profile' | 'quests'>('games');
  const [game, setGame] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [error, setError] = useState('');
  const [breakReminder, setBreakReminder] = useState(false);
  const toastTimer = useRef<number>();

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 3200);
  }, []);

  const refresh = useCallback(async () => {
    const data = await api.get('/api/me');
    setMe(data);
    audio.setVolumes(data.settings.musicVolume, data.settings.sfxVolume, data.settings.muted);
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
    <motion.div animate={{ rotate: [0, 10, -10, 0] }} transition={{ repeat: Infinity, duration: 1.6 }} style={{ fontSize: 56 }}>🎰</motion.div>
    <div className="muted">Загружаем Lucky Chips…</div></div>;

  const ctx: Ctx = { me, config, refresh, toast, back: () => setGame(null) };
  const xpPct = Math.min(100, (me.user.xp - me.user.xpForLevel) / Math.max(1, me.user.xpForNext - me.user.xpForLevel) * 100);
  const confirmAge = async () => {
    try { await api.post('/api/settings', { ageConfirmed: true }); audio.start(); await refresh(); }
    catch (e: any) { toast(e.message); }
  };

  return (
    <div>
      <div className="topbar">
        <div>
          <div className="logo">🍀 Lucky <span>Chips</span></div>
          <div className="muted" style={{ fontSize: 11.5 }}>Уровень {me.user.level} · {me.user.nickname}</div>
          <div className="levelbar" style={{ width: 110 }}><div style={{ width: `${xpPct}%` }} /></div>
        </div>
        <div className="balance">
          <div className="pill gold">🪙 {fmt(me.wallet.chips)}</div>
          <div className="pill pearl">💎 {fmt(me.wallet.pearls)}</div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.main key={tab + (game ?? '')} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
          {tab === 'games' && !game && (
            <div>
              {(me.dailyBonus.canClaim || me.rescue.available) && (
                <button className="card" style={{ width: '100%', textAlign: 'left', marginTop: 10, borderColor: 'rgba(212,175,55,.55)' }}
                  onClick={() => setTab('quests')}>
                  🎁 {me.dailyBonus.canClaim ? `Ежедневный бонус: +${fmt(me.dailyBonus.nextReward)} фишек` : 'Доступна помощь казино'} — забрать ›
                </button>
              )}
              <div className="games-grid">
                {GAME_LIST.map(g => (
                  <button key={g.id} className="game-card" onClick={() => { audio.click(); haptic(); setGame(g.id); }}>
                    <div className="glow" />
                    <div className="icon">{g.icon}</div>
                    <div className="name">{g.name}</div>
                    <div className="muted">{g.desc}</div>
                    <div className="rtp">RTP ≈ {g.rtp}%</div>
                  </button>
                ))}
              </div>
              <div className="responsible">Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+</div>
            </div>
          )}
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
          {tab === 'profile' && <Profile ctx={ctx} items={items} />}
        </motion.main>
      </AnimatePresence>

      {tab !== 'games' && <div className="responsible">Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+</div>}

      <nav className="bottomnav">
        {([['games', '🎰', 'Игры'], ['shop', '🛍', 'Магазин'], ['profile', '👤', 'Профиль'], ['quests', '🎯', 'Квесты']] as const).map(([id, icon, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => { audio.click(); haptic(); setTab(id); if (id !== 'games') setGame(null); }}>
            <span className="ic">{icon}</span>{label}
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
            <button className="btn btn-ghost" style={{ marginTop: 10 }} onClick={async () => {
              await api.post('/api/settings', { pauseHours: 24 }).catch(() => {});
              setBreakReminder(false); await refresh(); toast('Пауза на 24 часа включена');
            }}>Включить паузу на 24 часа</button>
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
