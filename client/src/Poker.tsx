import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { api, fmt } from './api';
import { audio } from './audio';
import { haptic } from './telegram';
import { PlayingCard, Chip } from './art';
import { GameShell, type Ctx } from './Games';
import Character from './Character';
import { ChatPanel } from './Social';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export type PokerBotSpeed = 'normal' | 'fast' | 'instant';
const BOT_SPEED_KEY = 'lc-poker-bot-speed';
export const BOT_SPEEDS: [PokerBotSpeed, string][] = [
  ['normal', 'Обычная'], ['fast', 'Быстрая'], ['instant', 'Мгновенная'],
];
function loadBotSpeed(): PokerBotSpeed {
  try {
    const v = localStorage.getItem(BOT_SPEED_KEY);
    if (v === 'fast' || v === 'instant' || v === 'normal') return v;
  } catch { /* private mode */ }
  return 'normal';
}
/** Пауза между ходами ботов; instant = 0 (только соло-стол, онлайн не трогает). */
function botDelay(speed: PokerBotSpeed): number {
  if (speed === 'instant') return 0;
  if (speed === 'fast') return 160 + Math.random() * 200;
  return 750 + Math.random() * 1200;
}

/** Короткие плашки действий: длинные «Большой блайнд» не влезают в место
 *  игрока на 360px и налезали на банк. */
export function shortAction(a?: string | null): string {
  if (!a) return '';
  return a
    .replace(/Большой блайнд/g, 'ББ').replace(/Малый блайнд/g, 'МБ')
    .replace(/big blind/gi, 'ББ').replace(/small blind/gi, 'МБ')
    .replace(/Колл/g, 'Колл').replace(/Рейз/g, 'Рейз').replace(/Чек/g, 'Чек')
    .replace(/Фолд/g, 'Фолд').replace(/Олл-ин/g, 'All-in');
}
const BOT_SLOTS: Record<number, [number, number][]> = {
  3: [[22,16],[50,12],[78,16]],
  4: [[16,26],[38,13],[62,13],[84,26]],
  5: [[11,32],[31,13],[50,10],[69,13],[89,32]],
  6: [[12,36],[23,15],[41,10],[59,10],[77,15],[88,36]],
};
const NAME_POOL = ['Артём','София','Марко','Лейла','Иван','Мия','Олег','Нина','Пьер','Агата','Леон','Клэр','Дмитрий','Ева','Хасан','Ольга'];
/** Имена за столом уникальны: дубли от сервера заменяем из пула. */
export function dedupeNames(names: string[]): string[] {
  const seen = new Set<string>(); let pool = 0;
  return names.map(n => {
    const base = (n || 'Игрок').replace(/ \(бот\)/, '');
    if (!seen.has(base)) { seen.add(base); return base; }
    let repl = NAME_POOL[pool++ % NAME_POOL.length];
    while (seen.has(repl)) repl = NAME_POOL[pool++ % NAME_POOL.length];
    seen.add(repl); return repl;
  });
}
const RANK_LABEL = (r: number) => r === 14 ? 'A' : r === 13 ? 'K' : r === 12 ? 'Q' : r === 11 ? 'J' : String(r);
const SUIT_LABEL: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const PERSONALITY: Record<string, string> = {
  cautious: 'осторожный', aggressive: 'агрессивный', pro: 'профессионал',
  novice: 'новичок', bluffer: 'любитель блефа', unpredictable: 'непредсказуемый',
};
const AVA_COLORS = ['#7a1f2b', '#0e4d33', '#1c2b4a', '#5a3a8a', '#8a5a12', '#0f5a6b', '#6b1f4d'];
const COMBOS: [string, string, [string, string][]][] = [
  ['Роял-флеш', 'Пять старших карт одной масти от десятки до туза', [['10','♠'],['J','♠'],['Q','♠'],['K','♠'],['A','♠']]],
  ['Стрит-флеш', 'Пять карт подряд одной масти', [['6','♥'],['7','♥'],['8','♥'],['9','♥'],['10','♥']]],
  ['Каре', 'Четыре карты одного ранга', [['K','♠'],['K','♥'],['K','♦'],['K','♣'],['7','♠']]],
  ['Фулл-хаус', 'Тройка и пара', [['Q','♠'],['Q','♥'],['Q','♦'],['9','♣'],['9','♠']]],
  ['Флеш', 'Пять карт одной масти', [['2','♦'],['6','♦'],['9','♦'],['J','♦'],['A','♦']]],
  ['Стрит', 'Пять карт подряд разных мастей', [['5','♣'],['6','♦'],['7','♠'],['8','♥'],['9','♣']]],
  ['Тройка (сет)', 'Три карты одного ранга', [['8','♠'],['8','♥'],['8','♦'],['K','♣'],['3','♠']]],
  ['Две пары', 'Две разные пары', [['J','♠'],['J','♥'],['4','♦'],['4','♣'],['A','♠']]],
  ['Пара', 'Две карты одного ранга', [['10','♠'],['10','♥'],['K','♦'],['7','♣'],['2','♠']]],
  ['Старшая карта', 'Ни одной комбинации — решает старшая карта', [['A','♠'],['J','♥'],['8','♦'],['5','♣'],['3','♠']]],
];

/** Rough current-hand label for the player (client-side hint only). */
function handHint(hole: any[] | null, board: any[]): string {
  if (!hole || hole.length < 2) return '';
  const cards = [...hole, ...board];
  const ranks = cards.map(c => c.rank);
  const counts = new Map<number, number>();
  ranks.forEach(r => counts.set(r, (counts.get(r) ?? 0) + 1));
  const groups = [...counts.values()].sort((a, b) => b - a);
  const suits = new Map<string, number>();
  cards.forEach(c => suits.set(c.suit, (suits.get(c.suit) ?? 0) + 1));
  const flush = [...suits.values()].some(v => v >= 5);
  const uniq = [...new Set(ranks)].sort((a, b) => a - b);
  if (uniq.includes(14)) uniq.unshift(1);
  let straight = false;
  for (let i = 0; i + 4 < uniq.length; i++) if (uniq[i + 4] - uniq[i] === 4) straight = true;
  if (straight && flush) return 'Стрит-флеш';
  if (groups[0] === 4) return 'Каре';
  if (groups[0] === 3 && groups[1] >= 2) return 'Фулл-хаус';
  if (flush) return 'Флеш';
  if (straight) return 'Стрит';
  if (groups[0] === 3) return 'Тройка';
  if (groups[0] === 2 && groups[1] === 2) return 'Две пары';
  if (groups[0] === 2) return 'Пара';
  return board.length ? 'Старшая карта' : hole[0].rank === hole[1].rank ? 'Карманная пара' : 'Старшая карта';
}

const POKER_SETUP_KEY = 'lc-poker-setup';
type PokerSetup = { botCount: number; difficulty: string; smallBlind: number; buyIn: number; tableTheme: string };
const POKER_QUICK: PokerSetup = { botCount: 5, difficulty: 'normal', smallBlind: 10, buyIn: 1000, tableTheme: 'emerald' };
function loadPokerSetup(): PokerSetup | null {
  try {
    const v = JSON.parse(localStorage.getItem(POKER_SETUP_KEY) ?? 'null');
    if (v && [3,4,5,6].includes(v.botCount) && [5,10,25,50].includes(v.smallBlind) && Number(v.buyIn) > 0) return v;
  } catch { /* ignore */ }
  return null;
}
const DIFF_RU: Record<string,string> = { easy: 'лёгкие боты', normal: 'обычные боты', hard: 'сложные боты' };
const THEME_RU: Record<string,string> = { emerald: 'Изумруд', burgundy: 'Бордо', sapphire: 'Сапфир', black: 'Black Room' };

export function Poker({ ctx }: { ctx: Ctx }) {
  const [savedSetup, setSavedSetup] = useState<PokerSetup | null>(loadPokerSetup);
  const [entryMode, setEntryMode] = useState<'quick' | 'last' | 'custom'>(() => loadPokerSetup() ? 'last' : 'quick');
  const [botCount, setBotCount] = useState(() => savedSetup?.botCount ?? 5);
  const [difficulty, setDifficulty] = useState(() => savedSetup?.difficulty ?? 'normal');
  const [smallBlind, setSmallBlind] = useState(() => savedSetup?.smallBlind ?? 10);
  const [buyIn, setBuyIn] = useState(() => savedSetup?.buyIn ?? 1000);
  const [showStats, setShowStats] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [table, setTable] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [raiseTo, setRaiseTo] = useState(0);
  const [showCombos, setShowCombos] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [botProfiles, setBotProfiles] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [tableTheme, setTableTheme] = useState(() => savedSetup?.tableTheme ?? 'emerald');
  const [message, setMessage] = useState('');
  const [botSpeed, setBotSpeedState] = useState<PokerBotSpeed>(loadBotSpeed);
  const [leaving, setLeaving] = useState(false);
  const playingSteps = useRef(false);
  const busyRef = useRef(false); // синхронная защита от двойного клика
  const botSpeedRef = useRef(botSpeed);
  const leavingRef = useRef(false); // возврат стека — ровно один раз
  const leftSessionRef = useRef<any>(null); // id уже закрытой сессии
  const stepsToken = useRef(0); // отменяет проигрывание ходов при выходе
  const setBotSpeed = (v: PokerBotSpeed) => {
    botSpeedRef.current = v; setBotSpeedState(v);
    try { localStorage.setItem(BOT_SPEED_KEY, v); } catch { /* ignore */ }
  };

  useEffect(() => {
    api.get('/api/games/poker/active').then(r => {
      if (r.session) { setSession(r.session); setTable(r.session.table); }
    }).catch(() => {});
    api.get('/api/bots?n=6').then(r => setBotProfiles(r.bots)).catch(() => {});
    api.get('/api/poker/history').then(r => setHistory(r.history)).catch(() => {});
  }, []);

  const playSteps = async (steps: any[], finalTable: any) => {
    const token = stepsToken.current;
    // Мгновенная скорость (соло): промежуточные состояния не рисуем вообще.
    if (botSpeedRef.current === 'instant') { setTable(finalTable); return; }
    playingSteps.current = true;
    for (let i = 0; i < steps.length; i++) {
      if (stepsToken.current !== token) { playingSteps.current = false; return; }
      const step = steps[i];
      setTable(step.table);
      const last = i === steps.length - 1;
      if (step.player !== 0 && !last) {
        audio.chip();
        await wait(botDelay(botSpeedRef.current)); // смена скорости — на лету
      }
      // ход игрока и последний шаг — без паузы: кнопки активны сразу
    }
    if (stepsToken.current !== token) { playingSteps.current = false; return; }
    setTable(finalTable);
    playingSteps.current = false;
  };

  const applySetup = (v: PokerSetup) => {
    setBotCount(v.botCount); setDifficulty(v.difficulty);
    setSmallBlind(v.smallBlind); setBuyIn(v.buyIn); setTableTheme(v.tableTheme);
  };
  const setupSummary = (v: PokerSetup) =>
    `${v.botCount} ботов · ${DIFF_RU[v.difficulty] ?? v.difficulty} · блайнды ${v.smallBlind}/${v.smallBlind * 2} · бай-ин ${fmt(v.buyIn)} · стол «${THEME_RU[v.tableTheme] ?? v.tableTheme}»`;

  const start = async () => {
    if (busy || busyRef.current) return;
    const setup: PokerSetup = { botCount, difficulty, smallBlind, buyIn, tableTheme };
    try { localStorage.setItem(POKER_SETUP_KEY, JSON.stringify(setup)); } catch { /* ignore */ }
    setSavedSetup(setup);
    busyRef.current = true;
    setBusy(true); setMessage('');
    try {
      const r = await api.post('/api/games/poker/start', { botCount, difficulty, smallBlind, buyIn, minBuyIn: smallBlind * 20, maxBuyIn: smallBlind * 200, botNames: botProfiles.slice(0, botCount).map((b: any) => b.name) });
      setSession(r);
      audio.shuffle();
      await playSteps(r.steps ?? [], r.table);
      busyRef.current = false; setBusy(false); // ход игрока — кнопки сразу активны
      void ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const act = async (action: any) => {
    if (!session || busy || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    audio.chip(); haptic('light');
    try {
      const r = await api.post('/api/games/poker/action', { sessionId: session.sessionId, action });
      setSession(r);
      await playSteps(r.steps ?? [], r.table);
      busyRef.current = false; setBusy(false); // ход игрока — кнопки сразу активны
      void ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const next = async () => {
    if (busy || busyRef.current || !session) return;
    busyRef.current = true;
    setBusy(true); setMessage('');
    try {
      const r = await api.post('/api/games/poker/next', { sessionId: session.sessionId });
      setSession(r);
      audio.shuffle();
      await playSteps(r.steps ?? [], r.table);
      busyRef.current = false; setBusy(false); // ход игрока — кнопки сразу активны
      void ctx.refresh();
    } catch (e: any) { ctx.toast(e.message); }
    finally { busyRef.current = false; setBusy(false); }
  };

  // Выход доступен всегда (в т.ч. пока боты «думают»): busy его не блокирует.
  // Стек возвращается ровно один раз: leavingRef + leftSessionRef режут
  // повторные клики/повторный вызов для той же сессии до запроса на сервер.
  const leave = async () => {
    if (!session || leavingRef.current || leftSessionRef.current === session.sessionId) return;
    leavingRef.current = true;
    setLeaving(true);
    stepsToken.current++; // остановить проигрывание ходов ботов
    playingSteps.current = false;
    try {
      const r = await api.post('/api/games/poker/leave', { sessionId: session.sessionId });
      leftSessionRef.current = session.sessionId;
      setMessage(`Вы покинули стол: забрали ${fmt(r.cashedOut)} фишек (бай-ин ${fmt(r.buyIn)}, итог ${r.net >= 0 ? '+' : ''}${fmt(r.net)})`);
      setSession(null); setTable(null); setConfirmLeave(false);
      audio.chipStack();
      await ctx.refresh();
    } catch (e: any) {
      if (/не найдена|not found/i.test(String(e?.message ?? ''))) {
        // Сессия уже закрыта сервером — стек уже возвращён, второй раз не платим.
        leftSessionRef.current = session.sessionId;
        setMessage('Сессия уже была закрыта — стек возвращён на кошелёк ранее.');
        setSession(null); setTable(null); setConfirmLeave(false);
        await ctx.refresh();
      } else {
        ctx.toast(e.message); // сеть/сервер: разрешить повторную попытку
      }
    } finally { leavingRef.current = false; setLeaving(false); busyRef.current = false; setBusy(false); }
  };

  const legal = table?.legalActions;
  const me = table?.players?.[0];
  const handOver = table && (table.street === 'finished' || table.street === 'showdown');
  useEffect(() => {
    if (legal?.minRaiseTo) setRaiseTo(legal.minRaiseTo);
  }, [legal?.minRaiseTo, table?.currentPlayer]);

  const seatPos = (i: number, total: number) => {
    if (i === 0) return { left: '50%', top: '97%' };
    const bots = total - 1;
    const slot = (BOT_SLOTS[bots] ?? BOT_SLOTS[5])[i - 1] ?? [50, 14];
    return { left: `${slot[0]}%`, top: `${slot[1]}%` };
  };


  return (
    <GameShell ctx={ctx} title="Покер · Texas Hold'em">
      <div className="muted" style={{ marginTop: 4 }}>
        Против ботов, без фиксированного RTP — результат зависит от ваших решений. Блайнды, side pots и split pot по настоящим правилам.
      </div>
      {message && <div className="card" style={{ marginTop: 10, borderColor: 'rgba(46,230,168,.5)' }}>{message}</div>}

      {!session && (
        <div className="card" style={{ marginTop: 12 }}>
          <h3 style={{ marginTop: 0 }}>Выберите стол</h3>
          <div className="cat-row" role="tablist" aria-label="Способ входа">
            <button className={`cat-chip ${entryMode === 'quick' ? 'active' : ''}`}
              onClick={() => { setEntryMode('quick'); applySetup(POKER_QUICK); }}>Быстрая игра</button>
            <button className={`cat-chip ${entryMode === 'last' ? 'active' : ''}`} disabled={!savedSetup}
              onClick={() => { if (savedSetup) { setEntryMode('last'); applySetup(savedSetup); } }}>Последние настройки</button>
            <button className={`cat-chip ${entryMode === 'custom' ? 'active' : ''}`}
              onClick={() => setEntryMode('custom')}>Настроить стол</button>
          </div>
          {entryMode !== 'custom' ? (
            <>
              <div className="muted" style={{ margin: '8px 0', lineHeight: 1.5 }}>
                {entryMode === 'quick' ? 'Быстрая игра: ' : 'Ваши последние настройки: '}
                {setupSummary({ botCount, difficulty, smallBlind, buyIn, tableTheme })}.
                Скорость ботов — {BOT_SPEEDS.find(([id]) => id === botSpeed)?.[1].toLowerCase()}.
              </div>
              <div className="cat-row">
                {BOT_SPEEDS.map(([id, name]) => (
                  <button key={id} className={`cat-chip ${botSpeed === id ? 'active' : ''}`} onClick={() => setBotSpeed(id)}>{name}</button>
                ))}
              </div>
            </>
          ) : (<>
          <div className="muted">Количество ботов</div>
          <div className="cat-row">
            {[3, 4, 5, 6].map(n => (
              <button key={n} className={`cat-chip ${botCount === n ? 'active' : ''}`} onClick={() => setBotCount(n)}>{n} бота</button>
            ))}
          </div>
          <div className="muted">Сложность ботов</div>
          <div className="cat-row">
            {[['easy', 'Лёгкая'], ['normal', 'Обычная'], ['hard', 'Сложная']].map(([id, name]) => (
              <button key={id} className={`cat-chip ${difficulty === id ? 'active' : ''}`} onClick={() => setDifficulty(id)}>{name}</button>
            ))}
          </div>
          <div className="muted">Скорость ботов</div>
          <div className="cat-row">
            {BOT_SPEEDS.map(([id, name]) => (
              <button key={id} className={`cat-chip ${botSpeed === id ? 'active' : ''}`} onClick={() => setBotSpeed(id)}>{name}</button>
            ))}
          </div>
          <div className="muted">Блайнды (малый / большой)</div>
          <div className="cat-row">
            {[5, 10, 25, 50].map(sb => (
              <button key={sb} className={`cat-chip ${smallBlind === sb ? 'active' : ''}`}
                onClick={() => { setSmallBlind(sb); setBuyIn(sb * 100); }}>{sb} / {sb * 2}</button>
            ))}
          </div>
          <div className="muted">Бай-ин (стек за столом, вернётся при выходе)</div>
          <div className="cat-row">
            {[smallBlind * 50, smallBlind * 100, smallBlind * 200].map(v => (
              <button key={v} className={`cat-chip ${buyIn === v ? 'active' : ''}`} onClick={() => setBuyIn(v)}>{fmt(v)}</button>
            ))}
          </div>
          <div className="muted">Оформление стола</div>
          <div className="cat-row">
            {[['emerald', 'Изумруд'], ['burgundy', 'Бордо'], ['sapphire', 'Сапфир'], ['black', 'Black Room']].map(([id, name]) => (
              <button key={id} className={`cat-chip ${tableTheme === id ? 'active' : ''}`} onClick={() => setTableTheme(id)}>{name}</button>
            ))}
          </div>
          <div className="muted" style={{ fontSize: 12.5 }}>
            Боты сядут со стеками 85–100% от вашего бай-ина. Блайнды одинаковы для всех и не зависят от стека.
          </div>
          </>)}
          <button className="btn btn-gold" disabled={busy} onClick={start} style={{ marginTop: 10, width: '100%' }}>
            Сесть за стол · бай-ин {fmt(buyIn)}
          </button>
          {history.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div className="muted" style={{ fontWeight: 800 }}>История сессий</div>
              {history.slice(0, 5).map((h: any, i: number) => (
                <div key={i} className="lb-row"><span>{h.summary}</span>
                  <span style={{ color: h.net >= 0 ? '#2ee6a8' : '#ff7a7a', fontWeight: 800 }}>{h.net >= 0 ? '+' : ''}{fmt(h.net)}</span></div>
              ))}
            </div>
          )}
        </div>
      )}

      {session && table && (
        <>
          <div className="cat-row" style={{ alignItems: 'center', marginTop: 10 }}>
            <span className="muted" style={{ fontWeight: 800 }}>Скорость ботов:</span>
            {BOT_SPEEDS.map(([id, name]) => (
              <button key={id} className={`cat-chip ${botSpeed === id ? 'active' : ''}`} onClick={() => setBotSpeed(id)}>{name}</button>
            ))}
          </div>
          {/* Компактно: стек и банк одной строкой, детали — по кнопке */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
            <span style={{ fontWeight: 900 }}>Стек {fmt(me?.stack ?? 0)}</span>
            <span className="muted">банк {fmt(table.pot ?? 0)}</span>
            <span style={{ fontWeight: 800, color: (me?.stack ?? 0) - (session.buyIn ?? buyIn) >= 0 ? '#2ee6a8' : '#ff8a8e' }}>
              итог {(me?.stack ?? 0) - (session.buyIn ?? buyIn) >= 0 ? '+' : ''}{fmt((me?.stack ?? 0) - (session.buyIn ?? buyIn))}
            </span>
            <button className="btn btn-ghost" style={{ padding: '5px 12px', fontSize: 12.5, marginLeft: 'auto' }}
              aria-expanded={showStats} onClick={() => setShowStats(v => !v)}>
              {showStats ? 'Скрыть детали' : 'Деньги подробно'}
            </button>
          </div>
          {showStats && (<>
          <div className="stat-grid" style={{ marginTop: 8 }}>
            <div className="stat-box"><b>{fmt(ctx.me.wallet?.chips ?? 0)}</b><span>кошелёк</span></div>
            <div className="stat-box"><b>{fmt(me?.stack ?? 0)}</b><span>стек за столом</span></div>
            <div className="stat-box"><b>{fmt(table.pot ?? 0)}</b><span>банк</span></div>
            <div className="stat-box"><b>{fmt(me?.totalBet ?? 0)}</b><span>мои ставки в раздаче</span></div>
            <div className="stat-box"><b>{fmt(me?.betThisRound ?? 0)}</b><span>моя ставка в раунде</span></div>
            <div className="stat-box">
              <b style={{ color: (me?.stack ?? 0) - (session.buyIn ?? buyIn) >= 0 ? '#2ee6a8' : '#ff8a8e' }}>
                {(me?.stack ?? 0) - (session.buyIn ?? buyIn) >= 0 ? '+' : ''}{fmt((me?.stack ?? 0) - (session.buyIn ?? buyIn))}
              </b><span>итог сессии (стек − бай-ин {fmt(session.buyIn ?? buyIn)})</span>
            </div>
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            Ставки в банке уже не входят в стек: при выходе посреди раздачи возвращается только стек.
          </div>
          </>)}
          <div className="poker-table" style={{ aspectRatio: '1 / 1.18', ...(tableTheme === 'burgundy' ? { filter: 'hue-rotate(-55deg) saturate(1.1)' } : tableTheme === 'sapphire' ? { filter: 'hue-rotate(65deg)' } : tableTheme === 'black' ? { filter: 'saturate(.35) brightness(.75)' } : {}) }} data-theme={tableTheme}>
            {/* Фиксированная зона банка в центре: фон-плашка, поверх мест (z 6),
                места игроков по геометрии до неё не достают. */}
            <div className="pot-label" data-poker-pot style={{
              top: '50%', zIndex: 6, pointerEvents: 'none',
              background: 'rgba(0,0,0,.55)', border: '1px solid rgba(212,175,55,.45)',
              borderRadius: 99, padding: '3px 14px', fontSize: 15,
            }}>
              Банк: {fmt(table.pot)}{table.currentBet > 0 ? ` · ставка ${fmt(table.currentBet)}` : ''}
            </div>
            <div className="board-cards" style={{ top: '67%' }}>
              {[0, 1, 2, 3, 4].map(i => {
                const c = table.board[i];
                return c ? (
                  <motion.div key={i + c.rank + c.suit} initial={{ y: -18, opacity: 0, rotateY: 90 }}
                    animate={{ y: 0, opacity: 1, rotateY: 0 }} transition={{ duration: 0.4 }}>
                    <PlayingCard rank={RANK_LABEL(c.rank)} suit={SUIT_LABEL[c.suit]} width={46} />
                  </motion.div>
                ) : (
                  <div key={i} style={{
                    width: 46, height: 64, borderRadius: 8,
                    border: '1.5px dashed rgba(255,215,106,.35)', background: 'rgba(0,0,0,.18)',
                  }} />
                );
              })}
            </div>
            {table.players.map((p: any, i: number) => {
              const pos = seatPos(i, table.players.length);
              const displayName = dedupeNames(table.players.map((x: any) => x.name))[i];
              return (
                <div key={p.id} data-poker-seat className={`poker-seat ${p.isCurrent ? 'turn' : ''} ${p.folded ? 'folded' : ''}`}
                  style={{ left: pos.left, top: pos.top, width: 76 }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: -10, minHeight: i === 0 ? 0 : 22, height: i === 0 ? 0 : 22, position: 'relative', zIndex: 1 }}>
                    {i !== 0 && p.holeCards && p.holeCards.map((c: any, ci: number) => (
                      <div key={ci} style={{ marginLeft: ci ? -12 : 0, transform: `rotate(${ci ? 7 : -7}deg)` }}>
                        <PlayingCard rank={RANK_LABEL(c.rank)} suit={SUIT_LABEL[c.suit]} width={26} />
                      </div>
                    ))}
                    {i !== 0 && !p.holeCards && !p.folded && (
                      <>
                        <div style={{ transform: 'rotate(-7deg)' }}><PlayingCard faceDown width={26} /></div>
                        <div style={{ marginLeft: -12, transform: 'rotate(7deg)' }}><PlayingCard faceDown width={26} /></div>
                      </>
                    )}
                  </div>
                  <div style={{ position: 'relative', display: 'flex', justifyContent: 'center' }}>
                    {i === 0
                      ? <Character appearance={ctx.me.user.appearance} equipped={ctx.me.equipped} size={36} variant="avatar" bare />
                      : <Character appearance={botProfiles[i - 1]?.appearance} size={36} variant="avatar" bare />}
                    {p.isDealer && <span className="dealer-btn" style={{ position: 'absolute', right: 2, bottom: 0 }}>D</span>}
                  </div>
                  <div className="pname" title={p.name} style={{ whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', wordBreak: 'break-word', lineHeight: 1.15, fontSize: 10.5 }}>{displayName}{p.isBot ? <span style={{ color: '#f0b429', fontWeight: 900 }}> · BOT</span> : null}</div>
                  <div className="pstack">{fmt(p.stack)}{p.allIn ? ' · ALL-IN' : ''}</div>
                  {p.betThisRound > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 4 }}>
                      <Chip value={p.betThisRound} size={20} />
                      <span style={{ fontSize: 11, fontWeight: 900, color: '#ffe9b0', textShadow: '0 2px 6px #000' }}>{fmt(p.betThisRound)}</span>
                    </div>
                  )}
                  {p.lastAction && <div className="pact" data-poker-action style={{ maxWidth: 76, whiteSpace: 'normal', wordBreak: 'break-word' }}>{shortAction(p.lastAction)}</div>}
                </div>
              );
            })}
          </div>

          {/* player cards */}
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
              {(me?.holeCards ?? []).map((c: any, i: number) => (
                <motion.div key={i + c.rank + c.suit} initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.15 }}>
                  <PlayingCard rank={RANK_LABEL(c.rank)} suit={SUIT_LABEL[c.suit]} width={66}
                    highlighted={handOver && (me?.wonLastHand ?? 0) > 0} dimmed={me?.folded} />
                </motion.div>
              ))}
            </div>
            <div style={{ fontWeight: 800, marginTop: 6 }}>
              {me?.folded ? 'Вы сбросили карты' : handHint(me?.holeCards, table.board)}
              {table.lastResult?.handNames?.[0] && handOver ? ` · ${table.lastResult.handNames[0]}` : ''}
            </div>
            <div className="muted">
              Ваш стек: {fmt(me?.stack ?? 0)} · раздача №{table.handNumber} · {table.street}
            </div>
          </div>

          <AnimatePresence>
            {handOver && (
              <motion.div className="card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                style={{ marginTop: 12, textAlign: 'center' }}>
                <div style={{ fontWeight: 900, fontSize: 17 }}>
                  {(me?.wonLastHand ?? 0) > 0 ? `🎉 Вы забрали ${fmt(me.wonLastHand)} фишек` : 'Раздача завершена'}
                </div>
                {table.lastResult?.handNames && Object.entries(table.lastResult.handNames).length > 0 && (
                  <div className="muted" style={{ marginTop: 6 }}>
                    {Object.entries(table.lastResult.handNames).map(([idx, name]: any) =>
                      `${table.players[Number(idx)]?.name}: ${name}`).join(' · ')}
                  </div>
                )}
                <div className="btn-row" style={{ marginTop: 12 }}>
                  <button className="btn btn-gold" disabled={busy || (me?.stack ?? 0) <= 0} onClick={next} style={{ width: '100%' }}>Следующая раздача</button>
                </div>
                {(me?.stack ?? 0) <= 0 && <div className="muted" style={{ marginTop: 8 }}>Стек закончился — докупите фишки ниже или покиньте стол.</div>}
              </motion.div>
            )}
          </AnimatePresence>

          {!handOver && legal && table.currentPlayer === 0 && (
            <div className="card" style={{ marginTop: 12 }}>
              <div style={{ fontWeight: 900, marginBottom: 8 }}>Ваш ход</div>
              <div className="btn-row">
                <button className="btn btn-red" disabled={busy} onClick={() => act({ type: 'fold' })}>Fold</button>
                {legal.check
                  ? <button className="btn btn-emerald" disabled={busy} onClick={() => act({ type: 'check' })}>Check</button>
                  : <button className="btn btn-emerald" disabled={busy} onClick={() => act({ type: 'call' })}>Call {fmt(legal.call)}</button>}
                <button className="btn btn-ghost" disabled={busy} onClick={() => act({ type: 'allin' })}>All-in</button>
              </div>
              {legal.minRaiseTo && legal.maxRaiseTo > legal.minRaiseTo && (
                <>
                  <div className="setting-row" style={{ marginTop: 6 }}>
                    <label>{table.currentBet > 0 ? 'Raise до' : 'Bet'}: {fmt(raiseTo)}</label>
                    <input type="range" min={legal.minRaiseTo} max={legal.maxRaiseTo} step={table.smallBlind}
                      value={raiseTo} style={{ flex: 1.5 }}
                      onChange={e => setRaiseTo(Number(e.target.value))} />
                  </div>
                  <div className="quick-row">
                    {[0.25, 0.5, 0.75, 1].map(f => (
                      <button key={f} className="quick-btn" disabled={busy}
                        onClick={() => setRaiseTo(Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, Math.round((table.currentBet + table.pot * f) / table.smallBlind) * table.smallBlind)))}>
                        {f === 1 ? 'Банк' : `${f * 100}% банка`}
                      </button>
                    ))}
                  </div>
                  <button className="btn btn-gold" disabled={busy} onClick={() => act({ type: table.currentBet > 0 ? 'raise' : 'bet', amount: raiseTo })}>
                    {table.currentBet > 0 ? 'Raise' : 'Bet'} до {fmt(raiseTo)}
                  </button>
                </>
              )}
            </div>
          )}
          {!handOver && table.currentPlayer !== 0 && (
            <div className="muted" style={{ textAlign: 'center', marginTop: 12 }}>
              Ход: {table.players[table.currentPlayer]?.name}…
            </div>
          )}
          {/* Единственный выход со стола (возврат стека): липкая панель
              в потоке страницы, ничего не перекрывает. */}
          <div style={{
            position: 'sticky', bottom: 'calc(12px + env(safe-area-inset-bottom))', zIndex: 30,
            marginTop: 12,
          }}>
            <button className="btn btn-red" disabled={leaving}
              style={{ width: '100%', boxShadow: '0 8px 24px rgba(0,0,0,.55)' }}
              onClick={() => handOver ? leave() : setConfirmLeave(true)}>
              {leaving ? 'Выходим и возвращаем стек…' : `Покинуть стол · забрать стек ${fmt(me?.stack ?? 0)}`}
            </button>
          </div>
          {handOver && (me?.stack ?? 0) <= 0 && (
            <button className="btn btn-gold" disabled={busy} style={{ marginTop: 10 }}
              onClick={async () => {
                if (busyRef.current || leavingRef.current) return;
                busyRef.current = true;
                setBusy(true);
                try {
                  const r = await api.post('/api/games/poker/rebuy', { sessionId: session.sessionId, amount: buyIn });
                  setSession(r); setTable(r.table); await ctx.refresh();
                } catch (e: any) { ctx.toast(e.message); }
                finally { busyRef.current = false; setBusy(false); }
              }}>
              Докупить {fmt(buyIn)} фишек
            </button>
          )}
          <button className="btn btn-ghost" style={{ width: '100%', marginTop: 12 }}
            aria-expanded={showChat} onClick={() => setShowChat(v => !v)}>
            {showChat ? 'Скрыть чат стола' : 'Чат стола'}
          </button>
          {showChat && (
            <ChatPanel ctx={ctx} scope="global" scopeId={`poker-solo-${session.sessionId}`}
              botIds={botProfiles.slice(0, botCount).map((b: any) => b.id)} game="poker" compact />
          )}
        </>
      )}

      {confirmLeave && (
        <div className="modal-backdrop">
          <div className="modal">
            <h2>Покинуть стол?</h2>
            <p className="muted">Текущая рука будет сброшена. Вернётся стек {fmt(me?.stack ?? 0)} фишек; ваши ставки в этой раздаче ({fmt(me?.totalBet ?? 0)}) останутся в банке.</p>
            <div className="btn-row">
              <button className="btn btn-red" disabled={leaving} onClick={leave}>{leaving ? 'Выходим…' : 'Покинуть стол'}</button>
              <button className="btn btn-ghost" disabled={leaving} onClick={() => setConfirmLeave(false)}>Остаться</button>
            </div>
          </div>
        </div>
      )}
      <button className="btn btn-ghost" style={{ marginTop: 14, width: '100%' }} onClick={() => setShowCombos(s => !s)}>
        {showCombos ? 'Скрыть комбинации' : 'Справочник комбинаций'}
      </button>
      {showCombos && (
        <div className="card" style={{ marginTop: 10 }}>
          {COMBOS.map(([name, desc, cards], i) => (
            <div key={name} style={{ padding: '10px 0', borderBottom: '1px solid rgba(255,255,255,.06)' }}>
              <div style={{ fontWeight: 900 }}>{i + 1}. {name}</div>
              <div style={{ display: 'flex', gap: 5, margin: '7px 0' }}>
                {cards.map(([rank, suit], ci) => <PlayingCard key={ci} rank={rank} suit={suit} width={40} />)}
              </div>
              <div className="muted">{desc}</div>
            </div>
          ))}
        </div>
      )}
    </GameShell>
  );
}
