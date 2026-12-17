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
