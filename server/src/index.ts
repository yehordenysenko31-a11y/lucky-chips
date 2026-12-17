import { buildApp } from './app.js';
import { startBot } from './bot.js';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '0.0.0.0';
const { app } = await buildApp({ logger: true });
await app.listen({ port, host });
console.log(`Lucky Chips API on http://${host}:${port}`);

if (process.env.BOT_TOKEN && process.env.WEBAPP_URL) {
  startBot(process.env.BOT_TOKEN, process.env.WEBAPP_URL);
} else {
  console.log('BOT_TOKEN/WEBAPP_URL not set — running API + dev mode only (see README).');
}
