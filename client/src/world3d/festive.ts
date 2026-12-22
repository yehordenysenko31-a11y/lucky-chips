// 10.8 Living Casino — festive season slice (owner-approved 21.12.2026).
// Pure and deterministic, no THREE/DOM: World3D only renders what this
// module describes, so the season window, tree placement, garlands and
// snowfall are unit-testable (server/test/living-festive.test.ts).
//
// The decor is date-driven: it appears for the Christmas/New Year window
// and switches itself off after the holidays — nothing to remove by hand.
// Atmosphere only: no chips, no bonuses, no fake statistics.

/** Festive window in the player's local calendar: 15 Dec – 10 Jan. */
export function isFestiveSeason(nowMs: number): boolean {
  const d = new Date(nowMs);
  const m = d.getMonth(); // 0 = January
  const day = d.getDate();
  return (m === 11 && day >= 15) || (m === 0 && day <= 10);
}

/** Christmas tree beside the hall fountain (fountain centre is 0,10).
 *  Placed clear of the NPC walking loops around the fountain (x = ±6,
 *  z = 6/14.5) and of the info stand at (-5.5, 16.8). */
export const TREE_POS = { x: 7.6, z: 15.6 };
export const TREE_HEIGHT = 4.1;
export const TREE_RADIUS = 1.35;
/** Free spot the tree-lighting event banner routes the player to. */
export const TREE_GO = { x: 5.3, z: 13.6 };

export const FESTIVE_GREET_LINES = [
  'С наступающими праздниками!',
  'Видели ёлку у фонтана? Красота!',
  'Рождественский вечер в Grand Casino!',
];
export const FESTIVE_AMBIENT_LINES = [
  'Гирлянды сегодня особенно тёплые…',
  'Снег в холле — чистая магия.',
  'Зажжение ёлки скоро снова по кругу событий.',
  'Пахнет мандаринами и удачей.',
];

/** Append festive lines to an NPC's line pools during the season. The
 *  original pools stay first, so regular lines still dominate. */
export function withFestiveLines<T extends { greet: string[]; ambient: string[] }>(
  def: T, festive: boolean,
): T {
  if (!festive) return def;
  return {
    ...def,
    greet: [...def.greet, ...FESTIVE_GREET_LINES],
    ambient: [...def.ambient, ...FESTIVE_AMBIENT_LINES],
  };
}

// ---------------------------------------------------------------- garlands
export interface GarlandSpan {
  /** Endpoints the string hangs between (world coords, y = height). */
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  /** How far the middle sags below the endpoints. */
  sag: number;
}

/** Garland strings across the entrance and the central hall, hung between
 *  the existing columns (entrance ±6.5, hall ±9.5) and over the hall sign. */
export const GARLAND_SPANS: GarlandSpan[] = [
  // entrance, between the column pairs
  { ax: -6.5, ay: 4.1, az: 27, bx: 6.5, by: 4.1, bz: 27, sag: .55 },
  { ax: -6.5, ay: 4.1, az: 21.5, bx: 6.5, by: 4.1, bz: 21.5, sag: .55 },
  { ax: -6.5, ay: 4.1, az: 27, bx: -6.5, by: 4.1, bz: 21.5, sag: .4 },
  { ax: 6.5, ay: 4.1, az: 27, bx: 6.5, by: 4.1, bz: 21.5, sag: .4 },
  // hall, between the columns around the fountain
  { ax: -9.5, ay: 4.1, az: 15.5, bx: 9.5, by: 4.1, bz: 15.5, sag: .7 },
  { ax: -9.5, ay: 4.1, az: 4.5, bx: 9.5, by: 4.1, bz: 4.5, sag: .7 },
  { ax: -9.5, ay: 4.1, az: 15.5, bx: -9.5, by: 4.1, bz: 4.5, sag: .5 },
  { ax: 9.5, ay: 4.1, az: 15.5, bx: 9.5, by: 4.1, bz: 4.5, sag: .5 },
];

export const GARLAND_COLORS = ['#ffd76a', '#ff5d73', '#5db8ff', '#7ee8a2', '#ff9d5c'];

/** Bulb positions along one span: a parabola sag between the endpoints.
 *  One bulb roughly every 0.55 m, endpoints excluded (they sit in the
 *  columns). Deterministic — same span, same bulbs. */
export function garlandBulbs(span: GarlandSpan): { x: number; y: number; z: number; color: string }[] {
  const len = Math.hypot(span.bx - span.ax, span.by - span.ay, span.bz - span.az);
  const n = Math.max(3, Math.round(len / .55));
  const out: { x: number; y: number; z: number; color: string }[] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    out.push({
      x: span.ax + (span.bx - span.ax) * t,
      y: span.ay + (span.by - span.ay) * t - span.sag * 4 * t * (1 - t),
      z: span.az + (span.bz - span.az) * t,
      color: GARLAND_COLORS[i % GARLAND_COLORS.length],
    });
  }
  return out;
}

// ---------------------------------------------------------------- snowfall
/** Snow falls over the entrance + hall (x −11..11, z 3..31), from y=4.4.
 *  Deterministic field like the atmosphere dust: flake i has a fixed
 *  column and fall speed, position is a pure function of time. */
export const SNOW_AREA = { x1: -11, x2: 11, z1: 3, z2: 31, top: 4.4 };

const frac = (v: number) => v - Math.floor(v);

export function snowFlake(i: number, t: number): [number, number, number] {
  const x0 = SNOW_AREA.x1 + frac(i * .6180339887) * (SNOW_AREA.x2 - SNOW_AREA.x1);
  const z0 = SNOW_AREA.z1 + frac(i * .7548776662 + .31) * (SNOW_AREA.z2 - SNOW_AREA.z1);
  const speed = .32 + frac(i * .3819660113) * .3; // m/s, gentle
  const y = SNOW_AREA.top - frac(frac(i * .2360679775) + t * speed / SNOW_AREA.top) * SNOW_AREA.top;
  // sideways sway, wider for slower flakes
  const sway = Math.sin(t * (.6 + frac(i * .11) * .7) + i * 1.7) * .22;
  return [x0 + sway, y, z0 + Math.cos(t * .5 + i * 2.3) * .12];
}
