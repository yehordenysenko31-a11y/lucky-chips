// 10.8 Living Casino — seated guests at the tables, slots and bar.
// Pure data + pose maths (no THREE, no DOM): World3D renders the guests,
// character3d applies the pose, and the layout is unit-testable
// (server/test/living-seated.test.ts).
//
// These are clearly-labelled NPC guests, not fake multiplayer: they hold
// no chips, place no bets, win nothing and have no statistics. They only
// make the rooms look occupied — leaning over cards, tapping the felt,
// pressing a slot button, turning to a neighbour and greeting the player.

export type SeatedKind = 'cards' | 'roulette' | 'slots' | 'bar';

export interface SeatedGuest {
  id: string;
  name: string;
  roomId: string;
  kind: SeatedKind;
  /** Seat position (the chair / stool centre). */
  x: number; z: number;
  /** Facing, atan2(dx, dz) convention of the world. */
  ry: number;
  /** What the guest faces (table centre / machine / bar counter). */
  faceX: number; faceZ: number;
  /** How far the figure drops from standing so the hips meet the seat. */
  seatDrop: number;
  /** 'existing' = a chair World3D already places; 'add' = place one;
   *  'stool' = the bar counter already has stools built in. */
  chair: 'existing' | 'add' | 'stool';
  app: Record<string, unknown>;
  greet: string[];
  ambient: string[];
  seed: number;
}

/** Chair positions exactly as World3D rings them around a table. */
export function tableSeat(
  tx: number, tz: number, index: number, count: number, rx: number, rz: number,
): { x: number; z: number; ry: number } {
  const a = index / count * Math.PI * 2 + 0.26;
  const x = tx + Math.cos(a) * rx;
  const z = tz + Math.sin(a) * rz;
  return { x, z, ry: Math.atan2(tx - x, tz - z) };
}

const pokerSeat = (tx: number, tz: number, i: number) => tableSeat(tx, tz, i, 6, 2.1, 1.5);
const durakSeat = (tx: number, tz: number, i: number) => tableSeat(tx, tz, i, 4, 1.65, 1.65);

type Def = Omit<SeatedGuest, 'x' | 'z' | 'ry' | 'seatDrop' | 'chair' | 'name'> & {
  name?: string; seatDrop?: number; chair?: SeatedGuest['chair'];
  seat: { x: number; z: number; ry: number };
};
const guest = (d: Def): SeatedGuest => {
  const { seat, ...rest } = d;
  return {
    name: (d.app.gender === 'f' ? 'Гостья' : 'Гость') + ' · NPC',
    seatDrop: 0.42, chair: 'existing',
    ...rest, x: seat.x, z: seat.z, ry: seat.ry,
  };
};
const at = (x: number, z: number, faceX: number, faceZ: number) =>
  ({ x, z, ry: Math.atan2(faceX - x, faceZ - z) });

export const SEATED_GUESTS: SeatedGuest[] = [
  // ---- poker club: two guests at table №1, one each at №2 and №4
  guest({ id: 'poker-1a', roomId: 'poker', kind: 'cards', faceX: -6, faceZ: -3.5, seed: 11,
    seat: pokerSeat(-6, -3.5, 0),
    app: { gender: 'm', skin: 4, hairStyle: 2, beard: 2, body: 5, outfit: 'suit_navy', accessory: 'watch_gold' },
    greet: ['Тихо… у меня пара на руках.', 'Присаживайтесь, раздача скоро.'],
    ambient: ['Колл. Посмотрим флоп.', 'Хороший стол сегодня.'] }),
  guest({ id: 'poker-1b', roomId: 'poker', kind: 'cards', faceX: -6, faceZ: -3.5, seed: 12,
    seat: pokerSeat(-6, -3.5, 3),
    app: { gender: 'f', skin: 2, hairStyle: 16, hairColor: '#17120e', makeup: 3, outfit: 'dress_emerald', accessory: 'earrings_gold' },
    greet: ['Я в игре, не отвлекайте удачу.', 'Добрый вечер. Блайнды уже подняли.'],
    ambient: ['Пас. Не моя раздача.', 'Чувствую, сейчас повезёт.'] }),
  guest({ id: 'poker-2a', roomId: 'poker', kind: 'cards', faceX: 6, faceZ: -3.5, seed: 13,
    seat: pokerSeat(6, -3.5, 1),
    app: { gender: 'm', skin: 6, hairStyle: 0, beard: 3, body: 6, muscle: 2, outfit: 'suit_burgundy' },
    greet: ['За этим столом не блефуют. Почти.', 'Садитесь, место есть.'],
    ambient: ['Рейз. Кто со мной?', 'Думаю… ещё секунду.'] }),
  guest({ id: 'poker-4a', roomId: 'poker', kind: 'cards', faceX: 6, faceZ: -10.5, seed: 14,
    seat: pokerSeat(6, -10.5, 4),
    app: { gender: 'f', skin: 5, hairStyle: 22, hairColor: '#7c3aed', makeup: 2, outfit: 'jacket_leather', accessory: 'glasses_round' },
    greet: ['Я считаю ауты, а не овец.', 'Вечер только начинается.'],
    ambient: ['Флоп мне нравится.', 'Ещё одна карта — и всё ясно.'] }),
  // ---- VIP Black Room poker
  guest({ id: 'vip-poker-a', roomId: 'vip', kind: 'cards', faceX: -24, faceZ: -23, seed: 15,
    seat: pokerSeat(-24, -23, 2),
    app: { gender: 'm', skin: 3, hairStyle: 1, hairColor: '#8a8a8a', beard: 1, outfit: 'tuxedo', accessory: 'monocle' },
    greet: ['В Black Room играют молча.', 'Добрый вечер. Виски? Лимонад?'],
    ambient: ['Ставка сделана.', 'Тишина — лучший советчик.'] }),
  // ---- card club: Durak tables
  guest({ id: 'durak-1a', roomId: 'card', kind: 'cards', faceX: -30, faceZ: -3.5, seed: 21,
    seat: durakSeat(-30, -3.5, 0),
    app: { gender: 'f', skin: 1, hairStyle: 19, hairColor: '#b85c2a', makeup: 1, outfit: 'dress_black', accessory: 'necklace_pearl' },
    greet: ['Козырь — пики, я предупреждала.', 'Подсаживайтесь, партия короткая.'],
    ambient: ['Бью козырем!', 'Осталось две карты…'] }),
  guest({ id: 'durak-1b', roomId: 'card', kind: 'cards', faceX: -30, faceZ: -3.5, seed: 22,
    seat: durakSeat(-30, -3.5, 2),
    app: { gender: 'm', skin: 5, hairStyle: 4, beard: 1, outfit: 'shirt_white', hat: 'fedora' },
    greet: ['Я почти вышел, не спугните.', 'Добрый вечер в карточном клубе.'],
    ambient: ['Подкидываю шестёрку.', 'Отбился! Фух.'] }),
  guest({ id: 'durak-3a', roomId: 'card', kind: 'cards', faceX: -24, faceZ: -10.5, seed: 23,
    seat: durakSeat(-24, -10.5, 1),
    app: { gender: 'm', skin: 2, hairStyle: 3, body: 4, outfit: 'hoodie_black', hat: 'cap' },
    greet: ['Переводной Дурак — моя стихия.', 'Ещё партию — и домой.'],
    ambient: ['Перевожу ход!', 'Кто тут дурак? Посмотрим.'] }),
  // ---- main hall: blackjack (players south of the table, dealer north)
  guest({ id: 'blackjack-1a', roomId: 'main', kind: 'cards', faceX: -29, faceZ: 6.5, seed: 31,
    seat: at(-29.9, 7.95, -29, 6.5), chair: 'add',
    app: { gender: 'm', skin: 7, hairStyle: 2, beard: 2, body: 5, outfit: 'jacket_denim', accessory: 'chain_gold' },
    greet: ['Ещё карту. Риск — дело благородное.', 'Двадцать одно близко, чувствую.'],
    ambient: ['Хватит, стою.', 'Туз! Вот это да.'] }),
  guest({ id: 'blackjack-2a', roomId: 'main', kind: 'cards', faceX: -19, faceZ: 6.5, seed: 32,
    seat: at(-18.1, 7.95, -19, 6.5), chair: 'add',
    app: { gender: 'f', skin: 4, hairStyle: 15, hairColor: '#e8c766', makeup: 2, outfit: 'coat_camel', accessory: 'earrings_pearl' },
    greet: ['Я всегда стою на семнадцати.', 'Добрый вечер, удачи за столом!'],
    ambient: ['Дилер, ещё одну.', 'Красивая рука.'] }),
  // ---- main hall: roulette (players north of the table, dealer south)
  guest({ id: 'roulette-1a', roomId: 'main', kind: 'roulette', faceX: -29, faceZ: 13.5, seed: 41,
    seat: at(-30.1, 11.9, -29, 13.5), chair: 'add',
    app: { gender: 'f', skin: 3, hairStyle: 17, hairColor: '#4a2a16', makeup: 3, outfit: 'dress_emerald', accessory: 'glasses_heart' },
    greet: ['Красное. Сегодня точно красное.', 'Ставлю на любимое число.'],
    ambient: ['Крутится, крутится…', 'Почти! Ещё раз.'] }),
  guest({ id: 'roulette-2a', roomId: 'main', kind: 'roulette', faceX: -19, faceZ: 13.5, seed: 42,
    seat: at(-17.9, 11.9, -19, 13.5), chair: 'add',
    app: { gender: 'm', skin: 2, hairStyle: 5, beard: 3, outfit: 'suit_navy', hat: 'top_hat' },
    greet: ['Зеро любит терпеливых.', 'Добрый вечер у колеса.'],
    ambient: ['Чёрное, я же говорил!', 'Шарик решает всё.'] }),
  // ---- slots hall: guests at Gold Seven machines
  guest({ id: 'slots-2a', roomId: 'slots', kind: 'slots', faceX: 19, faceZ: 16.6, seed: 51,
    seat: at(19, 15.35, 19, 16.6), chair: 'add',
    app: { gender: 'f', skin: 6, hairStyle: 21, hairColor: '#17120e', makeup: 2, outfit: 'hoodie_purple', accessory: 'glasses_aviator' },
    greet: ['Gold Seven почти дал джекпот!', 'Ещё один спин — и точно.'],
    ambient: ['Семёрки, где вы?', 'О, почти линия!'] }),
  guest({ id: 'slots-4a', roomId: 'slots', kind: 'slots', faceX: 18, faceZ: 3.6, seed: 52,
    seat: at(18, 4.85, 18, 3.6), chair: 'add',
    app: { gender: 'm', skin: 4, hairStyle: 3, body: 4, outfit: 'tshirt_white', hat: 'beanie' },
    greet: ['Этот автомат мой счастливый.', 'Не занимайте, я только разогрелся.'],
    ambient: ['Крутись, крутись…', 'Есть совпадение!'] }),
  // ---- bar stools (built into the bar counter model)
  guest({ id: 'bar-a', roomId: 'bar', kind: 'bar', faceX: 22.05, faceZ: 30.2, seed: 61,
    seat: at(22.05, 28.65, 22.05, 30.2), chair: 'stool', seatDrop: 0.24,
    app: { gender: 'm', skin: 3, hairStyle: 4, beard: 2, outfit: 'shirt_black', accessory: 'watch_classic' },
    greet: ['Лимонад Леона — лучший в городе.', 'Присаживайтесь, бар свободен.'],
    ambient: ['Ещё один лимонад, Леон.', 'Хороший вечер, правда?'] }),
  guest({ id: 'bar-b', roomId: 'bar', kind: 'bar', faceX: 24.65, faceZ: 30.2, seed: 62,
    seat: at(24.65, 28.65, 24.65, 30.2), chair: 'stool', seatDrop: 0.24,
    app: { gender: 'f', skin: 2, hairStyle: 20, hairColor: '#b85c2a', makeup: 2, outfit: 'dress_black', accessory: 'necklace_pearl' },
    greet: ['Я здесь после покера — отдыхаю.', 'Добрый вечер у бара.'],
    ambient: ['Музыка сегодня прекрасная.', 'Пауза перед финальным столом.'] }),
];

// ------------------------------------------------------------ seated pose
export interface SeatedPose {
  /** Forward lean of the torso, radians. */
  lean: number;
  headYaw: number;
  headPitch: number;
  /** Shoulder rotation.x per arm (negative = reaching forward). */
  armL: number; armR: number;
  /** Elbow bend per arm (negative = forearm forward/up). */
  elbowL: number; elbowR: number;
  /** Small vertical bounce of the torso, metres. */
  bounce: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Deterministic seated animation: breathing, glancing at neighbours and a
 * kind-specific gesture on a slow cycle — tapping the felt / reaching for
 * chips (cards, roulette), pressing the spin button (slots), lifting a
 * glass (bar). Pure function of (kind, seed, t) so it is testable.
 */
export function seatedPoseAt(kind: SeatedKind, seed: number, t: number): SeatedPose {
  const ph = seed * 1.37;
  const breathe = Math.sin(t * 1.5 + ph) * 0.012;
  // Gesture cycle ~7 s: a smooth bump in the middle of each cycle.
  const cyc = ((t + seed * 2.3) % 7) / 7;
  const bump = Math.exp(-Math.pow((cyc - 0.5) / 0.13, 2));
  // Look around: slow yaw, mostly toward the table, sometimes a neighbour.
  const headYaw = Math.sin(t * 0.32 + ph * 2) * 0.38;
  const headPitch = 0.16 + Math.sin(t * 0.5 + ph) * 0.05 - bump * 0.08;

  let armL = -0.78, armR = -0.78, elbowL = -0.42, elbowR = -0.42, lean = 0.14;
  if (kind === 'cards') {
    // Both hands over the felt; right hand taps / slides chips on the bump.
    armL = -0.82 + Math.sin(t * 0.9 + ph) * 0.03;
    armR = -0.82 - bump * 0.34 + Math.sin(t * 6 + ph) * 0.05 * bump;
    elbowR = -0.42 + bump * 0.3;
    lean = 0.16 + bump * 0.07;
  } else if (kind === 'roulette') {
    // One hand rests, the other reaches out to place a chip.
    armL = -0.55; elbowL = -0.7;
    armR = -0.7 - bump * 0.55;
    elbowR = -0.35 + bump * 0.18;
    lean = 0.12 + bump * 0.12;
  } else if (kind === 'slots') {
    // Left hand on the machine edge, right hand presses the button.
    armL = -0.95; elbowL = -0.15;
    armR = -0.95 + bump * 0.38;
    elbowR = -0.2 - bump * 0.25;
    lean = 0.1 + bump * 0.05;
  } else {
    // Bar: right forearm on the counter, lifts a glass on the bump.
    armL = -0.35; elbowL = -0.85;
    armR = -0.72 - bump * 0.5;
    elbowR = -0.55 - bump * 0.65;
    lean = 0.07 + Math.sin(t * 0.4 + ph) * 0.02;
  }
  return {
    lean: clamp(lean + breathe, 0, 0.4),
    headYaw: clamp(headYaw, -0.6, 0.6),
    headPitch: clamp(headPitch, -0.1, 0.45),
    armL: clamp(armL, -1.6, 0.2), armR: clamp(armR, -1.6, 0.2),
    elbowL: clamp(elbowL, -1.6, 0.2), elbowR: clamp(elbowR, -1.6, 0.2),
    bounce: Math.abs(Math.sin(t * 1.5 + ph)) * 0.006,
  };
}
