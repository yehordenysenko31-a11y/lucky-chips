/** 10.6 — quick access to games over the 3D world + NPC dialogs panel.
 * One unique game list with filters; search understands synonyms
 * (Монета/Пленко/шарики/21/сапёр…). Teleport/route act on real 3D objects. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { WORLD3D_OBJECTS, ROOMS, type WorldObject } from './world3d/layout';

export interface QuickGame { id: string; name: string; desc: string; cats: string[] }

const SYNONYMS: Record<string, string[]> = {
  plinko: ['плинко', 'пленко', 'plinko', 'шарики', 'шарик'],
  coin: ['монета', 'монетка', 'орел', 'орёл', 'решка', 'coinflip', 'coin'],
  blackjack: ['блэкджек', 'блекджек', 'блэк джек', 'blackjack', '21', 'очко'],
  mines: ['мины', 'mines', 'сапёр', 'сапер', 'кристаллы'],
  dice: ['кости', 'кубики', 'dice', 'кость'],
  roulette: ['рулетка', 'roulette'],
  poker: ['покер', 'холдем', 'техасский', 'poker'],
  slots: ['слоты', 'автомат', 'семёрки', 'семерки', '777', 'gold seven', 'gold'],
  keno: ['кено', 'кино', 'keno', 'лотерея'],
  scratch: ['скретч', 'билет', 'scratch', 'карты удачи'],
  durak: ['дурак', 'durak'],
  billiard: ['бильярд', 'пул', 'pool', 'кий'],
  hilo: ['хай лоу', 'выше ниже', 'hilo', 'hi-lo'],
  wheel: ['фортуна', 'колесо', 'wheel'],
};
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();
const roomName = (id: string) => ROOMS.find(r => r.id === id)?.name ?? id;

const FILTERS: [string, string][] = [
  ['all', 'Все'], ['fav', '★ Избранное'], ['recent', 'Недавние'],
  ['cards', 'Карточные'], ['table', 'Настольные'], ['arcade', 'Автоматы и аркады'],
  ['lottery', 'Лотереи'],
];

export function QuickAccess({ games, favorites, recent, disabled, onToggleFav, onTeleport, onRoute, onPlay, onClose }: {
  games: QuickGame[]; favorites: string[]; recent: string[]; disabled: string[];
  onToggleFav: (id: string) => void;
  onTeleport: (o: WorldObject) => void; onRoute: (o: WorldObject) => void;
  onPlay: (gameId: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const list = useMemo(() => {
    const query = norm(q);
    return games.filter(g => !disabled.includes(g.id)).filter(g => {
      if (filter === 'fav' && !favorites.includes(g.id)) return false;
      if (filter === 'recent' && !recent.includes(g.id)) return false;
      if (!['all', 'fav', 'recent'].includes(filter) && !g.cats.includes(filter)) return false;
      if (!query) return true;
      const hay = norm(`${g.name} ${g.desc} ${(SYNONYMS[g.id] ?? []).join(' ')}`);
      return query.split(/\s+/).every(w => hay.includes(w));
    }).sort((a, b) =>
      (recent.indexOf(a.id) === -1 ? 99 : recent.indexOf(a.id)) -
      (recent.indexOf(b.id) === -1 ? 99 : recent.indexOf(b.id)));
  }, [games, q, filter, favorites, recent, disabled]);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 85, background: 'rgba(6,5,12,.66)', backdropFilter: 'blur(5px)' }}
      onClick={onClose}>
      <div role="dialog" aria-label="Быстрый доступ к играм" onClick={e => e.stopPropagation()} style={{
        maxWidth: 580, margin: '6dvh auto 0', maxHeight: '86dvh', overflowY: 'auto',
        background: 'rgba(18,15,30,.97)', border: '1px solid rgba(212,175,55,.5)', borderRadius: 18,
        padding: 16, color: '#f5e7c1', width: 'calc(100vw - 24px)', boxSizing: 'border-box',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ fontSize: 19, fontWeight: 900, flex: 1 }}>⚡ Быстрый доступ</div>
          <button className="icon-btn" aria-label="Закрыть быстрый доступ" onClick={onClose}>✕</button>
        </div>
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Поиск: Монета, Пленко, 21, сапёр…"
          aria-label="Поиск игры" style={{
            width: '100%', boxSizing: 'border-box', marginTop: 10, padding: '11px 13px', borderRadius: 12,
            border: '1px solid rgba(212,175,55,.4)', background: 'rgba(255,255,255,.06)', color: 'inherit', fontSize: 15,
          }} />
        <div className="cat-row" style={{ marginTop: 10 }}>
          {FILTERS.map(([id, name]) => (
            <button key={id} className={`cat-chip ${filter === id ? 'active' : ''}`} onClick={() => setFilter(id)}>{name}</button>
          ))}
        </div>
        {list.length === 0 && <p className="muted">Ничего не нашлось. Попробуйте «монета», «плинко» или «777».</p>}
        {list.map(g => {
          const objs = WORLD3D_OBJECTS.filter(o => o.gameId === g.id);
          const first = objs[0];
          return (
            <div key={g.id} className="card" style={{ marginTop: 10, padding: '11px 13px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <b style={{ flex: 1, minWidth: 0 }}>{g.name}</b>
                {recent.includes(g.id) && <span className="muted" style={{ fontSize: 11.5 }}>недавняя</span>}
                <button aria-label={favorites.includes(g.id) ? 'Убрать из избранного' : 'В избранное'}
                  onClick={() => onToggleFav(g.id)} style={{
                    background: 'none', border: 'none', cursor: 'pointer', fontSize: 20, lineHeight: 1,
                    color: favorites.includes(g.id) ? '#ffd76a' : 'rgba(245,231,193,.45)', padding: 4,
                  }}>{favorites.includes(g.id) ? '★' : '☆'}</button>
              </div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                {g.desc}{first ? ` · ${roomName(first.room)} · столов: ${objs.length}` : ''}
              </div>
              <div style={{ display: 'flex', gap: 7, marginTop: 9, flexWrap: 'wrap' }}>
                <button className="btn btn-gold" style={{ padding: '8px 13px' }} onClick={() => onPlay(g.id)}>▶ Играть</button>
                {first && <button className="btn btn-ghost" style={{ padding: '8px 13px' }}
                  onClick={() => { onTeleport(first); onClose(); }}>✦ Переместиться</button>}
                {first && <button className="btn btn-ghost" style={{ padding: '8px 13px' }}
                  onClick={() => { onRoute(first); onClose(); }}>🧭 Маршрут</button>}
              </div>
            </div>
          );
        })}
        <p className="muted" style={{ fontSize: 12, marginTop: 12 }}>
          Перемещение бесплатное и мгновенное, игра не запускается и ставка не списывается без вашего действия.
        </p>
      </div>
    </div>
  );
}

/* ---------------- NPC dialogs (existing server system) ---------------- */
export function NpcPanel({ onAction }: { onAction: (a: any) => void }) {
  const [npcs, setNpcs] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.get('/api/world/npcs').then(r => setNpcs(r.npcs ?? [])).catch(e => setErr(e.message));
  }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  const open = async (n: any) => {
    setSel(n); setMsgs([]); setErr('');
    try {
      const r = await api.get(`/api/world/npc/history?npcId=${encodeURIComponent(n.id)}&limit=50`);
      setMsgs(r.messages ?? []);
      if (!(r.messages ?? []).length) await send(n, '');
    } catch (e: any) { setErr(e.message); }
  };
  const send = async (n: any, t: string) => {
    if (busy) return;
    setBusy(true); setErr('');
    if (t) setMsgs(m => [...m, { id: `u${Date.now()}`, role: 'user', text: t }]);
    try {
      const r = await api.post('/api/world/npc/talk', { npcId: n.id, text: t });
      setMsgs(m => [...m, { id: r.messageId ?? `n${Date.now()}`, role: 'npc', text: r.reply, actions: r.actions ?? [] }]);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  if (!sel) return (
    <div>
      <p className="muted">Персонал и гости Grand Casino. Выберите, с кем поговорить — переписка сохраняется.</p>
      {err && <p style={{ color: '#ff9a9a' }}>{err}</p>}
      {npcs.map(n => (
        <button key={n.id} className="card" onClick={() => void open(n)} style={{
          width: '100%', textAlign: 'left', marginTop: 8, cursor: 'pointer', color: 'inherit',
        }}>
          <b>{n.name}</b> <span className="muted">· {n.role} · {n.roomName}</span>
          {n.bio && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>{n.bio}</div>}
        </button>
      ))}
      {npcs.length === 0 && !err && <p className="muted">Загружаем…</p>}
    </div>
  );

  return (
    <div>
      <button className="btn btn-ghost" style={{ padding: '7px 12px' }} onClick={() => setSel(null)}>‹ Все персонажи</button>
      <h3 style={{ margin: '10px 0 2px' }}>{sel.name}</h3>
      <div className="muted" style={{ fontSize: 12.5 }}>{sel.role} · {sel.roomName}</div>
      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {msgs.map(m => (
          <div key={m.id} style={{
            alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '86%',
            background: m.role === 'user' ? 'rgba(212,175,55,.22)' : 'rgba(255,255,255,.07)',
            border: '1px solid rgba(212,175,55,.3)', borderRadius: 14, padding: '9px 12px', fontSize: 14.5,
          }}>
            {m.text}
            {(m.actions ?? []).length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {m.actions.map((a: any, i: number) => (
                  <button key={i} className="btn btn-ghost" style={{ padding: '6px 10px', fontSize: 12.5 }}
                    onClick={() => onAction(a)}>{a.label}</button>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && <div className="muted" style={{ fontSize: 13 }}>печатает…</div>}
        <div ref={endRef} />
      </div>
      {err && <p style={{ color: '#ff9a9a' }}>{err}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Сообщение…"
          aria-label="Сообщение NPC" maxLength={500}
          onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { const t = text; setText(''); void send(sel, t); } }}
          style={{
            flex: 1, minWidth: 0, padding: '11px 13px', borderRadius: 12, fontSize: 15,
            border: '1px solid rgba(212,175,55,.4)', background: 'rgba(255,255,255,.06)', color: 'inherit',
          }} />
        <button className="btn btn-gold" disabled={busy || !text.trim()}
          onClick={() => { const t = text; setText(''); void send(sel, t); }}>Отправить</button>
      </div>
    </div>
  );
}
