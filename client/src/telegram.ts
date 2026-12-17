interface TgWebApp {
  initData: string; ready(): void; expand(): void;
  HapticFeedback?: { impactOccurred(style: string): void; notificationOccurred(type: string): void; selectionChanged(): void };
  setHeaderColor?(color: string): void; setBackgroundColor?(color: string): void;
}
export const tg: TgWebApp | undefined = (window as any).Telegram?.WebApp;
export function initTelegram() {
  try { tg?.ready(); tg?.expand(); tg?.setHeaderColor?.('#0b0b10'); tg?.setBackgroundColor?.('#0b0b10'); } catch { /* dev browser */ }
}
export function haptic(kind: 'light' | 'medium' | 'success' | 'error' = 'light') {
  try {
    if (kind === 'success' || kind === 'error') tg?.HapticFeedback?.notificationOccurred(kind);
    else tg?.HapticFeedback?.impactOccurred(kind);
  } catch { /* noop */ }
}
