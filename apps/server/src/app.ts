import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { GameConfig } from '@snake/shared';
import type { WebSocketServer } from 'ws';
import { createBotAdapter, type BotAdapter } from './bot/createBot.js';
import { RoomManager } from './rooms/RoomManager.js';
import { setupWebSocket } from './websocket/setupWebSocket.js';

export interface AppOptions {
  production?: boolean;
  devAuthEnabled?: boolean;
  botToken?: string;
  gameShortName?: string;
  publicBaseUrl?: string;
  gameTokenTtlSeconds?: number;
  lobbyTtlMs?: number;
  lobbyCountdownMs?: number;
  matchCountdownMs?: number;
  roundBreakMs?: number;
  roundCountdownMs?: number;
  disconnectGraceMs?: number;
  gameConfig?: Partial<GameConfig>;
  logger?: boolean;
  serveClient?: boolean;
}

export interface SnakeApplication {
  app: FastifyInstance;
  rooms: RoomManager;
  websocketServer: WebSocketServer;
  bot?: BotAdapter;
  close(): Promise<void>;
}

export async function createApplication(options: AppOptions = {}): Promise<SnakeApplication> {
  const production = options.production ?? process.env.NODE_ENV === 'production';
  const app = Fastify({
    logger: options.logger ?? { level: production ? 'info' : 'warn' },
    bodyLimit: 16_384
  });
  let botAdapter: BotAdapter | undefined;
  const rooms = new RoomManager({
    ...(options.lobbyTtlMs !== undefined ? { lobbyTtlMs: options.lobbyTtlMs } : {}),
    ...(options.lobbyCountdownMs !== undefined ? { lobbyCountdownMs: options.lobbyCountdownMs } : {}),
    ...(options.matchCountdownMs !== undefined ? { matchCountdownMs: options.matchCountdownMs } : {}),
    ...(options.roundBreakMs !== undefined ? { roundBreakMs: options.roundBreakMs } : {}),
    ...(options.roundCountdownMs !== undefined ? { roundCountdownMs: options.roundCountdownMs } : {}),
    ...(options.disconnectGraceMs !== undefined ? { disconnectGraceMs: options.disconnectGraceMs } : {}),
    ...(options.gameConfig ? { gameConfig: options.gameConfig } : {}),
    logger: app.log,
    onRoomChanged: (room) => room.status === 'FINISHED' ? undefined : botAdapter?.updateLobby(room),
    onMatchFinished: (room, result) => botAdapter?.updateResults(room, result)
  });
  const botConfiguration = [options.botToken, options.gameShortName, options.publicBaseUrl];
  if (botConfiguration.some(Boolean) && !botConfiguration.every(Boolean)) {
    throw new Error('BOT_TOKEN, GAME_SHORT_NAME, and PUBLIC_BASE_URL must be configured together');
  }
  if (options.botToken && options.gameShortName && options.publicBaseUrl) {
    const publicUrl = new URL(options.publicBaseUrl);
    if (production && publicUrl.protocol !== 'https:') throw new Error('PUBLIC_BASE_URL must use HTTPS in production');
    botAdapter = createBotAdapter(
      options.botToken,
      options.gameShortName,
      publicUrl.toString(),
      options.gameTokenTtlSeconds ?? 3_600,
      rooms,
      app.log
    );
  }

  app.get('/health', async () => ({ status: 'ok', rooms: 'in-memory' }));

  const clientDist = process.env.CLIENT_DIST_PATH ?? path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../../client/dist');
  if ((options.serveClient ?? production) && existsSync(clientDist)) {
    await app.register(fastifyStatic, { root: clientDist, wildcard: false });
    app.setNotFoundHandler((_request, reply) => reply.sendFile('index.html'));
  }

  const websocketServer = setupWebSocket(app.server, {
    roomManager: rooms,
    production,
    devAuthEnabled: !production && (options.devAuthEnabled ?? process.env.DEV_AUTH_ENABLED === 'true'),
    ...(options.botToken ? { botToken: options.botToken } : {}),
    logger: app.log
  });

  return {
    app,
    rooms,
    websocketServer,
    ...(botAdapter ? { bot: botAdapter } : {}),
    close: async () => {
      rooms.close();
      websocketServer.close();
      await app.close();
    }
  };
}
