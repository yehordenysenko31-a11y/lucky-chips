import { buildApp } from './app.js';
import { startBot } from './bot.js';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '0.0.0.0';
const { app } = await buildApp({ logger: true });
await app.listen({ port, host });
console.log(`Lucky Chips API on http://${host}:${port}`);

// BOT_POLLING=0: token is used only to verify initData, another process owns
// getUpdates (avoids two pollers conflicting on the same bot).
if (process.env.BOT_TOKEN && process.env.WEBAPP_URL && process.env.BOT_POLLING !== '0') {
  startBot(process.env.BOT_TOKEN, process.env.WEBAPP_URL);
} else {
  console.log('Bot polling off (no BOT_TOKEN/WEBAPP_URL or BOT_POLLING=0) — API only.');
}

// WebSocket push channel (local/VPS deployments). On Vercel serverless the
// client transparently falls back to HTTP polling of the same state.
try {
  const { WebSocketServer } = await import('ws');
  const wss = new WebSocketServer({ server: app.server, path: '/ws' });
  const clients = new Set<any>();
  wss.on('connection', (ws: any) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'hello', at: Date.now() }));
    ws.on('message', (data: Buffer) => {
      try {
        const msg = JSON.parse(data.toString());
        if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong', at: Date.now() }));
        if (msg.type === 'room' || msg.type === 'chat') {
          for (const c of clients) if (c !== ws && c.readyState === 1) c.send(JSON.stringify(msg));
        }
      } catch { /* ignore malformed */ }
    });
    ws.on('close', () => clients.delete(ws));
  });
  console.log('WebSocket push on /ws');
} catch (e) {
  console.log('WebSocket unavailable, polling only:', (e as Error).message);
}
