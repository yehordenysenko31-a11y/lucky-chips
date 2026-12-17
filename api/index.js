// Vercel serverless entry: all /api/* requests land here (see vercel.json).
// The DB lives in /tmp and resets on cold starts — virtual chips only.
import { buildApp } from '../server/dist/app.js';

process.env.DB_PATH ??= '/tmp/lucky-chips.db';
process.env.BOT_POLLING = '0';

const { app } = await buildApp({ logger: false });
await app.ready();

export default function handler(req, res) {
  app.server.emit('request', req, res);
}
