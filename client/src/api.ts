import { tg } from './telegram';

function devUser() {
  let id = localStorage.getItem('lc-dev-user');
  if (!id) { id = 'player-' + Math.random().toString(36).slice(2, 8); localStorage.setItem('lc-dev-user', id); }
  return id;
}
async function request(method: string, path: string, payload?: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (tg?.initData) headers['x-init-data'] = tg.initData;
  else { headers['x-dev-user'] = devUser(); headers['x-dev-name'] = 'Guest'; }
  if (method === 'POST') headers['x-idempotency-key'] = crypto.randomUUID();
  const res = await fetch(path, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}
export const api = {
  get: (path: string) => request('GET', path),
  post: (path: string, payload: unknown = {}) => request('POST', path, payload),
};
export const fmt = (n: number) => n.toLocaleString('ru-RU');
