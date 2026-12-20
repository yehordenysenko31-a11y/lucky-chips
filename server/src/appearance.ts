// 10.7 Character Creator — server-side appearance sanitizer.
// Appearance is stored as a JSON blob; only known fields survive, numbers
// are clamped to the ranges the client renders, colours must be hex,
// strings are short identifier-like keys. Unknown/garbage fields are
// dropped so a crafted payload cannot bloat the row or break renderers.
// Old saved appearances (without the 10.7 fields) pass through unchanged
// apart from the same clamping; defaults are applied by the clients.

const INT_RANGES: Record<string, [number, number]> = {
  skin: [0, 9], faceShape: [0, 11], hairStyle: [0, 31],
  eyeShape: [0, 2], brows: [0, 2], nose: [0, 2], lips: [0, 2],
  beard: [0, 3], body: [0, 7], tattoo: [0, 9],
  bust: [0, 3], muscle: [0, 3], makeup: [0, 3],
  cheekbones: [0, 2], jaw: [0, 2], lashes: [0, 2],
  // 10.7
  height: [0, 4], piercing: [0, 4], mark: [0, 3], hairAccentStyle: [0, 2], tattooMotif: [0, 7],
};
const BOOL_FIELDS = ['mustache', 'freckles'] as const;
// lipColor may be '' (= natural); the rest must be valid hex when present.
const HEX_FIELDS = ['hairColor', 'eyeColor', 'tattooColor', 'hairAccent'] as const;
// outfit / accessory / accessory2 / hat are bot & preset keys the client actually sends
// (e.g. 'tuxedo_gold', 'glasses'); keep them identifier-like and short.
const KEY_FIELDS = ['outfit', 'accessory', 'accessory2', 'hat'] as const;

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const KEY_RE = /^[a-z0-9_]{1,32}$/i;

export function sanitizeAppearance(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const src = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  const gender = src.gender;
  if (gender === 'm' || gender === 'male') out.gender = 'm';
  else if (gender === 'f' || gender === 'female') out.gender = 'f';

  for (const [field, [lo, hi]] of Object.entries(INT_RANGES)) {
    const v = src[field];
    if (typeof v === 'number' && Number.isFinite(v))
      out[field] = Math.max(lo, Math.min(hi, Math.round(v)));
  }
  for (const field of BOOL_FIELDS) {
    if (typeof src[field] === 'boolean') out[field] = src[field];
  }
  for (const field of HEX_FIELDS) {
    const v = src[field];
    if (typeof v === 'string' && HEX_RE.test(v.trim())) out[field] = v.trim().toLowerCase();
  }
  if (src.lipColor === '') out.lipColor = '';
  else if (typeof src.lipColor === 'string' && HEX_RE.test(src.lipColor.trim()))
    out.lipColor = src.lipColor.trim().toLowerCase();
  for (const field of KEY_FIELDS) {
    const v = src[field];
    if (typeof v === 'string' && KEY_RE.test(v)) out[field] = v;
  }
  return out;
}
