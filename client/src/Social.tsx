import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { LANGS, t, type Lang } from './i18n';
import Character, { DEFAULT_APPEARANCE, type Appearance, type Item } from './Character';
import CharacterEditor from './CharacterEditor';
import { PlayingCard, Chip, RouletteWheel, ROULETTE_RED } from './art';
import { GameShell, FreeChipPicker, type Ctx } from './Games';

const shortAction = (a?: string | null) => !a ? '' : a
  .replace(/Большой блайнд/g, 'ББ').replace(/Малый блайнд/g, 'МБ')
  .replace(/big blind/gi, 'ББ').replace(/small blind/gi, 'МБ');
const BOT_SLOTS: Record<number, [number, number][]> = {
  3: [[22,16],[50,12],[78,16]],
  4: [[16,26],[38,13],[62,13],[84,26]],
  5: [[11,32],[31,13],[50,10],[69,13],[89,32]],
  6: [[12,36],[23,15],[41,10],[59,10],[77,15],[88,36]],
};
const NAME_POOL = ['Артём','София','Марко','Лейла','Иван','Мия','Олег','Нина','Пьер','Агата','Леон','Клэр'];
const dedupeNames = (names: string[]) => {
  const seen = new Set<string>(); let pool = 0;
  return names.map(n => {
    const base = (n || 'Игрок').replace(/ \(бот\)/, '');
    if (!seen.has(base)) { seen.add(base); return base; }
    let repl = NAME_POOL[pool++ % NAME_POOL.length];
    while (seen.has(repl)) repl = NAME_POOL[pool++ % NAME_POOL.length];
    seen.add(repl); return repl;
  });
};

export const flagOf = (cc?: string) => cc && cc.length === 2
  ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '🌐';
const COUNTRY_NAMES: Record<string, string> = {
  RU: 'Россия', UA: 'Украина', KZ: 'Казахстан', DE: 'Германия', ES: 'Испания', FR: 'Франция', TR: 'Турция',
  PL: 'Польша', BR: 'Бразилия', GB: 'Великобритания', US: 'США', IT: 'Италия', NL: 'Нидерланды', SE: 'Швеция',
  CZ: 'Чехия', BY: 'Беларусь', UZ: 'Узбекистан', GE: 'Грузия', AM: 'Армения', AZ: 'Азербайджан', MD: 'Молдова',
  LV: 'Латвия', LT: 'Литва', EE: 'Эстония', FI: 'Финляндия', NO: 'Норвегия', DK: 'Дания', AT: 'Австрия',
  CH: 'Швейцария', BE: 'Бельгия', PT: 'Португалия', GR: 'Греция', RO: 'Румыния', BG: 'Болгария', HR: 'Хорватия',
  RS: 'Сербия', SK: 'Словакия', HU: 'Венгрия', IE: 'Ирландия', CA: 'Канада', AU: 'Австралия', JP: 'Япония',
  KR: 'Корея', CN: 'Китай', IN: 'Индия', AE: 'ОАЭ', IL: 'Израиль', EG: 'Египет', MX: 'Мексика', AR: 'Аргентина',
};
export const STATUS_DOT: Record<string, string> = {
  online: '🟢', table: '🟡', tournament: '🔵', offline: '⚪', dnd: '🔴',
};

/** Static language list (4.0): fixed order, selection never moves items,
 *  scroll position preserved, native names, checkmark + color. */
export function LanguagePicker({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div style={{ maxHeight: 320, overflowY: 'auto', borderRadius: 14, border: '1px solid rgba(212,175,55,.25)' }}>
      {LANGS.map(l => (
        <button key={l.code} onClick={() => { setLang(l.code); haptic('light'); }}
          style={{
            display: 'flex', width: '100%', alignItems: 'center', gap: 10, padding: '12px 14px',
            background: lang === l.code ? 'rgba(212,175,55,.16)' : 'transparent',
            color: lang === l.code ? '#ffe9b0' : 'inherit', border: 'none', borderBottom: '1px solid rgba(255,255,255,.06)',
            fontSize: 16, fontWeight: lang === l.code ? 900 : 600, cursor: 'pointer', textAlign: 'left',
          }}>
          <span style={{ fontSize: 20 }}>{l.flag}</span>
          <span style={{ flex: 1 }}>{l.name}</span>
          {lang === l.code && <span style={{ color: '#2ee6a8', fontWeight: 900 }}>✓</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------- Registration wizard ----------------
export function Registration({ ctx, lang, setLang, onDone }: {
  ctx: Ctx; lang: Lang; setLang: (l: Lang) => void; onDone: () => void;
}) {
  const [step, setStep] = useState(1);
  const [nickname, setNickname] = useState(ctx.me.user.nickname ?? '');
  const [country, setCountry] = useState('RU');
  const [countryQuery, setCountryQuery] = useState('');
  const [countries, setCountries] = useState<string[]>(Object.keys(COUNTRY_NAMES));
  const [appearance, setAppearance] = useState<Appearance>({ ...DEFAULT_APPEARANCE, ...(ctx.me.user.appearance ?? {}) });
  const [age, setAge] = useState(false);
  const [rules, setRules] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/api/countries').then(r => setCountries(r.countries.map((c: any) => c.code))).catch(() => {}); }, []);
  const visibleCountries = countries.filter(cc =>
    (COUNTRY_NAMES[cc] ?? cc).toLowerCase().includes(countryQuery.toLowerCase()) || cc.includes(countryQuery.toUpperCase()));

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.post('/api/register', { nickname: nickname.trim(), country, language: lang, appearance });
      audio.bigWin?.(); haptic('success');
      await ctx.refresh();
      onDone();
    } catch (e: any) { ctx.toast(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="card" style={{ marginTop: 18 }}>
      <div style={{ textAlign: 'center' }}>
        <motion.div animate={{ rotate: [0, 8, -8, 0], scale: [1, 1.06, 1] }} transition={{ repeat: Infinity, duration: 2.4 }}
          style={{ fontSize: 54 }}>🍀</motion.div>
        <h1 style={{ margin: '4px 0' }}>Lucky Chips</h1>
        <div className="muted">{t(lang, 'reg.welcomeSub')}</div>
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center', margin: '14px 0' }}>
          {[1, 2, 3, 4].map(n => (
            <span key={n} style={{
              width: 34, height: 6, borderRadius: 3,
              background: step >= n ? 'var(--gold2, #d4af37)' : 'rgba(255,255,255,.15)',
            }} />
          ))}
        </div>
      </div>

      {step === 1 && (<>
        <h3>{t(lang, 'reg.chooseLanguage')}</h3>
        <LanguagePicker lang={lang} setLang={setLang} />
        <label style={{ display: 'flex', gap: 10, marginTop: 16, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={age} onChange={e => setAge(e.target.checked)} style={{ width: 20, height: 20 }} />
          <span>{t(lang, 'reg.ageConfirm')}</span>
        </label>
        <label style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={rules} onChange={e => setRules(e.target.checked)} style={{ width: 20, height: 20 }} />
          <span>{t(lang, 'reg.acceptRules')}</span>
        </label>
        <p className="muted" style={{ lineHeight: 1.5 }}>{t(lang, 'responsible.disclaimer')}</p>
        <button className="btn btn-gold" disabled={!age || !rules} onClick={() => setStep(2)}>{t(lang, 'common.next')}</button>
      </>)}

      {step === 2 && (<>
        <h3>{t(lang, 'reg.nickname')}</h3>
        <input className="input" value={nickname} maxLength={24} onChange={e => setNickname(e.target.value)}
          placeholder={t(lang, 'reg.nicknameHint')} style={{ width: '100%', fontSize: 17, padding: 12 }} />
        <h3>{t(lang, 'reg.country')}</h3>
        <input className="input" value={countryQuery} onChange={e => setCountryQuery(e.target.value)}
          placeholder={t(lang, 'reg.searchCountry')} style={{ width: '100%', padding: 12, marginBottom: 8 }} />
        <div style={{ maxHeight: 240, overflowY: 'auto', borderRadius: 14, border: '1px solid rgba(212,175,55,.25)' }}>
          {visibleCountries.map(cc => (
            <button key={cc} onClick={() => setCountry(cc)}
              style={{
                display: 'flex', width: '100%', gap: 10, padding: '11px 14px', border: 'none', cursor: 'pointer',
                background: country === cc ? 'rgba(212,175,55,.16)' : 'transparent', color: 'inherit',
                borderBottom: '1px solid rgba(255,255,255,.06)', fontSize: 15.5, textAlign: 'left',
              }}>
              <span>{flagOf(cc)}</span><span style={{ flex: 1 }}>{COUNTRY_NAMES[cc] ?? cc}</span>
              {country === cc && <span style={{ color: '#2ee6a8', fontWeight: 900 }}>✓</span>}
            </button>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn btn-ghost" onClick={() => setStep(1)}>{t(lang, 'common.back')}</button>
          <button className="btn btn-gold" disabled={nickname.trim().length < 2} onClick={() => setStep(3)}>{t(lang, 'common.next')}</button>
        </div>
      </>)}

      {step === 3 && (<>
        <h3>{t(lang, 'reg.createCharacter')}</h3>
        <CharacterEditor value={appearance} onChange={setAppearance} />
        <div className="btn-row" style={{ marginTop: 14 }}>
          <button className="btn btn-ghost" onClick={() => setStep(2)}>{t(lang, 'common.back')}</button>
          <button className="btn btn-gold" onClick={() => setStep(4)}>{t(lang, 'common.next')}</button>
        </div>
      </>)}

      {step === 4 && (<>
        <div style={{ textAlign: 'center' }}>
          <Character appearance={appearance} size={150} variant="bust" />
          <div style={{ fontWeight: 900, fontSize: 20 }}>{flagOf(country)} {nickname}</div>
          <div className="muted">{t(lang, 'reg.yourId', { id: ctx.me.user.gameId })}</div>
          <p className="muted" style={{ lineHeight: 1.55 }}>
            {fmt(ctx.me.wallet.chips)} {t(lang, 'header.chips')} · {COUNTRY_NAMES[country] ?? country}
          </p>
        </div>
        <div className="btn-row">
          <button className="btn btn-ghost" onClick={() => setStep(3)}>{t(lang, 'common.back')}</button>
          <button className="btn btn-gold" disabled={busy} onClick={finish}>{t(lang, 'reg.finish')}</button>
        </div>
      </>)}
    </div>
  );
}

// ---------------- Chat ----------------
const QUICK_PHRASES = ['Привет!', 'Удачи!', 'Красиво сыграно 👏', 'Хаха 😂', 'Хорошая раздача', 'Я пасую', 'All-in!', 'Ещё партию?', 'Спасибо за игру', 'Пока!'];
export function ChatPanel({ ctx, scope, scopeId, botId, botIds, game, compact }: {
  ctx: Ctx; scope: 'global' | 'room' | 'dm'; scopeId: string; botId?: number; botIds?: number[]; game?: string; compact?: boolean;
}) {
  const [messages, setMessages] = useState<any[]>([]);
  const [reactions, setReactions] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState('');
  const [showReactions, setShowReactions] = useState(false);
  const [replyTo, setReplyTo] = useState<any>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);
  const typingRef = useRef('');
  const typingTimer = useRef(0);
  const clearTyping = useCallback(() => {
    typingRef.current = '';
    window.clearTimeout(typingTimer.current);
    setTyping('');
  }, []);
  useEffect(() => () => window.clearTimeout(typingTimer.current), []);

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/api/chat?scope=${scope}&scopeId=${encodeURIComponent(scopeId)}&after=${lastId.current}`);
      if (r.reactions) setReactions(r.reactions);
      if (r.messages.length) {
        // ответ бота уже пришёл — индикатор «печатает…» сразу снимаем
        if (typingRef.current && r.messages.some((m: any) => String(m.authorName).includes(typingRef.current))) clearTyping();
        lastId.current = Math.max(lastId.current, ...r.messages.map((m: any) => m.id));
        setMessages(prev => {
          const ids = new Set(prev.map(m => m.id));
          return [...prev, ...r.messages.filter((m: any) => !ids.has(m.id))].slice(-80);
        });
      }
    } catch { /* offline */ }
  }, [scope, scopeId]);

  useEffect(() => {
    lastId.current = 0; setMessages([]);
    load();
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => { boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight }); }, [messages.length, typing]);

  const send = async (value: string, kind = 'text') => {
    const v = value.trim();
    if (!v) return;
    setText(''); setShowReactions(false);
    try {
      const r = await api.post('/api/chat', { scope, scopeId, text: v, kind, botId, botIds, game, replyTo: replyTo?.id });
      setReplyTo(null);
      if (r.botMessage) {
        // Сначала «печатает…», потом ответ: раньше load() показывал ответ
        // сразу, а индикатор висел уже после него.
        const name = String(r.botMessage.authorName).replace(/ · BOT$/, '');
        typingRef.current = name;
        setTyping(name);
        window.clearTimeout(typingTimer.current);
        typingTimer.current = window.setTimeout(async () => { clearTyping(); await load(); }, 900 + Math.random() * 1200);
        // страховочный таймаут: индикатор не висит дольше 4 секунд
        window.setTimeout(clearTyping, 4000);
      } else {
        await load();
      }
    } catch (e: any) { clearTyping(); ctx.toast(e.message); }
  };

  return (
    <div className="card" style={{ marginTop: 12, padding: 12 }}>
      <div ref={boxRef} style={{ maxHeight: compact ? 220 : 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {messages.length === 0 && <div className="muted" style={{ textAlign: 'center', padding: 12 }}>Сообщений пока нет — напишите первым.</div>}
        {messages.map(m => {
          const mine = m.authorName === ctx.me.user.nickname;
          const isBot = m.authorId < 0 || String(m.authorName).includes('BOT');
          return (
            <div key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '85%' }}
              onDoubleClick={() => setReplyTo(m)}>
              <div className="muted" style={{ fontSize: 11, textAlign: mine ? 'right' : 'left' }}>
                {String(m.authorName).replace(/ · BOT$/, '')}{isBot && <span style={{ color: '#f0b429', fontWeight: 900 }}> · BOT</span>}
                {' · '}{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
              <div style={{
                padding: m.kind === 'reaction' ? '2px 6px' : '8px 12px', borderRadius: 14,
                fontSize: m.kind === 'reaction' ? 34 : 14.5, lineHeight: 1.4,
                background: m.kind === 'reaction' ? 'transparent' : mine ? 'rgba(46,230,168,.18)' : 'rgba(255,255,255,.07)',
                border: m.kind === 'reaction' ? 'none' : '1px solid rgba(255,255,255,.08)',
              }}>{m.text}</div>
            </div>
          );
        })}
        {typing && <div className="muted" style={{ fontSize: 12.5 }}>{typing} печатает…</div>}
      </div>
      {replyTo && (
        <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          Ответ на: «{String(replyTo.text).slice(0, 40)}» <button className="quick-btn" onClick={() => setReplyTo(null)}>×</button>
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', marginTop: 10, paddingBottom: 2 }}>
        {QUICK_PHRASES.map(p => (
          <button key={p} className="quick-btn" style={{ whiteSpace: 'nowrap' }} onClick={() => send(p)}>{p}</button>
        ))}
      </div>
      {showReactions && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8,1fr)', gap: 4, marginTop: 8 }}>
          {reactions.map(r => (
            <button key={r} className="quick-btn" style={{ fontSize: 20, padding: 6 }} onClick={() => send(r, 'reaction')}>{r}</button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button className="btn btn-ghost" style={{ width: 48, padding: 0 }} onClick={() => setShowReactions(s => !s)}>😀</button>
        <input className="input" value={text} maxLength={500} placeholder="Сообщение…"
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') send(text); }}
          style={{ flex: 1, padding: 12, fontSize: 15 }} />
        <button className="btn btn-gold" style={{ width: 76 }} onClick={() => send(text)}>➤</button>
      </div>
    </div>
  );
}

// ---------------- Friends ----------------
export function FriendsScreen({ ctx, items, onInviteRoom }: { ctx: Ctx; items: Item[]; onInviteRoom?: (friend: any) => void }) {
  const [data, setData] = useState<any>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<any[]>([]);
  const [dmWith, setDmWith] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const load = useCallback(async () => { try { setData(await api.get('/api/friends')); } catch { /* noop */ } }, []);
  useEffect(() => { load(); const t2 = window.setInterval(load, 8000); return () => window.clearInterval(t2); }, [load]);

  const search = async () => {
    try { const r = await api.get(`/api/users/search?q=${encodeURIComponent(query.trim())}`); setFound(r.users); }
    catch (e: any) { ctx.toast(e.message); }
  };
  const act = async (path: string, payload: any) => {
    try { await api.post(path, payload); await load(); if (query) await search(); }
    catch (e: any) { ctx.toast(e.message); }
  };
  const row = (u: any, actions: React.ReactNode) => (
    <div key={u.id} className="lb-row" style={{ alignItems: 'center' }}>
      <button style={{ display: 'flex', gap: 10, alignItems: 'center', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', textAlign: 'left', flex: 1, minWidth: 0 }}
        onClick={async () => { try { setProfile((await api.get(`/api/profile/${u.gameId}`)).profile); } catch { /* noop */ } }}>
        <Character appearance={u.appearance} equipped={u.equipped} items={items} size={36} variant="avatar" />
        <span style={{ minWidth: 0 }}>
          <b>{STATUS_DOT[u.status] ?? '⚪'} {flagOf(u.country)} {u.nickname}</b>
          <div className="muted" style={{ fontSize: 12 }}>ID {u.gameId} · уровень {u.level}{u.title ? ` · ${u.title}` : ''}</div>
        </span>
      </button>
      <span style={{ display: 'flex', gap: 6 }}>{actions}</span>
    </div>
  );

  return (
    <div>
      <div className="card" style={{ marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>Найти игрока</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" value={query} placeholder="Игровой ID или никнейм" style={{ flex: 1, padding: 12 }}
            onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') search(); }} />
          <button className="btn btn-gold" style={{ width: 96 }} onClick={search}>Найти</button>
        </div>
        {found.map(u => row(u, u.relation === 'friends'
          ? <span className="muted">Друзья ✓</span>
          : u.relation === 'outgoing' ? <span className="muted">Заявка отправлена</span>
          : <button className="btn btn-emerald" style={{ padding: '8px 12px' }} onClick={() => act('/api/friends/request', { userId: u.id })}>+ Друг</button>))}
      </div>

      {data?.incoming?.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Заявки в друзья</h3>
          {data.incoming.map((u: any) => row(u, <>
            <button className="btn btn-emerald" style={{ padding: '8px 12px' }} onClick={() => act('/api/friends/respond', { userId: u.id, accept: true })}>Принять</button>
            <button className="btn btn-ghost" style={{ padding: '8px 12px' }} onClick={() => act('/api/friends/respond', { userId: u.id, accept: false })}>✕</button>
          </>))}
        </div>
      )}

      <div className="card" style={{ marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>Друзья {data ? `(${data.friends.length})` : ''}</h3>
        {data && data.friends.length === 0 && <div className="muted">Пока пусто. Найдите игрока по ID выше — ваш ID: <b>{ctx.me.user.gameId}</b></div>}
        {data?.friends.map((u: any) => row(u, <>
          <button className="btn btn-ghost" style={{ padding: '8px 10px' }} title="Сообщение" onClick={() => setDmWith(dmWith?.id === u.id ? null : u)}>💬</button>
          {onInviteRoom && <button className="btn btn-ghost" style={{ padding: '8px 10px' }} title="Пригласить за стол" onClick={() => onInviteRoom(u)}>🎰</button>}
          <button className="btn btn-ghost" style={{ padding: '8px 10px' }} title="Удалить" onClick={() => act('/api/friends/remove', { userId: u.id })}>✕</button>
          <button className="btn btn-ghost" style={{ padding: '8px 10px' }} title="Заблокировать" onClick={() => act('/api/friends/block', { userId: u.id })}>🚫</button>
        </>))}
        {data?.blocked?.length > 0 && <>
          <h4>Заблокированные</h4>
          {data.blocked.map((u: any) => row(u,
            <button className="btn btn-ghost" style={{ padding: '8px 12px' }} onClick={() => act('/api/friends/block', { userId: u.id, block: false })}>Разблокировать</button>))}
        </>}
      </div>

      {dmWith && (
        <div>
          <div className="section-title">💬 {dmWith.nickname}</div>
          <ChatPanel ctx={ctx} scope="dm" scopeId={String(dmWith.id)} compact />
        </div>
      )}

      <AnimatePresence>
        {profile && (
          <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setProfile(null)}>
            <motion.div className="modal" initial={{ y: 30 }} animate={{ y: 0 }} onClick={e => e.stopPropagation()}>
              <Character appearance={profile.appearance} equipped={profile.equipped} items={items} size={130} variant="bust" />
              <h2 style={{ margin: '6px 0' }}>{flagOf(profile.country)} {profile.nickname}{profile.isBot ? ' · BOT' : ''}</h2>
              <div className="muted">ID {profile.gameId} · уровень {profile.level}{profile.title ? ` · ${profile.title}` : ''}</div>
              {profile.rounds !== undefined && <div className="muted">Раундов: {fmt(profile.rounds)} · побед: {fmt(profile.wins)} · достижений: {profile.achievements}</div>}
              {profile.maxMultiplier > 0 && <div className="muted">Рекордный множитель: ×{profile.maxMultiplier}</div>}
              <button className="btn btn-gold" style={{ marginTop: 14 }} onClick={() => setProfile(null)}>Закрыть</button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------- Rooms / online ----------------
export function RoomsLobby({ ctx, game, onEnter }: { ctx: Ctx; game: string; onEnter: (room: any) => void }) {
  const [rooms, setRooms] = useState<any[]>([]);
  const [online, setOnline] = useState<any>(null);
  const [name, setName] = useState('Мой стол');
  const [isPrivate, setIsPrivate] = useState(false);
  const [password, setPassword] = useState('');
  const [botCount, setBotCount] = useState(3);
  const [code, setCode] = useState('');
  const load = useCallback(async () => {
    try {
      const [r, o] = await Promise.all([api.get(`/api/rooms?game=${game}`), api.get('/api/online')]);
      setRooms(r.rooms); setOnline(o);
    } catch { /* noop */ }
  }, [game]);
  useEffect(() => { load(); const t2 = window.setInterval(load, 6000); return () => window.clearInterval(t2); }, [load]);

  const create = async () => {
    try {
      const r = await api.post('/api/rooms', { name, game, isPrivate, password: password || undefined, botCount, maxPlayers: 7, hall: ctx.me.settings.hall });
      onEnter(r.room);
    } catch (e: any) { ctx.toast(e.message); }
  };
  const join = async (roomId: any) => {
    try { const r = await api.post('/api/rooms/join', { roomId, password: password || undefined }); onEnter(r.room); }
    catch (e: any) { ctx.toast(e.message); }
  };

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>🌐 Онлайн {online ? `· сейчас в сети: ${online.online}` : ''}</h3>
      {rooms.length === 0 && <div className="muted">Открытых столов пока нет — создайте свой и пригласите друзей.</div>}
      {rooms.map(r => (
        <div key={r.id} className="lb-row" style={{ alignItems: 'center' }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <b>{r.name}</b> <span className="muted">· {game === 'roulette'
              ? 'рулетка без ограничений стола'
              : `${r.hall} · ставок ${r.minBet}–${fmt(r.maxBet)}`}</span>
            <div className="muted" style={{ fontSize: 12 }}>
              Игроков: {r.members.length}{r.bots.length ? ` + ${r.bots.length} ботов` : ''} · свободно мест: {r.freeSeats}
            </div>
          </span>
          <button className="btn btn-emerald" style={{ padding: '9px 14px' }} onClick={() => join(r.id)}>Сесть</button>
        </div>
      ))}
      {game === 'roulette' && (
        <div className="muted" style={{ marginTop: 8 }}>
          В рулетке ограничений стола нет: любая фишка от 1, максимум — только баланс игрока.
        </div>
      )}
      <h4 style={{ marginBottom: 6 }}>Создать комнату</h4>
      <input className="input" value={name} maxLength={40} onChange={e => setName(e.target.value)} style={{ width: '100%', padding: 11 }} />
      <div className="cat-row" style={{ marginTop: 8 }}>
        {[0, 2, 3, 4, 5].map(n => (
          <button key={n} className={`cat-chip ${botCount === n ? 'active' : ''}`} onClick={() => setBotCount(n)}>{n} ботов</button>
        ))}
        <button className={`cat-chip ${isPrivate ? 'active' : ''}`} onClick={() => setIsPrivate(v => !v)}>
          {isPrivate ? '🔒 Приватная' : '🌐 Публичная'}
        </button>
      </div>
      {isPrivate && (
        <input className="input" value={password} placeholder="Пароль (необязательно)" onChange={e => setPassword(e.target.value)}
          style={{ width: '100%', padding: 11, marginTop: 8 }} />
      )}
      <button className="btn btn-gold" style={{ marginTop: 10 }} onClick={create}>Создать стол</button>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <input className="input" value={code} placeholder="Код комнаты" style={{ flex: 1, padding: 11, textTransform: 'uppercase' }}
          onChange={e => setCode(e.target.value)} />
        <button className="btn btn-ghost" style={{ width: 110 }} onClick={() => join(code.trim().toUpperCase())}>По коду</button>
      </div>
    </div>
  );
}

const RANK_LABEL = (r: number) => r === 14 ? 'A' : r === 13 ? 'K' : r === 12 ? 'Q' : r === 11 ? 'J' : String(r);
const SUIT_LABEL: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };

export function OnlinePoker({ ctx, room, items, onLeave }: { ctx: Ctx; room: any; items: Item[]; onLeave: () => void }) {
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [raiseTo, setRaiseTo] = useState(0);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const roomId = room.id;
  const load = useCallback(async () => {
    try { setState(await api.get(`/api/rooms/state?roomId=${roomId}`)); } catch { /* noop */ }
  }, [roomId]);
  useEffect(() => { load(); const t2 = window.setInterval(load, 1800); return () => window.clearInterval(t2); }, [load]);
  const table = state?.table;
  const legal = table?.legalActions;
  useEffect(() => { if (legal?.minRaiseTo) setRaiseTo(legal.minRaiseTo); }, [legal?.minRaiseTo]);

  const callRef = useRef(false);
  const call = async (path: string, payload: any) => {
    if (callRef.current) return;
    callRef.current = true;
    setBusy(true);
    try { setState(await api.post(path, payload)); await ctx.refresh(); }
    catch (e: any) { ctx.toast(e.message); }
    finally { callRef.current = false; setBusy(false); }
  };
  const leave = async () => {
    try { await api.post('/api/rooms/leave', { roomId }); } catch { /* noop */ }
    await ctx.refresh(); onLeave();
  };
  const seatPos = (i: number, total: number) => {
    if (i === state?.yourSeat) return { left: '50%', top: '97%' };
    const others = total - 1;
    const idx = i < (state?.yourSeat ?? 0) ? i : i - 1;
    const slot = (BOT_SLOTS[others] ?? BOT_SLOTS[5])[idx] ?? [50, 14];
    return { left: `${slot[0]}%`, top: `${slot[1]}%` };
  };

  const handOver = table && (table.street === 'finished' || table.street === 'showdown');
  const isHost = state?.room?.hostId === ctx.me.user.id;

  return (
    <div>
      <div className="card" style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ flex: 1 }}>{room.name} · код {room.code}</b>
        <button className="btn btn-ghost" style={{ padding: '8px 12px' }}
          onClick={() => { navigator.clipboard?.writeText(room.inviteLink).catch(() => {}); ctx.toast('Ссылка-приглашение скопирована'); }}>
          🔗 Пригласить
        </button>
        <button className="btn btn-red" style={{ padding: '8px 12px' }} onClick={() => table && !handOver ? setConfirmLeave(true) : leave()}>
          Покинуть стол
        </button>
      </div>

      {!table && (
        <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
          <div className="muted">За столом: {state?.room?.members?.map((m: any) => m.nickname).join(', ')}
            {state?.room?.bots?.length ? ` + боты: ${state.room.bots.map((b: any) => b.name).join(', ')}` : ''}</div>
          {isHost
            ? <button className="btn btn-gold" disabled={busy} style={{ marginTop: 12 }}
                onClick={() => call('/api/rooms/poker/start', { roomId, smallBlind: 10, buyIn: 1000 })}>
                Начать игру · бай-ин 1 000
              </button>
            : <div className="muted" style={{ marginTop: 10 }}>Ждём, пока хозяин комнаты начнёт игру…</div>}
        </div>
      )}

      {table && (
        <>
          <div className="poker-table" style={{ aspectRatio: '1 / 1.18' }}>
            <div className="pot-label" data-poker-pot style={{ top: '50%', zIndex: 6, pointerEvents: 'none', background: 'rgba(0,0,0,.55)', border: '1px solid rgba(212,175,55,.45)', borderRadius: 99, padding: '3px 14px', fontSize: 15 }}>Банк: {fmt(table.pot)}{table.currentBet > 0 ? ` · ставка ${fmt(table.currentBet)}` : ''}</div>
            <div className="board-cards" style={{ top: '67%' }}>
              {[0, 1, 2, 3, 4].map(i => {
                const c = table.board[i];
                return c
                  ? <PlayingCard key={i} rank={RANK_LABEL(c.rank)} suit={SUIT_LABEL[c.suit]} width={46} />
                  : <div key={i} style={{ width: 46, height: 64, borderRadius: 8, border: '1.5px dashed rgba(255,215,106,.35)', background: 'rgba(0,0,0,.18)' }} />;
              })}
            </div>
            {table.players.map((p: any, i: number) => {
              const pos = seatPos(i, table.players.length);
              const seat = state.seats?.[i];
              return (
                <div key={i} data-poker-seat className={`poker-seat ${p.isCurrent ? 'turn' : ''} ${p.folded ? 'folded' : ''}`}
                  style={{ left: pos.left, top: pos.top, width: 58 }}>
                  <div style={{ display: 'flex', justifyContent: 'center', minHeight: 22, height: 22 }}>
                    {p.holeCards && i !== state.yourSeat && p.holeCards.map((c: any, ci: number) => (
                      <div key={ci} style={{ marginLeft: ci ? -12 : 0 }}><PlayingCard rank={RANK_LABEL(c.rank)} suit={SUIT_LABEL[c.suit]} width={26} /></div>
                    ))}
                    {!p.holeCards && !p.folded && i !== state.yourSeat && (
                      <><PlayingCard faceDown width={26} /><div style={{ marginLeft: -12 }}><PlayingCard faceDown width={26} /></div></>
                    )}
                  </div>
                  {seat?.bot
                    ? <Character appearance={seat.bot.appearance} size={36} variant="avatar" bare />
                    : <Character appearance={i === state.yourSeat ? ctx.me.user.appearance : undefined}
                        equipped={i === state.yourSeat ? ctx.me.equipped : undefined} items={items} size={36} variant="avatar" bare />}
                  <div className="pname">{dedupeNames(table.players.map((x: any) => x.name))[i]}{p.isDealer ? ' · D' : ''}</div>
                  <div className="pstack">{fmt(p.stack)}{p.allIn ? ' · ALL-IN' : ''}</div>
                  {p.betThisRound > 0 && <div style={{ display: 'flex', justifyContent: 'center', gap: 4, alignItems: 'center' }}>
                    <Chip value={p.betThisRound} size={20} /><span style={{ fontSize: 11, fontWeight: 900, color: '#ffe9b0' }}>{fmt(p.betThisRound)}</span>
                  </div>}
                  {p.lastAction && <div className="pact" data-poker-action style={{ maxWidth: 58, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortAction(p.lastAction)}</div>}
                </div>
              );
            })}
          </div>
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
              {(table.players[state.yourSeat]?.holeCards ?? []).map((c: any, i: number) => (
                <PlayingCard key={i} rank={RANK_LABEL(c.rank)} suit={SUIT_LABEL[c.suit]} width={66} />
              ))}
            </div>
            <div className="muted">Ваш стек: {fmt(table.players[state.yourSeat]?.stack ?? 0)} · раздача №{table.handNumber}</div>
          </div>
          {handOver && (
            <div className="card" style={{ marginTop: 12, textAlign: 'center' }}>
              <b>{(table.players[state.yourSeat]?.wonLastHand ?? 0) > 0
                ? `🎉 Вы забрали ${fmt(table.players[state.yourSeat].wonLastHand)}` : 'Раздача завершена'}</b>
              <div className="btn-row" style={{ marginTop: 10 }}>
                <button className="btn btn-gold" disabled={busy} onClick={() => call('/api/rooms/poker/next', { roomId })}>Следующая раздача</button>
                <button className="btn btn-ghost" disabled={busy} onClick={leave}>Покинуть стол</button>
              </div>
            </div>
          )}
          {!handOver && legal && table.currentPlayer === state.yourSeat && (
            <div className="card" style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 900, marginBottom: 8 }}>Ваш ход</div>
              <div className="btn-row">
                <button className="btn btn-red" disabled={busy} onClick={() => call('/api/rooms/poker/action', { roomId, action: { type: 'fold' } })}>Fold</button>
                {legal.check
                  ? <button className="btn btn-emerald" disabled={busy} onClick={() => call('/api/rooms/poker/action', { roomId, action: { type: 'check' } })}>Check</button>
                  : <button className="btn btn-emerald" disabled={busy} onClick={() => call('/api/rooms/poker/action', { roomId, action: { type: 'call' } })}>Call {fmt(legal.call)}</button>}
                <button className="btn btn-ghost" disabled={busy} onClick={() => call('/api/rooms/poker/action', { roomId, action: { type: 'allin' } })}>All-in</button>
              </div>
              {legal.minRaiseTo && legal.maxRaiseTo > legal.minRaiseTo && (
                <>
                  <div className="setting-row" style={{ marginTop: 6 }}>
                    <label>Raise до: {fmt(raiseTo)}</label>
                    <input type="range" min={legal.minRaiseTo} max={legal.maxRaiseTo} step={table.smallBlind}
                      value={raiseTo} style={{ flex: 1.5 }} onChange={e => setRaiseTo(Number(e.target.value))} />
                  </div>
                  <button className="btn btn-gold" disabled={busy}
                    onClick={() => call('/api/rooms/poker/action', { roomId, action: { type: table.currentBet > 0 ? 'raise' : 'bet', amount: raiseTo } })}>
                    Raise до {fmt(raiseTo)}
                  </button>
                </>
              )}
            </div>
          )}
          {!handOver && table.currentPlayer !== state.yourSeat && (
            <div className="muted" style={{ textAlign: 'center', marginTop: 10 }}>
              Ход: {table.players[table.currentPlayer]?.name}…
            </div>
          )}
        </>
      )}
      <ChatPanel ctx={ctx} scope="room" scopeId={String(roomId)} game="poker" compact />
      {confirmLeave && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2>Покинуть стол?</h2>
            <p className="muted">Вы действительно хотите покинуть стол? Текущая рука будет сброшена. Фишки, уже внесённые в банк, останутся в раздаче.</p>
            <div className="btn-row">
              <button className="btn btn-red" onClick={leave}>Покинуть стол</button>
              <button className="btn btn-ghost" onClick={() => setConfirmLeave(false)}>Остаться</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function OnlineRoulette({ ctx, room, onLeave }: { ctx: Ctx; room: any; onLeave: () => void }) {
  const [state, setState] = useState<any>(null);
  const [chip, setChip] = useState(50);
  const [bets, setBets] = useState<any[]>([]);
  const [now, setNow] = useState(Date.now());
  const load = useCallback(async () => {
    try { setState(await api.get(`/api/rooms/state?roomId=${room.id}`)); } catch { /* noop */ }
  }, [room.id]);
  useEffect(() => {
    load();
    const t2 = window.setInterval(load, 2000);
    const t3 = window.setInterval(() => setNow(Date.now()), 500);
    return () => { window.clearInterval(t2); window.clearInterval(t3); };
  }, [load]);
  const r = state?.roulette;
  const [placing, setPlacing] = useState(false);
  const placeRef = useRef(false);
  const place = async () => {
    if (!bets.length || placeRef.current) return;
    const total = bets.reduce((a, b) => a + b.amount, 0);
    if (total > (ctx.me.wallet.chips ?? 0)) {
      ctx.toast(`Ставка ${fmt(total)} больше баланса ${fmt(ctx.me.wallet.chips ?? 0)} — уменьшите фишки`);
      return;
    }
    placeRef.current = true; setPlacing(true);
    try {
      await api.post('/api/rooms/roulette/bet', { roomId: room.id, bets });
      setBets([]); await load(); await ctx.refresh();
      audio.chip();
    } catch (e: any) { ctx.toast(e.message); }
    finally { placeRef.current = false; setPlacing(false); }
  };
  const addBet = (bet: any) => {
    if (chip < 1) { ctx.toast('Введите сумму фишки от 1'); return; }
    setBets(prev => {
      const key = `${bet.type}:${bet.value ?? ''}`;
      const found = prev.find(b => `${b.type}:${b.value ?? ''}` === key);
      if (found) return prev.map(b => (`${b.type}:${b.value ?? ''}` === key ? { ...b, amount: b.amount + chip } : b));
      return [...prev, { ...bet, amount: chip }];
    });
    audio.chipSoft?.();
  };
  return (
    <div>
      <div className="card" style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
        <b style={{ flex: 1 }}>{room.name} · код {room.code}</b>
        <button className="btn btn-red" style={{ padding: '8px 12px' }}
          onClick={async () => { await api.post('/api/rooms/leave', { roomId: room.id }).catch(() => {}); onLeave(); }}>
          Покинуть стол
        </button>
      </div>
      <div style={{ textAlign: 'center', marginTop: 10 }}>
        <RouletteWheel size={230} rotation={r?.result !== null && r?.result !== undefined ? 720 : now / 60}
          ballAngle={r?.result !== null && r?.result !== undefined ? 0 : -now / 40} ballRadius01={0.72}
          highlightNumber={r?.result ?? undefined} />
        <div style={{ fontWeight: 900, fontSize: 18, minHeight: 26 }}>
          {r?.phase === 'result' && r.result !== null
            ? `Выпало: ${r.result} ${r.result === 0 ? '🟢' : ROULETTE_RED.has(r.result) ? '🔴' : '⚫'}`
            : r?.spinAt ? `Вращение через ${Math.max(0, Math.ceil((r.spinAt - now) / 1000))} с`
            : 'Сделайте ставки — колесо закрутится через 30 секунд после первой ставки'}
        </div>
        <div className="muted">За столом: {state?.room?.members?.map((m: any) => m.nickname).join(', ') || '—'}</div>
        {r?.history?.length > 0 && <div style={{ marginTop: 6 }}>
          {r.history.slice(0, 14).map((n: number, i: number) => (
            <span key={i} className={`hist-chip ${n === 0 ? 'green' : ROULETTE_RED.has(n) ? 'red' : 'black'}`}>{n}</span>
          ))}
        </div>}
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <FreeChipPicker chip={chip} setChip={setChip} balance={ctx.me.wallet.chips} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 5, marginTop: 10 }}>
          {Array.from({ length: 37 }, (_, n) => (
            <button key={n} className="quick-btn" onClick={() => addBet({ type: 'straight', value: n })}
              style={{
                padding: '9px 0', fontWeight: 900, color: '#fff',
                background: n === 0 ? '#0e7a3d' : ROULETTE_RED.has(n) ? '#a31621' : '#1c1c26',
              }}>{n}</button>
          ))}
        </div>
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button className="btn btn-red" onClick={() => addBet({ type: 'red' })}>Красное</button>
          <button className="btn btn-ghost" onClick={() => addBet({ type: 'black' })}>Чёрное</button>
          <button className="btn btn-ghost" onClick={() => addBet({ type: 'even' })}>Чёт</button>
          <button className="btn btn-ghost" onClick={() => addBet({ type: 'odd' })}>Нечет</button>
        </div>
        <div className="muted" style={{ marginTop: 10 }}>
          Ваши ставки: {bets.length ? bets.map(b => `${b.type}${b.value !== undefined ? ' ' + b.value : ''} · ${b.amount}`).join(', ') : 'нет'}
          {r?.yourBets?.length ? ` · уже на столе: ${r.yourBets.reduce((a: number, b: any) => a + b.amount, 0)}` : ''}
        </div>
        <div className="btn-row" style={{ marginTop: 10 }}>
          <button className="btn btn-gold" disabled={!bets.length || placing} onClick={place}>
            Поставить {fmt(bets.reduce((a, b) => a + b.amount, 0))}
          </button>
          <button className="btn btn-ghost" disabled={!bets.length}
            onClick={() => setBets(prev => prev.slice(0, -1))}>Отменить</button>
          <button className="btn btn-ghost" disabled={!bets.length} onClick={() => setBets([])}>Очистить</button>
        </div>
      </div>
      <ChatPanel ctx={ctx} scope="room" scopeId={String(room.id)} game="roulette" compact />
    </div>
  );
}

// ---------------- Tournaments / leaderboards / feed ----------------
export function TournamentsScreen({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [now, setNow] = useState(Date.now());
  const load = useCallback(async () => {
    try {
      const r = await api.get('/api/tournaments');
      setList(r.tournaments ?? []);
      if (Array.isArray(r.history)) setHistory(r.history);
      else api.get('/api/tournaments/history')
        .then(h => setHistory(h.history ?? h.tournaments ?? [])).catch(() => {});
    } catch { /* noop */ }
  }, []);
  // Турниры грузятся ТОЛЬКО при открытии вкладки «Турниры» (компонент
  // монтируется из App по activityView==='tournaments'); при уходе
  // cleanup останавливает таймеры, в скрытой вкладке поллинга нет.
  useEffect(() => {
    load();
    const t2 = window.setInterval(() => { if (!document.hidden) load(); }, 8000);
    const t3 = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(t2); window.clearInterval(t3); };
  }, [load]);
  const names: Record<string, string> = { poker: '🃏 Покерный турнир', blackjack: '🂡 Турнир по блэкджеку', roulette: '🎡 Турнир по рулетке', mixed: '🏆 Турнир по нескольким играм', private: '🔒 Приватный турнир' };
  return (
    <div>
      {list.map(tour => {
        const left = Math.max(0, tour.endsAt - now);
        const mm = Math.floor(left / 60000); const ss = Math.floor(left % 60000 / 1000);
        const table: any[] = tour.table ?? [];
        const myIdx = table.findIndex((r: any) => r.userId === ctx.me.user.id);
        const leader = table[0];
        const prizeFund = tour.prizeFund ?? tour.fund ?? (tour.entry && tour.participants ? tour.entry * tour.participants : null);
        return (
          <div key={tour.id} className="card" style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b style={{ flex: 1 }}>{tour.name ?? names[tour.kind] ?? tour.kind}{tour.code ? ` · код ${tour.code}` : ''}</b>
              <span className="muted">{left > 0 ? `⏱ ${mm}:${String(ss).padStart(2, '0')}` : 'Завершён'}</span>
            </div>
            <div className="muted">
              Вход: {fmt(tour.entry)} фишек · стартовый турнирный банк: 10 000 · участников: {tour.participants}
              {prizeFund != null ? ` · призовой фонд: ${fmt(prizeFund)} фишек` : ''}
            </div>
            <div className="muted">Призы: 🥇 50 жемчужин + титул · 🥈 25 · 🥉 15 · остальные участники 2</div>
            {tour.joined && myIdx >= 0 && (
              <div style={{ marginTop: 8, fontWeight: 900, color: '#ffe9b0' }}>
                Ваше место: {myIdx + 1} из {table.length}
                {myIdx > 0 && leader ? ` · отставание от лидера: ${fmt(leader.chips - table[myIdx].chips)}` : ' · вы лидируете'}
              </div>
            )}
            {left <= 0 && table.length >= 3 && (
              <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 14, margin: '14px 0 6px' }}>
                {[table[1], table[0], table[2]].map((r: any, i: number) => (
                  <div key={i} style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 24 }}>{['🥈', '🥇', '🥉'][i]}</div>
                    <div style={{ fontWeight: 900, fontSize: 13 }}>{r.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{fmt(r.chips)}</div>
                    <div style={{
                      height: [40, 60, 28][i], marginTop: 6, borderRadius: '8px 8px 0 0',
                      background: 'linear-gradient(180deg, rgba(212,175,55,.55), rgba(212,175,55,.12))',
                    }} />
                  </div>
                ))}
              </div>
            )}
            {tour.joined && (
              <div style={{ marginTop: 8 }}>
                {table.slice(0, 10).map((r: any, i: number) => (
                  <div key={i} className="lb-row" style={r.userId === ctx.me.user.id ? { color: '#ffe9b0', fontWeight: 900 } : {}}>
                    <span>{i + 1}. {r.name}</span><span>{fmt(r.chips)}</span>
                  </div>
                ))}
                <div className="muted" style={{ marginTop: 6 }}>
                  Играйте в {tour.game === 'mixed' ? 'любую игру' : tour.game} — турнирные фишки не переводятся на основной баланс.
                </div>
              </div>
            )}
            <div className="btn-row" style={{ marginTop: 10 }}>
              {!tour.joined && left > 0 && (
                <button className="btn btn-gold" onClick={async () => {
                  try { await api.post('/api/tournaments/join', { tournamentId: tour.id }); await load(); await ctx.refresh(); }
                  catch (e: any) { ctx.toast(e.message); }
                }}>Участвовать · {fmt(tour.entry)}</button>
              )}
              {tour.joined && left <= 0 && !tour.claimed && (
                <button className="btn btn-gold" onClick={async () => {
                  try {
                    const r = await api.post('/api/tournaments/claim', { tournamentId: tour.id });
                    ctx.toast(`Место ${r.place}: +${r.prize.pearls} жемчужин`);
                    await load(); await ctx.refresh();
                  } catch (e: any) { ctx.toast(e.message); }
                }}>Забрать приз</button>
              )}
            </div>
          </div>
        );
      })}
      <div className="card" style={{ marginTop: 12 }}>
        <h3 style={{ marginTop: 0 }}>Приватный турнир с друзьями</h3>
        <div className="btn-row">
          {['poker', 'blackjack', 'roulette', 'mixed'].map(g => (
            <button key={g} className="btn btn-ghost" onClick={async () => {
              try {
                const r = await api.post('/api/tournaments/create-private', { game: g, entry: 500 });
                ctx.toast(`Код турнира: ${r.tournament.code}`);
                await load();
              } catch (e: any) { ctx.toast(e.message); }
            }}>{g}</button>
          ))}
        </div>
      </div>
      {history.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>История турниров</h3>
          {history.map((h: any) => (
            <div key={h.id} className="lb-row">
              <span>{h.name ?? names[h.kind] ?? h.kind}</span>
              <span className="muted">
                {h.place ? `место ${h.place}` : ''}{h.prize ? ` · приз ${typeof h.prize === 'object' ? `${h.prize.pearls ?? 0} 💎` : h.prize}` : ''}
                {h.endsAt ? ` · ${new Date(h.endsAt).toLocaleDateString('ru-RU')}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function LeaderboardsScreen({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [category, setCategory] = useState('level');
  const [period, setPeriod] = useState('all');
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    api.get(`/api/leaderboards?category=${encodeURIComponent(category)}&period=${period}`)
      .then(r => setRows(r.rows)).catch(() => {});
  }, [category, period]);
  const cats: [string, string][] = [
    ['level', 'Уровень'], ['multiplier', 'Множитель'], ['achievements', 'Достижения'],
    ['tournaments', 'Турниры'], ['friends', 'Друзья'], ['country', 'Страна'],
    ['game:poker', 'Покер'], ['game:roulette', 'Рулетка'], ['game:blackjack', 'Блэкджек'],
  ];
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>🏆 Доска славы</h3>
      <div className="cat-row">
        {cats.map(([id, name]) => (
          <button key={id} className={`cat-chip ${category === id ? 'active' : ''}`} onClick={() => setCategory(id)}>{name}</button>
        ))}
      </div>
      <div className="cat-row">
        {[['today', 'Сегодня'], ['week', 'Неделя'], ['month', 'Месяц'], ['all', 'Всё время']].map(([id, name]) => (
          <button key={id} className={`cat-chip ${period === id ? 'active' : ''}`} onClick={() => setPeriod(id)}>{name}</button>
        ))}
      </div>
      {rows.length >= 3 && (
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 14, margin: '16px 0 8px' }}>
          {[rows[1], rows[0], rows[2]].map((u, i) => (
            <div key={u.id} style={{ textAlign: 'center' }}>
              <Character appearance={u.appearance} equipped={u.equipped} items={items} size={i === 1 ? 92 : 68} variant="bust" bare />
              <div style={{ fontSize: 22 }}>{['🥈', '🥇', '🥉'][i]}</div>
              <div style={{ fontWeight: 900, fontSize: 13 }}>{flagOf(u.country)} {u.nickname}</div>
              <div className="muted" style={{ fontSize: 12 }}>{fmt(u.value)}</div>
              <div style={{
                height: [44, 66, 32][i], marginTop: 6, borderRadius: '8px 8px 0 0',
                background: 'linear-gradient(180deg, rgba(212,175,55,.55), rgba(212,175,55,.12))',
              }} />
            </div>
          ))}
        </div>
      )}
      {rows.map((u, i) => (
        <div key={u.id} className="lb-row" style={u.id === ctx.me.user.id ? { color: '#ffe9b0', fontWeight: 900 } : {}}>
          <span>{i + 1}. {flagOf(u.country)} {u.nickname} <span className="muted">ID {u.gameId} · ур. {u.level}</span></span>
          <span>{fmt(u.value)}</span>
        </div>
      ))}
      {rows.length === 0 && <div className="muted">Пока нет данных за этот период.</div>}
    </div>
  );
}

export function FeedScreen({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const [events, setEvents] = useState<any[]>([]);
  const load = useCallback(async () => {
    try { setEvents((await api.get('/api/feed')).events); } catch { /* noop */ }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>📰 События друзей</h3>
      {events.length === 0 && <div className="muted">Здесь появятся уровни, рекорды и победы ваших друзей.</div>}
      {events.map(e => (
        <div key={e.id} style={{ display: 'flex', gap: 10, padding: '10px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
          <Character appearance={e.author.appearance} equipped={e.author.equipped} items={items} size={42} variant="avatar" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div>{e.text}</div>
            <div className="muted" style={{ fontSize: 12 }}>{new Date(e.at).toLocaleString()}</div>
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              {['👏', '🔥', '❤️', '🏆'].map(r => (
                <button key={r} className="quick-btn" onClick={async () => {
                  await api.post('/api/feed/react', { eventId: e.id, reaction: r }).catch(() => {});
                  await load();
                }}>{r}{e.reactions.find((x: any) => x.reaction === r)?.count ? ` ${e.reactions.find((x: any) => x.reaction === r).count}` : ''}</button>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------- Player card (визитка) ----------------
export function PlayerCard({ ctx, items }: { ctx: Ctx; items: Item[] }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [bg, setBg] = useState(0);
  const bgs = [
    'linear-gradient(150deg,#123524,#0b0b10 70%)',
    'linear-gradient(150deg,#3b0d16,#0b0b10 70%)',
    'linear-gradient(150deg,#1c2b4a,#0b0b10 70%)',
    'linear-gradient(150deg,#3a2a08,#0b0b10 70%)',
  ];
  const savePng = async () => {
    // Render a PNG card on canvas (no external libs)
    const c = document.createElement('canvas'); c.width = 900; c.height = 540;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 900, 540);
    grad.addColorStop(0, ['#123524', '#3b0d16', '#1c2b4a', '#3a2a08'][bg]);
    grad.addColorStop(1, '#0b0b10');
    g.fillStyle = grad; g.fillRect(0, 0, 900, 540);
    g.strokeStyle = '#d4af37'; g.lineWidth = 6; g.strokeRect(18, 18, 864, 504);
    g.fillStyle = '#ffe9b0'; g.font = '900 54px sans-serif';
    g.fillText(`${flagOf(ctx.me.user.country)} ${ctx.me.user.nickname}`, 60, 110);
    g.fillStyle = '#cfc7b2'; g.font = '32px sans-serif';
    g.fillText(`ID ${ctx.me.user.gameId} · Уровень ${ctx.me.user.level}${ctx.me.settings.title ? ' · ' + ctx.me.settings.title : ''}`, 60, 165);
    g.fillText(`Побед: ${fmt(ctx.me.stats.wins)} · Достижений: ${ctx.me.achievements.filter((a: any) => a.unlocked).length}`, 60, 230);
    g.fillText(`Рекордный множитель: ×${ctx.me.user.maxMultiplier}`, 60, 285);
    g.fillText(`В клубе с ${new Date(ctx.me.user.createdAt).toLocaleDateString()}`, 60, 340);
    g.fillStyle = '#d4af37'; g.font = '900 40px sans-serif';
    g.fillText('🍀 Lucky Chips', 60, 470);
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `lucky-chips-${ctx.me.user.gameId}.png`;
    a.click();
    ctx.toast('Визитка сохранена в PNG');
  };
  const share = async () => {
    const text = `🍀 ${ctx.me.user.nickname} · ID ${ctx.me.user.gameId} · уровень ${ctx.me.user.level} в Lucky Chips!`;
    const tg = (window as any).Telegram?.WebApp;
    if (tg?.openTelegramLink) tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent('https://t.me/meta_instaaa_bot')}&text=${encodeURIComponent(text)}`);
    else { await navigator.clipboard?.writeText(text).catch(() => {}); ctx.toast('Текст визитки скопирован'); }
  };
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>🪪 Визитка игрока</h3>
      <div ref={cardRef} style={{
        background: bgs[bg], border: '2px solid rgba(212,175,55,.65)', borderRadius: 18,
        padding: 16, display: 'flex', gap: 14, alignItems: 'center',
      }}>
        <Character appearance={ctx.me.user.appearance} equipped={ctx.me.equipped} items={items} size={104} variant="bust" bare />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 900, fontSize: 19 }}>{flagOf(ctx.me.user.country)} {ctx.me.user.nickname}</div>
          <div className="muted">ID {ctx.me.user.gameId} · уровень {ctx.me.user.level}{ctx.me.settings.title ? ` · ${ctx.me.settings.title}` : ''}</div>
          <div className="muted">Побед: {fmt(ctx.me.stats.wins)} · достижений: {ctx.me.achievements.filter((a: any) => a.unlocked).length}</div>
          <div className="muted">Рекордный множитель: ×{ctx.me.user.maxMultiplier}</div>
          <div className="muted">В клубе с {new Date(ctx.me.user.createdAt).toLocaleDateString()}</div>
        </div>
      </div>
      <div className="cat-row" style={{ marginTop: 10 }}>
        {['Изумруд', 'Бордо', 'Сапфир', 'Золото'].map((n, i) => (
          <button key={n} className={`cat-chip ${bg === i ? 'active' : ''}`} onClick={() => setBg(i)}>{n}</button>
        ))}
      </div>
      <div className="btn-row" style={{ marginTop: 10 }}>
        <button className="btn btn-gold" onClick={savePng}>Сохранить PNG</button>
        <button className="btn btn-ghost" onClick={share}>Поделиться в Telegram</button>
      </div>
    </div>
  );
}

export function HallsBar({ ctx }: { ctx: Ctx }) {
  const halls = ctx.config.halls ?? [];
  const current = ctx.me.settings.hall ?? 'bronze';
  const themes: Record<string, string> = {
    bronze: '🟢 Зелёное сукно · дерево', silver: '🔵 Синее сукно · серебро',
    gold: '🟤 Бордовое сукно · позолота', black: '⚫ Чёрный мрамор · золото',
  };
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3 style={{ marginTop: 0 }}>🏛 Игровой зал</h3>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {halls.map((h: any) => {
          const unlocked = ctx.me.user.level >= h.level;
          return (
            <button key={h.id} disabled={!unlocked}
              className={`cat-chip ${current === h.id ? 'active' : ''}`}
              style={{ padding: 12, textAlign: 'left', opacity: unlocked ? 1 : 0.45 }}
              onClick={async () => {
                await api.post('/api/settings', { hall: h.id }).catch(() => {});
                await ctx.refresh();
              }}>
              <b>{h.name}</b>{!unlocked ? ` 🔒 ур. ${h.level}` : ''}
              <div style={{ fontSize: 12, opacity: 0.85 }}>{themes[h.id]}</div>
              <div style={{ fontSize: 12, opacity: 0.85 }}>Ставки {fmt(h.minBet)}–{fmt(h.maxBet)}</div>
            </button>
          );
        })}
      </div>
      <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>
        Математика и RTP одинаковы во всех залах — меняется только атмосфера и лимиты.
      </div>
    </div>
  );
}
