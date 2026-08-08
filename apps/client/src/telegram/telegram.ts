interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: { start_param?: string };
  colorScheme?: 'light' | 'dark';
  ready(): void;
  expand(): void;
  disableVerticalSwipes?(): void;
  requestFullscreen?(): void;
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function initializeTelegram(): TelegramWebApp | undefined {
  const webApp = window.Telegram?.WebApp;
  if (!webApp) return undefined;
  webApp.ready();
  webApp.expand();
  webApp.disableVerticalSwipes?.();
  return webApp;
}

export function telegramHaptic(kind: 'food' | 'ko' | 'death' | 'win'): void {
  const haptic = window.Telegram?.WebApp?.HapticFeedback;
  if (!haptic) return;
  if (kind === 'food') haptic.impactOccurred('light');
  else if (kind === 'ko') haptic.impactOccurred('heavy');
  else haptic.notificationOccurred(kind === 'win' ? 'success' : 'error');
}
