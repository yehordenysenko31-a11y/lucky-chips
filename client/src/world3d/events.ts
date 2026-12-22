// 10.8 Living Casino — rotating live events inside the casino.
// Pure and deterministic: the current event is a function of wall-clock
// time only, so every visitor sees the same show at the same moment and
// the schedule is unit-testable (server/test/living-events.test.ts).
// Events are atmosphere only — no chips, no bonuses, no fake statistics.

import { TREE_POS, TREE_GO } from './festive';

export interface CasinoEvent {
  id: string;
  title: string;
  subtitle: string;
  roomId: string;
  roomName: string;
  /** Visual centre of the show (spotlights / sparkles). */
  x: number; z: number;
  /** Free spot the "go" button routes the player to. */
  goX: number; goZ: number;
  color: string;
  /** Lines nearby NPCs say when the event starts. */
  npcLines: string[];
}

/** One event lasts three minutes; the full cycle is 24 minutes. */
export const EVENT_DURATION_MS = 3 * 60 * 1000;

export const CASINO_EVENTS: CasinoEvent[] = [
  {
    id: 'fountain-show', title: 'Шоу фонтана', subtitle: 'Свет и вода в центральном холле',
    roomId: 'hall', roomName: 'Центральный холл', x: 0, z: 10, goX: 0, goZ: 14.8,
    color: '#5db8ff',
    npcLines: ['Шоу фонтана началось!', 'Смотрите, как играет свет…', 'Лучшее место — у фонтана.'],
  },
  {
    id: 'roulette-evening', title: 'Вечер рулетки', subtitle: 'Прожекторы над главным залом',
    roomId: 'main', roomName: 'Главный игровой зал', x: -24, z: 10, goX: -24, goZ: 10,
    color: '#ff5d73',
    npcLines: ['Вечер рулетки открыт!', 'Красное или чёрное — ваш ход.', 'Колесо уже крутится.'],
  },
  {
    id: 'slots-lights', title: 'Огни автоматов', subtitle: 'Gold Seven в свете софитов',
    roomId: 'slots', roomName: 'Зал автоматов', x: 24, z: 10, goX: 20, goZ: 10,
    color: '#c9a0ff',
    npcLines: ['Огни автоматов зажглись!', 'Gold Seven сияет сегодня.', 'Загляните в зал автоматов!'],
  },
  {
    id: 'poker-spotlight', title: 'Покер в свете софитов', subtitle: 'Главные столы покерного клуба',
    roomId: 'poker', roomName: 'Покерный клуб', x: 0, z: -7, goX: 0, goZ: -6.8,
    color: '#ffd76a',
    npcLines: ['Покерный клуб в свете софитов!', 'За столами сегодня жарко.', 'Блайнды не ждут!'],
  },
  {
    id: 'wheel-hour', title: 'Час колеса фортуны', subtitle: 'Колесо подсвечено в холле',
    roomId: 'hall', roomName: 'Центральный холл', x: -8.6, z: 5.2, goX: -5.5, goZ: 5.2,
    color: '#ffb85c',
    npcLines: ['Час колеса фортуны!', 'Колесо ждёт вашего вращения.', 'Удача любит смелых.'],
  },
  {
    id: 'lounge-live', title: 'Живой лаунж', subtitle: 'Вечерняя атмосфера у бара',
    roomId: 'bar', roomName: 'Бар и лаунж', x: 24, z: 28, goX: 24, goZ: 26.5,
    color: '#ff9d5c',
    npcLines: ['В лаунже сегодня особенно уютно.', 'Лимонад и музыка — что ещё нужно?', 'Присаживайтесь у бара.'],
  },
  {
    id: 'boutique-presentation', title: 'Презентация бутика', subtitle: 'Новая коллекция под софитами',
    roomId: 'boutique', roomName: 'Бутик', x: -24, z: 25, goX: -24, goZ: 25,
    color: '#ff8ac2',
    npcLines: ['Презентация новой коллекции!', 'Загляните в бутик, там красиво.', 'Эти наряды — произведение искусства.'],
  },
  {
    id: 'black-room-night', title: 'Ночь Black Room', subtitle: 'Золотой свет VIP-зала',
    roomId: 'vip', roomName: 'VIP-зал Black Room', x: 0, z: -23, goX: 0, goZ: -20,
    color: '#e8c766',
    npcLines: ['Ночь Black Room началась.', 'В VIP сегодня золотой свет.', 'Тишина, бархат и удача.'],
  },
];

export interface EventAt {
  event: CasinoEvent;
  next: CasinoEvent;
  /** Milliseconds until the next event starts. */
  remainingMs: number;
  /** 0 at the start of the event, 1 at its end. */
  progress: number;
  /** Index of the current slot — changes exactly when the event changes. */
  slot: number;
}

/** Festive season: the fountain show slot becomes the tree lighting by
 *  the hall fountain — same slot, same 24-minute cycle, so the schedule
 *  every visitor shares does not shift when the season starts/ends. */
export const TREE_LIGHTING_EVENT: CasinoEvent = {
  id: 'tree-lighting', title: 'Зажжение ёлки', subtitle: 'Праздничная ёлка у фонтана в холле',
  roomId: 'hall', roomName: 'Центральный холл',
  x: TREE_POS.x, z: TREE_POS.z, goX: TREE_GO.x, goZ: TREE_GO.z,
  color: '#ffd76a',
  npcLines: ['Зажжение ёлки началось!', 'Смотрите, как сияет ёлка!', 'С праздниками, Grand Casino!'],
};

export function eventAt(nowMs: number, festive = false): EventAt {
  const events = festive
    ? CASINO_EVENTS.map(e => (e.id === 'fountain-show' ? TREE_LIGHTING_EVENT : e))
    : CASINO_EVENTS;
  const slot = Math.floor(nowMs / EVENT_DURATION_MS);
  const n = events.length;
  const idx = ((slot % n) + n) % n;
  const elapsed = nowMs - slot * EVENT_DURATION_MS;
  return {
    event: events[idx],
    next: events[(idx + 1) % n],
    remainingMs: EVENT_DURATION_MS - elapsed,
    progress: elapsed / EVENT_DURATION_MS,
    slot,
  };
}

export const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
