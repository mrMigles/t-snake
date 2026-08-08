import type { AddressInfo } from 'node:net';
import type { ServerMessage } from '@snake/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createApplication, type SnakeApplication } from '../src/app.js';
import { issueGameLaunchToken, verifyGameLaunchToken } from '../src/telegram/gameToken.js';

const applications: SnakeApplication[] = [];

afterEach(async () => {
  for (const application of applications.splice(0)) await application.close();
});

describe('Telegram Game authentication', () => {
  it('validates a signed launch token and extracts trusted room and identity data', () => {
    const token = issueGameLaunchToken(
      { id: '42', displayName: 'Sergey Test', username: 'sergey' },
      'safe-room',
      '-100123456',
      'test-bot-token',
      300,
      1_800_000_000
    );
    expect(verifyGameLaunchToken(token, 'test-bot-token', 1_800_000_100)).toEqual({
      identity: { id: '42', displayName: 'Sergey Test', username: 'sergey' },
      roomId: 'safe-room',
      chatId: '-100123456'
    });
  });

  it('rejects tampered and expired launch tokens', () => {
    const token = issueGameLaunchToken(
      { id: '42', displayName: 'Sergey Test' },
      'safe-room',
      '-100123456',
      'test-bot-token',
      300,
      1_800_000_000
    );
    expect(() => verifyGameLaunchToken(`${token.slice(0, -1)}x`, 'test-bot-token', 1_800_000_100)).toThrow('Invalid Telegram game token');
    expect(() => verifyGameLaunchToken(token, 'test-bot-token', 1_800_000_301)).toThrow('Expired Telegram game token');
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
    await expect(response).resolves.toMatchObject({
      type: 'error',
      code: 'AUTH_FAILED',
      message: 'Telegram Game authentication is required'
    });
    socket.close();
  });
});
