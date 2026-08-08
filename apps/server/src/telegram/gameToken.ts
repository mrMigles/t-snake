import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PlayerIdentity } from '@snake/shared';

interface GameLaunchPayload {
  version: 1;
  roomId: string;
  chatId: string;
  issuedAt: number;
  expiresAt: number;
  user: PlayerIdentity;
}

export interface GameLaunchIdentity {
  identity: PlayerIdentity;
  roomId: string;
  chatId: string;
}

export function issueGameLaunchToken(
  identity: PlayerIdentity,
  roomId: string,
  chatId: string,
  botToken: string,
  ttlSeconds = 3_600,
  nowSeconds = Math.floor(Date.now() / 1_000)
): string {
  const payload: GameLaunchPayload = {
    version: 1,
    roomId,
    chatId,
    issuedAt: nowSeconds,
    expiresAt: nowSeconds + ttlSeconds,
    user: {
      id: identity.id,
      displayName: sanitizeText(identity.displayName, 64),
      ...(identity.username ? { username: sanitizeText(identity.username, 32) } : {})
    }
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encodedPayload}.${sign(encodedPayload, botToken)}`;
}

export function verifyGameLaunchToken(
  token: string,
  botToken: string,
  nowSeconds = Math.floor(Date.now() / 1_000)
): GameLaunchIdentity {
  if (!token || token.length > 4_096) throw new Error('Malformed Telegram game token');
  const [encodedPayload, receivedSignature, extra] = token.split('.');
  if (!encodedPayload || !receivedSignature || extra) throw new Error('Malformed Telegram game token');
  const expectedSignature = sign(encodedPayload, botToken);
  const receivedBuffer = Buffer.from(receivedSignature);
  const expectedBuffer = Buffer.from(expectedSignature);
  if (receivedBuffer.length !== expectedBuffer.length || !timingSafeEqual(receivedBuffer, expectedBuffer)) {
    throw new Error('Invalid Telegram game token');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as unknown;
  } catch {
    throw new Error('Malformed Telegram game token');
  }
  if (!isGameLaunchPayload(payload)) throw new Error('Malformed Telegram game token');
  if (payload.issuedAt > nowSeconds + 30 || payload.expiresAt < nowSeconds) throw new Error('Expired Telegram game token');
  return {
    identity: payload.user,
    roomId: payload.roomId,
    chatId: payload.chatId
  };
}

function sign(payload: string, botToken: string): string {
  return createHmac('sha256', botToken).update(payload).digest('base64url');
}

function isGameLaunchPayload(value: unknown): value is GameLaunchPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Record<string, unknown>;
  if (
    payload.version !== 1 ||
    typeof payload.roomId !== 'string' || payload.roomId.length < 1 || payload.roomId.length > 128 ||
    typeof payload.chatId !== 'string' || payload.chatId.length < 1 || payload.chatId.length > 32 ||
    typeof payload.issuedAt !== 'number' || !Number.isInteger(payload.issuedAt) ||
    typeof payload.expiresAt !== 'number' || !Number.isInteger(payload.expiresAt) ||
    !payload.user || typeof payload.user !== 'object'
  ) return false;
  const user = payload.user as Record<string, unknown>;
  return (
    typeof user.id === 'string' && user.id.length > 0 && user.id.length <= 32 &&
    typeof user.displayName === 'string' && user.displayName.length > 0 && user.displayName.length <= 64 &&
    (user.username === undefined || (typeof user.username === 'string' && user.username.length <= 32))
  );
}

function sanitizeText(value: string, maxLength: number): string {
  return [...value]
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .trim()
    .slice(0, maxLength) || 'Player';
}
