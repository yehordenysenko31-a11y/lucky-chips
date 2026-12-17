import { useEffect, useState } from 'react';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import Character, { type Item } from './Character';
import type { Ctx } from './Games';

const CATEGORIES: [string, string][] = [
  ['all', 'Всё'], ['clothing', '👔 Одежда'], ['glasses', '🕶 Очки'], ['hat', '🎩 Шляпы'],
  ['jewelry', '💎 Украшения'], ['accessory', '🧤 Аксессуары'], ['emoji', '😀 Реакции'],
  ['avatar', '✨ Аватарки'], ['background', '🖼 Фоны и столы'], ['frame', '🖼 Рамки'], ['win_sound', '🔊 Звуки'],
];
const RARITY: Record<string, string> = { common: 'Обычный', rare: 'Редкий', epic: 'Эпический', legendary: 'Легендарный' };

export function Shop({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [cat, setCat] = useState('all');
  const [preview, setPreview] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const me = ctx.me;
  const equippedPreview = preview ? { ...me.equipped, [preview.category]: preview.id } : me.equipped;
  const shown = items.filter(i => cat === 'all' || i.category === cat);

  const buy = async (item: Item) => {
    setBusy(true);
    try {
      await api.post('/api/shop/buy', { itemId: item.id });
      audio.chip(); haptic('success'); ctx.toast(`Куплено: ${item.name}`);
      await api.post('/api/shop/equip', { itemId: item.id }).catch(() => {});
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); haptic('error'); }
    setBusy(false);
  };
  const toggleEquip = async (item: Item) => {
    const isOn = me.equipped[item.category] === item.id;
    try {
      await api.post('/api/shop/equip', isOn ? { slot: item.category } : { itemId: item.id });
      if (item.category === 'win_sound' && !isOn) { audio.winSound = item.visual.icon; audio.win(true); }
      await ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
  };

  return (
    <div>
      <h1>🛍 Магазин</h1>
      <div className="muted">Прямая покупка по видимой цене. Никаких лутбоксов и случайности.</div>
      <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
        <Character equipped={equippedPreview} items={items} />
        <div style={{ fontWeight: 800, marginTop: 10 }}>{me.user.nickname} · уровень {me.user.level}</div>
        {preview && <div className="muted">Предпросмотр: {preview.name} <button style={{ color: '#ffd700', fontWeight: 700 }} onClick={() => setPreview(null)}>сбросить</button></div>}
      </div>
      <div className="card" style={{ marginTop: 12, borderColor: 'rgba(212,175,55,.55)' }}>
        <div style={{ fontWeight: 900 }}>👑 VIP-столы на {ctx.config.vipPass.days} дней</div>
        <div className="muted">Повышенный лимит ставок до 25 000 фишек.
          {me.settings.vipUntil > Date.now() ? ` Активен до ${new Date(me.settings.vipUntil).toLocaleDateString('ru-RU')}.` : ''}</div>
        <button className="btn btn-gold" style={{ marginTop: 10 }} disabled={busy}
          onClick={async () => {
            setBusy(true);
            try { await api.post('/api/vip/buy', {}); audio.win(true); haptic('success'); ctx.toast('VIP-столы открыты!'); await ctx.refresh(); }
            catch (e: any) { ctx.toast(e.message); }
            setBusy(false);
          }}>Купить за 🪙 {fmt(ctx.config.vipPass.costChips)}</button>
      </div>
      <div className="cat-row">
        {CATEGORIES.map(([k, label]) => (
          <button key={k} className={`cat-chip ${cat === k ? 'active' : ''}`} onClick={() => setCat(k)}>{label}</button>
        ))}
      </div>
      <div className="shop-grid">
        {shown.map(item => {
          const owned = me.inventory.includes(item.id);
          const equipped = me.equipped[item.category] === item.id;
          const locked = me.user.level < item.levelReq;
          return (
            <div key={item.id} className={`shop-item ${preview?.id === item.id ? 'selected' : ''} glow-${item.rarity}`}
              onClick={() => { setPreview(item); audio.click(); }}>
              <div className="preview" style={{ background: `linear-gradient(145deg, ${item.visual.c1}33, ${item.visual.c2}22)`, border: `1px solid ${item.visual.c1}66` }}>
                {item.category === 'emoji' ? item.visual.icon :
                  { clothing: '👔', glasses: '🕶️', hat: '🎩', jewelry: '💎', accessory: '🧤', avatar: '✨', background: '🖼️', frame: '🔲', win_sound: '🔊' }[item.category] ?? '🎁'}
              </div>
              <div style={{ fontWeight: 800, fontSize: 14 }}>{item.name}</div>
              <div className={`rarity-${item.rarity}`} style={{ fontSize: 12, fontWeight: 700 }}>{RARITY[item.rarity]}</div>
              <div className="muted">{locked ? `🔒 Уровень ${item.levelReq}` : item.pricePearls ? `💎 ${item.pricePearls}` : `🪙 ${fmt(item.priceChips)}`}</div>
              {owned ? (
                <button className={`btn ${equipped ? 'btn-emerald' : 'btn-ghost'}`} style={{ padding: 9, marginTop: 8 }}
                  onClick={e => { e.stopPropagation(); toggleEquip(item); }}>{equipped ? 'Надето ✓' : 'Надеть'}</button>
              ) : (
                <button className="btn btn-gold" style={{ padding: 9, marginTop: 8 }} disabled={busy || locked}
                  onClick={e => { e.stopPropagation(); buy(item); }}>Купить</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Quests({ ctx }: { ctx: Ctx }) {
  const me = ctx.me;
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { const r = await fn(); audio.win(false); haptic('success'); ctx.toast(ok.replace('{n}', fmt(r.reward ?? r.amount ?? r.rewardChips ?? 0))); await ctx.refresh(); }
    catch (e: any) { ctx.toast(e.message); haptic('error'); }
    setBusy(false);
  };
  return (
    <div>
      <h1>🎯 Квесты и бонусы</h1>
      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ marginTop: 0 }}>🎁 Ежедневный бонус</h2>
        <div style={{ display: 'flex', gap: 6, margin: '10px 0' }}>
          {ctx.config.dailyBonus.map((v: number, i: number) => (
            <div key={i} style={{
              flex: 1, textAlign: 'center', padding: '9px 0', borderRadius: 12, fontSize: 12, fontWeight: 800,
              background: me.dailyBonus.streak > i ? 'rgba(46,230,168,.25)' : 'rgba(255,255,255,.05)',
              border: `1px solid ${me.dailyBonus.streak === i && me.dailyBonus.canClaim ? '#ffd700' : 'rgba(255,255,255,.09)'}`,
            }}>{fmt(v)}<div className="muted" style={{ fontSize: 10 }}>день {i + 1}</div></div>
          ))}
        </div>
        <div className="muted">Серия: {me.dailyBonus.streak} дн. · день 7 даёт ещё +5 💎</div>
        <button className="btn btn-gold" style={{ marginTop: 10 }} disabled={busy || !me.dailyBonus.canClaim}
          onClick={() => act(() => api.post('/api/daily-bonus/claim'), 'Бонус +{n} фишек!')}>
          {me.dailyBonus.canClaim ? `Забрать ${fmt(me.dailyBonus.nextReward)} фишек` : 'Сегодня уже получено'}
        </button>
        {me.rescue.available && (
          <button className="btn btn-emerald" style={{ marginTop: 10 }} disabled={busy}
            onClick={() => act(() => api.post('/api/rescue'), 'Помощь казино +{n} фишек')}>
            🆘 Помощь казино: +{fmt(me.rescue.amount)} фишек
          </button>
        )}
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ marginTop: 0 }}>Ежедневные квесты</h2>
        {me.quests.map((q: any) => (
          <div className="quest-row" key={q.id}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700 }}>{q.name}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                <div className="progress"><div style={{ width: `${Math.min(100, q.progress / q.target * 100)}%` }} /></div>
                <span className="muted">{fmt(q.progress)}/{fmt(q.target)}</span>
              </div>
              <div className="muted">Награда: 🪙 {fmt(q.rewardChips)}{q.rewardPearls ? ` · 💎 ${q.rewardPearls}` : ''}</div>
            </div>
            <button className="btn btn-gold" style={{ width: 'auto', padding: '10px 16px' }} disabled={busy || !q.done || q.claimed}
              onClick={() => act(() => api.post('/api/quests/claim', { questId: q.id }), 'Квест выполнен: +{n} фишек')}>
              {q.claimed ? '✓' : 'Забрать'}
            </button>
          </div>
        ))}
        <div className="muted" style={{ marginTop: 8 }}>XP начисляется за сыгранные раунды, а не за выигрыш. Уровни дают 💎 жемчужины и открывают предметы и VIP-столы.</div>
      </div>
    </div>
  );
}

export function Profile({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const me = ctx.me;
  const [nickname, setNickname] = useState('');
  const [lossLimit, setLossLimit] = useState(String(me.settings.dailyLossLimit || ''));
  const [clientSeed, setClientSeed] = useState(me.user.clientSeed);
  const [leaderboard, setLeaderboard] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [fair, setFair] = useState({ game: 'crash', serverSeed: '', clientSeed: me.user.clientSeed, nonce: '', mines: '3' });
  const [fairResult, setFairResult] = useState<any>(null);

  useEffect(() => {
    api.get('/api/leaderboard').then(setLeaderboard).catch(() => {});
    api.get('/api/history').then(r => setHistory(r.rounds)).catch(() => {});
  }, []);

  const saveSettings = async (patch: any) => {
    try { await api.post('/api/settings', patch); await ctx.refresh(); }
    catch (e: any) { ctx.toast(e.message); }
  };
  const s = me.settings;
  const xpPct = Math.min(100, (me.user.xp - me.user.xpForLevel) / Math.max(1, me.user.xpForNext - me.user.xpForLevel) * 100);

  return (
    <div>
      <h1>👤 Профиль</h1>
      <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
        <Character equipped={me.equipped} items={items} size={170} />
        <div style={{ fontWeight: 900, fontSize: 19, marginTop: 10 }}>{me.user.nickname}</div>
        <div className="muted">Уровень {me.user.level} · {fmt(me.user.xp)} XP · рекорд ×{me.user.maxMultiplier.toFixed(2)}</div>
        <div className="levelbar"><div style={{ width: `${xpPct}%` }} /></div>
        <div className="stat-grid">
          <div className="stat-box"><b>{fmt(me.stats.rounds)}</b><span>раундов</span></div>
          <div className="stat-box"><b>{fmt(me.stats.wins)}</b><span>выигрышей</span></div>
          <div className="stat-box"><b>{fmt(me.stats.biggestWin)}</b><span>лучший выигрыш</span></div>
          <div className="stat-box"><b>{fmt(me.stats.wagered)}</b><span>поставлено</span></div>
          <div className="stat-box"><b>{fmt(me.stats.returned)}</b><span>возвращено</span></div>
          <div className="stat-box"><b>{me.stats.items}</b><span>предметов</span></div>
        </div>
        <div className="betbox">
          <input placeholder="Новый ник" value={nickname} onChange={e => setNickname(e.target.value)} maxLength={24} />
          <button className="btn btn-ghost" style={{ width: 'auto' }} onClick={async () => {
            try { await api.post('/api/profile/nickname', { nickname }); ctx.toast('Ник изменён'); setNickname(''); await ctx.refresh(); }
            catch (e: any) { ctx.toast(e.message); }
          }}>Сменить · 🪙{fmt(ctx.config.nicknameChangeCost)}</button>
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ marginTop: 0 }}>🏆 Достижения</h2>
        <div className="ach-grid">
          {me.achievements.map((a: any) => (
            <div key={a.id} className={`ach ${a.unlocked ? 'unlocked' : ''}`}>
              <div style={{ fontWeight: 800 }}>{a.unlocked ? '🏅' : '🔒'} {a.name}</div>
              <div className="muted">{a.desc} · +{a.pearls} 💎</div>
            </div>
          ))}
        </div>
      </div>

      {leaderboard && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2 style={{ marginTop: 0 }}>📊 Лидерборды</h2>
          <h3>По уровню</h3>
          {leaderboard.byLevel.slice(0, 10).map((r: any, i: number) => (
            <div className="lb-row" key={i}><span>{i + 1}. {r.nickname}</span><b>ур. {r.level}</b></div>
          ))}
          <h3>По рекорду множителя</h3>
          {leaderboard.byMultiplier.slice(0, 10).map((r: any, i: number) => (
            <div className="lb-row" key={i}><span>{i + 1}. {r.nickname}</span><b>×{r.maxMultiplier}</b></div>
          ))}
          <div className="muted" style={{ marginTop: 6 }}>Лидерборд по балансу не ведётся — фишки не имеют ценности.</div>
        </div>
      )}

      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ marginTop: 0 }}>🔊 Звук</h2>
        <div className="setting-row"><label>Музыка (лаунж) · {Math.round(s.musicVolume * 100)}%</label></div>
        <input type="range" min={0} max={100} value={Math.round(s.musicVolume * 100)}
          onChange={e => { const v = Number(e.target.value) / 100; audio.setVolumes(v, s.sfxVolume, s.muted); saveSettings({ musicVolume: v }); }} />
        <div className="setting-row"><label>Эффекты · {Math.round(s.sfxVolume * 100)}%</label></div>
        <input type="range" min={0} max={100} value={Math.round(s.sfxVolume * 100)}
          onChange={e => { const v = Number(e.target.value) / 100; audio.setVolumes(s.musicVolume, v, s.muted); audio.chip(); saveSettings({ sfxVolume: v }); }} />
        <div className="setting-row"><label>Выключить весь звук</label>
          <button className={`switch ${s.muted ? 'on' : ''}`} onClick={() => { audio.setVolumes(s.musicVolume, s.sfxVolume, !s.muted); saveSettings({ muted: !s.muted }); }} /></div>
        <div className="setting-row"><label>Уведомления бота (не чаще 1 раза в день)</label>
          <button className={`switch ${s.notifications ? 'on' : ''}`} onClick={() => saveSettings({ notifications: !s.notifications })} /></div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ marginTop: 0 }}>🛡 Ответственная игра</h2>
        <div className="muted">Виртуальные фишки, не имеют денежной ценности, вывод невозможен. 18+. Игра — развлечение, а не способ заработка.</div>
        {s.pauseUntil > Date.now() ? (
          <>
            <div style={{ margin: '10px 0', fontWeight: 700 }}>⏸ Пауза до {new Date(s.pauseUntil).toLocaleString('ru-RU')}</div>
            <button className="btn btn-ghost" onClick={() => saveSettings({ pauseHours: 0 })}>Снять паузу досрочно</button>
          </>
        ) : (
          <div className="btn-row" style={{ marginTop: 10 }}>
            <button className="btn btn-ghost" onClick={() => { saveSettings({ pauseHours: 24 }); ctx.toast('Пауза на 24 часа включена'); }}>Пауза 24 ч</button>
            <button className="btn btn-ghost" onClick={() => { saveSettings({ pauseHours: 168 }); ctx.toast('Пауза на 7 дней включена'); }}>Пауза 7 дней</button>
          </div>
        )}
        <div className="setting-row"><label>Дневной лимит проигрыша (фишек, 0 = нет)</label></div>
        <div className="betbox">
          <input type="number" value={lossLimit} onChange={e => setLossLimit(e.target.value)} placeholder="например, 2000" />
          <button className="btn btn-ghost" style={{ width: 'auto' }} onClick={() => { saveSettings({ dailyLossLimit: Number(lossLimit) || 0 }); ctx.toast('Лимит сохранён'); }}>Сохранить</button>
        </div>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <h2 style={{ marginTop: 0 }}>🔐 Provably fair</h2>
        <div className="muted">Для краша и мин хеш server seed показывается до раунда, сам seed раскрывается после. Проверьте любой раунд:</div>
        <div className="betbox">
          <select value={fair.game} onChange={e => setFair({ ...fair, game: e.target.value })}>
            <option value="crash">Краш</option><option value="mines">Мины</option>
          </select>
          <input placeholder="nonce" value={fair.nonce} onChange={e => setFair({ ...fair, nonce: e.target.value })} />
          {fair.game === 'mines' && <input placeholder="мин" value={fair.mines} onChange={e => setFair({ ...fair, mines: e.target.value })} style={{ width: 70 }} />}
        </div>
        <input placeholder="server seed (раскрытый после раунда)" value={fair.serverSeed} onChange={e => setFair({ ...fair, serverSeed: e.target.value })} style={{ width: '100%', marginBottom: 8 }} />
        <input placeholder="client seed" value={fair.clientSeed} onChange={e => setFair({ ...fair, clientSeed: e.target.value })} style={{ width: '100%', marginBottom: 8 }} />
        <button className="btn btn-ghost" onClick={async () => {
          try { setFairResult(await api.post('/api/fair/verify', { ...fair, nonce: Number(fair.nonce), mines: Number(fair.mines) })); }
          catch (e: any) { ctx.toast(e.message); }
        }}>Проверить</button>
        {fairResult && <div className="fair-box" style={{ marginTop: 10 }}>
          SHA-256(seed) = {fairResult.hash}<br />
          {fairResult.crashPoint !== undefined ? `Точка краша: ×${fairResult.crashPoint}` : `Мины на ячейках: ${fairResult.minePositions.join(', ')}`}
        </div>}
        <div className="setting-row"><label>Ваш client seed</label></div>
        <div className="betbox">
          <input value={clientSeed} onChange={e => setClientSeed(e.target.value)} />
          <button className="btn btn-ghost" style={{ width: 'auto' }} onClick={() => { saveSettings({ clientSeed }); ctx.toast('Client seed обновлён'); }}>Сохранить</button>
        </div>
      </div>

      {history.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2 style={{ marginTop: 0 }}>История раундов</h2>
          {history.map((r: any) => (
            <div className="lb-row" key={r.id}>
              <span>{ctx.config.games[r.game]?.name ?? r.game}</span>
              <span className="muted">ставка {fmt(r.bet)}</span>
              <b style={{ color: r.payout > r.bet ? '#2ee6a8' : r.payout === r.bet ? '#f2ead8' : '#ff8a8e' }}>
                {r.payout > 0 ? `+${fmt(r.payout)}` : '0'} · ×{r.multiplier}
              </b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
