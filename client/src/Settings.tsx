/**
 * Lucky Chips 10.6 — settings, rebuilt as game-style categories.
 * Device settings (graphics/control/interface) live in localStorage;
 * social/privacy/notification prefs live on the account (server).
 * The 3D world reads getGraphicsSettings()/getKeyBindings()/getControlSettings().
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, fmt } from './api';
import { audio } from './audio';
import { LANGS, detectLang } from './i18n';
import { tg } from './telegram';
import type { Ctx } from './Games';

/* ---------------- device settings store ---------------- */
const KEY = 'lc-settings-device-v1';
const load = (): any => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = (v: any) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* optional */ } };
let device: any = load();
const patchDevice = (section: string, values: any) => {
  device = { ...device, [section]: { ...(device[section] || {}), ...values } };
  save(device);
  window.dispatchEvent(new CustomEvent('lc-settings-changed', { detail: { section } }));
};

/* ---------------- graphics ---------------- */
export type GraphicsPreset = 'auto' | 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export interface GraphicsSettings {
  preset: GraphicsPreset; resolvedPreset: Exclude<GraphicsPreset, 'auto' | 'custom'>;
  pixelRatio: number; renderScale: number; textureSize: number;
  shadows: 'off' | 'low' | 'medium' | 'high' | 'max'; shadowMapSize: number;
  lighting: 'basic' | 'medium' | 'high' | 'advanced'; dynamicLights: number;
  reflections: 'off' | 'simple' | 'on' | 'enhanced'; antialias: boolean;
  detail: 'low' | 'medium' | 'high' | 'max'; characterDetail: 'low' | 'medium' | 'high';
  drawDistance: number; fpsLimit: 30 | 60 | 90 | 120 | 0;
  powerSaving: boolean; showFps: boolean;
}
const PRESETS: Record<string, Partial<GraphicsSettings>> = {
  low: { pixelRatio: 1, renderScale: 0.75, textureSize: 512, shadows: 'low', shadowMapSize: 512, lighting: 'basic', dynamicLights: 4, reflections: 'off', antialias: false, detail: 'low', characterDetail: 'low', drawDistance: 60 },
  medium: { pixelRatio: 1.5, renderScale: 1, textureSize: 1024, shadows: 'medium', shadowMapSize: 1024, lighting: 'medium', dynamicLights: 8, reflections: 'simple', antialias: true, detail: 'medium', characterDetail: 'medium', drawDistance: 100 },
  high: { pixelRatio: 2, renderScale: 1, textureSize: 2048, shadows: 'high', shadowMapSize: 2048, lighting: 'high', dynamicLights: 12, reflections: 'on', antialias: true, detail: 'high', characterDetail: 'high', drawDistance: 160 },
  ultra: { pixelRatio: 2, renderScale: 1.25, textureSize: 4096, shadows: 'max', shadowMapSize: 4096, lighting: 'advanced', dynamicLights: 16, reflections: 'enhanced', antialias: true, detail: 'max', characterDetail: 'high', drawDistance: 240 },
};
export function recommendedPreset(): 'low' | 'medium' | 'high' | 'ultra' {
  const nav: any = navigator;
  const cores = nav.hardwareConcurrency || 4, mem = nav.deviceMemory || 4;
  const mobile = /Android|iPhone|iPad/i.test(nav.userAgent || '');
  if (cores <= 4 || mem <= 3) return 'low';
  if (mobile) return cores >= 8 && mem >= 6 ? 'high' : 'medium';
  return cores >= 8 && mem >= 8 ? 'ultra' : 'high';
}
export function getGraphicsSettings(): GraphicsSettings {
  const g = device.graphics || {};
  const preset: GraphicsPreset = g.preset || 'auto';
  const resolved = preset === 'auto' ? recommendedPreset() : preset === 'custom' ? (g.base || 'medium') : preset;
  const base = { ...PRESETS[resolved], ...(preset === 'custom' ? g.custom || {} : {}) };
  const powerSaving = !!g.powerSaving;
  return {
    preset, resolvedPreset: resolved as any,
    pixelRatio: Math.min(base.pixelRatio!, window.devicePixelRatio || 1),
    renderScale: powerSaving ? Math.min(base.renderScale!, 0.75) : base.renderScale!,
    textureSize: base.textureSize!, shadows: powerSaving ? 'low' : base.shadows!,
    shadowMapSize: base.shadowMapSize!, lighting: base.lighting!,
    dynamicLights: powerSaving ? Math.min(base.dynamicLights!, 4) : base.dynamicLights!,
    reflections: powerSaving ? 'off' : base.reflections!, antialias: base.antialias!,
    detail: base.detail!, characterDetail: base.characterDetail!, drawDistance: base.drawDistance!,
    fpsLimit: powerSaving ? 30 : (g.fpsLimit ?? 60), powerSaving, showFps: g.showFps ?? true,
  };
}

/* ---------------- controls / key bindings ---------------- */
export interface KeyBindings { [action: string]: string }
export const DEFAULT_KEYS: KeyBindings = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', run: 'ShiftLeft',
  interact: 'KeyE', map: 'KeyM', inventory: 'KeyI', profile: 'KeyP', chat: 'Enter',
  close: 'Escape', camera: 'KeyV', highlight: 'AltLeft',
};
export const KEY_LABELS: Record<string, string> = {
  forward: 'Вперёд', back: 'Назад', left: 'Влево', right: 'Вправо', run: 'Ускорение',
  interact: 'Взаимодействие', map: 'Карта', inventory: 'Инвентарь', profile: 'Профиль',
  chat: 'Чат', close: 'Закрыть окно', camera: 'Смена камеры', highlight: 'Показать объекты',
};
export const getKeyBindings = (): KeyBindings => ({ ...DEFAULT_KEYS, ...(device.keys || {}) });
export const getControlSettings = () => ({
  mouseSensitivity: 1, touchSensitivity: 1, zoomSpeed: 1, invertY: false,
  cameraMode: 'iso', autoCenter: true, keyboardMove: true, clickMove: true, autoRoute: true,
  joystickSize: 110, joystickOpacity: 0.7, joystickSide: 'left', ...(device.control || {}),
});
export const getInterfaceSettings = () => ({
  uiScale: 1, textSize: 1, minimapSize: 120, minimap: true,
  playerNames: 'near', npcNames: 'near', tableNames: 'near',
  hints: true, route: true, bubbles: true, compact: false, ...(device.interface || {}),
});
export const getGeneralSettings = () => ({
  vibration: true, ...(device.general || {}),
});
/** Stored hall-ambience volume (master × ambient slider) for the 3D world. */
export const getAmbientVolume = () => {
  const m = { master: 1, ambient: 0.5, ...(device.sound || {}) };
  return Math.min(1, Math.max(0, m.master * m.ambient));
};

/* ---------------- small controls ---------------- */
const S = {
  wrap: { background: '#14161a', color: '#ece7dc', minHeight: '100%', fontFamily: 'inherit' } as React.CSSProperties,
  row: { display: 'flex', alignItems: 'center', gap: 12, padding: '11px 14px', borderBottom: '1px solid rgba(255,255,255,.06)' } as React.CSSProperties,
  label: { flex: 1, minWidth: 0 } as React.CSSProperties,
  hint: { fontSize: 12, opacity: .55, marginTop: 2 } as React.CSSProperties,
  gold: '#c9a45c',
};
function Row({ title, hint, children }: any) {
  return <div style={S.row}><div style={S.label}><div>{title}</div>{hint && <div style={S.hint}>{hint}</div>}</div>{children}</div>;
}
function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return <button aria-pressed={value} onClick={() => onChange(!value)} style={{
    width: 46, height: 26, borderRadius: 13, border: '1px solid rgba(255,255,255,.18)', flex: 'none',
    background: value ? S.gold : 'rgba(255,255,255,.12)', position: 'relative', cursor: 'pointer' }}>
    <span style={{ position: 'absolute', top: 2, left: value ? 22 : 2, width: 20, height: 20, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
  </button>;
}
function Slider({ value, min, max, step = 0.05, onChange, format }: any) {
  return <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
    <input type="range" min={min} max={max} step={step} value={value} style={{ width: 130, accentColor: S.gold }}
      onChange={e => onChange(Number(e.target.value))} />
    <span style={{ minWidth: 44, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{format ? format(value) : value}</span>
  </span>;
}
function Select({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return <select value={value} onChange={e => onChange(e.target.value)} style={{
    background: 'rgba(255,255,255,.08)', color: 'inherit', border: '1px solid rgba(255,255,255,.16)',
    borderRadius: 8, padding: '7px 9px', maxWidth: 190 }}>
    {options.map(([v, l]) => <option key={v} value={v} style={{ color: '#111' }}>{l}</option>)}
  </select>;
}
const pct = (v: number) => `${Math.round(v * 100)}%`;

/* ---------------- categories ---------------- */
const CATS = [
  ['general', 'Основные', '⚙'], ['graphics', 'Графика', '▦'], ['sound', 'Звук', '♪'],
  ['control', 'Управление', '⌘'], ['interface', 'Интерфейс', '▤'], ['gameplay', 'Игровые', '♠'],
  ['chat', 'Общение', '✉'], ['notifications', 'Уведомления', '◔'], ['privacy', 'Конфиденциальность', '⚿'],
  ['account', 'Аккаунт', '◉'], ['responsible', 'Ответственная игра', '♥'],
] as const;
type Cat = typeof CATS[number][0];
const SEARCH_INDEX: [Cat, string][] = [
  ['general', 'язык вибрация обучение сброс настроек'], ['graphics', 'графика тени текстуры fps сглаживание отражения дальность энергосбережение разрешение'],
  ['sound', 'звук музыка громкость mute автоматы уведомления окружение'], ['control', 'клавиши камера джойстик чувствительность инверсия'],
  ['interface', 'масштаб мини-карта имена подсказки маршрут облачка компактный текст'],
  ['gameplay', 'ставка рулетка скорость боты выход правила'], ['chat', 'сообщения друзья приглашения фильтр приветствия npc реакции'],
  ['notifications', 'уведомления награды уровень достижения задания турниры telegram'],
  ['privacy', 'приватность профиль статус онлайн местоположение статистика друзья'],
  ['account', 'аккаунт никнейм id страна telegram сессии версия'], ['responsible', 'лимит перерыв сессия баланс виртуальные фишки'],
];

export function SettingsScreen({ ctx }: { ctx: Ctx }) {
  const me = ctx.me || {}; const srv = me.settings || {};
  const [cat, setCat] = useState<Cat | null>(null);
  const [query, setQuery] = useState('');
  const [wide, setWide] = useState(() => window.innerWidth >= 720);
  const [, force] = useState(0); const rerender = () => force(x => x + 1);
  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 720);
    window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  // first launch: auto graphics is the default already; record the choice
  useEffect(() => { if (!device.graphics) patchDevice('graphics', { preset: 'auto' }); }, []);

  /* account-level social prefs */
  const [social, setSocial] = useState<any>({});
  const [privacy, setPrivacy] = useState<any>({ profile: 'all', onlineStatus: 'all', currentGame: 'all', location: 'all', statistics: 'all', achievements: 'all', friends: 'friends' });
  useEffect(() => {
    api.get('/api/settings/privacy').then((r: any) => { setSocial(r.social || {}); setPrivacy(r.privacy); }).catch(() => {
      try { const l = JSON.parse(localStorage.getItem('lc-social-prefs') || '{}'); setSocial(l.social || {}); if (l.privacy) setPrivacy(l.privacy); } catch { /* */ }
    });
  }, []);
  const saveSocial = (patch: any, priv?: any) => {
    const nextSocial = { ...social, ...patch }; const nextPriv = priv || privacy;
    setSocial(nextSocial); if (priv) setPrivacy(priv);
    try { localStorage.setItem('lc-social-prefs', JSON.stringify({ social: nextSocial, privacy: nextPriv })); } catch { /* */ }
    api.post('/api/settings/privacy', { social: patch, privacy: priv }).catch(() => { /* local fallback kept */ });
  };
  const soc = (k: string, dflt: any) => social[k] ?? dflt;

  /* server-backed classic settings (sound, language, limits, notifications) */
  const saveSrv = (patch: any) => { api.post('/api/settings', patch).then(() => ctx.refresh()).catch((e: any) => ctx.toast(e.message)); };

  /* sound mixer: master scales the real audio buses, volumes survive mute */
  const mix = { master: 1, music: srv.musicVolume ?? 0.15, slots: 0.7, actions: srv.sfxVolume ?? 0.7, ui: srv.uiVolume ?? 0.5, ambient: 0.5, notifications: 0.6, ...(device.sound || {}) };
  const applyMix = (m: any) => {
    patchDevice('sound', m);
    audio.setMusicVolume(m.master * m.music);
    audio.setSfxVolume(m.master * (m.slots + m.actions) / 2);
    audio.setAmbientVolume(m.master * m.ambient);
    audio.setUiVolume(m.master * (m.ui + m.notifications) / 2);
    saveSrv({ musicVolume: m.music, sfxVolume: m.actions, uiVolume: m.ui });
    rerender();
  };

  const g = getGraphicsSettings();
  const setGraphics = (patch: any) => {
    const cur = device.graphics || {};
    if (patch.preset && patch.preset !== 'custom') patchDevice('graphics', { ...cur, ...patch, custom: undefined });
    else patchDevice('graphics', { ...cur, preset: 'custom', base: g.resolvedPreset, custom: { ...(cur.custom || {}), ...patch } });
    rerender();
  };
  const ctrl = getControlSettings(); const setCtrl = (p: any) => { patchDevice('control', p); rerender(); };
  const iface = getInterfaceSettings(); const setIface = (p: any) => { patchDevice('interface', p); rerender(); };
  const gen = getGeneralSettings();
  const betPrefs = (() => { try { return { defaultBet: 10, rememberLast: true, alwaysMin: false, confirmLarge: true, confirmThreshold: 500, ...JSON.parse(localStorage.getItem('lc-bet-prefs') || '{}') }; } catch { return { defaultBet: 10, rememberLast: true, alwaysMin: false, confirmLarge: true, confirmThreshold: 500 }; } })();
  const setBetPrefs = (p: any) => { try { localStorage.setItem('lc-bet-prefs', JSON.stringify({ ...betPrefs, ...p })); } catch { /* */ } rerender(); };
  const [rouletteSpeed, setRouletteSpeed] = useState(() => localStorage.getItem('lc-roulette-speed') || 'classic');
  const [todayNet, setTodayNet] = useState<number | null>(null);
  useEffect(() => { api.get('/api/stats?period=today').then((r: any) => setTodayNet(r.net ?? r.profit ?? null)).catch(() => {}); }, []);
  const sessionStart = useMemo(() => {
    let t = Number(sessionStorage.getItem('lc-session-start') || 0);
    if (!t) { t = Date.now(); try { sessionStorage.setItem('lc-session-start', String(t)); } catch { /* */ } }
    return t;
  }, []);
  const [rebind, setRebind] = useState<string | null>(null);
  const keys = getKeyBindings();
  useEffect(() => {
    if (!rebind) return;
    const f = (e: KeyboardEvent) => {
      e.preventDefault();
      const conflict = Object.entries(keys).find(([a, code]) => code === e.code && a !== rebind);
      if (conflict) ctx.toast(`Клавиша уже занята: ${KEY_LABELS[conflict[0]]}`);
      else { patchDevice('keys', { ...(device.keys || {}), [rebind]: e.code }); rerender(); }
      setRebind(null);
    };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [rebind]);

  const resetCategory = (c: Cat) => {
    const map: any = { graphics: 'graphics', control: 'control', interface: 'interface', general: 'general', sound: 'sound' };
    if (map[c]) { device = { ...device, [map[c]]: undefined }; save(device); }
    if (c === 'control') { device = { ...device, keys: undefined }; save(device); }
    window.dispatchEvent(new CustomEvent('lc-settings-changed'));
    ctx.toast('Стандартные значения восстановлены'); rerender();
  };
  const notifPrefs = srv.notificationPrefs || {};
  const setNotif = (k: string, v: boolean) => saveSrv({ notificationPrefs: { ...notifPrefs, [k]: v } });
  const VIS: [string, string][] = [['all', 'Все'], ['friends', 'Только друзья'], ['only_me', 'Только я']];
  const NAME_VIS: [string, string][] = [['always', 'Всегда'], ['near', 'Только рядом'], ['hover', 'Только вплотную'], ['off', 'Выключено']];

  const body = (c: Cat) => {
    switch (c) {
      case 'general': return <>
        <Row title="Язык приложения" hint="Порядок языков постоянный">
          <Select value={srv.language || detectLang((tg as any)?.initDataUnsafe?.user?.language_code)}
            options={LANGS.map(l => [l.code, `${l.flag} ${l.name}`] as [string, string])}
            onChange={v => saveSrv({ language: v })} /></Row>
        <Row title="Вибрация" hint="Если устройство поддерживает"><Toggle value={!!gen.vibration}
          onChange={v => { patchDevice('general', { vibration: v }); if (v) navigator.vibrate?.(30); rerender(); }} /></Row>
        <Row title="Обучение"><button onClick={() => { try { localStorage.removeItem('lc-world-tutorial'); } catch { /* */ } ctx.toast('Обучение запустится при входе в мир'); }}>Пройти заново</button></Row>
        <Row title="Сброс всех настроек устройства"><button onClick={() => { device = {}; save(device); rerender(); ctx.toast('Настройки сброшены'); }}>Сбросить</button></Row>
      </>;
      case 'graphics': return <>
        <Row title="Пресет" hint={g.preset === 'auto' ? `Автоматически выбрано: ${g.resolvedPreset}` : 'Параметры ниже влияют на рендер мира сразу'}>
          <Select value={g.preset} onChange={v => setGraphics({ preset: v })}
            options={[['auto', 'Автоматически'], ['low', 'Низкая'], ['medium', 'Средняя'], ['high', 'Высокая'], ['ultra', 'Ультра'], ['custom', 'Пользовательская']]} /></Row>
        <Row title="Рекомендуемые для устройства"><button onClick={() => { setGraphics({ preset: recommendedPreset() }); ctx.toast('Применены рекомендуемые настройки'); }}>Определить</button></Row>
        <Row title="Текстуры" hint="Применяется при входе в мир"><Select value={String(g.textureSize)} onChange={v => setGraphics({ textureSize: Number(v) })}
          options={[['512', '512'], ['1024', '1024'], ['2048', '2048'], ['4096', '2048+']]} /></Row>
        <Row title="Тени"><Select value={g.shadows} onChange={v => setGraphics({ shadows: v, shadowMapSize: { off: 0, low: 512, medium: 1024, high: 2048, max: 4096 }[v] })}
          options={[['off', 'Выкл.'], ['low', 'Упрощённые'], ['medium', 'Средние'], ['high', 'Высокие'], ['max', 'Максимальные']]} /></Row>
        <Row title="Освещение"><Select value={g.lighting} onChange={v => setGraphics({ lighting: v, dynamicLights: { basic: 4, medium: 8, high: 12, advanced: 16 }[v] })}
          options={[['basic', 'Базовое'], ['medium', 'Среднее'], ['high', 'Высокое'], ['advanced', 'Расширенное']]} /></Row>
        <Row title="Отражения"><Select value={g.reflections} onChange={v => setGraphics({ reflections: v })}
          options={[['off', 'Выкл.'], ['simple', 'Упрощённые'], ['on', 'Вкл.'], ['enhanced', 'Улучшенные']]} /></Row>
        <Row title="Сглаживание" hint="Применяется при входе в мир"><Toggle value={g.antialias} onChange={v => setGraphics({ antialias: v })} /></Row>
        <Row title="Детализация объектов"><Select value={g.detail} onChange={v => setGraphics({ detail: v })}
          options={[['low', 'Низкая'], ['medium', 'Средняя'], ['high', 'Высокая'], ['max', 'Максимальная']]} /></Row>
        <Row title="Детализация персонажей"><Select value={g.characterDetail} onChange={v => setGraphics({ characterDetail: v })}
          options={[['low', 'Низкая'], ['medium', 'Средняя'], ['high', 'Высокая']]} /></Row>
        <Row title="Дальность отображения"><Slider value={g.drawDistance} min={40} max={240} step={10} format={(v: number) => `${v} м`} onChange={(v: number) => setGraphics({ drawDistance: v })} /></Row>
        <Row title="Ограничение FPS" hint="Работает в 3D-мире; разрешение подстраивается под FPS само"><Select value={String(g.fpsLimit)} onChange={v => { patchDevice('graphics', { ...(device.graphics || {}), fpsLimit: Number(v) }); rerender(); }}
          options={[['30', '30'], ['60', '60'], ['90', '90'], ['120', '120'], ['0', 'Без ограничения']]} /></Row>
        <Row title="Масштаб рендера"><Slider value={g.renderScale} min={0.5} max={1.5} format={pct} onChange={(v: number) => setGraphics({ renderScale: v })} /></Row>
        <Row title="Энергосбережение" hint="30 FPS, меньше света и отражений"><Toggle value={g.powerSaving}
          onChange={v => { patchDevice('graphics', { ...(device.graphics || {}), powerSaving: v }); rerender(); }} /></Row>
        <Row title="Показывать FPS"><Toggle value={g.showFps}
          onChange={v => { patchDevice('graphics', { ...(device.graphics || {}), showFps: v }); rerender(); }} /></Row>
      </>;
      case 'sound': return <>
        <Row title="Без звука" hint="Громкости сохраняются"><Toggle value={!!srv.muted}
          onChange={v => { audio.setMuted(v); saveSrv({ muted: v }); }} /></Row>
        {([['master', 'Общая громкость'], ['music', 'Музыка'], ['slots', 'Игровые автоматы'], ['actions', 'Игровые действия'],
          ['ui', 'Интерфейс'], ['ambient', 'Окружающий мир'], ['notifications', 'Уведомления']] as const).map(([k, label]) =>
          <Row key={k} title={label}><Slider value={mix[k]} min={0} max={1} format={pct} onChange={(v: number) => applyMix({ ...mix, [k]: v })} /></Row>)}
        <Row title="Проверка звука"><button onClick={() => { audio.setMuted(false); audio.click(); }}>▶ Проверить</button></Row>
      </>;
      case 'control': return <>
        <Row title="Чувствительность мыши"><Slider value={ctrl.mouseSensitivity} min={0.3} max={2.5} format={(v: number) => v.toFixed(1)} onChange={(v: number) => setCtrl({ mouseSensitivity: v })} /></Row>
        <Row title="Чувствительность сенсора"><Slider value={ctrl.touchSensitivity} min={0.3} max={2.5} format={(v: number) => v.toFixed(1)} onChange={(v: number) => setCtrl({ touchSensitivity: v })} /></Row>
        <Row title="Скорость масштабирования"><Slider value={ctrl.zoomSpeed} min={0.3} max={2.5} format={(v: number) => v.toFixed(1)} onChange={(v: number) => setCtrl({ zoomSpeed: v })} /></Row>
        <Row title="Инверсия вертикальной оси"><Toggle value={!!ctrl.invertY} onChange={v => setCtrl({ invertY: v })} /></Row>
        <Row title="Камера по умолчанию" hint="Применяется при входе в мир, если камера ещё не выбиралась"><Select value={ctrl.cameraMode} onChange={v => setCtrl({ cameraMode: v })}
          options={[['iso', 'Изометрическая'], ['third', 'От третьего лица']]} /></Row>
        <Row title="Автоматическое центрирование"><Toggle value={!!ctrl.autoCenter} onChange={v => setCtrl({ autoCenter: v })} /></Row>
        <Row title="Движение клавиатурой (WASD)"><Toggle value={!!ctrl.keyboardMove} onChange={v => setCtrl({ keyboardMove: v })} /></Row>
        <Row title="Перемещение кликом"><Toggle value={!!ctrl.clickMove} onChange={v => setCtrl({ clickMove: v })} /></Row>
        <Row title="Автоматический маршрут" hint="Клик по событию и быстрый доступ ведут персонажа сами"><Toggle value={!!ctrl.autoRoute} onChange={v => setCtrl({ autoRoute: v })} /></Row>
        <Row title="Размер джойстика"><Slider value={ctrl.joystickSize} min={80} max={160} step={5} format={(v: number) => `${v}px`} onChange={(v: number) => setCtrl({ joystickSize: v })} /></Row>
        <Row title="Прозрачность джойстика"><Slider value={ctrl.joystickOpacity} min={0.2} max={1} format={pct} onChange={(v: number) => setCtrl({ joystickOpacity: v })} /></Row>
        <Row title="Джойстик"><Select value={ctrl.joystickSide} onChange={v => setCtrl({ joystickSide: v })} options={[['left', 'Слева'], ['right', 'Справа']]} /></Row>
        <div style={{ padding: '14px 14px 4px', color: S.gold }}>Клавиши — нажмите и введите новую</div>
        {Object.keys(DEFAULT_KEYS).map(a =>
          <Row key={a} title={KEY_LABELS[a]}><button onClick={() => setRebind(a)} style={{ minWidth: 110 }}>
            {rebind === a ? 'Нажмите клавишу…' : keys[a].replace('Key', '').replace('Left', '')}</button></Row>)}
        <Row title="Стандартное управление"><button onClick={() => { device = { ...device, keys: undefined }; save(device); rerender(); }}>Восстановить</button></Row>
      </>;
      case 'interface': return <>
        <Row title="Масштаб интерфейса"><Slider value={iface.uiScale} min={0.8} max={1.5} format={pct} onChange={(v: number) => setIface({ uiScale: v })} /></Row>
        <Row title="Размер текста"><Slider value={iface.textSize} min={0.85} max={1.4} format={pct} onChange={(v: number) => setIface({ textSize: v })} /></Row>
        <Row title="Мини-карта"><Toggle value={!!iface.minimap} onChange={v => setIface({ minimap: v })} /></Row>
        <Row title="Размер мини-карты"><Slider value={iface.minimapSize} min={80} max={200} step={10} format={(v: number) => `${v}px`} onChange={(v: number) => setIface({ minimapSize: v })} /></Row>
        <Row title="Имена игроков"><Select value={iface.playerNames} options={NAME_VIS} onChange={v => setIface({ playerNames: v })} /></Row>
        <Row title="Имена NPC"><Select value={iface.npcNames} options={NAME_VIS} onChange={v => setIface({ npcNames: v })} /></Row>
        <Row title="Названия столов"><Select value={iface.tableNames} options={NAME_VIS} onChange={v => setIface({ tableNames: v })} /></Row>
        <Row title="Подсказки взаимодействия"><Toggle value={!!iface.hints} onChange={v => setIface({ hints: v })} /></Row>
        <Row title="Отображение маршрута"><Toggle value={!!iface.route} onChange={v => setIface({ route: v })} /></Row>
        <Row title="Облачка сообщений"><Toggle value={!!iface.bubbles} onChange={v => setIface({ bubbles: v })} /></Row>
        <Row title="Компактный интерфейс"><Toggle value={!!iface.compact} onChange={v => setIface({ compact: v })} /></Row>
      </>;
      case 'gameplay': return <>
        <Row title="Ставка по умолчанию"><Slider value={betPrefs.defaultBet} min={10} max={1000} step={10} format={(v: number) => fmt(v)} onChange={(v: number) => setBetPrefs({ defaultBet: v })} /></Row>
        <Row title="Запоминать последнюю ставку по игре"><Toggle value={!!betPrefs.rememberLast} onChange={v => setBetPrefs({ rememberLast: v })} /></Row>
        <Row title="Всегда минимальная ставка"><Toggle value={!!betPrefs.alwaysMin} onChange={v => setBetPrefs({ alwaysMin: v })} /></Row>
        <Row title="Подтверждать крупные ставки"><Toggle value={!!betPrefs.confirmLarge} onChange={v => setBetPrefs({ confirmLarge: v })} /></Row>
        <Row title="Порог крупной ставки"><Slider value={betPrefs.confirmThreshold} min={100} max={5000} step={100} format={(v: number) => fmt(v)} onChange={(v: number) => setBetPrefs({ confirmThreshold: v })} /></Row>
        <Row title="Скорость рулетки"><Select value={rouletteSpeed} options={[['classic', 'Классическая · 6 с'], ['fast', 'Быстрая · 3 с'], ['turbo', 'Ускоренная · 1,5 с']]}
          onChange={v => { setRouletteSpeed(v); try { localStorage.setItem('lc-roulette-speed', v); } catch { /* */ } }} /></Row>
        <Row title="Скорость ботов в одиночных партиях"><Select value={String(soc('botSpeed', 'normal'))}
          options={[['normal', 'Обычная'], ['fast', 'Быстрая'], ['instant', 'Мгновенная']]} onChange={v => saveSocial({ botSpeed: v })} /></Row>
        <Row title="Подтверждение выхода из партии" hint="Необратимый выход с потерей ставки подтверждается всегда">
          <Toggle value={!!soc('confirmExit', true)} onChange={v => saveSocial({ confirmExit: v })} /></Row>
        <Row title="Краткие правила перед первой игрой"><Toggle value={!!soc('showRulesFirst', true)} onChange={v => saveSocial({ showRulesFirst: v })} /></Row>
      </>;
      case 'chat': return <>
        <Row title="Личные сообщения"><Toggle value={!!soc('allowDm', true)} onChange={v => saveSocial({ allowDm: v })} /></Row>
        <Row title="Сообщения только от друзей"><Toggle value={!!soc('dmFriendsOnly', false)} onChange={v => saveSocial({ dmFriendsOnly: v })} /></Row>
        <Row title="Локальный чат"><Toggle value={srv.chatEnabled !== false} onChange={v => saveSrv({ chatEnabled: v })} /></Row>
        <Row title="Сообщения NPC"><Toggle value={srv.botChatEnabled !== false} onChange={v => saveSrv({ botChatEnabled: v })} /></Row>
        <Row title="Автоматические приветствия NPC" hint="Разговор вручную доступен всегда">
          <Toggle value={!!soc('npcGreetings', true)} onChange={v => saveSocial({ npcGreetings: v })} /></Row>
        <Row title="Приглашения в игры"><Select value={srv.invitePolicy || 'friends'} onChange={v => saveSrv({ invitePolicy: v })}
          options={[['all', 'От всех'], ['friends', 'Только друзья'], ['none', 'Ни от кого']]} /></Row>
        <Row title="Реакции и эмодзи"><Toggle value={!!soc('reactions', true)} onChange={v => saveSocial({ reactions: v })} /></Row>
        <Row title="Фильтр нежелательных выражений"><Toggle value={!!soc('profanityFilter', true)} onChange={v => saveSocial({ profanityFilter: v })} /></Row>
        <Row title="Заблокированные пользователи" hint="Управление — в профиле игрока"><span style={{ opacity: .6 }}>{Array.isArray(me.blocked) ? me.blocked.length : 0}</span></Row>
      </>;
      case 'notifications': return <>
        <Row title="Внутриигровые уведомления"><Toggle value={srv.notifications !== false} onChange={v => saveSrv({ notifications: v })} /></Row>
        {([['daily_bonus', 'Ежедневные награды'], ['level', 'Повышение уровня'], ['achievement', 'Достижения'],
          ['quest', 'Выполнение заданий'], ['friend_message', 'Сообщения друзей'], ['friend_request', 'Заявки в друзья'],
          ['invite', 'Приглашения в игры'], ['tournament', 'Турниры'], ['system', 'Системные события']] as const).map(([k, label]) =>
          <Row key={k} title={label}><Toggle value={notifPrefs[k] !== false} onChange={v => setNotif(k, v)} /></Row>)}
        <Row title="Сообщения Telegram-бота"><Toggle value={!!soc('telegramNotifications', true)} onChange={v => saveSocial({ telegramNotifications: v })} /></Row>
      </>;
      case 'privacy': return <>
        <div style={{ padding: '12px 14px', ...S.hint }}>Проверяется на сервере при показе другим игрокам.</div>
        {([['profile', 'Профиль'], ['onlineStatus', 'Статус онлайн'], ['currentGame', 'Текущая игра'],
          ['location', 'Местоположение в мире'], ['statistics', 'Статистика'], ['achievements', 'Достижения'],
          ['friends', 'Список друзей']] as const).map(([k, label]) =>
          <Row key={k} title={label}><Select value={privacy[k]} options={VIS}
            onChange={v => saveSocial({}, { ...privacy, [k]: v })} /></Row>)}
      </>;
      case 'account': {
        const u = me.user || {};
        return <>
          <Row title="Никнейм"><span>{u.nickname || '—'}</span></Row>
          <Row title="Игровой ID"><span>{u.gameId || '—'}</span></Row>
          <Row title="Дата регистрации"><span>{u.createdAt ? new Date(u.createdAt).toLocaleDateString('ru-RU') : '—'}</span></Row>
          <Row title="Страна"><span>{u.country || 'Не указана'}</span></Row>
          <Row title="Telegram"><span>{tg?.initData ? 'Подключён' : 'Открыто вне Telegram'}</span></Row>
          <Row title="Версия приложения"><span>10.9</span></Row>
          <Row title="Активные сессии" hint="Текущая сессия этого устройства">
            <button disabled title="Управление сессиями появится с серверной поддержкой" style={{ opacity: .5 }}>Выйти из других</button></Row>
        </>;
      }
      case 'responsible': return <>
        <Row title="Напоминание о перерыве" hint="Каждые 45 минут активного времени"><span>Включено</span></Row>
        <Row title="Дневной лимит проигрыша" hint="0 — без лимита, виртуальные фишки">
          <Slider value={srv.dailyLossLimit || 0} min={0} max={50000} step={500} format={(v: number) => v ? fmt(v) : 'нет'}
            onChange={(v: number) => saveSrv({ dailyLossLimit: v })} /></Row>
        <Row title="Текущая сессия"><span>{Math.max(1, Math.round((Date.now() - sessionStart) / 60000))} мин</span></Row>
        <Row title="Итог за сегодня"><span>{todayNet === null ? '—' : `${todayNet >= 0 ? '+' : ''}${fmt(todayNet)} фишек`}</span></Row>
        <div style={{ padding: 14, lineHeight: 1.5, opacity: .8 }}>
          Фишки полностью виртуальны: их нельзя купить, вывести или обменять на деньги и Telegram Stars. 18+
        </div>
      </>;
    }
  };

  const matches = query.trim()
    ? SEARCH_INDEX.filter(([, words]) => words.includes(query.trim().toLowerCase())).map(([c]) => c)
    : null;
  const visibleCats = CATS.filter(([c]) => !matches || matches.includes(c));
  const active: Cat = cat || 'general';
  const panel = (c: Cat) => <div>
    <div style={{ padding: '14px 14px 6px', fontSize: 18, color: S.gold }}>{CATS.find(x => x[0] === c)?.[1]}</div>
    {body(c)}
    <div style={{ padding: 14 }}><button onClick={() => resetCategory(c)}>Восстановить стандартные значения</button></div>
  </div>;

  return <div style={S.wrap}>
    <div style={{ padding: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
      {!wide && cat && <button onClick={() => setCat(null)}>←</button>}
      <div style={{ fontSize: 20, flex: 1 }}>Настройки</div>
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Поиск по настройкам"
        style={{ background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.16)', borderRadius: 10, padding: '9px 12px', color: 'inherit', width: wide ? 240 : 150 }} />
    </div>
    {wide ? <div style={{ display: 'flex', alignItems: 'flex-start' }}>
      <nav style={{ width: 220, flex: 'none', padding: '0 8px' }}>
        {visibleCats.map(([c, label, icon]) =>
          <button key={c} onClick={() => setCat(c)} style={{
            display: 'flex', gap: 10, width: '100%', textAlign: 'left', padding: '11px 12px', borderRadius: 10,
            border: 'none', cursor: 'pointer', color: 'inherit',
            background: active === c ? 'rgba(201,164,92,.18)' : 'transparent',
            boxShadow: active === c ? `inset 2px 0 0 ${S.gold}` : 'none' }}>
            <span style={{ color: S.gold, width: 18 }}>{icon}</span>{label}</button>)}
      </nav>
      <div style={{ flex: 1, minWidth: 0, background: 'rgba(255,255,255,.03)', borderRadius: 14, marginRight: 12 }}>{panel(active)}</div>
    </div> : cat ? panel(cat) : <nav>
      {visibleCats.map(([c, label, icon]) =>
        <button key={c} onClick={() => setCat(c)} style={{
          display: 'flex', gap: 12, width: '100%', textAlign: 'left', padding: '15px 16px', border: 'none',
          borderBottom: '1px solid rgba(255,255,255,.06)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 16 }}>
          <span style={{ color: S.gold, width: 20 }}>{icon}</span><span style={{ flex: 1 }}>{label}</span><span style={{ opacity: .4 }}>›</span></button>)}
    </nav>}
  </div>;
}
export default SettingsScreen;
