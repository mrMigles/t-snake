import type { Server as HttpServer } from 'node:http';
import type { ClientMessage, PlayerIdentity, ServerMessage } from '@snake/shared';
import { WebSocket, WebSocketServer } from 'ws';
import type { RoomManager, SocketPeer } from '../rooms/RoomManager.js';
import { RoomError } from '../rooms/RoomManager.js';
import { createDevIdentity } from '../telegram/devIdentity.js';
import { verifyGameLaunchToken } from '../telegram/gameToken.js';
import { clientMessageSchema } from './schema.js';

export interface WebSocketOptions {
  roomManager: RoomManager;
  production: boolean;
  devAuthEnabled: boolean;
  botToken?: string;
  logger: {
    warn(data: object, message: string): void;
  };
}

interface ConnectionAuth {
  identity: PlayerIdentity;
  roomId?: string;
  chatId?: string;
}

export function setupWebSocket(server: HttpServer, options: WebSocketOptions): WebSocketServer {
  const websocketServer = new WebSocketServer({ noServer: true, maxPayload: 4_096 });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    websocketServer.handleUpgrade(request, socket, head, (websocket) => websocketServer.emit('connection', websocket, request));
  });

  websocketServer.on('connection', (socket) => {
    const connectionId = crypto.randomUUID();
    let auth: ConnectionAuth | undefined;
    let roomId: string | undefined;
    let inputWindowStartedAt = Date.now();
    let inputCount = 0;
    const peer: SocketPeer = {
      id: connectionId,
      send: (message) => send(socket, message),
      replace: () => socket.close(4001, 'Replaced by a newer connection')
    };

    socket.on('message', (raw, isBinary) => {
      if (isBinary) return send(socket, { type: 'error', code: 'BAD_MESSAGE', message: 'Binary messages are not supported' });
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        return send(socket, { type: 'error', code: 'BAD_MESSAGE', message: 'Invalid JSON message' });
      }
      const validation = clientMessageSchema.safeParse(parsed);
      if (!validation.success) return send(socket, { type: 'error', code: 'BAD_MESSAGE', message: 'Invalid message shape' });
      const message = validation.data as ClientMessage;
      try {
        if (message.type === 'authenticate') {
          if (auth) throw new RoomError('ALREADY_AUTHENTICATED', 'This connection is already authenticated');
          if (!options.production && options.devAuthEnabled && message.devUser) {
            auth = { identity: createDevIdentity(message.devUser) };
          } else {
            if (!message.gameToken || !options.botToken) throw new RoomError('AUTH_FAILED', 'Telegram Game authentication is required');
            const telegram = verifyGameLaunchToken(message.gameToken, options.botToken);
            auth = {
              identity: telegram.identity,
              roomId: telegram.roomId,
              chatId: telegram.chatId
            };
          }
          send(socket, { type: 'authenticated', user: auth.identity });
          return;
        }
        if (!auth) throw new RoomError('NOT_AUTHENTICATED', 'Authenticate before joining a room');
        if (message.type === 'join_room') {
          if (auth.roomId && auth.roomId !== message.roomId) throw new RoomError('WRONG_ROOM', 'Telegram game token does not match this room');
          if (!options.production && options.devAuthEnabled) options.roomManager.ensureDevRoom(message.roomId, auth.identity);
          options.roomManager.join(message.roomId, auth.identity, peer, auth.chatId);
          roomId = message.roomId;
          return;
        }
        if (message.type === 'ping') {
          send(socket, { type: 'pong', clientTimestamp: message.clientTimestamp, serverTimestamp: Date.now() });
          return;
        }
        if (!roomId) throw new RoomError('NOT_IN_ROOM', 'Join a room first');
        if (message.type === 'input') {
          const now = Date.now();
          if (now - inputWindowStartedAt >= 1_000) {
            inputWindowStartedAt = now;
            inputCount = 0;
          }
          inputCount += 1;
          if (inputCount > 30) throw new RoomError('RATE_LIMITED', 'Too many input messages');
          options.roomManager.queueInput(roomId, auth.identity.id, message.seq, message.direction);
        } else if (message.type === 'start_match') {
          options.roomManager.startMatch(roomId, auth.identity.id);
        } else if (message.type === 'add_bot') {
          options.roomManager.addBot(roomId, auth.identity.id);
        } else if (message.type === 'rematch') {
          options.roomManager.rematch(roomId, auth.identity.id);
        } else if (message.type === 'leave_room') {
          options.roomManager.leave(roomId, auth.identity.id, peer.id);
          roomId = undefined;
        }
      } catch (error) {
        const code = error instanceof RoomError ? error.code : 'SERVER_ERROR';
        const messageText = error instanceof Error ? error.message : 'Unexpected server error';
        if (code === 'AUTH_FAILED') options.logger.warn({ connectionId }, 'authentication failure');
        send(socket, { type: 'error', code, message: messageText });
      }
    });

    socket.on('close', () => {
      if (roomId && auth) options.roomManager.leave(roomId, auth.identity.id, peer.id);
    });
    socket.on('error', (error) => options.logger.warn({ connectionId, error: error.message }, 'websocket error'));
  });
  return websocketServer;
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
