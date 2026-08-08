import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { ServerMessage } from '@snake/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApplication, type SnakeApplication } from '../src/app.js';
import { validateTelegramInitData } from '../src/telegram/auth.js';

const applications: SnakeApplication[] = [];

afterEach(async () => {
  for (const application of applications.splice(0)) await application.close();
});

describe('Telegram authentication', () => {
  it('validates the official HMAC construction and extracts trusted identity', () => {
    const now = 1_800_000_000;
    const initData = signedInitData('test-token', now);
    expect(validateTelegramInitData(initData, 'test-token', 300, now)).toMatchObject({
      identity: { id: '42', displayName: 'Sergey Test', username: 'sergey' },
      startParam: 'safe-room'
    });
  });

  it('rejects invalid signatures and stale auth data', () => {
    const now = 1_800_000_000;
    expect(() => validateTelegramInitData(signedInitData('wrong-token', now), 'test-token', 300, now)).toThrow('Invalid Telegram signature');
    expect(() => validateTelegramInitData(signedInitData('test-token', now - 301), 'test-token', 300, now)).toThrow('Stale Telegram authentication data');
  });

  it('cannot enable dev authentication in production', async () => {
    const application = await createApplication({ production: true, devAuthEnabled: true, logger: false, serveClient: false });
    applications.push(application);
    await application.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = application.app.server.address() as AddressInfo;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
    const response = new Promise<ServerMessage>((resolve) => socket.once('message', (raw) => resolve(JSON.parse(raw.toString()) as ServerMessage)));
    socket.send(JSON.stringify({ type: 'authenticate', devUser: 'Sergey' }));
    await expect(response).resolves.toMatchObject({ type: 'error', code: 'AUTH_FAILED' });
    socket.close();
  });
});

function signedInitData(token: string, authDate: number): string {
  const params = new URLSearchParams({
    auth_date: String(authDate),
    query_id: 'query',
    start_param: 'safe-room',
    user: JSON.stringify({ id: 42, first_name: 'Sergey', last_name: 'Test', username: 'sergey' })
  });
  const dataCheckString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  params.set('hash', createHmac('sha256', secret).update(dataCheckString).digest('hex'));
  return params.toString();
}
