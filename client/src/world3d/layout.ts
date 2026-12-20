// 10.6 — 3D casino complex layout: rooms, interactable objects registry.
// Coordinates: x east, z south (entrance at +z). Building 72 x 64, walls h=4.6.
// Grid: columns [-36,-12] [-12,12] [12,36]; rows z [18,32] [2,18] [-14,2] [-32,-14].

export interface RoomDef { id: string; name: string; x1: number; x2: number; z1: number; z2: number; floor: string }
export const ROOMS: RoomDef[] = [
  { id: 'boutique', name: 'Бутик', x1: -36, x2: -12, z1: 18, z2: 32, floor: 'light' },
  { id: 'entrance', name: 'Главный вход', x1: -12, x2: 12, z1: 18, z2: 32, floor: 'light' },
  { id: 'bar', name: 'Бар и лаунж', x1: 12, x2: 36, z1: 18, z2: 32, floor: 'wood' },
  { id: 'main', name: 'Главный игровой зал', x1: -36, x2: -12, z1: 2, z2: 18, floor: 'carpet' },
  { id: 'hall', name: 'Центральный холл', x1: -12, x2: 12, z1: 2, z2: 18, floor: 'dark' },
  { id: 'slots', name: 'Зал автоматов', x1: 12, x2: 36, z1: 2, z2: 18, floor: 'carpet' },
  { id: 'card', name: 'Карточный клуб', x1: -36, x2: -12, z1: -14, z2: 2, floor: 'wood' },
  { id: 'poker', name: 'Покерный клуб', x1: -12, x2: 12, z1: -14, z2: 2, floor: 'wood' },
  { id: 'billiard', name: 'Бильярдная', x1: 12, x2: 36, z1: -14, z2: 2, floor: 'wood' },
  { id: 'vip', name: 'VIP-зал Black Room', x1: -36, x2: 36, z1: -32, z2: -14, floor: 'black' },
];
export const roomAt = (x: number, z: number): RoomDef =>
  ROOMS.find(r => x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) ?? ROOMS[4];

export type InteractKind = 'game' | 'shop' | 'bar' | 'rewards' | 'menu';
export interface WorldObject {
  id: string; gameId: string | null; name: string; room: string;
  x: number; z: number; ry: number; kind: InteractKind; radius: number;
  model: string; collide: [number, number];
}
const O = (id: string, gameId: string | null, name: string, room: string, x: number, z: number,
  model: string, collide: [number, number], ry = 0, kind: InteractKind = 'game', radius = 3.2): WorldObject =>
  ({ id, gameId, name, room, x, z, ry, kind, radius, model, collide });

export const WORLD3D_OBJECTS: WorldObject[] = [
  // hall
  O('wheel-1', 'wheel', 'Колесо фортуны', 'hall', -8.6, 5.2, 'wheel', [2.6, 1.4], Math.PI / 4),
  O('rewards-1', null, 'Стойка ежедневных наград', 'hall', 8.6, 5.2, 'desk', [3.4, 1.2], -Math.PI / 4, 'rewards'),
  // main hall
  O('roulette-1', 'roulette', 'Рулетка №1', 'main', -29, 13.5, 'roulette', [4.6, 2.6]),
  O('roulette-2', 'roulette', 'Рулетка №2', 'main', -19, 13.5, 'roulette', [4.6, 2.6]),
  O('blackjack-1', 'blackjack', 'Блэкджек №1', 'main', -29, 6.5, 'blackjack', [3.6, 2]),
  O('blackjack-2', 'blackjack', 'Блэкджек №2', 'main', -19, 6.5, 'blackjack', [3.6, 2]),
  O('dice-1', 'dice', 'Кости', 'main', -33.2, 10, 'dice', [2.6, 1.8], Math.PI / 2),
  O('hilo-1', 'hilo', 'Hi-Lo', 'main', -14.8, 10, 'hilo', [1.6, 1.2], -Math.PI / 2),
  // slots hall: unique machines along walls
  O('slots-1', 'slots', 'Gold Seven №1', 'slots', 16, 16.6, 'slot:slots', [1.5, 1.1], Math.PI),
  O('slots-2', 'slots', 'Gold Seven №2', 'slots', 19, 16.6, 'slot:slots', [1.5, 1.1], Math.PI),
  O('slots-3', 'slots', 'Gold Seven №3', 'slots', 22, 16.6, 'slot:slots', [1.5, 1.1], Math.PI),
  O('plinko-1', 'plinko', 'Плинко', 'slots', 27.5, 16.4, 'slot:plinko', [2.2, 1.1], Math.PI),
  O('mines-1', 'mines', 'Мины', 'slots', 33.8, 14, 'slot:mines', [1.5, 1.1], -Math.PI / 2),
  O('coin-1', 'coin', 'Орёл и решка', 'slots', 33.8, 10.5, 'slot:coin', [1.5, 1.1], -Math.PI / 2),
  O('keno-1', 'keno', 'Кено', 'slots', 33.8, 7, 'slot:keno', [1.5, 1.1], -Math.PI / 2),
  O('scratch-1', 'scratch', 'Скретч-карты', 'slots', 29, 3.6, 'slot:scratch', [2.4, 1.1], 0),
  O('slots-4', 'slots', 'Gold Seven №4', 'slots', 18, 3.6, 'slot:slots', [1.5, 1.1], 0),
  O('plinko-2', 'plinko', 'Плинко №2', 'slots', 22.5, 3.6, 'slot:plinko', [2.2, 1.1], 0),
  // poker club
  O('poker-1', 'poker', 'Покерный стол №1', 'poker', -6, -3.5, 'poker', [3.6, 2.4]),
  O('poker-2', 'poker', 'Покерный стол №2', 'poker', 6, -3.5, 'poker', [3.6, 2.4]),
  O('poker-3', 'poker', 'Покерный стол №3', 'poker', -6, -10.5, 'poker', [3.6, 2.4]),
  O('poker-4', 'poker', 'Покерный стол №4', 'poker', 6, -10.5, 'poker', [3.6, 2.4]),
  // card club
  O('durak-1', 'durak', 'Стол Дурака №1', 'card', -30, -3.5, 'durak', [2.6, 2.6]),
  O('durak-2', 'durak', 'Стол Дурака №2', 'card', -18, -3.5, 'durak', [2.6, 2.6]),
  O('durak-3', 'durak', 'Стол Дурака №3', 'card', -24, -10.5, 'durak', [2.6, 2.6]),
  // billiard
  O('billiard-1', 'billiard', 'Бильярдный стол №1', 'billiard', 18.5, -3.5, 'billiard', [3.4, 2]),
  O('billiard-2', 'billiard', 'Бильярдный стол №2', 'billiard', 29.5, -3.5, 'billiard', [3.4, 2]),
  O('billiard-3', 'billiard', 'Бильярдный стол №3', 'billiard', 24, -10.5, 'billiard', [3.4, 2]),
  // vip
  O('vip-poker', 'poker', 'VIP покер', 'vip', -24, -23, 'poker', [3.6, 2.4]),
  O('vip-roulette', 'roulette', 'VIP рулетка', 'vip', 0, -23, 'roulette', [4.6, 2.6]),
  O('vip-blackjack', 'blackjack', 'VIP блэкджек', 'vip', 24, -23, 'blackjack', [3.6, 2]),
  // boutique / bar
  O('shop-1', null, 'Бутик одежды', 'boutique', -24, 29.8, 'desk', [4.2, 1.2], Math.PI, 'shop', 3.6),
  O('bar-1', null, 'Бар', 'bar', 24, 30.2, 'bar', [9, 1.6], Math.PI, 'bar', 4.2),
];
export const GAME_IDS_14 = ['roulette', 'blackjack', 'dice', 'hilo', 'poker', 'durak', 'slots',
  'plinko', 'mines', 'coin', 'keno', 'scratch', 'billiard', 'wheel'];
