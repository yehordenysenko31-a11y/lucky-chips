// Проверка пересечений элементов покерного стола на 360/390/430px.
// Запуск: сервер на BASE (по умолчанию http://127.0.0.1:8899, ALLOW_DEV_AUTH=1),
//   cd /tmp/lc-qa && node ~/workspace/lucky-chips/docs/poker-bbox-check.mjs
// Проверяет: зона банка [data-poker-pot] не пересекается с местами
// [data-poker-seat] и плашками действий [data-poker-action]; места не
// пересекаются между собой (допуск 4px); имена за столом уникальны.
// Exit code 1 при любом пересечении.
import { createRequire } from 'node:module';
// puppeteer-core ставится в /tmp/lc-qa; разрешаем от cwd, а не от docs/
const puppeteer = createRequire(process.cwd() + '/package.json')('puppeteer-core');

const BASE = process.env.BASE || 'http://127.0.0.1:8899';
const headers = { 'content-type': 'application/json', 'x-dev-user': 'bbox-qa', 'x-dev-name': 'QA' };
await fetch(BASE + '/api/me', { headers });
await fetch(BASE + '/api/register', {
  method: 'POST',
  headers: { ...headers, 'x-idempotency-key': crypto.randomUUID() },
  body: JSON.stringify({ nickname: 'BBoxQA', country: 'FR', language: 'ru',
    appearance: { gender: 'm', skin: 2, faceShape: 0, hairStyle: 2, hairColor: '#3a2a1c', eyeColor: '#4a7ab5', body: 3 } }),
}).catch(() => {});

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || process.env.HOME + '/.cache/puppeteer/chrome/linux-160.0.8195.19/chrome-linux64/chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;

for (const width of [360, 390, 430]) {
  const page = await browser.newPage();
  await page.setViewport({ width, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('lc-dev-user', 'bbox-qa'); } catch {} });
  await page.goto(BASE, { waitUntil: 'networkidle2' });
  await sleep(1000);
  const click = async t => page.evaluate(x => {
    const el = [...document.querySelectorAll('button,a,.game-card')].find(e => e.textContent.includes(x));
    if (!el) return false; el.scrollIntoView({ block: 'center' }); el.click(); return true;
  }, t);
  await click('Покер'); await sleep(900);
  await click('Сесть за стол'); await sleep(3500); // раздача + блайнды/действия ботов
  const report = await page.evaluate(() => {
    const box = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, text: (el.textContent || '').trim().slice(0, 40) }; };
    const pot = document.querySelector('[data-poker-pot]');
    const seats = [...document.querySelectorAll('[data-poker-seat]')];
    const actions = [...document.querySelectorAll('[data-poker-action]')];
    const names = seats.map(s => s.querySelector('.pname')?.textContent.replace(/ · BOT| · D/g, '').trim());
    return {
      pot: pot ? box(pot) : null,
      seats: seats.map(box), actions: actions.map(box), names,
    };
  });
  const overlap = (a, b, tol = 0) =>
    a.x < b.x + b.w - tol && b.x < a.x + a.w - tol && a.y < b.y + b.h - tol && b.y < a.y + a.h - tol;
  const problems = [];
  if (!report.pot) problems.push('нет зоны банка [data-poker-pot]');
  if (report.seats.length < 4) problems.push(`мест за столом: ${report.seats.length} (стол не открылся?)`);
  for (const s of report.seats) if (report.pot && overlap(report.pot, s)) problems.push(`банк пересекается с местом «${s.text}»`);
  for (const a of report.actions) if (report.pot && overlap(report.pot, a)) problems.push(`банк пересекается с плашкой «${a.text}»`);
  for (let i = 0; i < report.seats.length; i++)
    for (let j = i + 1; j < report.seats.length; j++)
      if (overlap(report.seats[i], report.seats[j], 4)) problems.push(`места пересекаются: «${report.seats[i].text}» / «${report.seats[j].text}»`);
  const dup = report.names.filter((n, i) => report.names.indexOf(n) !== i);
  if (dup.length) problems.push(`дубли имён: ${[...new Set(dup)].join(', ')}`);
  console.log(`width ${width}: seats=${report.seats.length} actions=${report.actions.length} names=${report.names.join('/')}`);
  if (problems.length) { failures++; problems.forEach(p => console.log('  FAIL', p)); }
  else console.log('  OK — пересечений нет, имена уникальны');
  await page.screenshot({ path: `poker-bbox-${width}.png` });
  await page.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
