// 10.8 Living Casino — hall soundscapes: every room sounds like itself.
// Pure module, no Web Audio/DOM: the audio engine only applies the numbers.
// A profile is a quiet continuous bed (crowd murmur, room tone, fountain)
// plus occasional distant one-shots (chips, cards, a slot chime, glasses,
// billiard clicks) chosen by weight. Levels stay low on purpose — this is
// the air of the room, never a second soundtrack, and it carries no fake
// information: the sounds are ambience, not other players' results.

export type AmbientEventKind =
  | 'chips' | 'cards' | 'slots' | 'glass' | 'billiard' | 'wheel' | 'roulette' | 'voice';

export interface RoomSoundscape {
  /** Human label (logs/tests; also what the player would call the sound). */
  label: string;
  crowd: number;      // 0..1 — murmur of guests in the room
  roomTone: number;   // 0..1 — low air/handling noise of the hall itself
  fountain: number;   // 0..1 — water, only near the hall fountain
  brightness: number; // Hz — centre of the murmur band (marble bright, velvet dark)
  eventEvery: [number, number]; // seconds between distant one-shots, min..max
  weights: Partial<Record<AmbientEventKind, number>>;
}

/** One soundscape per room id from layout.ts. */
export const ROOM_SOUNDSCAPES: Record<string, RoomSoundscape> = {
  entrance: { label: 'Мрамор и двери входа', crowd: .42, roomTone: .5, fountain: .1, brightness: 620,
    eventEvery: [7, 15], weights: { voice: 4, glass: 1, chips: 1 } },
  hall:     { label: 'Фонтан центрального холла', crowd: .55, roomTone: .45, fountain: .95, brightness: 560,
    eventEvery: [6, 13], weights: { wheel: 3, voice: 3, chips: 2, glass: 1 } },
  main:     { label: 'Фишки и шарик главного зала', crowd: .72, roomTone: .4, fountain: 0, brightness: 540,
    eventEvery: [4, 9], weights: { chips: 5, roulette: 3, cards: 3, voice: 2 } },
  slots:    { label: 'Звон зала автоматов', crowd: .5, roomTone: .55, fountain: 0, brightness: 700,
    eventEvery: [4, 8], weights: { slots: 6, chips: 2, voice: 1 } },
  poker:    { label: 'Тишина покерного клуба', crowd: .24, roomTone: .3, fountain: 0, brightness: 430,
    eventEvery: [8, 17], weights: { cards: 4, chips: 3, voice: 1 } },
  card:     { label: 'Карты карточного клуба', crowd: .3, roomTone: .32, fountain: 0, brightness: 460,
    eventEvery: [7, 15], weights: { cards: 5, voice: 2, chips: 1 } },
  billiard: { label: 'Шары бильярдной', crowd: .26, roomTone: .3, fountain: 0, brightness: 470,
    eventEvery: [6, 13], weights: { billiard: 6, voice: 1 } },
  bar:      { label: 'Бокалы и лаунж бара', crowd: .66, roomTone: .38, fountain: 0, brightness: 580,
    eventEvery: [5, 11], weights: { glass: 5, voice: 4, chips: 1 } },
  boutique: { label: 'Тихий бутик', crowd: .2, roomTone: .42, fountain: 0, brightness: 640,
    eventEvery: [10, 20], weights: { voice: 3, glass: 1 } },
  vip:      { label: 'Бархат Black Room', crowd: .15, roomTone: .26, fountain: 0, brightness: 380,
    eventEvery: [10, 22], weights: { chips: 3, cards: 2, roulette: 1, glass: 1 } },
};

export const soundscapeForRoom = (roomId: string): RoomSoundscape =>
  ROOM_SOUNDSCAPES[roomId] ?? ROOM_SOUNDSCAPES.hall;

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Blend two soundscapes (the engine crossfades with the same numbers);
 *  k is clamped, endpoints return the inputs' values, weights merge. */
export function blendSoundscape(a: RoomSoundscape, b: RoomSoundscape, k: number): RoomSoundscape {
  const t = clamp01(k);
  const weights: Partial<Record<AmbientEventKind, number>> = {};
  for (const kind of new Set([...Object.keys(a.weights), ...Object.keys(b.weights)])) {
    const w = lerp(a.weights[kind as AmbientEventKind] ?? 0, b.weights[kind as AmbientEventKind] ?? 0, t);
    if (w > 0) weights[kind as AmbientEventKind] = w;
  }
  return {
    label: t < .5 ? a.label : b.label,
    crowd: lerp(a.crowd, b.crowd, t),
    roomTone: lerp(a.roomTone, b.roomTone, t),
    fountain: lerp(a.fountain, b.fountain, t),
    brightness: lerp(a.brightness, b.brightness, t),
    eventEvery: [lerp(a.eventEvery[0], b.eventEvery[0], t), lerp(a.eventEvery[1], b.eventEvery[1], t)],
    weights,
  };
}

/** Weighted pick of the next distant one-shot. `roll` is 0..1 (clamped);
 *  returns null only for a profile with no positive weights. */
export function chooseAmbientEvent(p: RoomSoundscape, roll: number): AmbientEventKind | null {
  const entries = (Object.entries(p.weights) as [AmbientEventKind, number][])
    .filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  if (total <= 0) return null;
  let x = clamp01(roll) * total;
  for (const [kind, w] of entries) {
    x -= w;
    if (x < 0) return kind;
  }
  return entries[entries.length - 1][0];
}

/** Delay until the next one-shot, seconds; `roll` is 0..1 (clamped). */
export function nextEventDelay(p: RoomSoundscape, roll: number): number {
  return lerp(p.eventEvery[0], p.eventEvery[1], clamp01(roll));
}

/** The distant sound each live event is known by (events.ts ids). */
const EVENT_SOUND: Record<string, AmbientEventKind> = {
  'fountain-show': 'voice', 'tree-lighting': 'voice',
  'roulette-evening': 'roulette', 'slots-lights': 'slots',
  'poker-spotlight': 'chips', 'wheel-hour': 'wheel',
  'lounge-live': 'glass', 'boutique-presentation': 'voice',
  'black-room-night': 'chips',
};

/** A room hosting the live event sounds livelier: the crowd murmur
 *  rises and brightens, distant one-shots come more often and lean
 *  toward the event's own sound plus voices reacting. `excitement`
 *  (event-reaction.ts, 0..1) scales it, so the finale is the loudest
 *  moment — still capped well under conversation. Unknown event ids
 *  and zero excitement return the profile unchanged. */
export function eventSoundscape(
  p: RoomSoundscape, eventId: string | null, excitement: number,
): RoomSoundscape {
  const kind = eventId ? EVENT_SOUND[eventId] : undefined;
  const e = clamp01(excitement);
  if (!kind || e <= 0) return p;
  const weights = { ...p.weights };
  weights[kind] = (weights[kind] ?? 0) + 4 * e;
  weights.voice = (weights.voice ?? 0) + 3 * e;
  const faster = 1 - 0.45 * e;
  return {
    ...p,
    label: `${p.label} · событие`,
    crowd: Math.min(0.95, p.crowd + 0.3 * e),
    brightness: p.brightness + 120 * e,
    eventEvery: [Math.max(2.5, p.eventEvery[0] * faster), Math.max(4, p.eventEvery[1] * faster)],
    weights,
  };
}
