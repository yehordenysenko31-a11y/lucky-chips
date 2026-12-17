import { Bot, InlineKeyboard } from 'grammy';

/** grammY bot: /start opens the Mini App. No push spam — bot only replies to commands. */
export function startBot(token: string, webAppUrl: string) {
  const bot = new Bot(token);
  const keyboard = () => new InlineKeyboard().webApp('🎰 Играть в Lucky Chips', webAppUrl);
  bot.command('start', async (ctx) => {
    await ctx.reply(
      'Добро пожаловать в Lucky Chips — социальное казино на виртуальные фишки.\n' +
      'Фишки не имеют денежной ценности, купить или вывести их нельзя. 18+\n\n' +
      'На старте — 5 000 фишек, каждый день — бонус и квесты.',
      { reply_markup: keyboard() });
  });
  bot.command('bonus', async (ctx) => {
    await ctx.reply('Ежедневный бонус ждёт внутри приложения (раздел «Квесты»).', { reply_markup: keyboard() });
  });
  bot.command('help', async (ctx) => {
    await ctx.reply('Lucky Chips: блэкджек, рулетка, слоты, мины, краш, кости, орёл/решка и плинко — всё на виртуальные фишки против казино. Без реальных денег.', { reply_markup: keyboard() });
  });
  bot.catch((err) => console.error('Bot error:', err.message));
  void bot.start({ onStart: (me) => console.log(`Bot @${me.username} started`) });
  return bot;
}
