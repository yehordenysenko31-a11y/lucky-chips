import { tg } from './telegram';

function devUser() {
  // localStorage may throw (private mode / blocked storage) — never break the game
  try {
    let id = localStorage.getItem('lc-dev-user');
    if (!id) { id = 'player-' + Math.random().toString(36).slice(2, 8); localStorage.setItem('lc-dev-user', id); }
    return id;
  } catch { return 'player-guest'; }
}
async function request(method: string, path: string, payload?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (tg?.initData) headers['x-init-data'] = tg.initData;
  else { headers['x-dev-user'] = devUser(); headers['x-dev-name'] = 'Guest'; }
  if (method === 'POST') headers['x-idempotency-key'] = crypto.randomUUID();
  // Hard timeout: a hung connection must never leave game buttons stuck busy.
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 20000);
  let res: Response;
  try {
    res = await fetch(path, { method, headers, signal: ctrl.signal, body: payload === undefined ? undefined : JSON.stringify(payload) });
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError' ? 'Соединение зависло — попробуйте ещё раз' : 'Нет соединения с сервером');
  } finally { window.clearTimeout(timer); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}
export const api = {
  get: (path: string) => request('GET', path),
  post: (path: string, payload: unknown = {}) => request('POST', path, payload),
};
export const fmt = (n: number) => n.toLocaleString('ru-RU');

/**
 * 6.0: snapshot of an unfinished round (blackjack/mines/hilo) in
 * sessionStorage so a page reload mid-round restores the exact server
 * state the player last saw; the roundId is re-validated against
 * /api/games/active before use. Cleared when the round finishes.
 */
export const roundSnapshot = {
  save(game: string, data: unknown) {
    try { sessionStorage.setItem(`lc-round-${game}`, JSON.stringify(data)); } catch { /* storage optional */ }
  },
  load<T = any>(game: string): T | null {
    try {
      const raw = sessionStorage.getItem(`lc-round-${game}`);
      return raw ? JSON.parse(raw) as T : null;
    } catch { return null; }
  },
  clear(game: string) {
    try { sessionStorage.removeItem(`lc-round-${game}`); } catch { /* noop */ }
  },
};
