import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PlayerIdentity } from '@snake/shared';

export interface AuthenticatedTelegramUser {
  identity: PlayerIdentity;
  authDate: number;
  startParam?: string;
  chatId?: string;
}

interface TelegramUserPayload {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

function safeText(value: string, maxLength: number): string {
  return [...value]
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .trim()
    .slice(0, maxLength);
}

export function validateTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86_400,
  nowSeconds = Math.floor(Date.now() / 1000)
): AuthenticatedTelegramUser {
  if (!initData || initData.length > 8_192) throw new Error('Malformed Telegram authentication data');
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) throw new Error('Missing Telegram signature');
  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = createHmac('sha256', secretKey).update(dataCheckString).digest();
  const signature = Buffer.from(receivedHash, 'hex');
  if (signature.length !== calculatedHash.length || !timingSafeEqual(signature, calculatedHash)) {
    throw new Error('Invalid Telegram signature');
  }

  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate > nowSeconds + 30 || nowSeconds - authDate > maxAgeSeconds) {
    throw new Error('Stale Telegram authentication data');
  }
  const rawUser = params.get('user');
  if (!rawUser) throw new Error('Missing Telegram user');
  let user: TelegramUserPayload;
  try {
    user = JSON.parse(rawUser) as TelegramUserPayload;
  } catch {
    throw new Error('Malformed Telegram user');
  }
  if (!Number.isSafeInteger(user.id) || typeof user.first_name !== 'string') throw new Error('Malformed Telegram user');
  const firstName = safeText(user.first_name, 32);
  const lastName = typeof user.last_name === 'string' ? safeText(user.last_name, 32) : '';
  const displayName = `${firstName} ${lastName}`.trim() || 'Player';
  const username = typeof user.username === 'string' ? safeText(user.username, 32) : undefined;
  const photoUrl = typeof user.photo_url === 'string' && /^https:\/\//.test(user.photo_url) ? user.photo_url.slice(0, 512) : undefined;
  const rawChat = params.get('chat');
  let chatId: string | undefined;
  if (rawChat) {
    try {
      const chat = JSON.parse(rawChat) as { id?: number };
      if (Number.isSafeInteger(chat.id)) chatId = String(chat.id);
    } catch {
      throw new Error('Malformed Telegram chat');
    }
  }
  const startParam = params.get('start_param');
  return {
    identity: {
      id: String(user.id),
      displayName,
      ...(username ? { username } : {}),
      ...(photoUrl ? { photoUrl } : {})
    },
    authDate,
    ...(startParam ? { startParam } : {}),
    ...(chatId ? { chatId } : {})
  };
}

export function createDevIdentity(name: string): PlayerIdentity {
  const displayName = safeText(name, 32);
  if (!displayName) throw new Error('Enter a development player name');
  const idPart = displayName.toLocaleLowerCase('en-US').replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') ||
    Buffer.from(displayName).toString('base64url').slice(0, 24);
  return { id: `dev:${idPart}`, displayName };
}
